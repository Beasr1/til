# 1. Foundations — why one core, and what it costs

**Who can skip this:** if you can explain why three SDKs that share a library still behave
differently, say which parts of a mobile SDK belong in shared code and which must stay
native, and name the costs of sharing that teams find out late, skip to
[file 02](02-layers-and-the-dependency-rule.md). Everyone else: this chapter sets up the
problem, the vocabulary and the model the rest of the course uses.

## 1.1 The problem: drift

A company ships the same product on Android, iOS and the web. Each platform has its own team
and its own codebase, written in that platform's language. The specification is the same, the
backend is the same, and some code is even shared: a networking and cryptography library
written once and linked into all three.

Survey the three a few years later and they disagree. One identity-verification SDK, shipped
as three, was surveyed side by side before being replaced:

| Behaviour | Android | iOS | Web |
|---|---|---|---|
| The timestamp fed into the session key derivation | Device uptime in ms | Wall clock, ms since the epoch | Wall clock, ms since the epoch |
| Attempts allowed per liveness gesture | 1 | 1 | 2 |
| Capture times out: offer manual entry? | Always | Always, ignoring the server's flag | Only if the server's flag is on; otherwise stuck |
| A server setting for a sampling duration | Milliseconds | Seconds | Milliseconds |
| Starting a second session while one runs | Leaks the first session's native state | Abandons the first, no callback | Replaces the first |
| Errors at start | A result object, returned synchronously | Thrown | Delivered later, through the same callback as results |
| Version of the "shared" library | One commit | A different commit | An older one |
| HTTP timeout | None | None | None |

None of these was a decision. Each was a small local choice by someone reading the same
specification differently, or not reading it. Together they mean a user's experience, the
backend's view of a session, and the bugs a support team sees all depend on the platform.

Two rows deserve a second look:

- **The shared library didn't stop drift.** Each platform pinned a different commit of it, and
  no two ran the same version. Sharing source isn't sharing behaviour unless everyone runs the
  same build of it.
- **The one row that agrees is a bug.** All three had no HTTP timeout, because all three got
  it from the shared library. Shared code shares its bugs. That cuts both ways: one copy of a
  bug is also one place to fix it.

```mermaid
flowchart LR
    LIB[("the shared networking and<br/>cryptography library")]
    LIB -->|"one commit"| AND["Android"]
    LIB -->|"a different commit"| IOS["iOS"]
    LIB -->|"an older one"| WEB["Web"]
    AND -.-> V["<b>no two ran the same version</b><br/>sharing source isn't sharing behaviour"]
    IOS -.-> V
    WEB -.-> V
    LIB -.-> BUG["<b>no HTTP timeout, on all three</b><br/>shared code shares its bugs,<br/>and one copy is one place to fix it"]

    style V fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style BUG fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 1.2 Where drift lives

Drift collects wherever the same behaviour is written more than once, or the same code is
built more than once with different settings:

- **Logic written per platform.** State machines, retry rules, timers, validation, error
  mapping. This is where most of the table came from.
- **Bindings.** The glue between platform code and shared code: each platform's wrapper
  translates types and errors in its own way ([file 03](03-crossing-the-boundary.md)).
- **Versions and features.** Each platform pins its own version of shared code and turns on its
  own build features. In the survey, a feature controlling which fields one request carried
  was on for Android and the web and off for iOS.
- **Configuration.** Server-driven settings named or scaled differently per platform: the
  sampling duration above, and a smile threshold that went by three different key names.

The fix that removes most of it: write the behaviour once, build it once per target from one
version, and keep the per-platform code to what genuinely differs.

## 1.3 What to share, what to keep native

"Share everything" and "share nothing" are both positions people hold. The useful question
is per concern: does this have to behave identically everywhere, and does the platform do it
differently in a way that matters?

| Concern | Share? | Why |
|---|---|---|
| Protocol, cryptography, encodings | Yes | Must be byte-identical; the server can't tell platforms apart and shouldn't have to |
| The flow: steps, rules, timers, retries, error mapping | Yes | This is where the drift table came from |
| Data processing: parsing, ML, image handling | Yes, usually | Same inputs, same results; tested once |
| Hosting: how the UI is embedded in the host app | No | Activities, view controllers and iframes are platform concepts |
| Hardware access: camera, NFC, sensors, permissions | No, behind a seam | Each platform's API is different; the shared code sees a trait ([file 02 §2.4](02-layers-and-the-dependency-rule.md#24-seams-are-traits)) |
| The public API | Shape shared, surface native | One meaning, expressed idiomatically in Kotlin, Swift and JavaScript ([file 06](06-the-public-api.md)) |
| The UI | Either | Depends on whether identical behaviour or platform idiom matters more |

The SDK above went further than most and shared the UI too, drawing it with a cross-platform
UI toolkit. Its platform layer kept hosting, permissions, NFC transmission, secure-window
flags and packaging. That choice removed the largest source of drift (screens and their
behaviour) and paid for it in risks the survey listed up front: embedding inside host apps,
camera preview as a GPU texture, Arabic shaping and bidirectional text, text input, and
accessibility.

## 1.4 What sharing costs

Sharing isn't free, and one well-known account says so plainly. Dropbox shared mobile code
between iOS and Android through C++ from 2013 and then stopped. Their conclusion: "we took on
overhead that we would have not had to worry about", and "This overhead ended up being more
expensive than just writing the code twice"
([Dropbox, The (not so) hidden cost of sharing code between iOS and Android, 2019](https://dropbox.tech/mobile/the-not-so-hidden-cost-of-sharing-code-between-ios-and-android)).

The costs they named recur in every shared-core project:

| Cost | Dropbox's wording |
|---|---|
| Build system | "we needed a custom build system that created libraries containing C++ code as well as Java and Objective-C wrappers" |
| Debugging | "the debugging experience in a platform's native language is generally superior" |
| Hiring | "it became increasingly difficult to hire replacement senior engineers with relevant C++ experience" |
| Retention | "rolling our own tech stack created a retention problem" |

Add two more from the SDK in this course: binary size (a shared core brings its own runtime
and dependencies into every app; see the [binary-size course](../binary-size/README.md)), and
the boundary itself, which has its own class of bugs ([file 03](03-crossing-the-boundary.md)).

> **Teacher's aside.** People frame this as "write once" against "write three times", and count
> lines of code. The real comparison is between two kinds of cost: drift (behaviour that
> differs, found by users and support) and overhead (build systems, bindings, tooling, people
> who know the core language). Sharing pays when identical behaviour is the product, such as a
> protocol, a regulated flow or a security check, and the team can carry the overhead. It
> loses when platform idiom is the product and the shared part is thin.

```mermaid
flowchart TD
    subgraph COSTS["the real comparison: two kinds of cost"]
        direction LR
        DR["<b>drift</b><br/>behaviour that differs,<br/>found by users and support"]
        OV["<b>overhead</b><br/>build systems, bindings, tooling,<br/>people who know the core language"]
    end
    COSTS --> Q{"what is the product?"}
    Q -->|"identical behaviour: a protocol,<br/>a regulated flow, a security check"| T{"can the team<br/>carry the overhead?"}
    T -->|yes| PAY["<b>sharing pays</b>"]
    T -->|no| DBX["the overhead can cost more<br/>than writing the code twice<br/><i>Dropbox's conclusion</i>"]
    Q -->|"platform idiom,<br/>and the shared part is thin"| LOSE["<b>sharing loses</b>"]

    style COSTS fill:transparent,stroke:#ffb703,stroke-width:2px
    style PAY fill:#1b4332,stroke:#95d5b2,color:#fff
    style LOSE fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

