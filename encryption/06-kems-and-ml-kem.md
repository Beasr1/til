# 6. KEMs and ML-KEM — the replacement has a different shape

**Who can skip this:** if you can say why a KEM isn't a drop-in for Diffie–Hellman, how big
ML-KEM-768's keys and ciphertexts are next to X25519's, and why a tampered ML-KEM ciphertext
decapsulates without an error, skip to [file 07](07-hybrid-key-exchange.md).

## 6.1 The problem

Shor breaks Diffie–Hellman ([file 05](05-what-a-quantum-computer-breaks.md)). The replacement
NIST standardised for key establishment isn't a new Diffie–Hellman. It's a **KEM**, a
key-encapsulation mechanism, and it fits into protocols differently. Most of the confusion in
post-quantum designs comes from treating one like the other.

## 6.2 What a KEM is

A KEM has three operations:

```
KeyGen()            -> (ek, dk)       encapsulation key (public), decapsulation key (private)
Encaps(ek)          -> (ss, ct)       a fresh shared secret, and a ciphertext carrying it
Decaps(dk, ct)      -> ss             the same shared secret, recovered by the key's owner
```

Think of a padlock you hand out. Anyone with your open padlock (`ek`) can put a random secret
in a box, snap the lock shut (`ct`) and send it; only you have the key (`dk`) to open it. The
sender doesn't choose the secret; `Encaps` makes it up, which is what makes the security proof
work.

```mermaid
sequenceDiagram
    participant SND as Sender
    participant RCV as Receiver
    Note over RCV: KeyGen() → (ek, dk)
    RCV->>SND: ek — the open padlock
    Note over SND: Encaps(ek) → (ss, ct)<br/>ss is made up inside Encaps
    SND->>RCV: ct — the locked box
    Note over RCV: Decaps(dk, ct) → ss
    rect rgba(149, 213, 178, 0.18)
    Note over SND,RCV: both now hold ss — only the holder of dk could open ct
    end
```

Run with Go 1.26.5's `crypto/mlkem`:

```
encapsulation key: 1184 bytes
decapsulation key (seed form): 64 bytes
ciphertext: 1088 bytes; shared secret: 32 bytes
receiver gets the same secret: true err: <nil>
second encapsulation, same ciphertext? false same secret? false
```

Each encapsulation to the same key gives a new ciphertext and a new secret. The randomness
inside `Encaps` is what keeps them apart, and it must never repeat: "Implementations MUST NOT
reuse randomness in the generation of KEM ciphertexts" ([RFC 9954](https://www.rfc-editor.org/rfc/rfc9954)
§2).

## 6.3 Why a KEM isn't a drop-in for Diffie–Hellman

DH is symmetric. Both sides make a key pair, both send a public key, both combine their private
half with the other's public half. Neither has to go first, and a static DH key can be combined
with anyone's.

A KEM is one-directional. Only the receiver has a key pair. The sender needs the receiver's
public key *before* it can do anything, and its output is a ciphertext addressed to that one
key.

| | Diffie–Hellman | KEM |
|---|---|---|
| Key pairs involved | Two, one per side | One, the receiver's |
| Messages | Both send a public key; order doesn't matter | Receiver's `ek` first, then sender's `ct` |
| The secret is | Computed by both from the two key pairs | Chosen randomly by the sender, delivered in `ct` |
| Static × ephemeral (authentication) | DH(client e, server S) | Client encapsulates to server's static `ek` |
| Ephemeral × ephemeral (forward secrecy) | DH(client e, server f) | One side sends a fresh `ek`; the other encapsulates to it |

So the two jobs from [file 03](03-key-exchange-and-key-derivation.md) §3.4 each need their own
KEM operation:

