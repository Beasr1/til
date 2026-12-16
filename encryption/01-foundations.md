# 1. Foundations — the parts of every secure channel

**Who can skip this:** if you can say what an AEAD adds over plain encryption, why
Diffie–Hellman alone lets a man in the middle read everything, and what "128-bit security"
counts, skip to [file 02](02-aead-and-nonces.md). Everyone else: this chapter names the five
parts the rest of the course takes apart one at a time. No later chapter is the first place
a core term appears.

## 1.1 The problem

Two programs want to talk over a network that other people can read and write. A phone app
and its server, say, with a coffee-shop Wi-Fi, a corporate proxy and a few routers between
them. You want three things:

| Property | Question it answers | Failure without it |
|---|---|---|
| **Confidentiality** | Can anyone else read it? | The proxy logs the user's passport scan |
| **Integrity** | Did it arrive exactly as sent? | A router flips "approve" to "reject" |
| **Authenticity** | Did it come from who I think? | A fake server collects everything |

The [signatures course](../signatures/README.md) is about integrity and authenticity on their
own, for data that's published rather than sent privately. This course is about the channel:
getting all three at once between two parties, and keeping them when the attacker has a lot of
time. It ends with the hardest case, an attacker who records your traffic today and owns a
quantum computer later.

Every secure channel you'll meet (TLS, SSH, WireGuard, Signal, the encrypted envelope a mobile
SDK puts inside its HTTPS requests) is built from the same five parts. Learn the parts and
the protocols stop looking like different things.

## 1.2 Symmetric encryption: one key, both ends