## 1.5 The model

The rest of the course uses one shape:

```mermaid
flowchart TB
    H[Host app<br/>Kotlin · Swift · JS] -->|public API| P[Platform layer<br/>hosting, permissions,<br/>packaging, bindings]
    P --> R[Runner<br/>threads, I/O, timers]
    R --> F[Flow<br/>pure state machine]
    F --> C[Core<br/>protocol, crypto, data]
    R -->|ports| D[Device adapters<br/>camera, NFC, network, clock]
    style F fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

| Term | Meaning |
|---|---|
| **Host app** | The app that embeds the SDK; its developers are the SDK's users |
| **Core** | Shared code with no UI and no platform dependencies: protocol, crypto, parsing, ML |
| **Flow** | The behaviour (steps, rules, timers) as a state machine that does no I/O ([file 04](04-a-core-without-io.md)) |
| **Runner** | The code that executes what the flow asks for: network calls, timers, hardware |
| **Platform layer** | Per-platform code: embedding, permissions, packaging, and the bindings |
| **Binding** | Code that lets one language call another across an FFI boundary ([file 03](03-crossing-the-boundary.md)) |
| **Seam / port** | An interface where a dependency can be swapped: real hardware in the app, a fake in tests ([file 02](02-layers-and-the-dependency-rule.md)) |
| **Contract** | The exact behaviour two sides agree on: routes, payloads, encodings, errors ([file 05](05-testing-without-devices.md)) |

Dependencies point down the diagram, never up. Everything above the device adapters runs on a
laptop, so most of it can be tested without a phone. That's the subject of the next chapter.

## Check yourself

1. Three SDKs link the same shared networking library, yet the backend sees different
   timestamp semantics from Android. Give two ways this can happen when the library itself is
   correct.
2. Why is "all three platforms have no HTTP timeout" an argument both for and against sharing
   code?
3. Classify these for a new cross-platform SDK, share or keep native, and say why: the retry
   policy for failed uploads; requesting camera permission; the rule that decides whether
   manual entry is offered; the way the result reaches the host app.
4. A team proposes sharing a small amount of code (date formatting and a few validators) between
   iOS and Android through a shared library. Using §1.4, argue against it.
5. Drift showed up even in server-driven configuration. Design one rule for configuration keys
   that would have prevented both examples in §1.2.

(Answers in [`08-exercises.md`](08-exercises.md).)
