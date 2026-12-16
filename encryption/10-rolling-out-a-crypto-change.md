# 10. Rolling out a crypto change — installed clients, separate servers

**Who can skip this:** if you can say when a downgrade path is acceptable, why a version check
must read from inside the authenticated part of a message, how key generations let you rotate a
pinned key, and why a test key needs a reserved identifier, skip to the [glossary](11-glossary.md).

## 10.1 The problem

Designing the hybrid session took one chapter. Shipping it takes years, because of three facts:

- **Clients are installed.** An SDK version lives inside other companies' apps, updated on their
  schedule. Some users run a version from two years ago.
- **The server ships separately**, often by another team, often later than the client.
- **There's no flag day.** You can't switch every client and server at the same instant.

So for a long time, new clients meet old servers and old clients meet new servers. Every rule in
this chapter exists to make those meetings safe.

## 10.2 Agility: negotiate, or version?

**Crypto agility** is the ability to change algorithms without redesigning the protocol. There are
two schools.

| | Negotiation | Fixed, numbered modes |
|---|---|---|
| How | Each side lists what it supports; they agree per session (TLS cipher suites and groups) | Each build speaks exactly one mode, identified by a number; the server supports that number or doesn't |
| Changing an algorithm | Add it to the lists | Define a new mode number; ship new builds |
| Main risk | Complexity, and an attacker steering the negotiation to the weakest option | Every endpoint must update when a mode is retired |
| Exemplar | TLS; [RFC 7696](https://www.rfc-editor.org/rfc/rfc7696) (BCP 201) gives the guidelines | WireGuard |

TLS's history is the case against negotiation: FREAK and Logjam (both 2015) tricked clients and
servers into export-grade crypto that both still supported. WireGuard's paper takes the other
side explicitly: "WireGuard is cryptographically opinionated. It intentionally lacks cipher and
protocol agility. If holes are found in the underlying primitives, all endpoints will be required
to update. As shown by the continuing torrent of SSL/TLS vulnerabilities, cipher agility
increases complexity monumentally" ([Donenfeld, NDSS 2017](https://www.wireguard.com/papers/wireguard.pdf)).

The hybrid session in [file 09](09-a-hybrid-session-of-your-own.md) takes WireGuard's side, with
one byte of agility: a **mode ID**. Mode 1 means one specific set of algorithms, derivation and
hashed fields. A build speaks mode 1 or doesn't; the server answers in mode 1 or in the old mode.
Change anything (an algorithm, the KDF label, one field in the transcript list) and it's mode 2.
No lists, no negotiation, nothing for an attacker to steer except "new mode or old", which
§10.4 deals with.

## 10.3 Getting past old servers: the ignored field

The new client has to work against servers that don't know mode 1 yet. The design's trick: reuse
the existing handshake message and route, and add a new block to it. An old server ignores the
block and answers as it always did; a new server sees it and answers in mode 1. One round trip,
no "try new, fall back to old" second attempt.

```mermaid
sequenceDiagram
    participant C as New client
    participant S as Server
    C->>S: the existing handshake message and route, plus a new block
    alt old server
        rect rgba(149, 213, 178, 0.18)
        Note over S: ignores the block it doesn't know<br/>(the assumption to check)
        S->>C: answers as it always did — old mode
        end
    else new server
        Note over S: sees the block
        S->>C: answers in mode 1
    end
    Note over C,S: one round trip either way — no second attempt
```

That rests on an assumption: **old servers ignore fields they don't know.** Many protocols intend
that and don't deliver it. TLS learned this the hard way: servers that should have ignored
unknown values crashed on them instead, until TLS started sending random reserved values
deliberately so that the "ignore unknown" path gets exercised and stays working ("GREASE",
[RFC 8701](https://www.rfc-editor.org/rfc/rfc8701)).

So check it. Send the new block to the real old server in a test environment and confirm the
answer is the old mode, unchanged. And check the path as well as the server: a body 3 KB bigger
must get through every proxy and WAF with a body-size limit.

## 10.4 Downgrade: when "old mode" is acceptable, and how to end it

A client that falls back to the old mode when the server doesn't answer in the new one has a
**downgrade path**. An attacker who strips the new block from the request makes the server answer
in the old mode, and the session runs with today's security.

Whether that's acceptable comes down to two questions:

1. **What does stripping cost the attacker?** In the worked design the handshake is sealed under a
   key derived from the session token. Stripping the block means opening and re-sealing it, so
   the attacker needs the token.
2. **What's the worst case?** Exactly today's security: the old mode. Not worse.

During a transition, "the attacker needs a secret, and wins only the status quo" can be
acceptable. It isn't acceptable forever, so the design has a ratchet:

```mermaid
flowchart LR
    P1["<b>Phase 1</b><br/>client speaks new mode;<br/>server may not.<br/>Old mode accepted"] --> P2["<b>Phase 2</b><br/>server supports new mode<br/>and refuses old mode from<br/>client versions that can speak new"]
    P2 --> P3["<b>Phase 3: hard cut</b><br/>client refuses replies without<br/>the new block; server refuses<br/>requests without it"]
    style P2 fill:#1b4332,stroke:#95d5b2,color:#fff
```

Phase 2 is the clever part. Once the server supports mode 1, a request in the old mode from a
client version known to speak mode 1 must have been tampered with (or misconfigured), so the
server refuses it. That closes the downgrade for every new client without breaking old ones.

> ⚠️ **The version must come from inside the authenticated part, and from a field that
> survives the strip.** If the client's version were in a plain header, the attacker would
> edit it too. If it lived inside the new block, stripping the block would remove the version
> with it and the rule could never fire. The worked design puts the version as its own field
> in the sealed part of *every* handshake from new clients, with or without the new block, and
> hashes it into the transcript.

```mermaid
flowchart TD
    AT["an attacker holding the token<br/>strips the new block and re-seals"] --> Q{"where does the<br/>client's version live?"}
    Q -->|"a plain header"| HD["the attacker edits it too<br/><b>the downgrade works</b>"]
    Q -->|"inside the new block"| BL["stripped along with the block:<br/>the rule can never fire<br/><b>the downgrade works</b>"]
    Q -->|"its own field in the sealed part<br/>of every handshake, hashed<br/>into the transcript"| OK["survives the strip: the server sees<br/>a version that can speak the new mode<br/><b>and, from Phase 2, refuses the old-mode request</b>"]

    style HD fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style BL fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style OK fill:#1b4332,stroke:#95d5b2,color:#fff
```

TLS 1.3 has a version of the same idea: a server that negotiates an older TLS version writes a
fixed marker into its random value (`44 4F 57 4E 47 52 44 01`, "DOWNGRD" and a version byte), and
a TLS 1.3 client that sees it aborts ([RFC 9846](https://www.rfc-editor.org/rfc/rfc9846) §4.2.3).
The RFC is careful about its scope: it "provides limited protection against downgrade attacks
over and above what is provided by the Finished exchange".

## 10.5 Keys: environments, generations and rotation

A pinned server key ([file 09](09-a-hybrid-session-of-your-own.md) §9.3) has to change sometimes.
The design handles it with **generations**:

| Rule | Why |
|---|---|
| One key pair per environment (production, QA, …) | A leak in QA doesn't touch production |
| Each key pair has a generation number; the client sends the generation it pinned | The server knows which private key to use without trying them all |
| The server keeps every generation that a supported client version pins | Old clients keep working after a rotation |
| Rotate every Nth release | Bounds how long one key protects new sessions |
| Private halves in a secrets store, read at start | A missing key fails the server's startup, not a user's session |

### The test key

Developers and automated tests need a key whose private half sits in the repository, for a local
reference server. That key must never be offered to a real server, and must never be in a release
build. The worked design uses three guards:

1. **A reserved generation number**, the maximum value of the field (2^32 − 1), which no real key
   ever uses. If a development build reaches a real server, it offers a generation that server
   doesn't hold, so the server answers in the old mode, instead of a collision with real
   generation 1 failing the session in a confusing way.
2. **Never chosen implicitly.** The test key is used only when the configuration names the test
   environment explicitly.
3. **A release guard**: a test that links the client exactly as a release build does and checks
   that no test key is pinned and the handshake carries no new-mode block until a production key
   exists. It runs as part of the release recipe, so a misconfigured release fails to build.

## 10.6 Choosing among pinned keys

Release builds pin one key, production's. Internal beta builds talk to QA and to production, so
they pin both. Which one should a session use?

Not anything inferred from the network. The SDK talks to whatever endpoint the host gives it, and
in the deployments of [file 09](09-a-hybrid-session-of-your-own.md) that's the customer's proxy,
which looks the same for every environment. So the host passes an explicit **environment
setting**, and the selection is a small, testable rule over the build's table of pinned keys:

| Build pins | Setting | Result |
|---|---|---|
| Exactly one non-test key (the release shape) | unset | Use it |
| More than one non-test key (the beta shape) | unset | Old mode; log once that the setting is needed |
| Any | names the test environment | The test key (the only way to select it) |
| Any | names an environment the build has no key for | Old mode; log once, by name |
| Any | names the wrong environment's key | The session fails: the first reply won't open |

The two "old mode" rows are a decision, not an accident. Failing the session there would be the
louder choice. The design chose to keep sessions working at today's security and log the reason,
because those rows are reachable only by internal builds and the safe outcome is the status quo.
A production build can't reach them: it pins one key and the release guard checks it.

## 10.7 One reference, shared test vectors

Two implementations of the handshake (the client in Rust, the server in Go, say) will disagree
somewhere: a byte order, a length prefix, a field missed in the transcript. The fix is to make one
of them the **reference** and generate **test vectors** from it: fixed inputs (keys, randomness,
fields) and the exact outputs (H, the session key, sealed request and reply bodies, the first few
messages). Both implementations run the vectors in their test suites; the second implementation is
done when it reproduces them byte for byte. The [signatures course file 06](../signatures/06-signing-json.md)
makes the same argument for signatures across languages.

In the worked design the reference is a small server written for tests, with exactly the
production API, and the real backend team builds their side from it and its vectors.

## 10.8 The order of work

| Step | Changes the wire? | Works with old servers? |
|---|---|---|
| 1. Hybrid TLS in the client ([file 08](08-hybrid-tls.md)) | No: TLS negotiates it | Yes, falls back per connection |
| 2. New mode in the client and the reference server, with vectors | Adds a block old servers ignore | Yes: old mode |
| 3. Real server implements the new mode from the vectors | — | — |
| 4. Generate real keys per environment; pin the public halves | Real environments start using the new mode | Yes |
| 5. Server refuses old mode from new client versions | — | Old clients still fine |
| 6. Hard cut, once every integrator has moved | Old mode gone | No: that's the point |

Step 1 is the cheapest and protects every hop that supports it. Steps 2 to 4 can ship in the client
long before the server is ready, which is the point of the ignored-field design: the client is
ready on day one and turns itself on per environment as keys appear.

> **Teacher's aside.** The hardest part of a crypto change isn't the new algorithm or the first
> implementation. It's the second implementation, which will disagree with the first in some
> byte nobody looked at, and the last client, which is still installed in an app nobody has
> updated. Test vectors deal with the first. The ratchet, with a version read from the sealed
> message, deals with the second, by letting you close the downgrade for everyone who could
> have avoided it while you wait for everyone who couldn't.

---

## Check yourself

1. A protocol negotiates its key exchange from a list both sides send, and both still include a
   classical-only option for compatibility. Describe how an attacker in the middle exploits that,
   and why a single mode byte with the ratchet of §10.4 doesn't have the same hole.
2. The new client adds a block to the existing handshake. In testing against the old server, the
   handshake fails with a 400 instead of answering in the old mode. What assumption failed, and
   what are your options?
3. Why does the transition rule read the client's version from a field in every sealed handshake,
   rather than from the version header the client already sends on every request, or from inside the new
   block?
4. A development build accidentally ships to a tester pointed at production. With the reserved
   test-key generation, what happens? What would have happened if the test key had used
   generation 1?
5. A beta build pins both QA and production keys, and the host app doesn't set the environment.
   What does the session do, and why might someone argue it should fail instead? Make the
   argument for each side.
6. The server team rotates the production key to generation 2 and, to tidy up, deletes generation
   1's private key the same day. What breaks, for whom, and what rule did they skip?

(Answers in [`12-exercises.md`](12-exercises.md).)
