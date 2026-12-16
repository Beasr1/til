# One Core, Many Platforms — Sharing Code Across Android, iOS and the Web

A course on building one product for several platforms from one shared core: why separately
written clients drift apart, what belongs in shared code and what must stay native, how to keep
the layers apart, how to cross the language boundary safely, how to write the product's
behaviour once as a state machine that does no I/O, how to test all of it without devices, and
how to shape a public API that means the same thing in Kotlin, Swift and JavaScript.

**This is reference learning material.** It's about architecture for cross-platform clients and
SDKs, not about any particular product. The running case is one identity-verification SDK that
replaced three separately written SDKs (Android, iOS, web) with one core in Rust and a thin layer
per platform; it's described generically and labelled "one SDK".

I wrote this as a teacher, not as a peer. That means:

- I explain things you might already know. Skim if so.
- Why before how: the problem first, then the structure that answers it.
- Every chapter ends with **Check yourself** questions. Answers are in [08-exercises.md](08-exercises.md).
- Facts about the case come from its survey of the legacy SDKs and its design records, written
  in late 2026. The measurements are few and labelled where they appear.

Examples are in Rust, Kotlin, Swift and JavaScript, but the structure applies to a shared core
in C++, Go or Kotlin Multiplatform too. It assumes you've built a mobile or web client. It links
to the [Rust course](../rust/README.md) for FFI memory ownership (file 03), the
[binary-size course](../binary-size/README.md) for what a shared core costs in size
(file 01) and the [on-device performance course](../on-device-performance/README.md) for the
main thread (file 03) and memory release (file 06).

## The primary sources

| Source | What it settles | Link |
|---|---|---|
| **Dropbox, The (not so) hidden cost of sharing code between iOS and Android (2019)** | The overhead of a shared core, from a team that stopped | <https://dropbox.tech/mobile/the-not-so-hidden-cost-of-sharing-code-between-ios-and-android> |
| **Alistair Cockburn, Hexagonal architecture** | Testing an application apart from its devices; ports and adapters | <https://alistair.cockburn.us/hexagonal-architecture/> |
| **Sans-I/O** | Protocol logic with no I/O and no async flow control; why it's reusable and testable | <https://sans-io.readthedocs.io/> |
| **Gary Bernhardt, Functional Core, Imperative Shell (2012)** | Pure decisions inside, effects outside | <https://www.destroyallsoftware.com/screencasts/catalog/functional-core-imperative-shell> |
| **JNI specification, Functions** | How native code finds Java fields and methods: by name and signature, at run time | <https://docs.oracle.com/en/java/javase/21/docs/specs/jni/functions.html> |
| **Announcing Rust 1.81.0** | A panic reaching a C-ABI function aborts | <https://blog.rust-lang.org/2024/09/05/Rust-1.81.0/> |
| **cbindgen, wasm-bindgen, UniFFI** | Generating C headers, JavaScript glue, and Kotlin and Swift bindings from Rust | [cbindgen](https://github.com/mozilla/cbindgen), [wasm-bindgen](https://github.com/rustwasm/wasm-bindgen), [UniFFI](https://mozilla.github.io/uniffi-rs/latest/) |
| **Martin Fowler, Mocks Aren't Stubs** | Test doubles: dummy, fake, stub, spy, mock | <https://martinfowler.com/articles/mocksArentStubs.html> |
| **Android, ViewModel and coroutines** | Which scopes survive a configuration change | [ViewModel](https://developer.android.com/topic/libraries/architecture/viewmodel), [Coroutines](https://developer.android.com/topic/libraries/architecture/coroutines) |

## Reading order

### Part 1 — The model (prerequisite for everything else)

| # | File | After this you can… |
|---|------|---------------------|
| 1 | [Foundations — why one core, and what it costs](01-foundations.md) | Explain where drift comes from, decide per concern what to share, and weigh drift against the overhead of sharing |
| 2 | [Layers and the dependency rule](02-layers-and-the-dependency-rule.md) | ⭐ Keep platform code at the edges, keep one version of everything, design seams as traits, and enforce it all with checks |

### Part 2 — The core

| # | File | After this you can… |
|---|------|---------------------|
| 3 | [Crossing the boundary](03-crossing-the-boundary.md) | Choose and generate bindings, avoid the five classic FFI failures, and keep blocking calls off the boundary |
| 4 | [A core without I/O](04-a-core-without-io.md) | ⭐ Write behaviour as a sans-I/O state machine with effects, run it from a runner on any thread model, and replay sessions |

### Part 3 — Around the core

| # | File | After this you can… |
|---|------|---------------------|
| 5 | [Testing without devices](05-testing-without-devices.md) | Replace hardware with fakes, build a stub backend that is exactly the contract, and put device testing where only devices help |
| 6 | [The public API](06-the-public-api.md) | Return one value for every ending, make cancellation mean one thing, report process death, remove globals, and stay drop-in compatible |

### Reference

| # | File | |
|---|------|--|
| 7 | [Glossary](07-glossary.md) | Look things up |
| 8 | [Exercises & answers](08-exercises.md) | Worked answers to every Check yourself, plus things to try |

## If you're short on time

- **Deciding whether to share code at all:** [file 01](01-foundations.md) §1.1, §1.3 and §1.4.
- **Starting a shared core:** [file 02](02-layers-and-the-dependency-rule.md), then
  [file 04](04-a-core-without-io.md) §4.2.
- **Debugging a crash or a missing value at the native boundary:** [file 03](03-crossing-the-boundary.md) §3.2–3.3.
- **Designing an SDK's entry point:** [file 06](06-the-public-api.md) §6.1–6.4.

## The one-paragraph summary of everything

Clients written separately per platform drift: the same specification produces different
timers, limits, error handling and configuration units, and even a shared library drifts when
each platform pins its own version or wraps it differently. A shared core removes most of that by
writing behaviour once and building it once per target, at a real cost: custom builds, bindings,
cross-language debugging, hiring and binary size, which Dropbox found more expensive than writing
their code twice. Share what must behave identically (protocol, crypto, the flow, data
processing); keep hosting and hardware native behind seams; express one public API idiomatically
per platform. Keep the layers apart with checked rules: dependencies point down, platform code
lives only at the edges, shared code builds for desktop so tests run without devices, one
workspace and lockfile give one version of everything, and seams are traits (Cockburn's ports and
adapters). Keep the FFI boundary narrow, return errors as values, catch panics at every entry
point (a panic reaching a C-ABI function aborts the host), let whoever allocates free, generate
bindings, only append to published layouts, and never block on I/O across it. Write the
behaviour as a sans-I/O state machine that takes time as an argument, keeps deadlines as data and
returns effects for a runner to perform, which makes it portable to any thread model (the web
included), lets the runner move threads without touching it, and makes sessions replayable.
Replace hardware with fakes and the backend with a stub that is exactly the production contract,
strict and quirky, sharing byte-exact fixtures with the client. Finally, give hosts one outcome
for every ending, make cancellation mean close, report endings they couldn't see (process death),
hold state in an explicit handle instead of globals, and change the backend contract only by
adding what old clients can ignore.

## How to use me

Ask anything, including:

- "Here's how our Android and iOS apps handle this feature. Where have they drifted?"
- "Should this logic live in the shared core or in each platform?"
- "Review our FFI surface: here are the exported functions."
- "Rewrite this async flow as a state machine with effects."
- "What should our stub backend's scenarios be?"
- "Is my mental model right? Here's what I think sans-I/O means…"

I'll add files here as we go if a topic earns its own page.
