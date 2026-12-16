# 8. Hybrid TLS — what X25519MLKEM768 does on the wire

**Who can skip this:** if you can say how big a hybrid ClientHello is, what a HelloRetryRequest
costs and how clients avoid one, why a client offering X25519MLKEM768 doesn't mean your traffic is
post-quantum, and what switching a TLS library's crypto provider costs, skip to
[file 09](09-a-hybrid-session-of-your-own.md).

## 8.1 The problem

TLS carries most of the traffic an attacker can record, so it's where harvest-now-decrypt-later
bites hardest. NIST calls it "an early priority for the migration as it protects data in transit
for nearly every federal system and service, making it a primary target for "harvest now, decrypt
later" collection" ([NIST IR 8547](https://csrc.nist.gov/pubs/ir/8547/final) §4.2). The good news
is that TLS 1.3 already has the machinery to add a hybrid key exchange without a new protocol
version. The bad news is the size of the thing it now has to carry.

A note on numbers: TLS 1.3 was respecified in July 2026 as
[RFC 9846](https://www.rfc-editor.org/rfc/rfc9846), which "obsoletes RFC 8446" and is "a minor
update to TLS 1.3 that retains the same version number and is backward compatible" (§1.2). Section
numbers below are RFC 9846's; older material cites RFC 8446, whose numbering differs.

## 8.2 How TLS 1.3 negotiates a key exchange

The client's first message, the **ClientHello**, carries two lists:

- **supported_groups**: every key exchange it's willing to use, in preference order;
- **key_share**: actual public keys for some of them, so the server can finish the key exchange
  in its first reply.

The server picks a group. If the client already sent a share for it, the server replies with its
own share and the handshake goes on: one round trip. If the client didn't, the server can't
proceed, and "MUST respond with a HelloRetryRequest" (RFC 9846 §4.2.1) naming the group it wants.
The client sends a second ClientHello with that share. That's a whole extra round trip, before
any application data.

A HelloRetryRequest is a ServerHello whose random field is set to a fixed value, "the SHA-256 of
"HelloRetryRequest"" (§4.2.3):

```
CF 21 AD 74 E5 9A 61 11 BE 1D 8C 02 1E 65 B8 91
C2 A2 11 16 7A BB 8C 5E 07 9E 09 E2 C8 A8 33 9C
```

You'll see it again in §8.4.

## 8.3 X25519MLKEM768

The hybrid group is specified in [RFC 10024](https://www.rfc-editor.org/rfc/rfc10024) (Standards
Track, August 2026), following the design in [RFC 9954](https://www.rfc-editor.org/rfc/rfc9954).

| Field | Contents | Size |
|---|---|---|
| Codepoint | X25519MLKEM768 | 4588 (0x11EC) |
| Client key_exchange | ML-KEM-768 encapsulation key ‖ X25519 public key | 1,184 + 32 = **1,216 B** |
| Server key_exchange | ML-KEM-768 ciphertext ‖ X25519 public key | 1,088 + 32 = **1,120 B** |
| Shared secret | ML-KEM secret ‖ X25519 secret | 32 + 32 = 64 B |

The ML-KEM part comes first, against the name and against RFC 9954's own convention. RFC 10024
§4.1 says only: "This is due to historical reasons." The order of the *shared secret* has a stated
reason: the ML-KEM secret is first so the FIPS-approved input leads under NIST SP 800-56C (§5).

The 64-byte concatenated secret goes into the TLS key schedule in place of the usual (EC)DHE
secret, and the transcript hash covers both key shares ([file 07](07-hybrid-key-exchange.md) §7.4).

## 8.4 Watching it happen

A local OpenSSL 3.6.4 server and client on macOS, a throwaway P-256 certificate, TLS 1.3 only,
with `-msg` to print handshake message sizes (they include the 4-byte handshake header).

**Both sides hybrid** (`-groups X25519MLKEM768:X25519` on each):

```
>>> TLS 1.3, Handshake [length 0574], ClientHello
<<< TLS 1.3, Handshake [length 04ba], ServerHello
Negotiated TLS1.3 group: X25519MLKEM768
```

**Classical client** against the same server (`-groups X25519`):

```
>>> TLS 1.3, Handshake [length 00d2], ClientHello
<<< TLS 1.3, Handshake [length 007a], ServerHello
```

| Message | Classical | Hybrid | Growth |
|---|---|---|---|
| ClientHello | 0xd2 = 210 B | 0x574 = 1,396 B | 6.6× |
| ServerHello | 0x7a = 122 B | 0x4ba = 1,210 B | 9.9× |

With `-trace`, the key_share extension is 1,222 bytes from the client and 1,124 from the server:
the 1,216 and 1,120 of RFC 10024 plus small headers.

**Hybrid-first client, classical-only server.** The client prefers X25519MLKEM768 and, by default,
sends a share only for its first group. The server only does X25519:

```
>>> TLS 1.3, Handshake [length 0574], ClientHello
<<< TLS 1.3, Handshake [length 0058], ServerHello
>>> TLS 1.3, Handshake [length 00d4], ClientHello
<<< TLS 1.3, Handshake [length 007a], ServerHello
```

Two ClientHellos. The first ServerHello is the HelloRetryRequest; `-trace` shows its random ending
`…E59A6111BE1D8C021E65B891C2A211167ABB8C5E079E09E2C8A8339C`, the tail of the fixed value from
§8.2, and a key_share naming `ecdh_x25519 (29)`. The client paid a round trip and sent 1.4 KB for
nothing.

**The same, with both shares in the first ClientHello** (OpenSSL's `*` prefix marks which groups
get a share: `-groups '*X25519MLKEM768:*X25519'`):

```
>>> TLS 1.3, Handshake [length 0598], ClientHello
<<< TLS 1.3, Handshake [length 007a], ServerHello
```

One round trip again. The extra X25519 share cost 36 bytes (0x598 − 0x574).

```mermaid
sequenceDiagram
    participant C as Client (prefers X25519MLKEM768)
    participant S as Server (X25519 only)
    rect rgba(255, 143, 163, 0.18)
    Note over C,S: a share for the first group only
    C->>S: ClientHello, length 0574 — hybrid share
    S->>C: HelloRetryRequest, length 0058 — key_share names X25519
    C->>S: ClientHello, length 00d4 — X25519 share
    S->>C: ServerHello, length 007a
    Note over C,S: a whole extra round trip, and 1.4 KB sent for nothing
    end
    rect rgba(149, 213, 178, 0.18)
    Note over C,S: both shares in the first ClientHello
    C->>S: ClientHello, length 0598 — hybrid share + X25519 share
    S->>C: ServerHello, length 007a
    Note over C,S: one round trip — the extra share cost 36 bytes
    end
```

## 8.5 Two shares, and the rule that seems to forbid it

So the cheap way to stay fast against old servers is to send the hybrid share *and* a plain X25519
share. rustls does this automatically; from its client handshake code (0.23.43):

```rust
// Only for the initial client hello, or a HRR that does not specify a kx group,
// see if we can send a second KeyShare for "free".
```

"Free" because rustls doesn't generate a second X25519 key: it reuses the X25519 half of the hybrid
share as the standalone share. With its `aws-lc-rs` provider and the `prefer-post-quantum` feature
(both on by default), its group order is X25519MLKEM768, X25519, secp256r1, secp384r1.

That reuse looks like a violation of TLS itself, which says "The key_exchange values for each
KeyShareEntry MUST be generated independently" (RFC 9846 §4.3.8). The resolution is in RFC 9954
§3.2: "this document relaxes the above requirement to allow the same key_exchange value for the
same algorithm to be reused in multiple KeyShareEntry records sent within the same ClientHello.
However, key_exchange values for different algorithms MUST be generated independently." Reusing
across connections is still out: "Clients and Servers MUST NOT reuse a key share for multiple
connections" (RFC 9846 §4.3.8).

```
 rustls's initial ClientHello, key_share extension

 X25519MLKEM768   ┌────────────────────────────────────────┬──────────────┐
                  │ ML-KEM-768 encapsulation key  1,184 B  │ X25519  32 B │
                  └────────────────────────────────────────┴──────┬───────┘
                                                                  │  the same bytes, reused:
                                                                  │  no second X25519 key
 X25519                                                    ┌──────▼───────┐
                                                           │ X25519  32 B │
                                                           └──────────────┘

 same algorithm, same ClientHello        may be reused               RFC 9954 §3.2
 different algorithms                    generated independently     RFC 9954 §3.2
 the same share on another connection    never                       RFC 9846 §4.3.8
```

When two specs seem to disagree, check whether the later one deliberately amends the earlier one.
This one does.

## 8.6 The real cost: big ClientHellos meet old middleboxes

The CPU cost of ML-KEM is small. The size is what broke things. When Google turned the hybrid on
for desktop Chrome in Chrome 124, its post reported that the larger key share "causes the TLS
ClientHello to be split into two packets", "resulting in a 4% median latency increase to all TLS
handshakes in Chrome on desktop", and that the rollout "revealed a number of previously-existing
bugs in several TLS middlebox products" ([Google, May 2024](https://blog.google/chromium/advancing-our-amazing-bet-on-asymmetric/)).
The bugs were servers and middleboxes that assumed a ClientHello arrives in one read. The site
[tldr.fail](https://tldr.fail/) collects them: these servers "reject connections that use
post-quantum cryptography" instead of negotiating classical.

Our OpenSSL ClientHello above is 1,396 bytes, right at the edge of one 1,500-byte Ethernet packet
once TCP/IP headers are added. A browser's ClientHello carries more extensions (server name, ALPN,
padding, encrypted ClientHello), so it goes over.

Apple warns of the same failure for iOS 26, where URLSession and the Network framework now offer
the hybrid by default: connections "may fail to connect to some legacy servers due to an incorrect
TLS implementation that fails to read large `ClientHello` messages"
([Apple, Prepare your network for quantum-secure encryption in TLS](https://support.apple.com/en-us/122756)).

> ⚠️ **Test your own path with a big ClientHello.** If your clients go through a corporate
> proxy, a WAF, a load balancer or an old TLS terminator, one of them may be the box that
> can't read a two-packet ClientHello. The failure looks like a connection reset during the
> handshake, only for clients that offer the hybrid.

## 8.7 Offering isn't using

A hybrid ClientHello proves the client is ready. The server decides. A client switched to a
post-quantum-capable library gets post-quantum TLS only on connections where the other end also
supports the group, and the "other end" is whoever terminates TLS:

```mermaid
flowchart LR
    APP["App<br/>(offers hybrid)"] -->|"TLS hop 1"| EDGE["CDN / WAF /<br/>client's proxy"]
    EDGE -->|"TLS hop 2<br/>(separate handshake)"| ORIGIN["Origin<br/>server"]
    style EDGE fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

Each hop is its own handshake with its own group. Hop 1 is post-quantum only if the edge supports
X25519MLKEM768; hop 2 only if the edge offers it and the origin accepts it. And the edge sees
plaintext in between, so it's part of what you trust regardless.

A real measurement: a mobile SDK switched its TLS library to a provider that offers
X25519MLKEM768 first. Its test edge accepted the bigger ClientHello without trouble and chose
X25519: TLS 1.3, classical group, no HelloRetryRequest (because the X25519 share was there too).
The client was ready; the connection wasn't post-quantum, and nothing in the app's logs said so,
because the TLS library's own log output went nowhere.

So: **record the negotiated group**, per connection, somewhere you'll look. OpenSSL prints it
(`Negotiated TLS1.3 group:`); rustls exposes `negotiated_key_exchange_group()` on the connection.
Without that, "we support post-quantum TLS" is a claim about your client, not about your traffic.

## 8.8 Switching a client's crypto provider

In most TLS libraries the list of groups comes from the crypto backend, not the TLS code. rustls is
a clear example: its `ring` provider offers X25519, secp256r1 and secp384r1 and nothing else; its
`aws-lc-rs` provider adds X25519MLKEM768. Getting hybrid TLS meant changing provider. What that
change cost one cross-platform mobile SDK, measured on its own builds:

| Cost | What happened |
|---|---|
| Binary size | Roughly 0.8 to 2 MB more per native binary: AWS-LC is a C library, and more of it is linked than `ring` |
| Build | A C build on every target; on Android, through CMake, which then had to be on every build machine |
| Build hygiene | The C library's build script looks for a system copy of AWS-LC and links it if found. The SDK pinned the build to compile its own locked version, so a build host's installed library could never end up inside it |
| Checks | A test pinning the offered group order, so a dependency update can't silently drop the hybrid |
| Compatibility | Tested against nginx, Apache, HAProxy and Envoy on old and new OpenSSL/BoringSSL: TLS 1.2, 1.3 classical, 1.3 hybrid and a forced HelloRetryRequest all completed |

Browsers and OS network stacks need none of this: the web client uses whatever the browser offers,
and on iOS 26 the system stack already offers the hybrid.

> **Teacher's aside.** "Post-quantum TLS" is a property of a connection, not of a client. People
> upgrade a library, see X25519MLKEM768 in the ClientHello, and report the work done. The
> connection's group is chosen by the far end of each hop, and the far end of the first hop is
> often a box the app's owner doesn't run. The honest status line has three parts: the client
> offers it; this hop negotiates it (measured); and the hops beyond are someone else's.

---

## Check yourself

1. A client lists X25519MLKEM768 first in `supported_groups` but sends a key share only for it.
   Walk through the handshake against a server that supports only X25519, message by message,
   and say what the user waits for. What's the one-line client change that fixes it?
2. RFC 9846 says each KeyShareEntry's key_exchange must be generated independently, yet rustls
   reuses the X25519 half of its hybrid share as a separate X25519 share. Is it in breach? What
   would be a breach?
3. Your app's hybrid TLS works on Wi-Fi at the office and fails with connection resets for a few
   enterprise customers. Classical-only builds work everywhere. What's your leading hypothesis,
   and how would you confirm it without access to their network?
4. A release note says "all traffic is now post-quantum protected" because the app's TLS library
   offers X25519MLKEM768. List what you'd need to measure before the sentence is true, hop by hop.
5. Why does ML-KEM come first in X25519MLKEM768's key share when the hybrid-design RFC's naming
   convention says the classical part should come first, and does the order affect security?
6. A team proposes skipping the TLS change and relying on their app-layer encryption instead,
   "since the TLS terminates at the customer's proxy anyway". What does hybrid TLS still buy
   them, and what does it not?

(Answers in [`12-exercises.md`](12-exercises.md).)