- **Authentication.** The client encapsulates to the server's long-term `ek`, which it already
  trusts. Only the real server can decapsulate, so only the real server ends up with the
  secret. No signature needed: that's the idea behind KEMTLS (Schwabe, Stebila and Wiggers,
  ["Post-Quantum TLS Without Handshake Signatures"](https://eprint.iacr.org/2020/534), CCS 2020).
- **Forward secrecy.** One side generates a fresh KEM key pair for this session and sends `ek`;
  the other encapsulates to it. When the session ends, the fresh `dk` is deleted.

In TLS 1.3 the client does the second: it puts a fresh ML-KEM `ek` in its ClientHello and the
server answers with a ciphertext ([file 08](08-hybrid-tls.md)). A protocol that needs both jobs
does both operations, in opposite directions ([file 09](09-a-hybrid-session-of-your-own.md)).

## 6.4 ML-KEM

**ML-KEM** (Module-Lattice-based KEM, formerly CRYSTALS-Kyber) is specified in
[FIPS 203](https://csrc.nist.gov/pubs/fips/203/final), published August 2024.

The intuition for why it resists quantum computers: solving a system of linear equations is easy
(school algebra), but add a small random error to each equation and recovering the unknowns
becomes, as far as anyone knows, hard for classical and quantum computers alike. That's the
**learning with errors** problem, here in its "module" form over polynomials. The public key is a
batch of such noisy equations; the private key is their solution. No algorithm like Shor's is
known for it.

Three parameter sets, each mapped to a NIST security category ([file 05](05-what-a-quantum-computer-breaks.md) §5.2):

| Parameter set | Category | Encapsulation key | Decapsulation key | Ciphertext | Shared secret |
|---|---|---|---|---|---|
| ML-KEM-512 | 1 | 800 B | 1,632 B | 768 B | 32 B |
| **ML-KEM-768** | **3** | **1,184 B** | **2,400 B** | **1,088 B** | **32 B** |
| ML-KEM-1024 | 5 | 1,568 B | 3,168 B | 1,568 B | 32 B |
| *X25519, for comparison* | — | *32 B* | *32 B* | *32 B (a public key)* | *32 B* |

Sizes from FIPS 203; the 768 and 1024 rows match Go's `crypto/mlkem` constants. Categories from
NIST IR 8547 Table 5. NIST "recommends using ML-KEM-768 as the default parameter set"
([IR 8547](https://csrc.nist.gov/pubs/ir/8547/final) §4.1.2). The decapsulation key can also be
stored as its 64-byte seed and expanded when loaded, which is what Go's `Bytes()` returns.

ML-KEM is fast: the computation is cheaper than you'd guess from the key sizes. The cost that
bites is bytes on the wire. A key exchange that was 64 bytes of public values becomes about
2,300.

## 6.5 Implicit rejection: no error for a bad ciphertext

Flip one bit of a valid ciphertext and decapsulate:

```
tampered ciphertext -> err: <nil> | same secret as sender: false
```

No error. `Decaps` returned a shared secret, just a different one. That's deliberate, and it's
called **implicit rejection**: when the internal check fails, ML-KEM returns a pseudorandom value
derived from a secret stored in the decapsulation key and the ciphertext, instead of an error.

The reason is attacks that send many crafted ciphertexts and watch which ones the receiver
rejects. An explicit "invalid ciphertext" answer, or a faster code path for one, is an oracle
that leaks the private key a little at a time. Implicit rejection gives the attacker nothing to
watch: every ciphertext produces a secret, and only the honest one matches the sender's.

What it means for you: **a wrong key or a tampered ciphertext shows up later**, as the first
encrypted message failing to open, not as an error from `Decaps`. Design your error handling
and your logs for that.

> ⚠️ **"Invalid" in an API's docs usually means malformed, not tampered.** Go's `Decapsulate`
> returns an error "if the ciphertext is not valid", and it means the wrong length:
>
> ```
> ciphertext one byte short: mlkem: invalid ciphertext length
> ```
>
> A ciphertext of the right length that's been tampered with still returns a key. Don't read
> `err == nil` as "authenticated".

```mermaid
flowchart TD
    CT["a ciphertext arrives"] --> LEN{"right length?"}
    LEN -->|no| ERR["an error: malformed, not tampered<br/><i>Go: invalid ciphertext length</i>"]
    LEN -->|yes| DEC["<b>Decaps returns a secret, err == nil</b><br/>tampered or not"]
    DEC -->|"honest ciphertext"| SAME["the sender's secret<br/>messages open"]
    DEC -->|"tampered, or a wrong key"| DIFF["a pseudorandom, different secret<br/><i>implicit rejection</i>"]
    DIFF --> FAIL["<b>the first encrypted message<br/>fails to open</b><br/>report the error here"]
    DIFF -.-> WHY["why no error: an explicit 'invalid' answer,<br/>or a faster code path for one, is an oracle<br/>that leaks the private key a little at a time"]

    style DEC fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style FAIL fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 6.6 Checking an encapsulation key

The encapsulation key arrives from the other side, so it's attacker input, like an X25519 public
key in [file 03](03-key-exchange-and-key-derivation.md) §3.5. FIPS 203 §7.2 defines an
**encapsulation key check**: the right length, and every coefficient a valid number below the
modulus q = 3329. Hybrid TLS makes it mandatory: "the server MUST perform the encapsulation key
check described in Section 7.2 of [NIST-FIPS-203] on the client's encapsulation key"
([RFC 10024](https://www.rfc-editor.org/rfc/rfc10024) §4.2). The client in turn "MUST check if the
ciphertext length matches the selected group".

Go does the check when parsing:

```
coefficient >= q in the encapsulation key: mlkem: invalid polynomial encoding
short encapsulation key: mlkem: invalid encapsulation key length
```

If your library separates parsing from checking, do both, and turn a failure into a specific,
logged protocol error rather than a silent fallback.

## 6.7 Not the only one: HQC

NIST has also selected **HQC**, a KEM built on error-correcting codes rather than lattices, as
a second standard; once published "HQC will also be an approved post-quantum key-establishment
scheme" (IR 8547 §4.1.2). Different maths is the point. If a breakthrough hits lattices, a
code-based KEM is unaffected. For now ML-KEM is the one with a FIPS number, wide library
support and a TLS codepoint.

> **Teacher's aside.** The size table is the part to remember, because it explains almost
> every deployment decision in the next three chapters. Post-quantum key exchange doesn't
> cost much CPU. It costs bytes: a key share forty times bigger than X25519's. That's why
> hybrid TLS breaks badly written middleboxes ([file 08](08-hybrid-tls.md)), why a protocol
> refreshes its post-quantum keys less often than its classical ones (Apple's PQ3 does
> exactly that), and why nobody adds ML-KEM to every message. When you read a post-quantum
> design, look for where it spends its 2 KB.

---

## Check yourself

1. A colleague ports a DH-based protocol by replacing "both sides send a public key and
   combine" with "both sides send an ML-KEM encapsulation key". What's missing, and what does
   the corrected message flow look like?
2. A client wants to be sure it's talking to the real server and has the server's ML-KEM-768
   `ek` built in. Explain how encapsulating to it authenticates the server without any
   signature, and when the client actually finds out the server was genuine.
3. Your service logs "decapsulation failed" only when `Decaps` returns an error, and you see
   zero such lines in a week, yet some sessions fail on their first encrypted message. What's
   probably happening, and where should the error be reported instead?
4. Why would returning an explicit "bad ciphertext" error from `Decaps` be dangerous, given that
   the receiver will learn the secret's wrong a moment later anyway?
5. An implementation reuses one ML-KEM `ek` for an hour across thousands of sessions to save key
   generation time, but generates fresh encapsulation randomness each time. Is that allowed?
   What does it cost compared with a fresh key per session, and what would make it outright
   unsafe?

(Answers in [`12-exercises.md`](12-exercises.md).)
