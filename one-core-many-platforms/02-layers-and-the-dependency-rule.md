# 2. Layers and the dependency rule

A shared core only stays shared if something stops platform code leaking into it. One call to
an Android API in the middle of the flow, and the flow no longer builds for iOS or for a
laptop test. This chapter is the handful of rules that keep the layers from chapter 1 apart,
and why each one earns its place.

## 2.1 Dependencies point down

The first rule: a layer may depend on the layers below it and never on those above. The core
knows nothing of the flow or the UI. The flow knows nothing of the UI toolkit. The runner
knows the flow and the core, not the UI.

What it buys is the ability to build and test each layer without the ones above it. A core
that imported the UI toolkit would need a window to run its tests; a flow that called the
camera would need a camera.

It's the same idea Alistair Cockburn put at the centre of hexagonal architecture, whose stated
intent is to "Allow an application to equally be driven by users, programs, automated test or
batch scripts" and "to be developed and tested in isolation from its eventual run-time devices
and databases"
([Cockburn, Hexagonal architecture](https://alistair.cockburn.us/hexagonal-architecture/)).
His summary is blunter: "Create your application to work without either a UI or a database".

## 2.2 Platform code only at the edges

The second rule: code that names a platform API lives only in the platform layer and the
device adapters. Everything else compiles for every target, including a desktop.

The desktop target is the important one, and it isn't there to ship. It's there so that the
core, the flow and the runner build and run on a developer's laptop and in CI, where tests are
fast and need no device. In the SDK this course follows, tests run "on a laptop with no phone,
no browser, no camera, no NFC card, no live backend" (its testing rules), and that's only
possible because nothing in those layers needs one.

Code that genuinely differs per target still exists inside shared crates: a thread that the
web build can't have, a file path that only exists on Android. Two disciplines keep it from
spreading:

- **A small, named set of target conditions.** Instead of scattering raw checks on the
  operating system and architecture, the build defines a few named conditions (android, ios,
  web, desktop and so on) in one place, and code uses only those. A CI check rejects raw
  target conditions outside build scripts.
- **Differences behind a seam, not inline.** When behaviour differs, prefer a trait with one
  implementation per platform over branches in the middle of shared logic (§2.4).

The first two rules together. Arrows mean "depends on", and they only point down:

```mermaid
flowchart TB
    H["<b>Host app</b><br/>Kotlin · Swift · JS"]
    subgraph EDGE["platform code lives only here"]
        direction LR
        P["<b>Platform layer</b><br/>hosting, permissions,<br/>packaging, bindings"]
        D["<b>Device adapters</b><br/>camera, NFC, network, clock"]
    end
    subgraph SHARED["compiles for every target, including a desktop"]
        direction TB
        R["<b>Runner</b><br/>knows the flow and the core"]
        F["<b>Flow</b><br/>knows nothing of the UI toolkit"]
        C["<b>Core</b><br/>knows nothing of the flow or the UI"]
    end
    H --> P --> R
    R --> F --> C
    R --> C
    R ---|"ports"| D
    C -.-x|"never upward"| F
    SHARED -.-> DT["the desktop target isn't there to ship:<br/>it lets these layers build and run<br/>on a laptop and in CI, with no device"]

    style EDGE fill:transparent,stroke:#ffb703,stroke-width:2px
    style SHARED fill:transparent,stroke:#95d5b2,stroke-width:2px
    style DT fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 2.3 One version of everything

The third rule: one workspace and one lockfile for all the shared code and the Rust parts of
the platform layers. Every platform builds the same version of every crate.

This is the fix for the "shared library, three versions" row in
[file 01 §1.1](01-foundations.md#11-the-problem-drift). When the shared code was a separate
repository that each platform pinned, each pin drifted on its own schedule: one platform took a
fix, another didn't, a third pinned a commit that no longer existed upstream. With one
workspace, a change to the core is a change for every platform in the same commit, and the CI
run that tests it builds all of them.

The SDK merged six repositories (networking, cryptography, the passport-chip reader, the camera
abstraction, the ML pipelines and a video codec) into one core crate, for the reason its
decision record gives: "one crate means one version, one dependency set, one test suite".

## 2.4 Seams are traits

The fourth rule: anything the platform provides enters the shared code as an interface (a
trait, in Rust) that the platform layer implements, and that a test implements with a fake.

| Seam | Real implementation | In tests |
|---|---|---|
| Camera frames | The platform's camera API | Recorded clips, still images, synthetic frames |
| NFC transmission | The platform's NFC API | Recorded exchanges with a chip; an emulator |
| Network transport | An HTTP client | A stub backend, or an in-process fake |
| Clock | The system clock | A clock the test advances by hand |
| Secure storage | Keychain, Keystore, IndexedDB | An in-memory map |

Cockburn's vocabulary for this is ports and adapters. "A port identifies a purposeful
conversation", and "For each external device there is an adapter that converts the API
definition to the signals needed by that device" (same page). The trait is the port; the
platform's implementation and the test's fake are two adapters for it.

The seam should be shaped by what the shared code needs, not by what the platform offers. A
camera seam that exposes every knob of one platform's camera API isn't a seam, it's that API
with a new name, and the other platforms will struggle to implement it. Ask what the core
consumes (frames, at roughly this rate, in this format, with a timestamp) and make that the
trait.

```mermaid
flowchart LR
    subgraph SH["shared code"]
        direction TB
        USE["the shared code<br/>uses only the trait"] --> PORT["<b>the trait = the port</b><br/>camera frames, at roughly this rate,<br/>in this format, with a timestamp"]
    end
    REAL["<b>adapter</b> in the app:<br/>the platform's camera API"] -->|implements| PORT
    FAKE["<b>adapter</b> in tests:<br/>recorded clips, still images,<br/>synthetic frames"] -->|implements| PORT
    PORT -.-> NOT["shaped by what the core consumes,<br/>not by every knob one platform's<br/>camera API offers"]

    style PORT fill:#1b4332,stroke:#95d5b2,color:#fff
    style NOT fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

> **Teacher's aside.** People think of layers as tidiness, boxes on a diagram. They're really a
> statement about what can be tested without what. "The flow can be tested without a camera"
> is a property you can check: does the flow crate build with no camera code linked? Write the
> rules so a build or a CI check enforces them, because a rule that depends on reviewers
> noticing an import erodes within a year.

## 2.5 Enforcing the rules

Each rule can be checked by a machine:

| Rule | Check |
|---|---|
| Dependencies point down | Each layer is its own crate (or module) with declared dependencies; an upward import fails to compile |
| Platform code only at the edges | Shared crates build for the desktop target in CI; a lint rejects raw target conditions |
| One version | One lockfile; CI builds every platform from it |
| Seams are traits | Tests of the shared layers link no platform crate; if they did, they wouldn't build on CI's desktop runners |

Separate crates are the strongest of these. A module boundary inside one crate is a convention.
A crate boundary is a compiler error.

## Check yourself

1. A developer adds a call to an Android logging API inside the flow crate, behind a check for
   the Android target. It compiles and works on Android. What has been lost, and which check
   from §2.5 would catch it?
2. Why does the desktop build matter for a library that never ships on desktop?
3. Each platform team used to pin its own version of a shared networking library. List three
   ways that drifted, and explain how one workspace with one lockfile removes each.
4. Design the camera seam for a document-scanning core. What goes in the trait, and what
   deliberately doesn't?
5. Two platforms differ in one small behaviour: iOS must make a certain UIKit call on the main
   thread. A teammate puts a branch for it in the runner. Argue for moving it behind a seam,
   and say what the seam would look like.

(Answers in [`08-exercises.md`](08-exercises.md).)
