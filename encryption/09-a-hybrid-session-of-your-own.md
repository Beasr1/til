# 9. A hybrid session of your own — when TLS isn't end to end

**Who can skip this:** if you can design an application-layer handshake that authenticates a
server with a pinned hybrid key, gives forward secrecy, binds its transcript, and says what each
of its five secrets is for, skip to [file 10](10-rolling-out-a-crypto-change.md). This chapter
assumes files 02, 03, 06 and 07.

## 9.1 The problem

Sometimes TLS doesn't reach the server you care about. An SDK embedded in a bank's app talks to
its vendor's backend, but the bank routes all traffic through its own proxy, which terminates
TLS, inspects it, and opens a new TLS connection onward, perhaps through a WAF on the way. The
app's TLS ends at the bank's proxy. Nobody on the SDK's side controls those TLS parameters, and
the proxy sees everything in plaintext.

```mermaid
flowchart LR
    SDK["SDK in<br/>the bank's app"] -->|TLS| PROXY["Bank's proxy<br/>(terminates TLS)"]
    PROXY -->|TLS| WAF["WAF"]
    WAF -->|TLS or private line| SRV["Vendor's<br/>backend"]
    SDK -. "envelope: the only end-to-end layer" .-> SRV
    style PROXY fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

The answer is an encrypted **envelope** inside the HTTP bodies, sealed by the SDK and opened only
by the backend. Many mobile SDKs already have one, built on X25519. This chapter rebuilds such an
envelope as a hybrid, using a real design as the worked example.

> ⚠️ **Prefer something standard first.** If you can get TLS end to end, use it. If you need
> public-key encryption to a known recipient, HPKE ([RFC 9180](https://www.rfc-editor.org/rfc/rfc9180))
> exists. If you need an interactive handshake, the [Noise framework](https://noiseprotocol.org/noise.html)
> has analysed patterns. A custom handshake is justified only when none fits, as here, where the
> envelope has to live inside an existing API that can't change shape. If you build one, copy
> a known pattern, publish test vectors, and get it reviewed by someone who didn't design it.

## 9.2 What the session must achieve

| Goal | Means |
|---|---|
| Only the real backend can read the session | Client mixes in secrets only the backend's static private key can compute |
| A future leak of that static key doesn't open recorded sessions | Client and backend also mix in secrets from fresh, per-session keys |
| Both of the above survive a quantum computer *or* a break of ML-KEM | Each is done twice: once with X25519, once with ML-KEM-768 |
| Nobody can alter what was said without both sides noticing | A transcript hash in the key derivation |
| No replay, no reordering | Counters in the nonces |

## 9.3 The server's identity: a pinned hybrid key

The backend has one long-term key pair per environment: an X25519 half and an ML-KEM-768 half,
generated together. Its public half is built into the client:

```
pinned key S = X25519 public (32 B) ‖ ML-KEM-768 encapsulation key (1,184 B) = 1,216 B
```

Pinning is how the client knows it's the right server, without certificates or signatures
([file 03](03-key-exchange-and-key-derivation.md) §3.3). It also means the pinned key is a
release artefact, managed like one ([file 10](10-rolling-out-a-crypto-change.md)).

## 9.4 The handshake

```mermaid
sequenceDiagram
    participant C as Client (pins S)
    participant B as Backend (holds S's private key)
    Note over C: fresh X25519 pair e<br/>fresh ML-KEM pair k<br/>(K1, c1) = Encaps(S.mlkem)
    C->>B: e.pub, k.pub, c1, mode, key generation, version
    Note over B: K1 = Decaps(S.mlkem, c1)<br/>D1 = X25519(S.x, e.pub)<br/>fresh X25519 pair f<br/>D2 = X25519(f, e.pub)<br/>(K2, c2) = Encaps(k.pub)
    B->>C: f.pub, c2, mode
    Note over C: D1 = X25519(e, S.x_pub)<br/>D2 = X25519(e, f.pub)<br/>K2 = Decaps(k, c2)
    rect rgba(149, 213, 178, 0.18)
        Note over C,B: key = HKDF(D1 ‖ K1 ‖ D2 ‖ K2 ‖ T, salt = H, info = label ‖ mode)
    end
```

One round trip. Four shared secrets, each with one job:

| Secret | Computed from | Classical / PQ | Job |
|---|---|---|---|
| **D1** | X25519(client ephemeral e, pinned static S) | Classical | Authenticates the backend |
| **K1** | ML-KEM encapsulation to the pinned static S | Post-quantum | Authenticates the backend |
| **D2** | X25519(e, backend's fresh f) | Classical | Forward secrecy |
| **K2** | ML-KEM encapsulation by the backend to the client's fresh k | Post-quantum | Forward secrecy |
| **T** | The session token the client was given | Neither: a bearer secret | Ties the key to this session; never the only secret |

In Noise terms ([file 03](03-key-exchange-and-key-derivation.md) §3.4), D1 is `es` and D2 is `ee`
of the NK pattern; K1 and K2 are their KEM equivalents, encapsulations to the static key and to
the fresh one. Each job is done twice, once per family, which is the hybrid property of
[file 07](07-hybrid-key-exchange.md) applied separately to authentication and to forward secrecy.

Note the KEM directions ([file 06](06-kems-and-ml-kem.md) §6.3). For authentication the client
encapsulates *to* the backend's static key. For forward secrecy the client sends a fresh
encapsulation key and the backend encapsulates *to* it. A KEM can't do both from one message,
so both happen.

**What the token is and isn't.** T is in the derivation so that a key is bound to one session,
and its hash stays the public session identifier the API already used. But all four D and K
values are secret from anyone without the backend's private key or the session's fresh keys, so
an attacker who knows T, even one who brute-forced a weak 62-bit token
([file 04](04-how-much-secret-is-in-a-secret.md)), still gets nothing.

**How the client knows it reached the real backend.** Nothing in the reply says "I'm genuine". The
proof is that the first encrypted reply opens. A server without S's private key can't compute D1
or K1, derives a different key, and its reply fails to decrypt. This is **implicit
authentication**, and it has a consequence for error handling: an impostor, a misconfigured
backend and a client pinning the wrong environment's key all look the same, a decryption failure
on the first message. Name that error clearly in logs ("reply did not open: wrong pinned key or
wrong server?").

```mermaid
flowchart LR
    I1["an impostor server"] --> NO
    I2["a misconfigured backend"] --> NO
    I3["a client pinning the wrong<br/>environment's key"] --> NO
    NO["no matching D1 and K1:<br/>the two sides derive<br/>different keys"] --> FAIL["<b>the first encrypted reply<br/>fails to open</b>"]
    FAIL -.-> LOG["one symptom for all three —<br/>name it in the logs:<br/><i>reply did not open: wrong pinned key or wrong server?</i>"]

    style FAIL fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style LOG fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

**Size.** The request grows by about 2.3 KB (`k.pub` 1,184 B, `c1` 1,088 B), the reply by about
1.1 KB (`c2` 1,088 B, `f.pub` 32 B). Later messages don't grow at all: the post-quantum cost is
paid once per session.

## 9.5 The derivation and the transcript hash

```
H           = SHA-256(fixed, ordered field list for this mode)
session key = HKDF-SHA256(ikm  = D1 ‖ K1 ‖ D2 ‖ K2 ‖ T,
                          salt = H,
                          info = "<protocol label>" ‖ mode byte)   -> 32 bytes
```

The concatenation of fixed-length secrets is the combiner from [file 07](07-hybrid-key-exchange.md)
§7.3. `info` carries a label and the mode number, so a future mode derives unrelated keys from the
same inputs ([file 03](03-key-exchange-and-key-derivation.md) §3.6).

H follows the three rules of file 03 §3.8. The worked design hashes values, not their msgpack
encoding, each at a fixed width or with a 2-byte length prefix, in this order:

| # | Field | Encoding |
|---|---|---|
| 1 | mode | 1 byte |
| 2 | pinned key generation | 4 bytes, big-endian |
| 3 | client version | length ‖ UTF-8 |
| 4–8 | e.pub, k.pub, c1, f.pub, c2 | raw bytes, fixed sizes |
| 9–10 | client and server timestamps | 8 bytes each |
| 11 | any server challenge in the reply | length ‖ bytes (empty if absent) |
| 12 | the public session identifier | length ‖ ASCII |
| 13–15 | every remaining reply field the client acts on | length ‖ value |

Rows 13 to 15 weren't in the first draft. A review asked "which reply fields does the client
read?", found three that weren't hashed (one told the client how to encode its payloads, one was
the server's classical public key that a device-attestation challenge was built from), and pointed
out that anyone holding the token could open the outer handshake sealing, change one of those
fields, re-seal it and still agree the key. Since nothing had shipped, they were added under the
same mode number. Once something ships, a change to the list is a new mode.

## 9.6 Messages after the handshake

One AES-256-GCM key for both directions, so the nonce carries the direction
([file 02](02-aead-and-nonces.md) §2.3):

```
byte 0       direction (0 client → backend, 1 backend → client)
bytes 1–2    counter, per direction, big-endian
bytes 3–11   random
```

| Rule | Why |
|---|---|
| The receiver refuses its own direction byte | A reflected message would otherwise open |
| The receiver accepts only counters strictly greater than the last it accepted | Stops replays and old messages; gaps are allowed so a lost best-effort message doesn't kill the session (file 02 §2.4) |
| A retry is the identical bytes, and the backend answers it again | No double execution; no new counter for the same request |
| A reply carries the counter of the request it answers | Pairs replies with requests |
| Counter 65535 is the last; sealing another is a hard failure | Never wrap ([file 02](02-aead-and-nonces.md) §2.3) |
| One handshake per session; an identical resend is answered only until the first encrypted message | A second handshake would let an attacker restart a session's keys mid-flight |

## 9.7 What this doesn't protect

Every design should say what it isn't for. This one doesn't protect:

- **Data at rest** on the backend. Once opened, the uploads are stored however the backend stores
  them.
- **A compromised device.** Session keys live in the SDK's memory for the session. Malware with
  access to the app's memory has them. (Phone keystores can't help much: few hold X25519 or
  ML-KEM keys today, and a key held for the host app would be usable by the host app, which the
  SDK may not want.)