The oldest idea. Both ends hold the same secret **key**; the sender turns plaintext into
**ciphertext** with it, the receiver turns it back. Modern symmetric ciphers are **AES**
([FIPS 197](https://csrc.nist.gov/pubs/fips/197/final)) and **ChaCha20**
([RFC 8439](https://www.rfc-editor.org/rfc/rfc8439)). They're fast enough that encryption is rarely
the slow part of anything, and with 256-bit keys nobody expects them to be broken, quantum
computer or not ([file 05](05-what-a-quantum-computer-breaks.md)).

Two problems are left, and they're the subject of the rest of this chapter:

1. Encryption alone doesn't stop tampering.
2. Both ends need the key before they start, and the network is the only way they can talk.

## 1.3 Authenticated encryption: secrecy that notices tampering

People expect encryption to imply integrity: "if they can't read it, they can't change it
meaningfully." That's false for the most common modes. NIST says so plainly about counter
mode, the engine inside AES-GCM:

> "Counter-mode ciphertext is "malleable" in the sense that flipping any of its bits will
> induce the corresponding bits of the plaintext to flip upon decryption."
> — [NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final), Appendix A

An attacker who knows the message says `approve` at byte 40 can flip it to anything the same
length, without the key, and the receiver decrypts their version happily.

The fix is to compute an authentication tag alongside the ciphertext, the way a MAC does in
the signatures course, and refuse to decrypt anything whose tag doesn't check. A cipher that
does both in one operation is an **AEAD**: authenticated encryption with associated data
([RFC 5116](https://www.rfc-editor.org/rfc/rfc5116)). The two you'll see are **AES-GCM** and
**ChaCha20-Poly1305**. "Associated data" is extra bytes the tag covers but the cipher doesn't
hide: a header, a version byte, a message number.

```
seal(key, nonce, plaintext, associated_data)  -> ciphertext || tag
open(key, nonce, ciphertext || tag, associated_data) -> plaintext, or an error
```

The **nonce** ("number used once") is the part people get wrong, and it gets
[file 02](02-aead-and-nonces.md) to itself.

## 1.4 Key exchange: agreeing a secret in public

Now the second problem. Two parties who have never met need a shared key, and every byte they
send can be read.

**Diffie–Hellman** (1976) is the answer that made the modern internet possible. Each side
makes a key pair, sends the public half, and combines its own private half with the other's
public half. Both arrive at the same **shared secret**; someone who saw only the two public
halves can't compute it. Today's usual form is **X25519**
([RFC 7748](https://www.rfc-editor.org/rfc/rfc7748)): 32-byte keys, fast, hard to misuse.

```mermaid
sequenceDiagram
    participant A as Client
    participant B as Server
    Note over A: makes (a, A = a·G)
    Note over B: makes (b, B = b·G)
    A->>B: A
    B->>A: B
    Note over A: secret = a·B
    Note over B: secret = b·A
    rect rgba(149, 213, 178, 0.18)
        Note over A,B: a·B = a·b·G = b·A — the same value
    end
```

There's a second shape of key exchange, the **KEM** (key-encapsulation mechanism): one side
publishes a public key, the other side uses it to produce a fresh secret plus a ciphertext
that only the key's owner can open. That's the shape the post-quantum replacement has, and
the difference matters ([file 06](06-kems-and-ml-kem.md)).

> ⚠️ **Key exchange gives you a secret shared with *someone*.** Plain Diffie–Hellman has no
> idea who's on the other end. A man in the middle runs one exchange with you and another
> with the server, and relays. Something must tie the other end's public key to the party
> you meant: a certificate, a pinned key, a signature. [File 03](03-key-exchange-and-key-derivation.md)
> takes this apart.

## 1.5 Key derivation: from one secret to the keys you need

The shared secret from a key exchange isn't a key yet. It may not be uniformly random (an
X25519 output is a curve coordinate, not 32 random bytes), and you usually need several keys:
one per direction, one for headers, one to confirm the handshake worked.

A **key derivation function** (KDF) takes the secret and turns it into as many independent
keys as you ask for, each labelled with what it's for. The standard one is **HKDF**
([RFC 5869](https://www.rfc-editor.org/rfc/rfc5869)), built from HMAC. The labels matter
more than they look: a key derived for "client to server, version 1" is unrelated to one for
"server to client, version 1", even from the same secret, so a mistake in one place can't
be replayed into another. That's **domain separation**.

What a KDF can't do is make a weak secret strong. Feed it 62 guessable bits and you get 256
bits of output that are still exactly as guessable. [File 04](04-how-much-secret-is-in-a-secret.md)
is about that trap.

## 1.6 The shape of every secure channel

Put the parts together and every protocol in this course has the same skeleton:

```mermaid
flowchart LR
    AUTH["<b>Authenticate</b><br/>certificate, pinned key,<br/>signature"] --> KX["<b>Key exchange</b><br/>X25519, ML-KEM,<br/>or both"]
    KX --> KDF["<b>Derive keys</b><br/>HKDF over the secret<br/>and the transcript"]
    KDF --> AEAD["<b>Protect messages</b><br/>AES-GCM or<br/>ChaCha20-Poly1305"]
    style KX fill:#1b4332,stroke:#95d5b2,color:#fff
```

| Protocol | Authenticates the server with | Key exchange | KDF | AEAD |
|---|---|---|---|---|
| TLS 1.3 ([RFC 9846](https://www.rfc-editor.org/rfc/rfc9846)) | A certificate chain and a signature | (EC)DHE, or a hybrid with ML-KEM | HKDF | AES-GCM, ChaCha20-Poly1305 |
| WireGuard | A static public key configured in advance | X25519 (Noise IK) | HKDF over BLAKE2s | ChaCha20-Poly1305 |
| An app-layer envelope inside HTTPS ([file 09](09-a-hybrid-session-of-your-own.md)) | A server key pinned in the app | X25519 plus ML-KEM | HKDF-SHA256 | AES-256-GCM |

The highlighted box is the one a quantum computer breaks, and the one this course spends most
of its time on.

## 1.7 Counting strength in bits

You'll see "128-bit security" everywhere. NIST's definition is the one to hold onto:

> "an algorithm has s bits of security strength if breaking the algorithm requires 2^s
> operations of some kind"
> — [NIST IR 8547](https://csrc.nist.gov/pubs/ir/8547/final) §4.1 (final, October 2026)

So each extra bit doubles the attacker's work. 2^128 operations is beyond any computer that
will ever be built; 2^64 is within reach of a determined organisation; 2^40 is a laptop
afternoon. NIST's floor for anything new is 112 bits, and it's retiring even that
([file 05](05-what-a-quantum-computer-breaks.md) §5.5).

The number describes the weakest link, not the biggest key. A channel with AES-256 whose key
came from a 62-bit secret has 62-bit security.

> **Teacher's aside.** People picture cryptography failing by someone "cracking AES". That
> almost never happens. What fails is the glue: a nonce used twice, a key derived from
> something guessable, a key exchange nobody authenticated, a version field an attacker
> could strip. Every one of those has a chapter here, and every one has broken real systems
> while the ciphers underneath were fine. The algorithms are the part you should trust most
> and think about least.

---

## Check yourself

1. A colleague says "we use AES-256 in counter mode, so the requests can't be tampered with
   — nobody can produce valid ciphertext without the key." What can an attacker who knows
   part of one plaintext do, and what single change to the scheme stops it?
2. Two programs run X25519 over a network the attacker controls, then encrypt with the shared
   secret. The attacker can't compute either side's secret. Describe exactly how they read
   every message anyway, and name what's missing.
3. Why does a protocol run the shared secret through a KDF instead of using the 32 bytes of
   an X25519 output directly as the AES key? Give two separate reasons.
4. A system uses AES-256-GCM and X25519, but the server's identity is checked only by
   whether the client knows a bearer token with about 62 random bits. What's its security
   strength in NIST's sense, and why isn't the answer 256 or 128?
5. Map the four boxes of §1.6 onto any protocol you use daily (SSH is a good one). Which box
   does SSH fill on first connection with "The authenticity of host … can't be established",
   and what does typing "yes" actually do to it?

(Answers in [`12-exercises.md`](12-exercises.md).)
