# 2. AEAD and nonces — one key, many messages

**Who can skip this:** if you can say why AES-GCM with random 96-bit nonces is limited to
2^32 messages per key, what a counter nonce buys and costs, and why compressing after
encrypting gains nothing, skip to [file 03](03-key-exchange-and-key-derivation.md).

## 2.1 The problem

An AEAD key protects every message of a session. Same key, thousands of messages. Something
must differ between them, or two identical plaintexts would give identical ciphertexts and an
eavesdropper would learn that you said the same thing twice. That something is the **nonce**:
a value fed into every `seal` alongside the key, which the receiver needs to `open`.

The nonce isn't secret. It travels in the clear next to the ciphertext. It has exactly one
job, stated as a hard requirement in the GCM standard:

> "The probability that the authenticated encryption function ever will be invoked with the
> same IV and the same key on two (or more) distinct sets of input data shall be no greater
> than 2^-32."
> — [NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final) §8 ("IV" is GCM's name for the nonce)

Unique per key. Not random, not secret: unique.

## 2.2 What breaks when a nonce repeats

GCM is counter mode plus a tag. Counter mode encrypts by XOR-ing the plaintext with a
keystream generated from the key and nonce. Same key and nonce, same keystream. So:

```
c1 = p1 XOR keystream
c2 = p2 XOR keystream
c1 XOR c2 = p1 XOR p2          ← the keystream cancels out
```

Anyone who knows or guesses one plaintext gets the other. Run with Go 1.26.5's `crypto/aes`
and `crypto/cipher`, two messages sealed under one key and one nonce:

```
nonce size: 12 bytes, tag: 16 bytes
recovered p2 without the key: "transfer 999 AED to account 7777"
```

The attacker knew `p1` ("transfer 100 AED to account 1111", a predictable template), XOR-ed
the two ciphertexts with it, and read `p2`. No key involved.

That's the confidentiality half. The integrity half is worse. GCM's tag is computed with a
secret value derived from the key, and two messages under the same nonce let an attacker solve
for it; from then on they can forge tags for messages of their choosing. SP 800-38D's
Appendix A says "it is likely that an adversary will be able to determine the hash subkey"
after a repeat. This isn't theoretical: Böck, Zauner, Devlin, Somorovsky and Jovanovic found
TLS servers on the internet repeating GCM nonces and forged content into their connections
([Nonce-Disrespecting Adversaries, USENIX WOOT 2016](https://www.usenix.org/conference/woot16/workshop-program/presentation/bock)).

```mermaid
flowchart TD
    R["<b>same key + same nonce</b><br/>on two messages"]
    R -->|confidentiality| KS["same keystream"]
    KS --> CF["c1 XOR c2 = p1 XOR p2<br/><i>the keystream cancels out</i>"]
    CF --> P2["<b>attacker reads p2</b><br/>from a known or guessed p1<br/><i>no key involved</i>"]
    R -->|"integrity — worse"| HS["attacker solves for the secret<br/>value the tag is computed with<br/><i>SP 800-38D: the hash subkey</i>"]
    HS --> FG["<b>attacker forges tags</b><br/>for messages of their choosing"]
    FG -.-> WOOT["seen on real TLS servers:<br/>Nonce-Disrespecting Adversaries, 2016"]

    style R fill:#3a2410,stroke:#ffb703,color:#ffd6a5
    style P2 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style FG fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

## 2.3 Random nonces or counters

There are two ways to keep nonces unique, and each has a failure mode.

**Random nonces.** Draw 12 bytes from a CSPRNG each time. No state to keep. But random values
collide eventually (the birthday bound): with n random 96-bit nonces, the chance of any two
matching is about n²/2^97. Set that to NIST's 2^-32 limit and n comes out near 2^32. Hence:

> "The total number of invocations of the authenticated encryption function shall not exceed
> 2^32, including all IV lengths and all instances of the authenticated encryption function
> with the given key."
> — SP 800-38D §8.3 (for random IVs, or deterministic IVs that aren't 96 bits)

Four billion messages sounds like a lot until one long-lived key protects a whole fleet's
traffic.

**Counter nonces.** Start at zero, add one per message. Never collides, no limit beyond the
counter's width. But now you have state, and state goes wrong:

| What happens | Why the counter repeats |
|---|---|
| A VM or phone is restored from a snapshot | The counter rewinds to the snapshot's value |
| Two processes share a key | Each starts its own counter at zero |
| Both directions use one key | Client message 0 and server message 0 get the same nonce |
| The counter is 16 bits and the session is long | It wraps from 65535 to 0 |

The usual design mixes both: a few bytes of structure that guarantee uniqueness, plus random
bytes for defence in depth. A worked layout from an app-layer protocol that uses **one AES-256-GCM
key for both directions**:

```
byte 0       direction   0 = client → server, 1 = server → client
bytes 1–2    counter     big-endian u16, per direction
bytes 3–11   random      9 bytes from the CSPRNG
```

The direction byte makes "client message 5" and "server message 5" different nonces under the
shared key. The counter guarantees uniqueness within a direction. The random tail costs
nothing and covers a bug in the other two. TLS 1.3 avoids the shared-key problem differently,
by deriving separate traffic keys for each direction from its key schedule.

> ⚠️ **A counter that runs out is a hard failure, never a wrap.** Wrapping is a nonce
> repeat by definition. The protocol above refuses to seal message 65,536 and fails the
> session; a new session gets a new key.

## 2.4 What an AEAD doesn't do: replay

An AEAD proves a message was sealed by a key holder and not changed. It says nothing about
whether you've seen it before. An attacker who captures "add 100 to balance" can send it
again, and it opens perfectly.

The receiver has to remember. With counter nonces that's cheap: keep the highest counter
accepted from each direction and refuse anything not above it. The design question is what
"above" means:

| Rule | Accepts | Breaks when |
|---|---|---|
| Exactly the next counter | 0, 1, 2, 3… | A message is lost on the way (a best-effort log upload that failed); everything after it is refused |
| Strictly greater than the last accepted | 0, 1, 3, 7… | Nothing for a request–response protocol; gaps are fine because order is enforced |
| A sliding window (IPsec, DTLS) | Out-of-order arrivals within the window | Needed for unordered transports; more state |

Retries need a decision too. If the client sends message 4, the reply is lost and the client
tries again, should the retry be sealed afresh as message 5? Then the server runs the operation
twice. The cleaner rule is that a retry is **the identical bytes**, same counter and nonce, and
the server recognises them as the last request it accepted and answers again without running
it twice. That's the same idempotency idea as in
[api-orchestration file 04](../api-orchestration/04-retries-idempotency-and-durability.md), done
at the crypto layer.

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    C->>S: message 4
    Note over S: accepts it, runs the operation
    S--xC: reply lost
    alt retry sealed afresh as message 5
        rect rgba(255, 143, 163, 0.18)
        C->>S: message 5, same request
        Note over S: a new message — runs the operation twice
        end
    else retry is the identical bytes
        rect rgba(149, 213, 178, 0.18)
        C->>S: message 4 again, same counter and nonce
        Note over S: recognises the last request it accepted<br/>answers again without running it twice
        end
    end
```

## 2.5 Associated data: binding context

The "AD" in AEAD is bytes the tag covers but the cipher doesn't hide. Use it for anything the
receiver acts on that must not be swapped: a version byte, a message type, the route a request
was sent to. If an attacker moves a sealed "delete photo" message to the "confirm order"
endpoint, AD that names the endpoint makes it fail to open.

Not every protocol needs it. If the plaintext already names its own type, or the counter
already pins each message to its place, AD may add nothing. What matters is that you decide,
and can say what an attacker gains by moving a sealed message somewhere else.

## 2.6 Big payloads: chunking without truncation

AEAD's `open` returns all of the plaintext or none of it. For a 50 MB file that means holding
it all in memory and verifying before releasing a single byte. On a phone, or for streaming,
you'd rather work in chunks.

Chunking naively breaks things. Encrypt each 64 KB chunk separately and an attacker can drop the
last chunks (truncation), reorder them, or splice in a chunk from another file sealed with the
same key. The standard fix is the **STREAM** construction (Hoang, Reyhanitabar, Rogaway and
Vizár, ["Online Authenticated-Encryption and its Nonce-Reuse Misuse-Resistance"](https://eprint.iacr.org/2015/189), CRYPTO 2015):

- the nonce for chunk *i* is a counter *i*, so reordering fails;
- one bit of the nonce says "this is the last chunk", so truncation fails (the would-be
  last chunk wasn't sealed as last);
- a per-file key (or per-file random prefix) stops splicing across files.

The [age](https://age-encryption.org/v1) file format uses it, and it's the right shape for any
encrypted asset bundle. Put the file's header (format version, cipher, salt) in the AD of every
chunk, so changing the header breaks every chunk, not just the first.

## 2.7 Compress before you encrypt

Good ciphertext is indistinguishable from random bytes, and random bytes don't compress. So
compression has to happen before encryption, or not at all. Measured with Go's `compress/gzip`
at best compression on 90 KB of repetitive English:

```
plaintext 90000 B -> gzip 345 B
ciphertext 90016 B -> gzip 90069 B
gzip then seal: 361 B
```

Gzip made the ciphertext 53 bytes *bigger*. Compressing first and sealing the result gave 361
bytes: the 345 compressed bytes plus GCM's 16-byte tag. This matters for anything you ship
encrypted, such as models or assets inside an app: an encrypted file goes into a package at full
size, whatever the package's zip or the CDN's brotli tries to do.

> ⚠️ **Compressing secrets next to attacker-controlled data leaks them.** Compression output
> length depends on repetition. If an attacker can put guesses into the same compressed
> stream as a secret (a cookie in an HTTP request, a token in a page), the stream gets
> shorter when a guess matches, and they read the secret a byte at a time from the
> ciphertext's length. That's CRIME (2012, TLS compression) and BREACH (2013, HTTP
> compression). Compressing a model file or a bundle that holds no attacker input is safe;
> compressing a request that mixes a secret with user input is not.

> **Teacher's aside.** An AEAD's guarantee is per key, and the nonce rule is the whole price
> of it. The moment a key is shared between two senders (two directions, two processes,
> two restored copies of one VM) nonce uniqueness stops being a property of one counter
> and becomes a distributed-systems problem. That's why mature protocols derive a separate
> key per sender instead of trying to coordinate nonces. If your design shares a key, the
> direction byte isn't decoration; it's what keeps the scheme alive.

---

## Check yourself

1. A service seals every response with AES-256-GCM under one long-lived key and a random
   12-byte nonce. It handles 50 million responses a day. When does it cross SP 800-38D's
   limit, and what are two ways to fix the design?
2. A protocol uses one session key for both directions and counter nonces starting at 0 on
   each side, with no direction byte. The first client request and the first server reply
   are both sealed. What can a passive eavesdropper learn, and what can an active one do?
3. A receiver accepts only the exact next counter. Explain why a failed, best-effort
   analytics upload can kill a whole session, and what rule fixes it without opening a replay
   hole.
4. A client times out waiting for reply 7 and re-seals the same request as message 8. The
   original did reach the server. What goes wrong for an operation like "submit payment",
   and what retry rule avoids it?
5. Someone encrypts a 40 MB model as 64 KB chunks, each with AES-GCM under one key, with the
   chunk index as the nonce and no last-chunk flag. Describe an attack that makes the app
   load a model that verifies but isn't the one shipped, and the STREAM rule that stops it.
6. An app ships its encrypted assets inside a zip and is surprised the zip barely shrinks. A
   colleague suggests turning up the zip's compression level. Explain why it won't help and
   what will, and say whether doing it changes the security of the assets.

(Answers in [`12-exercises.md`](12-exercises.md).)
