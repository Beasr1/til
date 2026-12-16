# 11. Glossary

Reference, not reading. Skim once, then come back when a term turns up.

## Building blocks

| Term | Meaning |
|---|---|
| **Confidentiality** | Nobody but the intended parties can read the data ([file 01 §1.1](01-foundations.md)) |
| **Integrity** | The data arrives exactly as sent |
| **Authenticity** | The data comes from who you think |
| **Symmetric encryption** | One key, held by both ends, encrypts and decrypts. AES (FIPS 197), ChaCha20 (RFC 8439) |
| **Malleable** | A ciphertext whose bits can be flipped to flip the plaintext's, without the key. Counter mode is (SP 800-38D App. A) |
| **AEAD** | Authenticated encryption with associated data: encryption plus a tag, one operation. AES-GCM, ChaCha20-Poly1305 (RFC 5116) ([file 01 §1.3](01-foundations.md)) |
| **Associated data (AD)** | Bytes the AEAD tag covers but the cipher doesn't hide: a header, a version, a route ([file 02 §2.5](02-aead-and-nonces.md)) |
| **Tag** | The AEAD's authentication value; 16 bytes for AES-GCM |
| **Nonce / IV** | A per-message value that must be unique per key. Not secret. GCM calls it the IV ([file 02 §2.1](02-aead-and-nonces.md)) |
| **Nonce reuse** | Sealing two messages with one key and one nonce. In GCM it leaks the XOR of the plaintexts and lets an attacker forge tags ([file 02 §2.2](02-aead-and-nonces.md)) |
| **Counter nonce** | A nonce from a counter: never collides, but needs state that must never rewind |
| **Direction byte** | A nonce byte saying who sent the message, so two senders sharing a key never collide ([file 02 §2.3](02-aead-and-nonces.md)) |
| **Replay** | Re-sending a captured, valid message. An AEAD doesn't stop it; counters and receiver state do ([file 02 §2.4](02-aead-and-nonces.md)) |
| **STREAM** | Chunked AEAD with counter nonces and a last-chunk flag, so chunks can't be reordered, dropped or spliced (Hoang et al., CRYPTO 2015) ([file 02 §2.6](02-aead-and-nonces.md)) |
| **CRIME / BREACH** | Attacks that read a secret from compressed-then-encrypted data's length when attacker input shares the compression stream ([file 02 §2.7](02-aead-and-nonces.md)) |
| **CSPRNG** | Cryptographically secure pseudorandom number generator; the OS's random source |

## Key exchange and derivation

| Term | Meaning |
|---|---|
| **Key exchange** | Two parties agreeing a shared secret over a public channel ([file 01 §1.4](01-foundations.md)) |
| **Diffie–Hellman (DH)** | Key exchange where each side combines its private key with the other's public key. Symmetric: both send a public key |
| **X25519** | DH on Curve25519; 32-byte keys (RFC 7748) |
| **Small-order point** | A public key value that forces the DH result to a known value; checked by testing for an all-zero secret (RFC 7748 §6.1) ([file 03 §3.5](03-key-exchange-and-key-derivation.md)) |
| **Man in the middle** | An attacker who runs a separate key exchange with each side and relays ([file 03 §3.3](03-key-exchange-and-key-derivation.md)) |
| **Static key** | A long-lived key, such as a server's identity |
| **Ephemeral key** | A key made for one session and deleted after |
| **Forward secrecy** | Past sessions stay secret if a long-term key leaks later; needs an ephemeral × ephemeral component ([file 03 §3.4](03-key-exchange-and-key-derivation.md)) |
| **Pinned key** | A server public key built into the client, used instead of certificates ([file 09 §9.3](09-a-hybrid-session-of-your-own.md)) |
| **Noise / NK pattern** | A framework of analysed handshake patterns. NK: the responder's static key is known in advance; `es` authenticates, `ee` gives forward secrecy |
| **KDF** | Key derivation function: turns a shared secret into keys |
| **HKDF** | The HMAC-based KDF: Extract then Expand (RFC 5869) ([file 03 §3.6](03-key-exchange-and-key-derivation.md)) |
| **Salt (HKDF)** | Non-secret, reusable input to Extract; often a transcript hash |
| **Info (HKDF)** | The label input to Expand that binds a key to its purpose. A protocol constant |
| **Domain separation** | Labelling derived keys by purpose and version so one can't stand in for another |
| **Transcript hash** | A hash of everything both sides said in the handshake, mixed into the key so any change makes the keys disagree ([file 03 §3.8](03-key-exchange-and-key-derivation.md)) |
| **Implicit authentication** | Learning the peer was genuine only because the first encrypted message opens ([file 09 §9.4](09-a-hybrid-session-of-your-own.md)) |

## Strength and entropy

| Term | Meaning |
|---|---|
| **Security strength** | s bits if breaking takes about 2^s operations (NIST IR 8547 §4.1) ([file 01 §1.7](01-foundations.md)) |
| **Entropy** | How many guesses, in bits, an attacker who knows everything else needs ([file 04 §4.2](04-how-much-secret-is-in-a-secret.md)) |
| **Online / offline guessing** | Checked against the server (rate-limited) or against captured data (limited only by hardware) ([file 04 §4.4](04-how-much-secret-is-in-a-secret.md)) |
| **UUIDv4** | Random UUID: 122 random bits (RFC 9562 §5.4) |
| **UUIDv7** | Time-ordered UUID: 48-bit millisecond timestamp, then 74 bits that implementations may split between randomness, sub-millisecond time and a counter (RFC 9562 §5.7, §6.2) |
| **Security capability** | "an identifier whose mere possession grants access"; RFC 9562 §8 says UUIDs MUST NOT be used as one |

