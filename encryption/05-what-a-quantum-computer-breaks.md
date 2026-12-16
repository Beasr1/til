# 5. What a quantum computer breaks, and why it matters today

**Who can skip this:** if you can say which of X25519, AES-256, SHA-256 and ECDSA a large
quantum computer breaks and why, what "harvest now, decrypt later" means for a system built
this year, and what NIST's 2030 and 2035 dates are, skip to [file 06](06-kems-and-ml-kem.md).

## 5.1 First, the name

You'll hear "quantum encryption" used for two unrelated things. Keep them apart, because they
have nothing in common but the word.

| Term | What it is | Runs on |
|---|---|---|
| **Quantum cryptography**, usually **QKD** (quantum key distribution) | Using quantum physics itself to distribute keys: photons over fibre or free space, where measuring disturbs the state | Special hardware at both ends, dedicated links |
| **Post-quantum cryptography** (PQC) | Ordinary mathematical algorithms, run on ordinary computers, chosen because no known quantum algorithm breaks them | The phone and the server you already have |

This course is about PQC. The security agencies that have commented on the choice prefer it.
The UK's NCSC, in its August 2025 paper: "PQC is the best mitigation to the threat to
cryptography from quantum computers", and "The NCSC will not support the use of QKD for
government or military applications" ([NCSC, Quantum networking technologies](https://www.ncsc.gov.uk/paper/quantum-networking-technologies)).
The NSA's post-quantum page takes the same line, recommending against QKD for national security
systems and calling PQC the more cost-effective and maintainable option
([NSA, Post-Quantum Cybersecurity Resources](https://www.nsa.gov/Cybersecurity/Post-Quantum-Cybersecurity-Resources/);
that page refuses automated fetches, so I've paraphrased it from a search index rather than
quoting it). Not everyone agrees: there are published arguments that the agencies are too
dismissive of QKD.
For an app on a phone the question doesn't arise, because QKD needs hardware the phone doesn't
have.

So when someone says a system "uses quantum encryption", the accurate version is almost always
"uses post-quantum key exchange".

## 5.2 Two algorithms, two very different effects

A quantum computer isn't a faster classical computer. For most problems it's no help at all.
For a few, specific algorithms give it a huge advantage, and two of those algorithms are why
this course exists.

**Shor's algorithm** (Peter Shor, ["Algorithms for quantum computation: discrete logarithms and
factoring"](https://doi.org/10.1109/SFCS.1994.365700), FOCS 1994) factors integers and computes
discrete logarithms in polynomial time. Every public-key system in wide use rests on one of
those two problems being hard:

- RSA: factoring.
- Diffie–Hellman, X25519, ECDH: discrete logarithms, in a group or on a curve.
- ECDSA, Ed25519: discrete logarithms on a curve.
- DSA: discrete logarithms.

Against a big enough quantum computer these aren't weakened, they're broken: the private key
falls out of the public key. Bigger keys don't help in any useful way.

**Grover's algorithm** (Lov Grover, ["A fast quantum mechanical algorithm for database
search"](https://doi.org/10.1145/237814.237866), STOC 1996) speeds up brute-force search
quadratically: a search over 2^n keys takes about 2^(n/2) quantum steps instead of 2^n
classical ones. That sounds like "AES-128 becomes 64-bit", and on paper it does. In practice
the steps must run one after another, and splitting the search over k machines speeds it up
only by √k (Zalka, ["Grover's quantum searching algorithm is optimal"](https://doi.org/10.1103/PhysRevA.60.2746),
1999), so the real cost stays enormous. NIST's position, in its October 2026 transition report:

> "all NIST-approved symmetric primitives that provide at least 128 bits of classical security
> are believed to meet the requirements of at least Category 1 security"
> — [NIST IR 8547](https://csrc.nist.gov/pubs/ir/8547/final) §4.1.3

where Category 1 is defined as "key search on a block cipher with a 128-bit key", AES-128
itself (Table 1). AES-256 is Category 5.

```mermaid
flowchart TD
    QC["a large quantum computer"]
    QC --> SH["<b>Shor</b><br/>factoring and discrete logarithms<br/>in polynomial time"]
    QC --> GR["<b>Grover</b><br/>brute-force search, quadratically faster<br/><i>steps run one after another,<br/>k machines speed it up only by √k</i>"]
    SH --> PK["<b>public key</b><br/>RSA · DH, X25519, ECDH<br/>ECDSA, Ed25519 · DSA"]
    PK --> BR["<b>broken</b><br/>the private key falls out of the public key<br/><i>bigger keys don't help</i>"]
    GR --> SYM["<b>symmetric and hash-based</b><br/>AES, ChaCha20<br/>SHA-256, HMAC, HKDF"]
    SYM --> OK["<b>still fine</b><br/>AES-128: weakened on paper, still Category 1<br/>AES-256, ChaCha20: Category 5<br/>SHA-256, HMAC, HKDF: ample margin"]

    style BR fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style OK fill:#1b4332,stroke:#95d5b2,color:#fff
```

| Primitive | Broken by | Effect of a large quantum computer | What to do |
|---|---|---|---|
| X25519, ECDH, finite-field DH | Shor | **Broken** | Replace or combine with ML-KEM ([file 06](06-kems-and-ml-kem.md), [07](07-hybrid-key-exchange.md)) |
| RSA (encryption, key transport, signatures) | Shor | **Broken** | ML-KEM for keys, ML-DSA or SLH-DSA for signatures |
| ECDSA, Ed25519 | Shor | **Broken** | ML-DSA, SLH-DSA |
| AES-128 | Grover | Weakened on paper; still Category 1 | Fine; AES-256 if you want margin |
| AES-256, ChaCha20 | Grover | Category 5 | Nothing |
| SHA-256, HMAC-SHA256, HKDF-SHA256 | Grover (and collision variants) | Ample margin | Nothing |

> **Teacher's aside.** "Quantum computers break encryption" is the headline, and it's wrong
> in a way that sends people to fix the wrong thing. They break the *public-key* parts: the
> key exchange that sets up a session and the signatures that say who you're talking to.
> The symmetric cipher that protects the actual bytes is fine. So a post-quantum migration
> leaves AES-GCM alone and replaces the step that agreed the AES key. If someone proposes
> moving from AES-128 to AES-256 "for quantum" and leaves X25519 in place, they've hardened
> the door and left the key under the mat.

## 5.3 When? Nobody knows, and that's the material

A **cryptographically relevant quantum computer** (CRQC) is one big and reliable enough to run
Shor against real key sizes. NIST IR 8547 states the position plainly: "there are no existing
cryptanalytically relevant quantum computers that currently threaten levels of security"
(§3). Published estimates of when one might exist vary widely, and they move with
each hardware result. This course doesn't give a date, because nobody can give one honestly.

What the standards bodies do instead is plan on the assumption that one will arrive, and on
the observation that migrations are slow. IR 8547: "the journey from algorithm standardization
to full integration into information systems can take 10 to 20 years" (§1).

## 5.4 Harvest now, decrypt later

The uncertainty would justify waiting, except for one thing. An attacker doesn't need the
quantum computer when they collect the traffic. They need it when they decrypt it.

> "Encrypted data remains at risk because of the "harvest now, decrypt later" threat in which
> adversaries collect encrypted data now with the goal of decrypting it once quantum
> technology matures."
> — NIST IR 8547 §1

IR 8547 frames the timing as **Mosca's theorem**: if X is the number of years the data must
stay secret, Y the years your migration takes, and Z the years until a CRQC, then you must start
before X + Y exceeds Z (§3). Mosca's own version ([ePrint 2015/1075](https://eprint.iacr.org/2015/1075))
is a test rather than a deadline, and he doesn't call it a theorem: if X + Y > Z, "we have a
serious problem today", where his Z counts "a quantum computer, or some other method". Plug in
identity data: a face image, a passport scan, a national ID
number, a date of birth. None of it expires. A biometric can't be rotated. X is the rest of the
person's life. Whatever Z is, X + Y is bigger.

Note what HNDL applies to. Recorded **key exchanges** can be broken later, so the sessions they
protected can be read later. **Signatures** are different: forging one later doesn't help with
a conversation that's already over. IR 8547 is explicit: "signatures are not vulnerable to HNDL
attacks" (§3). That's why key exchange moves first and signatures second, everywhere.

```mermaid
flowchart LR
    T0["<b>Today</b><br/>attacker records<br/>the TLS session"] --> T1["Years pass;<br/>a CRQC exists"]
    T1 --> T2["Shor on the recorded<br/>key exchange<br/>→ session keys"]
    T2 --> T3["Decrypt the<br/>recorded traffic"]
    style T0 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

The red box is the point: the attack's first step happens now, against today's key exchange.

## 5.5 The dates

NIST IR 8547 (final, October 2026) sets one schedule for every quantum-vulnerable public-key
algorithm, whatever its key size:

| Algorithm family | Deprecated | Disallowed |
|---|---|---|
| Finite-field DH and MQV, elliptic-curve DH and MQV (SP 800-56A) | after 2030 | after 2035 |
| RSA key establishment (SP 800-56B) | after 2030 | after 2035 |
| ECDSA, EdDSA, RSA signatures (FIPS 186) | after 2030 | after 2035 |

From IR 8547's Tables 2 and 4. "Deprecated" means it "may be used, but there is some security
risk. The data owner must examine this risk potential and decide whether to continue";
"disallowed" means "no longer allowed for the stated purpose" (§4.1). IR 8547 adds that for key
establishment, application-specific guidance "may require or recommend migration … before the
classical schemes are generally disallowed", because of HNDL, and names TLS "an early priority".

The replacement for key establishment is ML-KEM, and NIST "recommends using ML-KEM-768 as the
default parameter set" (§4.1.2). That's [file 06](06-kems-and-ml-kem.md).

## 5.6 What a recording is worth: a worked chain

To see why "nothing is post-quantum at any layer" is a real finding and not a box to tick, walk
through what a recording of a typical mobile app's traffic is worth to an attacker who gets a
CRQC later. The app sends identity documents over HTTPS, and inside HTTPS it seals each request
in its own envelope: X25519 with a static server key, HKDF, AES-256-GCM, with the handshake
sealed under a key derived from a session token.

1. **Break the TLS key exchange** (X25519 or P-256) with Shor. The HTTP layer is now readable:
   headers, including a hash of the session token, and the sealed envelopes.
2. **Recover the token.** No quantum computer needed: guess it against the hash, offline. With
   62 random bits that's the budget of [file 04](04-how-much-secret-is-in-a-secret.md) §4.6.
3. **Open the envelope's handshake** with the token-derived key. Now the X25519 public keys of
   both sides are visible.
4. **Break the envelope's X25519** with Shor. The server key is static, so one break serves
   every session ever recorded.
5. **Decrypt every upload.**

```mermaid
flowchart TD
    REC["a recording of the app's traffic"]
    REC --> S1["<b>1 · break the TLS key exchange</b><br/><i>Shor</i>"]
    S1 --> S2["<b>2 · recover the token from its hash</b><br/><i>offline guessing, no quantum computer</i>"]
    S2 --> S3["<b>3 · open the envelope's handshake</b><br/><i>with the token-derived key</i>"]
    S3 --> S4["<b>4 · break the envelope's X25519</b><br/><i>Shor — the server key is static,<br/>so one break serves every recorded session</i>"]
    S4 --> S5["<b>5 · decrypt every upload</b>"]
    S1 -.-> FIX["cheapest single fix:<br/>make this key exchange hybrid"]

    style S5 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style FIX fill:#1b4332,stroke:#95d5b2,color:#fff
```

Two lessons. First, the inner envelope added a classical work factor of about 2^62, and no
quantum resistance: every public-key step in the chain falls to Shor. Layers of classical
public-key crypto don't add up to post-quantum security. Second, the cheapest single fix is at
step 1: make the TLS key exchange hybrid ([file 08](08-hybrid-tls.md)). The best fix also
rebuilds the envelope so it holds even when the TLS around it doesn't
([file 09](09-a-hybrid-session-of-your-own.md)).

---

## Check yourself

1. A vendor says their product is "quantum-safe" because it uses AES-256-GCM. What question
   do you ask next, and what answer would make the claim true?
2. A colleague proposes switching every certificate's signature algorithm to ML-DSA this
   quarter and leaving TLS key exchange for next year, "because signatures are what prove
   identity". Using HNDL, argue the order should be the other way round. Is there any risk the
   colleague's order does address?
3. Apply Mosca's inequality to two datasets: a food-delivery app's order history, and the
   passport scans and face images held by an identity-verification service. Which one's X is
   large, and what does that imply about when the second must have migrated?
4. Someone reads Grover as "AES-128 is now 64-bit" and insists on AES-256 everywhere. What does
   NIST say about AES-128, and what part of Grover's cost does the "64-bit" reading leave out?
5. In the chain of §5.6, suppose only step 1 is fixed (hybrid TLS between the app and the
   server). Which steps stop working, and what new assumption has the app's security come to
   rest on? Now suppose the TLS terminates at a proxy the app's owner doesn't control. What
   changes?

(Answers in [`12-exercises.md`](12-exercises.md).)
