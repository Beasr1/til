# 7. Glossary

Reference, not reading. Each entry points to the chapter that explains it.

## The model

| Term | Meaning | File |
|---|---|---|
| **Drift** | The same product behaving differently per platform, through many small local choices | [01 §1.1](01-foundations.md#11-the-problem-drift) |
| **Host app** | The app that embeds the SDK; its developers are the SDK's users | [01 §1.5](01-foundations.md#15-the-model) |
| **Core** | Shared code with no UI and no platform dependencies | [01 §1.5](01-foundations.md#15-the-model) |
| **Flow** | The product's behaviour as a pure state machine | [01 §1.5](01-foundations.md#15-the-model), [04 §4.2](04-a-core-without-io.md#42-the-flow-as-a-state-machine) |
| **Runner** | The code that performs the flow's effects: threads, I/O, timers | [04 §4.3](04-a-core-without-io.md#43-the-runner) |
| **Platform layer** | Per-platform code: embedding, permissions, packaging, bindings | [01 §1.5](01-foundations.md#15-the-model) |

## Layers

| Term | Meaning | File |
|---|---|---|
| **Dependency rule** | A layer depends only on the layers below it | [02 §2.1](02-layers-and-the-dependency-rule.md#21-dependencies-point-down) |
| **Hexagonal architecture** | Cockburn's design for an application testable apart from its devices and databases | [02 §2.1](02-layers-and-the-dependency-rule.md#21-dependencies-point-down) |
| **Port** | An interface for "a purposeful conversation" with the outside | [02 §2.4](02-layers-and-the-dependency-rule.md#24-seams-are-traits) |
| **Adapter** | An implementation of a port for one device, platform or test | [02 §2.4](02-layers-and-the-dependency-rule.md#24-seams-are-traits) |
| **Seam** | A place where a dependency can be swapped without editing the code that uses it | [02 §2.4](02-layers-and-the-dependency-rule.md#24-seams-are-traits) |
| **Target condition** | A compile-time check for the platform being built; kept to a small named set | [02 §2.2](02-layers-and-the-dependency-rule.md#22-platform-code-only-at-the-edges) |

## The boundary

| Term | Meaning | File |
|---|---|---|
| **FFI** | Foreign function interface: one language calling another | [03](03-crossing-the-boundary.md) |
| **JNI** | Java Native Interface: how Java and Kotlin call native code and native code reaches back | [03 §3.1](03-crossing-the-boundary.md#31-three-boundaries) |
| **C ABI** | The calling convention and data layout of C, which most languages can call | [03 §3.1](03-crossing-the-boundary.md#31-three-boundaries) |
| **Binding** | The code that encodes types and errors across an FFI boundary | [03 §3.1](03-crossing-the-boundary.md#31-three-boundaries) |
| **cbindgen / wasm-bindgen / UniFFI** | Tools that generate C headers, JavaScript glue, or Kotlin and Swift bindings from Rust | [03 §3.1](03-crossing-the-boundary.md#31-three-boundaries) |
| **Unwind / abort** | A panic travelling up the stack / ending the process; a panic reaching a C-ABI function aborts | [03 §3.2](03-crossing-the-boundary.md#32-how-bindings-fail) |
| **Append-only layout** | Growing a published struct only at the end, keeping old fields' meaning | [03 §3.3](03-crossing-the-boundary.md#33-rules-for-a-boundary) |

## Without I/O

| Term | Meaning | File |
|---|---|---|
| **Sans-I/O** | Logic with no I/O and no asynchronous flow control, only synchronous functions | [04 §4.1](04-a-core-without-io.md#41-sans-io) |
| **Functional core, imperative shell** | Decisions in pure code; effects in a thin layer around it | [04 §4.1](04-a-core-without-io.md#41-sans-io) |
| **Intent / event** | An input from the UI / a result or tick from the runner | [04 §4.2](04-a-core-without-io.md#42-the-flow-as-a-state-machine) |
| **Effect** | Something the flow asks the runner to do: a request, a camera command, a log line, the outcome | [04 §4.2](04-a-core-without-io.md#42-the-flow-as-a-state-machine) |
| **Deadlines as data** | Timers kept as timestamps in state, with one runner timer for the earliest | [04 §4.2](04-a-core-without-io.md#42-the-flow-as-a-state-machine) |
| **Actor** | A thread with one inbox that handles messages one at a time | [04 §4.5](04-a-core-without-io.md#45-moving-the-runner) |
| **Snapshot** | An immutable copy of what the UI should show, published by the actor | [04 §4.5](04-a-core-without-io.md#45-moving-the-runner) |
| **Journal / replay** | A record of every input to the flow / running it again for the same effects | [04 §4.6](04-a-core-without-io.md#46-replay) |

## Testing

| Term | Meaning | File |
|---|---|---|
| **Test double** | "any kind of pretend object used in place of a real object for testing purposes" | [05 §5.1](05-testing-without-devices.md#51-test-doubles) |
| **Dummy, fake, stub, spy, mock** | Unused placeholder; working shortcut implementation; canned answers; a stub that records; an object with expectations | [05 §5.1](05-testing-without-devices.md#51-test-doubles) |
| **Stub backend** | A server implementing the production contract exactly, with scenarios, for tests | [05 §5.3](05-testing-without-devices.md#53-a-stub-backend-with-exactly-the-production-contract) |
| **Contract** | Everything a client can observe of a server: routes, payloads, encodings, errors, quirks | [05 §5.3](05-testing-without-devices.md#53-a-stub-backend-with-exactly-the-production-contract) |
| **Golden vector** | A stored, byte-exact expected output | [05 §5.4](05-testing-without-devices.md#54-layers-of-tests) |
| **Fault injection** | Making a dependency fail on purpose, at a chosen point | [05 §5.3](05-testing-without-devices.md#53-a-stub-backend-with-exactly-the-production-contract) |

## The public API

| Term | Meaning | File |
|---|---|---|
| **Outcome** | The one value a session returns for every ending, errors included | [06 §6.1](06-the-public-api.md#61-one-value-for-every-ending) |
| **Process death** | The OS killing the app's process while a session is open | [06 §6.3](06-the-public-api.md#63-endings-the-host-never-sees) |
| **Explicit handle** | An object the host creates and owns, holding what would otherwise be global | [06 §6.4](06-the-public-api.md#64-no-hidden-globals) |
| **Drop-in replacement** | A new client that works against the existing backend unchanged | [06 §6.5](06-the-public-api.md#65-a-drop-in-replacement) |
