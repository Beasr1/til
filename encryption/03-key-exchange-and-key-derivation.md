# 3. Key exchange and key derivation — a secret shared with the right party

**Who can skip this:** if you can say what forward secrecy needs that authentication doesn't,
why an X25519 implementation checks for an all-zero result, what HKDF's salt and `info` are
for, and why a handshake hashes its transcript into the key, skip to
[file 04](04-how-much-secret-is-in-a-secret.md).

## 3.1 The problem

[File 01](01-foundations.md) §1.4 ended on a warning: Diffie–Hellman produces a secret shared
with *someone*. This chapter is about making that someone the party you meant, keeping
yesterday's traffic safe when a key leaks tomorrow, and turning the raw secret into keys that
can't be confused with each other.

## 3.2 Diffie–Hellman, the intuition

The classic analogy uses paint. Everyone knows a public base colour, yellow. You pick a secret
colour, red, mix it with yellow and post the orange result. I pick blue, mix it with yellow,
post the green. You add your red to my green; I add my blue to your orange. We both end up
with yellow + red + blue. An onlooker has yellow, orange and green, and unmixing paint is
hard, so they can't get there.

The real version replaces mixing with an operation that's easy one way and hard to undo. For
**X25519** ([RFC 7748](https://www.rfc-editor.org/rfc/rfc7748)) the operation is multiplying
a point on an elliptic curve by a secret number: `A = a·G` is cheap to compute, and recovering
`a` from `A` (the elliptic-curve discrete logarithm problem) has no efficient classical
algorithm. Both sides compute `a·b·G`. Run with Go 1.26.5's `crypto/ecdh`:

```
X25519 public key: 32 bytes; both sides agree: true
```

Hold onto the phrase "no efficient classical algorithm". [File 05](05-what-a-quantum-computer-breaks.md)
is about the efficient quantum one.

## 3.3 The man in the middle

Plain DH is anonymous. Nothing in `A` says who made it.

```mermaid
sequenceDiagram
    participant C as Client
    participant M as Attacker
    participant S as Server
    C->>M: A  (meant for the server)
    M->>S: M1 (the attacker's own key)
    S->>M: B
    M->>C: M2 (the attacker's own key)
    rect rgba(255, 143, 163, 0.18)
        Note over C,M: secret 1 = a·M2  — attacker knows it
        Note over M,S: secret 2 = m·B   — attacker knows it
        Note over M: decrypts with one, re-encrypts with the other
    end
```

Each side completes a perfectly valid key exchange, with the attacker. Everything is relayed,
read and possibly changed. The cryptography worked; the authentication was missing.

To stop it, the client needs a public key it already trusts for the server, and the exchange
has to use it. The three common ways:

| Way | How the client knows the server's key | Used by |
|---|---|---|
| **Certificate + signature** | A CA vouches for the server's signing key; the server signs the handshake | TLS on the web ([pki course](../pki/README.md)) |
| **Pinned static key** | The client ships with the server's public key built in | WireGuard (configured), apps talking to their own backend |
| **Trust on first use** | The client remembers the key from the first connection and warns if it changes | SSH `known_hosts` |

## 3.4 Static and ephemeral keys, and forward secrecy

A **static** key lives for months or years: a server's identity key. An **ephemeral** key is
made for one session and thrown away. Which keys enter the exchange decides what a later leak
costs.

Say the server has a static key `S` the client has pinned. Two exchanges are available:

| Exchange | Who can compute it | What it gives |
|---|---|---|
| Client ephemeral × server static: DH(e, S) | Only the holder of S's private key | **Authentication**: a fake server can't compute it |
| Client ephemeral × server ephemeral: DH(e, f) | Only the two parties of this session, and only while they keep e and f | **Forward secrecy**: nothing that survives the session can recompute it |

With the first alone, an attacker who records traffic today and steals S's private key next
year computes DH(e, S) for every recorded session (e's public half was on the wire) and reads
them all. With the second mixed in, the stolen static key isn't enough: f was deleted when
the session ended. That property, past sessions surviving a future key compromise, is
**forward secrecy**.

```mermaid
sequenceDiagram
    participant C as Client (pins S)
    participant SV as Server (holds S)
    participant AT as Attacker
    C->>SV: e's public half
    SV->>C: f's public half
    Note over AT: records the session
    Note over C,SV: session ends — e and f thrown away
    Note over AT: next year, steals S's private key
    rect rgba(255, 143, 163, 0.18)
    Note over AT: DH(e, S) — recomputable from e's public half<br/>in the recording. Alone, it opens every recorded session
    end
    rect rgba(149, 213, 178, 0.18)
    Note over AT: DH(e, f) — not recomputable, f was deleted.<br/>Mixed in, the stolen key isn't enough
    end
```

The [Noise Protocol Framework](https://noiseprotocol.org/noise.html) writes this down as a
pattern language, and its **NK** pattern is exactly the two rows above:

```
NK:
  <- s
  ...
  -> e, es
  <- e, ee
```

Read it as: the responder's static key `s` is known in advance (the line before `...`); the
initiator sends an ephemeral `e` and mixes in DH(e, s), written `es`; the responder sends its
own ephemeral and mixes in DH(e, e), written `ee` (Noise §7.1; the tokens are defined in §5.3,
"Calls MixKey(DH(e, rs)) if initiator"). Noise derives a key after every token, so
the session is authenticated by `es` and forward-secret by `ee`. [File 09](09-a-hybrid-session-of-your-own.md)
builds the post-quantum version of exactly this shape.

## 3.5 Checking the other side's public key

A public key arrives over the network, so it's attacker input. For X25519 the dangerous inputs
are a handful of **small-order points**: values that, multiplied by any secret, land on one of
a few fixed results, including all zeros. An attacker who sends one forces the shared secret
to a value they know, whatever your private key is.

RFC 7748 allows the check rather than requiring it:

> "Both MAY check, without leaking extra information about the value of K, whether K is the
> all-zero value and abort if so"
> — [RFC 7748 §6.1](https://www.rfc-editor.org/rfc/rfc7748#section-6.1)

Protocols that care make it mandatory. The hybrid TLS groups require both sides to do the
all-zero check and abort with `illegal_parameter`
([RFC 10024](https://www.rfc-editor.org/rfc/rfc10024) §4), and a well-built app-layer protocol
refuses a small-order peer key with a specific error before deriving anything. Libraries vary:
some return an error on an all-zero result (Go's `crypto/ecdh` does), some leave it to you.
Find out which yours is.

## 3.6 From a shared secret to keys: HKDF

**HKDF** ([RFC 5869](https://www.rfc-editor.org/rfc/rfc5869)) has two steps:

```
PRK = HKDF-Extract(salt, IKM)          IKM: the input keying material, e.g. DH outputs
OKM = HKDF-Expand(PRK, info, length)    OKM: as many key bytes as you ask for
```

**Extract** squeezes an input that may be lumpy (a curve point, two secrets glued together)
into a uniformly random key. The RFC's word is "concentrate": "the goal of the "extract"
stage is to "concentrate" the possibly dispersed entropy of the input keying material" (§1).

**Salt** is a non-secret value that strengthens the extract step: it "is non-secret and can be
re-used", and "the use of salt adds significantly to the strength of HKDF" (§3.1). Protocols
often put a hash of the handshake transcript here (§3.8 below).

**Info** is where the labels go. Its "main objective is to bind the derived key material to
application- and context-specific information" (§3.2). Two calls with the same PRK and
different `info` give unrelated keys:

```
key_c2s  = HKDF-Expand(PRK, "myapp v1 client-to-server", 32)
key_s2c  = HKDF-Expand(PRK, "myapp v1 server-to-client", 32)
confirm  = HKDF-Expand(PRK, "myapp v1 key confirmation", 16)
```

That's **domain separation**: a key can only ever be used for the job its label names. Put a
version or mode number in the label and a future version of the protocol derives different
keys from the same inputs, so the two can never be confused.

> ⚠️ **`info` is a protocol constant, not an input from someone else.** If an integrator, a
> config file or a request field can choose `info`, they can make your protocol derive the
> key some other protocol uses. Fix the label in code, per protocol version.

## 3.7 Two ways to get the KDF wrong

| Mistake | Why it fails |
|---|---|
| A secret used directly as a key, no KDF | The secret may not be uniform; one secret ends up as several keys with no separation |
| Something public used as the input keying material | HKDF's output is only as secret as its IKM. A key derived from a timestamp sent in the clear, salted with a token, is as secret as the token and no more ([file 04](04-how-much-secret-is-in-a-secret.md)) |

## 3.8 Binding the transcript

A key exchange runs over messages the attacker can touch. Suppose the server's reply carries
two things: its ephemeral key, and a field saying which payload format to use. The ephemeral
key is protected by the DH maths (change it and the keys won't match), but if the format
field isn't bound to anything, an attacker who can re-seal the reply changes it, and both
sides still agree a key.

The fix is to hash the whole conversation, the **transcript**, into the key derivation. Change
any byte of anything either side said and the two ends derive different keys, so the first
encrypted message fails. TLS 1.3 does this throughout its key schedule
([RFC 9846](https://www.rfc-editor.org/rfc/rfc9846) §4.1, "The Transcript Hash").

```mermaid
flowchart TD
    RP["server's reply"] --> EK["its ephemeral key<br/><i>protected by the DH maths:<br/>change it and the keys won't match</i>"]
    RP --> FMT{"the field saying which<br/>payload format to use —<br/>bound to anything?"}
    FMT -->|no| BAD["an attacker who can re-seal the reply<br/>changes it, and<br/><b>both sides still agree a key</b>"]
    FMT -->|"yes — the transcript<br/>is hashed into the KDF"| GOOD["any changed byte: the two ends<br/>derive different keys, so<br/><b>the first encrypted message fails</b>"]

    style BAD fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style GOOD fill:#1b4332,stroke:#95d5b2,color:#fff
```

Three rules for doing it in your own protocol:

1. **Hash values, not encodings.** If the transcript is JSON or msgpack, two implementations
   can encode the same values as different bytes (key order, integer widths). Hash a fixed,
   ordered list of fields: keys and ciphertexts as raw bytes, integers at a fixed width,
   strings with a length prefix. The [signatures course file 06](../signatures/06-signing-json.md)
   is the same problem for signatures.
2. **Every field the receiver acts on goes in.** A field left out is a field an attacker can
   change. Reviews find these: a protocol hashed its keys and ciphertexts and forgot the
   reply's format and server-key fields, which the client used.
3. **The list is part of the version.** A field added to the messages later isn't covered
   until a new protocol version adds it to the hashed list.

> **Teacher's aside.** People think of a handshake as "exchange keys, then talk", with the
> keys doing the security and the other handshake fields along for the ride. The truth is
> that every field the receiver reads is security-relevant, because an attacker who can
> change one without changing the key has a lever on your logic. The transcript hash turns
> "the key exchange is authenticated" into "the whole conversation is authenticated", and
> it's cheap. When you review a handshake, list every field the receiver acts on and check
> each is in the hash.

---

## Check yourself

1. A client pins a server's static X25519 key and derives the session key from DH(e, S) only.
   An attacker records a year of traffic, then steals S's private key. What can they read,
   and which one extra exchange would have stopped them?
2. Swap it round: the client derives from DH(e, f) only, with fresh keys on both sides and no
   pinned key. What does that protect against, and what does it leave wide open?
3. Your X25519 library doesn't reject small-order points and you don't check for an all-zero
   secret. What does an attacker who controls the peer's public key achieve, and why does
   it matter even though they can't learn your private key?
4. A protocol derives its handshake key as HKDF(IKM = the client's timestamp, sent in clear,
   salt = a bearer token, info = "handshake"). Where does this key's secrecy come from, all
   of it? What would you change?
5. A handshake hashes every key and ciphertext into the KDF's salt but not the server's
   `payloadFormat` field, which tells the client whether to compress. The handshake messages
   are also sealed under a key anyone holding the bearer token can compute. Describe what a
   token holder sitting in the middle can do, and the one-line fix.
6. Two teams implement the same handshake in Go and Rust. Both hash "the request map" by
   encoding it as msgpack and hashing the bytes. Their test vectors pass for months, then
   fail when one adds an optional field. Explain why, and what they should hash instead.

(Answers in [`12-exercises.md`](12-exercises.md).)
