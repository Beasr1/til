# 5. Testing without devices

The legacy SDKs in [file 01](01-foundations.md) had almost no tests, and none ran in CI. That's
common for mobile SDKs, and the usual reason is that everything interesting needs hardware: a
camera, an NFC chip, a phone, a live backend. The layers from file 02 and the pure flow from
file 04 remove most of that excuse. This chapter covers what replaces the hardware and the
backend in tests, and the one property those replacements must have.

## 5.1 Test doubles

The vocabulary comes from Gerard Meszaros, as Martin Fowler summarises it: "Meszaros uses the
term Test Double as the generic term for any kind of pretend object used in place of a real
object for testing purposes"
([Fowler, Mocks Aren't Stubs](https://martinfowler.com/articles/mocksArentStubs.html)). The
kinds, in Fowler's words:

| Kind | Definition |
|---|---|
| **Dummy** | "Dummy objects are passed around but never actually used." |
| **Fake** | "Fake objects actually have working implementations", but "take some shortcut which makes them not suitable for production" |
| **Stub** | "Stubs provide canned answers to calls made during the test" |
| **Spy** | "Spies are stubs that also record some information based on how they were called." |
| **Mock** | "objects pre-programmed with expectations which form a specification of the calls they are expected to receive" |

For hardware and backends, fakes do most of the work: things that really behave, with a
shortcut. A recorded camera clip is a fake camera. An in-memory map is a fake keychain.

## 5.2 Hardware

Every seam from [file 02 §2.4](02-layers-and-the-dependency-rule.md#24-seams-are-traits) gets
a fake:

| Hardware | Fake | What it makes testable |
|---|---|---|
| Camera | Recorded clips replayed as frames; still images; synthetic frames | Capture, ML and the whole flow on emulators and simulators, which have no real camera |
| NFC chip | Recorded exchanges with a real chip; a chip emulator | Reading and verifying a passport chip without a passport |
| Clock | A clock the test advances | Every timeout and deadline, instantly |
| Secure storage | An in-memory map | Storage logic without a keychain |
| Network | A stub backend (§5.3) | The protocol and every server answer |

The recorded camera clip deserves a note. Emulators and simulators have no useful camera, so
without it, end-to-end tests stop at the first capture screen. With recorded clips, an
emulator can run a whole session, and a clip recorded from a field failure becomes a test.

## 5.3 A stub backend with exactly the production contract

The backend is the hardest dependency to replace honestly. The SDK's answer was its own stub
backend: a small server, in the repository, implementing the production API with no deviations.
That means routes, payloads, encodings, the session cryptography, error codes and the quirks:
everything a real client can observe.

What made it useful:

- **Scenarios.** Each test session's token selects a scenario: the happy path, a document check
  that fails and retries, a blocked session, an expired token, a firewall block, slow responses
  and timeouts, malformed and partial responses.
- **Determinism.** Fixed keys and a fixed clock in test mode, and a record of every request for
  tests to assert on.
- **Shared fixtures.** Byte-exact request and response pairs live in the repository, and both
  the stub's own tests and the client's protocol tests check against them. If either side
  changes its encoding, a test fails on that side.
- **Fault injection.** Tests can arm faults for one session at one step: an error status with
  an HTML or garbage body, a connection reset, a hang, a delay, a response dropped after the
  server committed the change.

The rule that makes a stub worth having is "exactly the contract". A stub that's friendlier than
production, accepting malformed requests or never returning the awkward error, passes tests
that production then fails. The stub should be as strict as the real server and as awkward,
including its quirks.

```mermaid
flowchart LR
    FX[("<b>shared fixtures</b><br/>byte-exact request and response<br/>pairs, in the repository")]
    FX --> ST["the stub's own tests"]
    FX --> PT["the client's protocol tests"]
    ST -.-> S1["the stub changes its encoding:<br/>a test fails on the stub's side"]
    PT -.-> C1["the client changes its encoding:<br/>a test fails on the client's side"]
    FX -.-> RULE["<b>exactly the contract</b><br/>as strict and as awkward as production,<br/>quirks included"]

    style FX fill:#1b4332,stroke:#95d5b2,color:#fff
    style RULE fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

⚠️ Units and names are part of the contract. The stub could replay a server configuration
recorded on one platform to another. One key was in milliseconds on Android and the web and in
seconds on iOS, so an Android value of 150 replayed on iOS meant 150 seconds, and an iOS
end-to-end test looped in one stage until the stub learned to convert that key. Drift from
[file 01 §1.2](01-foundations.md#12-where-drift-lives) doesn't stay in the client; the test
infrastructure inherits it.

```mermaid
flowchart TD
    REC["a server configuration recorded on Android:<br/>one key = 150, in milliseconds"] --> REP["the stub replays it to iOS"]
    REP --> IOS["iOS reads that key in seconds:<br/><b>150 seconds</b>"]
    IOS --> LOOP["<b>an iOS end-to-end test loops<br/>in one stage</b>"]
    LOOP -.->|"until"| FIX["the stub learned to<br/>convert that key"]

    style IOS fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style LOOP fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style FIX fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 5.4 Layers of tests

With fakes for everything, most testing moves off devices:

| Layer | What it checks | Runs |
|---|---|---|
| Unit | Functions, next to the code | CI, every change |
| Golden vectors | Byte-exact outputs: cryptography, encodings, parsing, ML pre- and post-processing | CI |
| Protocol | The client against the stub | CI |
| Flow | Scripted intents and events in, asserted screens and effects out | CI |
| End to end | The whole SDK on an Android emulator, iOS simulator and headless browser, against the stub, with recorded camera clips | CI |
| Device | Real phones, real cameras, real chips | Manual or nightly |

The device layer doesn't disappear. Real cameras, GPUs, thermal limits and drivers only exist
on real phones (the [on-device performance course](../on-device-performance/README.md) is about
that). What changes is that device testing covers what only devices can show, instead of
being the only testing there is.

> **Teacher's aside.** People think a stub is a shortcut that makes tests less real. Done this
> way it's the reverse: it lets you test the cases production rarely produces on demand (the
> timeout, the garbage response, the error after commit), which are exactly the cases the
> legacy SDKs crashed on. A live test environment gives you the happy path. A strict stub gives
> you everything else.

## Check yourself

1. A camera fake returns a solid grey frame every 33 ms. What can it test, and what can't it?
   What would you use for the rest?
2. Why should the stub backend's fixtures be shared with the client's protocol tests rather than
   each side having its own?
3. A developer makes the stub accept a request field in either camelCase or snake_case "to be
   forgiving". Why is that harmful?
4. Pick three failure scenarios from §5.3 and say which bug in the client each would catch.
5. A test suite passes against the stub, and the first real session in a staging environment
   fails. Give three places the difference could come from, and what you'd change in the stub or
   its fixtures for each.

(Answers in [`08-exercises.md`](08-exercises.md).)