## Quantum and post-quantum

| Term | Meaning |
|---|---|
| **QKD** | Quantum key distribution: key exchange using quantum physics on special hardware. Not this course ([file 05 §5.1](05-what-a-quantum-computer-breaks.md)) |
| **PQC** | Post-quantum cryptography: classical algorithms believed to resist quantum attack |
| **CRQC** | Cryptographically relevant quantum computer: one able to run Shor against real key sizes |
| **Shor's algorithm** | Factors and computes discrete logs in polynomial time; breaks RSA, DH, ECDH, ECDSA, EdDSA (1994) |
| **Grover's algorithm** | Quadratic speed-up for brute-force search; AES-128 remains Category 1 (1996) |
| **HNDL** | Harvest now, decrypt later: record traffic today, break its key exchange when a CRQC exists ([file 05 §5.4](05-what-a-quantum-computer-breaks.md)) |
| **Mosca's theorem** | Start migrating before (years data must stay secret) + (years migration takes) exceeds (years until a CRQC) |
| **Security category** | NIST's PQ strength levels 1–5, defined by AES-128/192/256 key search and SHA collision search (IR 8547 Table 1) |
| **Deprecated / disallowed** | NIST: usable with accepted risk / no longer allowed. Quantum-vulnerable public-key crypto: deprecated after 2030, disallowed after 2035 (IR 8547) |
| **KEM** | Key-encapsulation mechanism: KeyGen, Encaps(ek) → (secret, ciphertext), Decaps(dk, ciphertext) → secret ([file 06 §6.2](06-kems-and-ml-kem.md)) |
| **Encapsulation key (ek)** | A KEM's public key |
| **Decapsulation key (dk)** | A KEM's private key |
| **ML-KEM** | The NIST-standard lattice KEM (FIPS 203, 2024), formerly Kyber. Parameter sets 512/768/1024 |
| **Module-LWE** | The "learning with errors" problem over polynomial modules that ML-KEM's security rests on |
| **Implicit rejection** | ML-KEM returns a pseudorandom secret, not an error, for a tampered ciphertext ([file 06 §6.5](06-kems-and-ml-kem.md)) |
| **Encapsulation key check** | FIPS 203 §7.2: length and every coefficient below q = 3329. Mandatory in hybrid TLS |
| **HQC** | A code-based KEM NIST selected as a second standard |
| **KEMTLS** | TLS with server authentication by KEM instead of signatures (Schwabe, Stebila, Wiggers 2020) |
| **ML-DSA / SLH-DSA** | NIST's post-quantum signature standards (FIPS 204, FIPS 205) |

## Hybrids and TLS

| Term | Meaning |
|---|---|
| **Hybrid key exchange** | Classical and post-quantum key exchange combined so the key is secure if either is ([file 07 §7.2](07-hybrid-key-exchange.md)) |
| **Combiner** | How the two secrets become one key. Standard: concatenate, then KDF (RFC 9954 §3.3) |
| **Dual-PRF** | A function that's pseudorandom when keyed by either input; why concatenate-then-HMAC works |
| **X-Wing** | A packaged X25519 + ML-KEM-768 hybrid KEM (IRTF CFRG draft) |
| **TLS 1.3** | RFC 9846 (July 2026), which obsoletes RFC 8446 with the same version number |
| **supported_groups / key_share** | ClientHello lists of acceptable key exchanges, and actual public keys for some of them ([file 08 §8.2](08-hybrid-tls.md)) |
| **HelloRetryRequest (HRR)** | The server asking for a different key share; costs a round trip. Its random is SHA-256("HelloRetryRequest") |
| **X25519MLKEM768** | The hybrid TLS group, codepoint 0x11EC: client share 1,216 B, server share 1,120 B, ML-KEM first (RFC 10024) ([file 08 §8.3](08-hybrid-tls.md)) |
| **Crypto provider** | The backend that supplies a TLS library's algorithms; decides which groups are offered ([file 08 §8.8](08-hybrid-tls.md)) |
| **Middlebox ossification** | Boxes on the path that break on anything unusual, such as a two-packet ClientHello |
| **Downgrade sentinel** | TLS 1.3's `DOWNGRD` marker in the server random (RFC 9846 §4.2.3) |

## Rolling out

| Term | Meaning |
|---|---|
| **Envelope** | Application-layer encryption inside HTTP bodies, for when TLS isn't end to end ([file 09 §9.1](09-a-hybrid-session-of-your-own.md)) |
| **Crypto agility** | Changing algorithms without redesigning the protocol (RFC 7696) ([file 10 §10.2](10-rolling-out-a-crypto-change.md)) |
| **Mode ID** | One number naming one complete set of algorithms, derivation and hashed fields; no negotiation |
| **GREASE** | Sending random reserved values so servers' "ignore unknown" code keeps working (RFC 8701) |
| **Downgrade path** | A way for an attacker to make two new endpoints use an old mode ([file 10 §10.4](10-rolling-out-a-crypto-change.md)) |
| **Transition rule / ratchet** | The server refusing the old mode from client versions that can speak the new one |
| **Hard cut** | Removing the old mode on both sides once every client has moved |
| **Key generation** | A numbered version of a pinned key; the client sends it, the server keeps every supported one ([file 10 §10.5](10-rolling-out-a-crypto-change.md)) |
| **Release guard** | A check in the release build that no test key or test feature is present |
| **Test vectors** | Fixed inputs and exact outputs from a reference implementation that every implementation must reproduce ([file 10 §10.7](10-rolling-out-a-crypto-change.md)) |
