# 12. Exercises and answers

Try to answer before reading. Getting one wrong is data, not failure.

---

## [File 01](01-foundations.md) — Foundations

**1. "AES-256 in counter mode, so the requests can't be tampered with."**

Counter mode is malleable (SP 800-38D App. A). If the attacker knows the plaintext has `approve`
at byte 40, they XOR the ciphertext bytes 40–46 with `approve XOR reject ` (same length) and the
receiver decrypts `reject `. No key needed, and nothing fails, because plain counter mode has no
check. The single change is to use an AEAD, AES-GCM here: the tag covers the ciphertext, so a
flipped bit makes `open` fail. "Nobody can produce valid ciphertext" is true only once something
defines "valid", which is what the tag does.

**2. X25519 with no authentication.**

The attacker runs two key exchanges: one with the client, pretending to be the server, and one
with the server, pretending to be the client (§1.4's warning, drawn in file 03 §3.3). They know
both secrets because they made one key pair in each. They decrypt each message with one key and
re-encrypt it with the other. The maths is untouched; what's missing is anything tying the
server's public key to the server: a pinned key, a certificate chain, a signature.

**3. Why run the secret through a KDF.**

First, an X25519 output isn't 32 uniformly random bytes: it's a coordinate on a curve, and not
every bit pattern is equally likely. Extract turns it into a uniform key. Second, you need more
than one key (one per direction, one for confirmation), and each must be unrelated to the others:
Expand with different `info` labels gives that, which is domain separation. A third reason that
counts in real protocols: the KDF is where you bind the handshake transcript and the protocol
version into the key.

**4. AES-256-GCM and X25519, but server identity rests on a 62-bit token.**

About 62 bits. Security strength is the attacker's cheapest path (§1.7). If the server is
authenticated only by knowledge of the token, an attacker who recovers the token, by guessing it
offline in about 2^62 tries ([file 04](04-how-much-secret-is-in-a-secret.md)) or by reading it
from a log, can impersonate the server, and then the AES key length and the curve's strength are
irrelevant. Not 256 (AES-256's key space isn't what they search), not 128 (X25519's strength
isn't what they attack).

**5. SSH's boxes.**

Authenticate: the server's host key, checked against `~/.ssh/known_hosts`. Key exchange: an
algorithm such as `mlkem768x25519-sha256`, a hybrid of ML-KEM-768 and X25519, which OpenSSH 10.0
made the default ("is now used by default for key agreement",
[release notes](https://www.openssh.com/txt/release-10.0)). Derive keys: a hash-based KDF over
the exchange and the session identifier. Protect messages: an AEAD such as ChaCha20-Poly1305 or
AES-GCM. On first connection, the message means the "authenticate" box is empty: no stored key.
Typing "yes" fills it with whatever key this server presented, unverified. That's trust on first
use: it protects every later connection against a changed key, and protects the first one not at
all. Comparing the fingerprint against one obtained another way is what makes the "yes" mean
something.

---

## [File 02](02-aead-and-nonces.md) — AEAD and nonces

**1. 50 million responses a day, random nonces, one key.**

The limit is 2^32 ≈ 4.29 × 10^9 invocations per key. 4.29 × 10^9 ÷ 5 × 10^7 ≈ 86 days. Fixes:
rotate the key well before that, for example by deriving a daily or per-session key with HKDF from
a master key and a date or session ID; or use counter nonces, which is easy because one server
seals with this key; or switch to an AEAD with room for random nonces, such as XChaCha20-Poly1305's
192-bit nonce, or a nonce-misuse-resistant mode such as AES-GCM-SIV
([RFC 8452](https://www.rfc-editor.org/rfc/rfc8452)).

**2. One key, both directions, counters from 0, no direction byte.**

Client message 0 and server message 0 share key and nonce. A passive eavesdropper XORs the two
ciphertexts and gets `p_client XOR p_server`. Request and response formats are usually
predictable, so they recover both. An active attacker can also recover GCM's authentication
subkey from the repeat and forge messages in either direction. And without a direction byte,
they can reflect a client message back to the client as if the server sent it, since it opens
under the same key and nonce rules.

**3. "Exact next counter" and a lost best-effort message.**

The sender sealed message 6 (an analytics upload), it never arrived, and the sender moved on to
7. The receiver still expects 6, so it refuses 7, 8 and everything after: the session is dead
because of a message nobody needed. The fix is "strictly greater than the last accepted counter".
Replays (equal) and old messages (lower) are still refused, so there's no replay hole; only gaps
are tolerated.

**4. Re-sealing a retry as message 8.**

The server already executed message 7. Message 8 looks like a new, valid request, so it executes
the payment again. The retry rule: resend the identical bytes, counter 7. The server recognises
the last request it accepted and answers it again without executing it twice. This needs the
server to keep the last request and its reply per session, which it needs for idempotency anyway.

**5. Chunks with index nonces and no last-chunk flag.**

Truncation: the attacker drops chunks from the end. Every remaining chunk opens, and if the
loader doesn't know the expected length, it loads a cut-off model. Splicing: another file sealed
with the same key has its own chunk 0, 1, 2…; the attacker swaps chunk 5 of file B into file A at
position 5, and it opens, because the nonce is just the index. STREAM's rules stop both: a
last-chunk bit in the nonce means a truncated file has no validly sealed final chunk; a per-file
key or a random per-file nonce prefix means file B's chunks don't open in file A. Putting the
file header in every chunk's AD binds the chunks to that header too.

**6. Encrypted assets in a zip.**

The assets are ciphertext, and ciphertext doesn't compress (§2.7: gzip made 90 KB of ciphertext
53 bytes bigger). A higher zip level spends more time finding nothing. Compress each asset before
encrypting it, with zstd say, then seal the compressed bytes. For static assets with no attacker
input, that's safe: there's nothing for a CRIME-style attacker to inject. The one thing it reveals
is the compressed length, which says a little about how compressible each asset was. For a model
or an image, that's harmless.

---

## [File 03](03-key-exchange-and-key-derivation.md) — Key exchange and key derivation

**1. DH(e, S) only, then S leaks.**

Every recorded session. Each session's `e.pub` was on the wire, so with S's private key the
attacker computes DH(S, e.pub) = DH(e, S) for each one and derives its key. Adding DH(e, f), with
f the server's fresh per-session key deleted after use, stops it: the stolen static key isn't
enough without f. That's forward secrecy.

**2. DH(e, f) only, no pinned key.**

It protects against passive recording, including future theft of any long-term key: there is no
long-term key, and the ephemeral ones are gone. It leaves an active man in the middle completely
free (file 03 §3.3): nothing tells the client that `f.pub` came from the server.

**3. Small-order points, no check.**

The attacker sends a small-order point as their public key. Your X25519 output becomes one of a
few known values, all zeros for example, whatever your private key. The session key derived from
it is known to the attacker. They can read and forge that session's messages. Your private key is
safe, but your private key wasn't what protected the session; the shared secret was.

**4. HKDF(IKM = clear timestamp, salt = token, info = "handshake").**

All of its secrecy comes from the token. The IKM is public (it's on the wire), `info` is a
constant, and HKDF's salt is designed to be non-secret, so here it's being asked to do a job it
wasn't built for. The key is exactly as strong as the token's entropy, and anyone who knows the
token can compute it. To fix it, the secret input must come from a real key exchange with a server
key the client trusts, and the token becomes, at most, one more input.

**5. `payloadFormat` not in the transcript hash; handshake sealed under a token-derived key.**

The token holder in the middle opens the sealed reply, changes `payloadFormat` (say, from a
compressed format to raw, or to one the attacker's tools parse more easily), re-seals it under the
same token-derived key and forwards it. All the keys and ciphertexts are untouched, so both sides
derive the same session key and the handshake succeeds. The client now acts on a value the
attacker chose. One-line fix: add `payloadFormat` to the hashed field list. If the protocol has
already shipped, that's a new mode ([file 10](10-rolling-out-a-crypto-change.md) §10.2).

**6. Hashing msgpack bytes in two languages.**

msgpack allows several encodings of the same value: map keys in any order, integers in the
smallest width or a fixed one, strings as `str` or `bin`. The two libraries happened to agree for
the original fields, so the vectors passed. The new optional field was encoded differently (map
order, a width, nil versus absent) and the bytes diverged even though the values matched. Hash a
fixed, ordered list of values instead: raw bytes for keys and ciphertexts, fixed-width big-endian
integers, length-prefixed strings, with an explicit rule for an absent field (an empty value, for
example). Then the encoding on the wire can change freely.

---

## [File 04](04-how-much-secret-is-in-a-secret.md) — How much secret is in a secret

**1. A 40-bit secret through HKDF with a public salt.**

40 bits. HKDF "can concentrate existing entropy but cannot amplify entropy" (RFC 5869 §4). The
attacker runs HKDF over all 2^40 ≈ 1.1 × 10^12 candidates. Each derivation is several HMAC-SHA256
calls, so it's a few times slower than the 11 million plain hashes a second of §4.6; I haven't
measured it, but at a few million a second that's days on one core and hours on a few dozen. The salt stops precomputation: one table
can't serve every system or every user. Against a targeted attacker who knows the salt, it adds
nothing.

**2. The same 6-digit code, two uses.**

The difference is the oracle. Online with a three-try lockout, the attacker gets three guesses out
of a million. As the only input to a key for a downloadable file, each guess is checked offline by
trying to open the file (an AEAD tag is a perfect yes/no). A million guesses is about 20 bits,
gone in under a second. Same code, same entropy; one design lets the server count the guesses, the
other lets the attacker guess as fast as their hardware goes.

**3. Go `NewV7()` tokens, the hash in a header, time known to the second.**

Roughly 62 random bits, plus about 10 bits for which millisecond within the second, plus about 12
bits for the sub-millisecond `rand_a` (3,907 values): something like 2^84. The designer should
still call it a 62-bit secret, because only those bits come from randomness; the rest depends on
the attacker not knowing the time precisely. Ways the extra bits vanish: a millisecond timestamp
in the same request (common in handshakes); the server's own logs or trace exports, which record
times to the microsecond; the attacker creating a session themselves at a known moment to learn
the clock offset; response timing.

**4. A burst of Python 3.14 UUIDv7 tokens in one millisecond.**

They share the same 48-bit timestamp, and their 42-bit counters are consecutive: the attacker's
token has counter c, so the others are c−1, c+1, c+2… Only the 32-bit random tail is unknown. That's
2^32 ≈ 4.3 × 10^9 guesses per neighbouring token: about 6½ minutes on one core at the §4.6 rate,
if any offline check exists. RFC 9562 §6.2 says incrementing by one "SHOULD NOT be used by
implementations that favor unguessability". Nothing's wrong with CPython; the token was asked to be
a secret.

**5. Must stay `Uuid::parse`-able.**

Mint UUIDv4: 122 random bits, a valid UUID to every parser. That clears NIST's floor. It isn't
enough on its own because a token is a bearer secret: it travels through the integrator's backend,
logs and traces, under classical TLS on some hops. Anyone who ever sees it derives every key, and
a recording of the hop where it travels is open to a future quantum attacker. The protocol also
gets no forward secrecy and no real server authentication from it. The keys should come from a key
exchange with a pinned server key, with the token as one input among several
([file 09](09-a-hybrid-session-of-your-own.md)).

---

## [File 05](05-what-a-quantum-computer-breaks.md) — What a quantum computer breaks

**1. "Quantum-safe because AES-256-GCM."**

Ask how the AES key gets agreed, and how the other side is authenticated. AES-256 is fine against
Grover; the risk is the key exchange in front of it. The claim is true if key establishment is
post-quantum (ML-KEM, or a hybrid with it) on every hop that carries the data, and, for the future
active threat, if authentication will move to post-quantum signatures in time.

**2. Signatures first, or key exchange first?**

HNDL applies to recorded key exchanges: break one later, read the session. A signature forged
later doesn't decrypt anything already recorded; IR 8547 says "signatures are not vulnerable to
HNDL attacks". So every month the key exchange stays classical adds recordings that will open
later, while a classical signature today costs nothing until a CRQC exists. The colleague's order
does address real things: long-lived signatures (firmware roots, code signing, documents that must
verify for decades) and the slow, many-party migration of PKI, which IR 8547 calls urgent for that
reason. Those deserve to start early, just not ahead of key exchange.

**3. Mosca for two datasets.**

Food orders: X is small, a year or two of mild sensitivity, so X + Y may well be under Z and there's
time. Passport scans and faces: X is the person's lifetime. X + Y exceeds any plausible Z, so the
key exchange protecting them is already late: every session recorded before migration is exposed
whenever a CRQC arrives. The implication is "migrate key exchange now, and accept that past
recordings are lost".

**4. "AES-128 is now 64-bit."**

NIST says symmetric primitives with at least 128 bits of classical security "are believed to meet
the requirements of at least Category 1", and Category 1 is defined as AES-128 key search (IR 8547
§4.1.3, Table 1). The "64-bit" reading counts Grover steps and ignores their cost: they run one
after another, they're quantum operations on an error-corrected machine, and spreading the search
over k machines gives only √k (Zalka 1999). AES-256 is a reasonable margin, not a requirement.

**5. Fix only step 1 of the chain.**

With hybrid TLS between app and server, a quantum attacker can't break the recorded TLS: they never
see the header or the envelopes, so steps 2–5 never start. Security now rests on ML-KEM in TLS (or
X25519, against a classical attacker) and on that TLS really running from the app to the server.
If TLS terminates at a customer's proxy, the proxy sees the envelopes in the clear, and the
proxy's onward hop may be classical. A recording of that hop restarts the chain at step 1, and the
envelope is still classical X25519 underneath. That's why the envelope needs its own fix.

---

## [File 06](06-kems-and-ml-kem.md) — KEMs and ML-KEM

**1. "Both sides send an ML-KEM encapsulation key."**

Two encapsulation keys produce no shared secret: a KEM's secret is made by `Encaps`, and nobody
called it. Correct flow: one side sends `ek`; the other runs `Encaps(ek)` and sends back `ct`; both
now hold `ss` (the receiver via `Decaps`). If both sides should contribute, or both directions need
a job done (authentication and forward secrecy), do two encapsulations in opposite directions, as
file 09 does.

**2. Authenticating a server by encapsulating to its pinned `ek`.**

The client runs `Encaps(ek_server)`, keeps `ss`, sends `ct`, and derives the session key from
`ss`. Only the holder of the matching `dk` can recover `ss`, so only the real server can derive the
same key. The client finds out when the server's first encrypted reply opens. An impostor's
reply, sealed under a different key, fails. That's implicit authentication.

**3. No "decapsulation failed" logs, but first messages fail.**

Implicit rejection: a tampered ciphertext, or a client that encapsulated to the wrong key, makes
`Decaps` return a pseudorandom secret with no error. The keys disagree and the first AEAD `open`
fails. Report it there: "first message after the handshake did not open", with the key
generation, the environment and the mode, so a wrong pinned key is distinguishable from
tampering in the logs.

**4. Why not an explicit "bad ciphertext" error?**

Because attacks on KEMs work by sending many crafted ciphertexts and learning, for each one,
whether decapsulation's internal check passed. An explicit error, or a faster failure path, hands
the attacker that bit cheaply and repeatedly, before any session exists. ML-KEM's
Fujisaki–Okamoto-style check plus implicit rejection makes the reject path look exactly like the
accept path: a secret comes out either way. The later session failure tells the attacker only that
the session didn't work, which the construction is proven to make useless to them.

**5. Reusing one ML-KEM `ek` for an hour.**

In your own protocol, allowed with care: ML-KEM is designed to stay secure under key reuse
(IND-CCA2), and RFC 9954 §2 permits bounded reuse while recommending against it. In TLS, no: RFC
9846 §4.3.8 says "Clients and Servers MUST NOT reuse a key share for multiple connections". The
cost: forward secrecy now covers an hour, not a session. Whoever obtains that `dk` during the hour
opens every session that used it, and the shared `ek` links those sessions together. Outright
unsafe: reusing the encapsulation randomness (RFC 9954 §2: MUST NOT), or doing this with a KEM that
is only IND-CPA, some of which leak the private key "after just a few thousand samples" (RFC 9954
§6).

---

## [File 07](07-hybrid-key-exchange.md) — Hybrid key exchange

**1. Three attackers.**

(a) CRQC with a recording: X25519 falls; ML-KEM holds; protected, leaning on module-LWE. (b) A
break of module-LWE: ML-KEM falls; X25519 holds against a classical attacker; protected, leaning on
the elliptic-curve discrete log. (c) Both: not protected. Hybrid buys "either", never "neither".

**2. `HKDF(ss_x25519 XOR ss_mlkem)`.**

It looks safe because XOR with one uniform, independent value gives a uniform result. The flaw is
"independent": in a key exchange the attacker supplies ciphertexts and public keys, and XOR binds
neither. The combiner papers (Giacon, Heuer, Poettering 2018) show XOR doesn't preserve
chosen-ciphertext security for KEMs. Concatenate the fixed-length secrets and feed them to the
KDF, with the transcript in the salt, which is proven as a dual-PRF combiner.

**3. Why TLS can skip hashing the ciphertexts and X-Wing can't.**

TLS's key schedule already mixes in the transcript hash, which covers every key share and
ciphertext, so substituting one changes the keys. A standalone KEM has no surrounding transcript.
X25519 isn't a chosen-ciphertext-secure KEM on its own, so X-Wing binds its public key and
ciphertext into the combiner explicitly. It leaves ML-KEM-768's ciphertext out because ML-KEM
already binds it internally (the X-Wing draft's §6 argument).

**4. Classical-only or ML-KEM-only, server picks.**

An attacker in the middle edits or strips the offer so the server picks classical-only. That
session runs on X25519 alone and is open to HNDL. Each session uses one algorithm, so it's
negotiation, not hybrid (IR 8547 §3.2 draws exactly this line). To be hybrid, every session must
combine both, with no classical-only option on offer, as in X25519MLKEM768.

**5. Dropping the X25519 half.**

For keeping it: ML-KEM is young and its implementations younger; hybrid covers maths breaks and
implementation bugs alike; the X25519 half costs 32 bytes and a fast computation; NIST's own rules
let a hybrid be FIPS-validated indefinitely; Germany's BSI and France's ANSSI recommend hybrid for
the transition. Evidence that would justify removal: years more cryptanalysis without
meaningful progress against module-LWE, mature validated implementations, a regulatory requirement
for pure post-quantum (CNSA 2.0 in US national security systems), a measured cost from the
classical half, or X25519 itself reaching NIST's disallowance date.

---

## [File 08](08-hybrid-tls.md) — Hybrid TLS

**1. Hybrid share only, against an X25519-only server.**

ClientHello 1 carries only the 1,216-byte hybrid share. The server doesn't support that group, so
it sends a HelloRetryRequest naming X25519. The client sends ClientHello 2 with an X25519 share.
The server replies with its ServerHello and the handshake continues. The user waits one extra round
trip before any data. Fix: send an X25519 share alongside the hybrid one (OpenSSL
`-groups '*X25519MLKEM768:*X25519'`; rustls does it automatically).

**2. Is rustls in breach of RFC 9846 §4.3.8?**

No. RFC 9954 §3.2 explicitly relaxes that requirement to allow "the same key_exchange value for the
same algorithm to be reused in multiple KeyShareEntry records sent within the same ClientHello".
A breach would be reusing a value across *different* algorithms, or reusing any key share across
connections, which RFC 9846 §4.3.8 forbids outright.

**3. Resets at a few enterprise customers only.**

Leading hypothesis: something on their path (a proxy, firewall or TLS terminator) can't read a
ClientHello that spans two packets, the tldr.fail class of bug. Confirm it: a resets-during-handshake
pattern that appears only with hybrid builds; a diagnostic build or flag that offers classical
groups only; having the customer run `openssl s_client -groups X25519MLKEM768` and then `-groups
X25519` against your host from inside their network; checking their middlebox's make and version
against known-broken lists; a packet capture showing a reset right after the first ClientHello
segment.

**4. "All traffic is now post-quantum protected."**

Measure, per hop: does hop 1 (app to the first TLS terminator) negotiate X25519MLKEM768? Log the
negotiated group per connection. Who terminates hop 1: you, a CDN, or the customer's proxy? What
does each onward hop (proxy to WAF, CDN to origin) negotiate? Is any hop plain HTTP or a private
line with no TLS? Web clients and native clients separately. The sentence is true only for the hops
that measure X25519MLKEM768, and the terminators in between still see plaintext.

**5. ML-KEM first in X25519MLKEM768.**

The key share's order is ML-KEM first "due to historical reasons" (RFC 10024 §4.1); that's the
whole stated reason. The shared secret is ML-KEM first so that the FIPS-approved input leads under
NIST SP 800-56C (§5). Neither order affects security: both inputs are fixed-length and both go into
a dual-PRF key schedule, and NIST allows either order (IR 8547 §3.2.1).

**6. Skip TLS, rely on the envelope?**

Hybrid TLS still protects every hop where both ends support it: often the hop from the device to
the first terminator, and hops the team controls, such as edge to origin. It covers the headers and
metadata the envelope doesn't, including any hash of a session token, which is step 2 of file 05's
chain. And it needs no change to the API. It doesn't protect what a terminating proxy sees, hops
the team doesn't control, or the envelope's own classical key exchange. Do both: TLS for the hops,
the envelope for end to end.

---

## [File 09](09-a-hybrid-session-of-your-own.md) — A hybrid session of your own

**1. Without D2 and K2.**

Forward secrecy is gone. Anyone who records sessions now and later gets the backend's static
private key, both halves (from a breach, a leaked secrets store, an insider), computes D1 =
X25519(S, e.pub) and K1 = Decaps(S, c1) for every recorded session, since `e.pub` and `c1` were on
the wire. With T (often known or guessable) they derive every key under that key generation.

**2. Without D1 and K1.**

Server authentication is gone. A man in the middle answers the handshake with their own `f.pub`
and `c2`; the client computes D2 and K2 with the attacker. T doesn't rescue it, because T is a
bearer secret: it's held by the integrator's backend, it passes through logs, it may be guessable,
and anyone who has it can complete the handshake as the backend.

**3. Why the fresh client ML-KEM pair k?**

It's the post-quantum half of forward secrecy. The backend needs an ephemeral public key to
encapsulate to; the client has no other KEM key. Without k, the only post-quantum secret is K1, to
the static key. Then a CRQC owner breaks D2 (X25519) from the recording, and anyone who later
steals S's ML-KEM private key gets K1, and together they open the session.

**4. A dev build pointed at a staging backend with a different key.**

If the build offers a generation staging doesn't hold, staging answers in the old mode, and the
session runs as before. If the generation number collides with a real one, staging decapsulates
with the wrong key (implicit rejection gives a garbage K1), computes a different D1, and derives a
different session key. Staging can't open the client's first message, and the client can't open
staging's reply. The client should say "first reply did not open: pinned key (environment X,
generation g) probably doesn't match this server", not a generic decryption error. Avoiding
exactly this collision is why the test key has a reserved generation (file 10 §10.5).

**5. Rows 1–12 only, a token holder in the middle.**

Take the reply's server classical public key, from which a device-attestation challenge is built.
The attacker opens the reply (its sealing key comes from the token), replaces that key with their
own, re-seals it and forwards it. Rows 1–12 (keys, ciphertexts, timestamps, the identifier) are
unchanged, so H matches, both sides derive the same session key, and the handshake succeeds. The
client then builds its attestation challenge around the attacker's key. `payloadFormat` works the
same way: the attacker picks the client's encoding.

**6. URL path as associated data.**

It stops a message being moved to a different endpoint. The counter pins a message's order but not
its destination. An attacker who intercepts message n and sends it to `/confirm` instead of
`/upload` presents a fresh counter, which is accepted; path-in-AD makes it fail to open. The cost:
the server must reconstruct exactly the AD the client used. A proxy that rewrites paths (strips a
prefix, adds a version) breaks every message. Use a logical route identifier that both sides agree
on, not the raw path, or put the message type inside the plaintext instead.

---

## [File 10](10-rolling-out-a-crypto-change.md) — Rolling out a crypto change

**1. A negotiated list that still includes classical-only.**

The attacker in the middle removes the post-quantum options from the client's list, or the
server's choice, so both settle on classical-only, then records the session for later. TLS
authenticates the negotiation through its transcript, but only as strongly as the key exchange
that was negotiated, which here is the breakable one. With a single mode byte there's no list to
edit. Stripping the new block requires opening the sealed handshake, which needs a secret. Once the
server supports the new mode, the ratchet refuses the old mode from any client whose sealed version
says it could have spoken the new one.

**2. The old server answers 400 to the new block.**

The assumption that old servers ignore unknown fields failed: it validates strictly. Options:
change the old server to ignore unknown fields and deploy that first, then ship clients that send
the block; or have clients send the block only where they know the server supports it, for example
only for environments with a pinned key, and pin keys only once the server side is live; or, last
resort, try the new form and fall back on a 400, which costs a round trip and is itself a downgrade
path.

**3. Where the transition rule reads the version.**

A plain header is outside the sealing, so an attacker who strips the block can also edit the
header to claim an old version and slip past the rule. A version inside the new block disappears
when the block is stripped, so the rule never sees it. A field in the sealed part of every
handshake from new clients survives stripping, needs the secret to alter, and is hashed into the
transcript in the new mode.

**4. A dev build pointed at production.**

It offers the test key's reserved generation, 2^32 − 1. Production holds no such generation, so it
answers in the old mode, and the session works at today's security, with a log line saying so. Had
the test key used generation 1, production would decapsulate with its real generation-1 key, get
garbage, derive a different session key, and fail the session with a decryption error that points
nowhere useful.

**5. A beta pinning two keys, no environment set.**

As designed: the old mode, logged once at info. For failing instead: misconfiguration should be
loud; a tester may believe they're testing the post-quantum mode when they aren't; a silent
security downgrade is exactly what nobody notices. For falling back: only internal builds can get
here; the result is the status quo, not worse; testers who aren't testing cryptography keep
working; release builds can't reach it because the release guard checks they pin one key. A middle
course: fail in builds used for cryptography testing, fall back elsewhere, and show the mode in
the test app's UI.

**6. Generation 1's private key deleted on rotation day.**

Every installed client version that pins generation 1, which is all of them until users update,
now offers a generation the server doesn't hold. During the transition they fall back to the old
mode; once the server refuses the old mode from versions that can speak the new one, they fail
outright. The rule skipped: the server keeps every generation that any supported client version
pins, and retires a generation only when its last pinning version leaves support.

---

## Things to try

1. **ML-KEM by hand.** In Go 1.24+, generate an ML-KEM-768 key, encapsulate, decapsulate, then flip
   one ciphertext bit and decapsulate again. Confirm there's no error and the secret differs. Then
   truncate the ciphertext by one byte and see the error you get instead.
2. **Hybrid TLS locally.** With OpenSSL 3.5+, run `openssl s_server -tls1_3 -groups X25519` and
   connect with `openssl s_client -groups X25519MLKEM768:X25519 -msg`. Count the ClientHellos.
   Repeat with `-groups '*X25519MLKEM768:*X25519'`.
3. **Your browser.** Open a site served through a large CDN and find the negotiated key exchange in
   the browser's security or connection details. Then find out what your company's proxy
   negotiates with the same site.
4. **Your UUIDs.** Generate ten UUIDv7 values in a tight loop with your language's standard library
   or most popular package. Decode them and count how many bits change between neighbours.
5. **A transcript hash in two languages.** Write the field-list hash of file 09 §9.5 in two
   languages, generate test vectors from one, and make the other pass them. Then add an optional
   field and watch which design choices make it painless.

---

## Questions worth asking me

- "Walk me through how ML-KEM's Fujisaki–Okamoto transform turns an IND-CPA scheme into an
  IND-CCA one, without the lattice maths."
- "What does TLS 1.3's key schedule look like end to end, and where exactly does the hybrid secret
  enter it?"
- "Compare Noise NK, KEMTLS and this chapter's hybrid session. What does each authenticate, and
  when?"
- "How would I add post-quantum signatures (ML-DSA) to a certificate chain, and why is that harder
  than key exchange?"
- "What's HPKE, and when would it have been the right tool instead of a custom envelope?"
- "Our TLS terminates at a CDN. What can we actually guarantee about the CDN-to-origin hop?"
- "How does Apple's PQ3 decide when to rekey with ML-KEM, and what does that buy over Signal's
  PQXDH?"
- "Is my design hybrid, or is it negotiation? Here's the message flow: …"
- "Here's my handshake's field list. Is anything the receiver acts on missing from the hash?"
