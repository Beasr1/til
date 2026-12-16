# 3. Crossing the boundary

Shared code in one language has to be called from Kotlin, Swift and JavaScript. Every call
crosses a foreign function interface (FFI), where two languages with different ideas about
memory, errors and types meet, and the compiler on each side can see only its own half. Bugs
at this boundary are a class of their own. This chapter covers the three common boundaries,
the ways they fail, and the rules that keep them small and safe.

## 3.1 Three boundaries

| Platform | Boundary | How the two sides find each other |
|---|---|---|
| Android | **JNI** (Java Native Interface) | Native functions registered by name and signature; native code looks up Java classes, methods and fields by name |
| iOS | **C ABI** | The core exports plain C functions; a C header describes them to Swift |
| Web | **WebAssembly + JS glue** | The core compiles to wasm; generated JavaScript wraps its exports |

On every one, only simple types cross natively: integers, floats, pointers, and on the web
numbers. Strings, structs, lists, errors and callbacks have to be encoded by the binding, and
that encoding is where most of the bugs are.

Tools generate most of it, and that's preferable to writing it by hand. For C headers,
cbindgen "creates C/C++11 headers for Rust libraries which expose a public C API", and its
authors' case for generating them: hand-written headers are "much more likely to be error-prone
than machine-generated headers that are based on your actual Rust code"
([cbindgen](https://github.com/mozilla/cbindgen)). On the web, wasm-bindgen exists for
"Facilitating high-level interactions between Wasm modules and JavaScript"
([wasm-bindgen](https://github.com/rustwasm/wasm-bindgen)). UniFFI goes further and "automatically
generates foreign-language bindings targeting Rust libraries", with "full support for Kotlin,
Swift and Python" ([UniFFI](https://mozilla.github.io/uniffi-rs/latest/)).

```mermaid
flowchart LR
    K["Kotlin"] --> JNI["<b>JNI</b><br/>functions registered by name and signature,<br/>Java fields looked up by name"]
    S["Swift"] --> HDR["a C header<br/><i>cbindgen generates it</i>"] --> CABI["<b>C ABI</b><br/>plain C functions"]
    J["JavaScript"] --> GLUE["generated JS glue<br/><i>wasm-bindgen</i>"] --> WASM["<b>WebAssembly</b>"]
    JNI --> CORE["<b>the shared core</b>"]
    CABI --> CORE
    WASM --> CORE
    UNI["UniFFI: generated bindings<br/>for Kotlin and Swift"] -.-> K
    UNI -.-> S
    CORE -.-> ENC["only integers, floats and pointers<br/>(numbers on the web) cross natively.<br/>Strings, structs, lists, errors and callbacks<br/>are encoded by the binding:<br/><b>where most of the bugs are</b>"]

    style ENC fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 3.2 How bindings fail

The survey of the three legacy SDKs from [file 01](01-foundations.md) catalogued what had gone
wrong at their boundaries:

| Failure | In the survey | Mechanism |
|---|---|---|
| A rename breaks a field | Native code read Kotlin objects' fields by their backing-field names, so renaming one breaks the read at run time with nothing at compile time to warn | JNI finds fields at run time "by its name and signature" ([JNI spec, GetFieldID](https://docs.oracle.com/en/java/javase/21/docs/specs/jni/functions.html)); the Kotlin compiler doesn't know native code depends on the name |
| A stale header | Swift compiled against a pre-built header older than the library | The header and the library are separate artefacts that can come from different builds |
| A panic kills the host app | Unexpected values from the server, a null string, an unknown enum value: the core panicked and the process ended | An uncaught panic at an FFI boundary aborts the process |
| Memory freed the wrong way | A handle allocated as one kind of pointer was freed as another | Ownership rules don't cross the boundary; each side must agree by convention |
| Errors flattened to strings | Some calls threw plain strings, so the platform code couldn't detect one specific error and took the wrong path | The binding chose the easiest encoding for errors |

The panic row is worth a closer look. Since Rust 1.81, "the non-unwind ABIs (e.g., "C") will
now abort on uncaught unwinds"
([Announcing Rust 1.81.0](https://blog.rust-lang.org/2024/09/05/Rust-1.81.0/)): a panic that
reaches an `extern "C"` function ends the process. For a library, the process is someone else's
app.

## 3.3 Rules for a boundary

**Keep it narrow.** The fewer functions and types cross, the fewer encodings can go wrong. The
SDK in this course exposes, at its core, a handle, a call that starts a session and delivers
one outcome, and a call that releases memory. The rich interaction (screens, taps, camera
frames) stays inside the shared code, which is possible because it shares the UI too.

**Errors are values.** Every exported function returns a result type, never a thrown string. A
structured error (a stage, a kind, a server code, a reference for support) survives the
crossing; a message string doesn't, because nobody can match on it reliably.

**Catch panics at every entry point.** Wrap each exported function's body so a panic becomes an
error value instead of an abort. In Rust that's `std::panic::catch_unwind`; JNI helper crates
often provide a wrapper that does it. Then treat every caught panic as a bug to fix, because
the state behind it may be inconsistent.

```mermaid
flowchart TD
    IN["an unexpected value from the server:<br/>a null string, an unknown enum value"] --> P["the core panics"]
    P --> Q{"caught at the<br/>entry point?"}
    Q -->|no| AB["reaches an extern #quot;C#quot; function:<br/>since Rust 1.81, <b>the process aborts</b><br/><i>and the process is someone else's app</i>"]
    Q -->|"yes: catch_unwind"| EV["<b>an error value</b><br/>crosses the boundary instead"]
    EV -.-> FIX["still a bug to fix:<br/>the state behind it may be inconsistent"]

    style AB fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style EV fill:#1b4332,stroke:#95d5b2,color:#fff
    style FIX fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

**One owner per allocation.** Whatever allocates memory frees it. If the core hands out a
pointer, it also exports the function that frees it, and documents which one. Never free on
the other side, and never free a pointer as a different type than it was created as. The
[Rust course, file 09 §9.6](../rust/09-calling-c.md#96-whoever-allocates-must-free) works
through the same rule from the Rust side of a C library.

**Generate the glue from the source of truth.** Headers from the Rust code, bindings from an
interface description. A generated header can't be stale if it's regenerated in the same build
that produces the library.

**Only add to a published layout.** When a C struct is part of the public interface, a new
field goes at the end and old fields keep their meaning, so an app compiled against the old
header still reads the struct correctly. The SDK added a support reference to its outcome
struct this way, and kept an unused field rather than reusing it.

## 3.4 Threads at the boundary

The boundary is also where threading assumptions meet. Two of the legacy SDKs' start functions
blocked the caller's thread through two network round trips, usually the host's main thread
(see the [on-device performance course, file 07](../on-device-performance/07-the-main-thread.md)).
And each JNI call that waited on asynchronous work inside the core held a worker thread while
it waited.

Rules that follow:

- **No exported call blocks on I/O.** Long work is asynchronous on the platform side: a Kotlin
  `suspend` function, a Swift `async` function, a JavaScript promise. The core does the work on
  its own threads ([file 04](04-a-core-without-io.md)).
- **Say which thread calls back.** Results reach the host on one documented thread, usually
  the main one.
- **Platform calls that need a specific thread go through the platform layer.** iOS's UI calls
  must run on the main thread; the platform layer queues them there, and the core never
  assumes it's on it.

```mermaid
sequenceDiagram
    participant H as Host's main thread
    participant SDK as SDK
    participant S as Server
    rect rgba(255, 143, 163, 0.18)
    Note over H,S: two legacy SDKs: start blocks the caller's thread
    H->>SDK: start
    SDK->>S: round trip 1
    S-->>SDK: reply
    SDK->>S: round trip 2
    S-->>SDK: reply
    SDK-->>H: returns
    Note over H: stuck through both round trips
    end
    rect rgba(149, 213, 178, 0.18)
    Note over H,S: the rules: no exported call blocks on I/O
    H->>SDK: start, as a suspend function, async function or promise
    Note over H: free while it waits
    SDK->>S: requests, on the core's own threads
    S-->>SDK: replies
    SDK-->>H: the result, on one documented thread
    end
```

> **Teacher's aside.** People design the boundary last, as plumbing, and end up exporting the
> core's internal API function by function. Design it first, as a product: the smallest set of
> calls a host needs, with errors as values and one owner for every allocation. Everything you
> keep off the boundary is a class of bug you never have to debug across two languages.

## Check yourself

1. A Kotlin developer renames a field in a data class that native code reads. Nothing fails to
   compile, and a value stops appearing in requests. Explain the mechanism, and two ways to make
   this fail at build time instead.
2. Why is `catch_unwind` at every exported function necessary even if the core "never panics"?
   What should happen to the caught panic?
3. The core returns a pointer to a result struct. The Swift side frees it with `free()`. Under
   what conditions is that wrong, and what's the rule that avoids the question?
4. You need to add a field to a C struct that host apps already read. Where does it go, and
   what must you not do with existing fields?
5. A JNI function starts a network request and waits for its response before returning. Name
   two problems, and redesign the call.

(Answers in [`08-exercises.md`](08-exercises.md).)
