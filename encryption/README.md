# Encryption — Secure Channels, Up to Post-Quantum

A course on the question underneath every "encrypted" label: **who can read this, now and in
twenty years?** It starts from the five parts every secure channel is built from (symmetric
encryption, AEAD, key exchange, key derivation, authentication), takes apart the glue where real
systems fail (nonces, weak secrets, unauthenticated exchanges), then follows the post-quantum
transition: what a quantum computer breaks, ML-KEM, hybrid key exchange, hybrid TLS, designing a
hybrid session for when TLS isn't end to end, and rolling a crypto change out to clients you
don't control.

**This is reference learning material.** It's about the published standards and the behaviour of
real libraries, not about any particular system. Where a lesson came from a real design, the
design is described generically.

I wrote this as a teacher, not as a peer. That means:

- I explain things you might already know. Skim if so.
- Why before how: the problem first, then the mechanism that answers it.
- Every chapter ends with **Check yourself** questions. Answers are in [12-exercises.md](12-exercises.md).
- Outputs are real: Go 1.26.5 (`crypto/mlkem`, `crypto/ecdh`, `crypto/hkdf`, `crypto/cipher`),
  OpenSSL 3.6.4 and OpenSSH 10.2 on macOS arm64 (Apple M5), CPython 3.14.6's `uuid` module, and
  the source of rustls 0.23.43 and `github.com/google/uuid`. Timings are from one machine and show
  a shape, not a rate to quote. Where I couldn't verify something, the text says so.

It's the secrecy companion to the [signatures course](../signatures/README.md), which covers
integrity and authenticity for published data. Its HMAC (file 01 §1.5) and exact-bytes (file 06)
material is useful background, not a prerequisite.

## The primary sources