- **A compromised backend.** Whoever holds S's private key can impersonate the backend.
- **The edges' view of metadata.** The proxy still sees sizes, timing and the session identifier.

> **Teacher's aside.** The pinned key is your certificate. Everything a CA and a certificate
> chain do for TLS (telling the client which public key belongs to the server, and letting that
> key change over time) is now your job: generating it, protecting the private half, pinning the
> right public half in the right build, rotating it, and making sure a test key never reaches a
> production build. The handshake maths takes an afternoon to get right. The key management is
> the part that goes wrong in production, which is why it gets the next chapter.

---

## Check yourself

1. Remove D2 and K2 from the derivation, leaving D1, K1 and T. Which goal of §9.2 is lost, and
   describe concretely who can read which recorded sessions after which event.
2. Remove D1 and K1 instead, leaving D2, K2 and T. Which goal is lost, and why does T not rescue
   it?
3. Why does the client generate a fresh ML-KEM key pair k at all, when it has already encapsulated
   to the backend's key? What would the backend encapsulate to without it?
4. A tester points a development build at a staging backend whose key isn't the one the build
   pins. What does each side see, and what should the client's error message say?
5. The design hashes rows 1–12 only and a token holder sits between client and backend. Pick one
   reply field the client acts on, say what the attacker changes it to, and explain why the
   handshake still "succeeds".
6. Someone proposes adding the request's URL path as AEAD associated data on every message "for
   extra binding". What would it protect against that the counter doesn't, and what would it cost
   when the API puts a proxy in front that rewrites paths?

(Answers in [`12-exercises.md`](12-exercises.md).)