| Source | What it settles | Link |
|---|---|---|
| **NIST SP 800-38D** | GCM: the nonce uniqueness requirement (§8), the 2^32 limit for random nonces (§8.3), why reuse is fatal (App. A) | <https://csrc.nist.gov/pubs/sp/800/38/d/final> |
| **RFC 5116** | The AEAD interface | <https://www.rfc-editor.org/rfc/rfc5116> |
| **RFC 7748** | X25519; the all-zero check (§6.1) | <https://www.rfc-editor.org/rfc/rfc7748> |
| **RFC 5869** | HKDF: extract, expand, salt, info; "cannot amplify entropy" (§4) | <https://www.rfc-editor.org/rfc/rfc5869> |
| **Noise Protocol Framework** | Handshake patterns; NK, `es`, `ee` (§5.3, §7.1) | <https://noiseprotocol.org/noise.html> |
| **RFC 9562** | UUIDs: v4 (§5.4), v7 (§5.7), counters and clock precision (§6.2), "MUST NOT be used as security capabilities" (§8) | <https://www.rfc-editor.org/rfc/rfc9562> |
| **NIST IR 8547** (final, October 2026) | HNDL, Mosca, security categories, the 2030/2035 schedule, hybrid techniques, ML-KEM-768 as default | <https://csrc.nist.gov/pubs/ir/8547/final> |
| **FIPS 203** | ML-KEM: parameter sets, sizes, the encapsulation key check (§7.2), implicit rejection | <https://csrc.nist.gov/pubs/fips/203/final> |
| **RFC 9954** | Hybrid key exchange in TLS 1.3: the combiner (§3.3), key share reuse (§3.2), security considerations (§6) | <https://www.rfc-editor.org/rfc/rfc9954> |
| **RFC 10024** | X25519MLKEM768 and the other hybrid TLS groups: layouts, sizes, checks | <https://www.rfc-editor.org/rfc/rfc10024> |
| **RFC 9846** | TLS 1.3 (obsoletes RFC 8446): HelloRetryRequest, downgrade sentinel (§4.2.3), key_share (§4.3.8) | <https://www.rfc-editor.org/rfc/rfc9846> |
| **X-Wing draft** | A standalone hybrid KEM and what its combiner hashes | <https://datatracker.ietf.org/doc/draft-connolly-cfrg-xwing-kem/> |
| **KEM Combiners** (Giacon, Heuer, Poettering, PKC 2018) | Why XOR isn't a safe KEM combiner | <https://eprint.iacr.org/2018/024> |
| **KEMTLS** (Schwabe, Stebila, Wiggers, CCS 2020) | Authenticating a server with a KEM instead of a signature | <https://eprint.iacr.org/2020/534> |
| **STREAM** (Hoang, Reyhanitabar, Rogaway, Vizár, CRYPTO 2015) | Chunked AEAD without truncation or reordering | <https://eprint.iacr.org/2015/189> |
| **RFC 7696**, **RFC 8701** | Crypto agility guidelines; GREASE | <https://www.rfc-editor.org/rfc/rfc7696>, <https://www.rfc-editor.org/rfc/rfc8701> |
| **WireGuard paper** (Donenfeld, NDSS 2017) | The case against cipher agility | <https://www.wireguard.com/papers/wireguard.pdf> |
| **Google, Apple, tldr.fail** | What hybrid TLS broke in deployment | [Google](https://blog.google/chromium/advancing-our-amazing-bet-on-asymmetric/), [Apple](https://support.apple.com/en-us/122756), [tldr.fail](https://tldr.fail/) |
| **NCSC** | Why PQC rather than QKD | <https://www.ncsc.gov.uk/paper/quantum-networking-technologies> |

## Reading order

### Part 1 — Foundations (prerequisite for everything else)

| # | File | After this you can… |
|---|------|---------------------|
| 1 | [Foundations — the parts of every secure channel](01-foundations.md) | Name the five parts, say what each adds, and map any protocol onto them; say what "128-bit security" counts |

### Part 2 — The glue, where systems actually fail

| # | File | After this you can… |
|---|------|---------------------|
| 2 | [AEAD and nonces](02-aead-and-nonces.md) | Choose random or counter nonces and say what each costs, design a nonce for a shared key, stop replays without killing a session over a lost message, chunk a big file safely, and compress before encrypting |
| 3 | [Key exchange and key derivation](03-key-exchange-and-key-derivation.md) | Say what authentication and forward secrecy each need, check peer keys, use HKDF's salt and labels, and bind a handshake's transcript |
| 4 | [How much secret is in a secret](04-how-much-secret-is-in-a-secret.md) | ⭐ Measure a secret's real entropy, spot an offline oracle, and say how many random bits a UUIDv7 from Go or Python carries |

### Part 3 — Post-quantum

| # | File | After this you can… |
|---|------|---------------------|
| 5 | [What a quantum computer breaks](05-what-a-quantum-computer-breaks.md) | Tell PQC from QKD, say what Shor and Grover each break, explain HNDL and Mosca, quote NIST's dates, and walk an attack chain through a layered classical design |
| 6 | [KEMs and ML-KEM](06-kems-and-ml-kem.md) | Say why a KEM isn't a drop-in for DH, use ML-KEM's sizes, handle implicit rejection and key checks |
| 7 | [Hybrid key exchange](07-hybrid-key-exchange.md) | Combine two key exchanges correctly, say what to hash, and tell a hybrid from a negotiation |
| 8 | [Hybrid TLS](08-hybrid-tls.md) | ⭐ Read a hybrid handshake on the wire, avoid a HelloRetryRequest, predict middlebox failures, and prove what your connections actually negotiate |

### Part 4 — Designing and shipping

| # | File | After this you can… |
|---|------|---------------------|
| 9 | [A hybrid session of your own](09-a-hybrid-session-of-your-own.md) | Design an app-layer handshake with a pinned hybrid key, forward secrecy, a transcript hash and replay-safe counters, and say what it doesn't protect |
| 10 | [Rolling out a crypto change](10-rolling-out-a-crypto-change.md) | Choose between negotiation and numbered modes, run a downgrade-safe transition, rotate pinned keys, keep test keys out of releases, and use test vectors across languages |

### Reference

| # | File | |
|---|------|--|
| 11 | [Glossary](11-glossary.md) | Look things up |
| 12 | [Exercises & answers](12-exercises.md) | Worked answers to every Check yourself, plus things to try |

## If you're short on time

- **20 minutes before a meeting about "quantum":** [file 05](05-what-a-quantum-computer-breaks.md)
  §5.1, §5.2's table and §5.4, then [file 08](08-hybrid-tls.md) §8.7.
- **You're reviewing an encryption design:** 01 §1.6 → 02 §2.3–2.4 → 03 §3.8 → 04 §4.4.
- **You're adding post-quantum TLS to a client:** 06 §6.4 → 07 §7.3 → all of 08.
- **You're building an encrypted protocol inside an API:** 03 → 07 → 09 → 10.
- **Someone says a UUID is a secret:** [file 04](04-how-much-secret-is-in-a-secret.md) §4.5–4.6.

## The one-paragraph summary of everything

A secure channel is five parts: authenticate the other side, exchange a key, derive keys, and
protect each message with an AEAD, with "128-bit security" meaning 2^128 work against the weakest
of them. The ciphers rarely fail; the glue does. An AEAD needs a nonce unique per key: random
96-bit nonces cap a GCM key at 2^32 messages, counters need state that never rewinds, a key shared
by two senders needs a direction byte, receivers stop replays by refusing counters not above the
last accepted, retries resend identical bytes, big files use STREAM, and compression must come
before encryption because ciphertext doesn't compress. Diffie–Hellman gives a secret shared with
*someone*: authentication needs a key the client already trusts (static × ephemeral), forward
secrecy needs fresh keys on both sides (ephemeral × ephemeral), peer keys must be checked, HKDF
labels separate keys by purpose, and a transcript hash binds every field the receiver acts on. A
KDF can't add entropy, so a key derived from a 62-bit token is a 62-bit key, and a UUIDv7 can carry
as few as 62 random bits (Go) or 32 new ones (Python, within a millisecond): UUIDs "MUST NOT be used
as security capabilities". A quantum computer runs Shor, which breaks every deployed public-key
algorithm, and Grover, which leaves AES and SHA-2 fine; harvest-now-decrypt-later makes today's
key exchanges the urgent part, and NIST deprecates quantum-vulnerable public-key crypto after 2030
and disallows it after 2035. The replacement, ML-KEM (FIPS 203), is a KEM, not a DH: one-directional,
1,184-byte keys and 1,088-byte ciphertexts, and implicit rejection instead of errors. Hybrid key
exchange concatenates a classical and a post-quantum secret into the KDF so either can fail; offering
them as alternatives is negotiation, not hybrid. Hybrid TLS (X25519MLKEM768, RFC 10024) costs about
1.2 KB each way, breaks middleboxes that can't read a two-packet ClientHello, and protects a
connection only when the far end of each hop chooses it, so record the negotiated group. When TLS
isn't end to end, an app-layer envelope can do the same job: a pinned hybrid server key for
authentication, fresh keys for forward secrecy, both done twice, a transcript hash over a fixed
field list, and counters. Shipping it to installed clients needs numbered modes, an ignored-field
upgrade path, a downgrade ratchet keyed on a version read from inside the sealed message, key
generations, a test key that can never reach a release, and shared test vectors.

## How to use me

Ask anything, including:

- "Explain implicit rejection again, but with the padlock analogy pushed further"
- "Walk me through a TLS 1.3 handshake with X25519MLKEM768, message by message, with sizes"
- "Is this nonce layout safe for our protocol? Here it is: …"
- "Here's our token format. How many bits of it are actually secret?"
- "What would break if we removed the X25519 half of our hybrid?"
- "Draw the attack chain of file 05 §5.6 for our architecture: …"
- "Is my mental model right? Here's what I think forward secrecy means…"
- "Our TLS terminates at a customer's proxy. What can we promise them, and what can't we?"

I'll add files here as we go if a topic earns its own page.
