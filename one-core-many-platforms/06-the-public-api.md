# 6. The public API

The public API is the one part of a shared-core SDK that host developers see, and they see it
in their own language. It has to mean the same thing on every platform while looking native on
each. It's also the hardest part to change: every host app compiled against it. This chapter
covers how one SDK shaped its entry point, why it removed global state, and how it stayed a
drop-in replacement for the SDKs it replaced.

## 6.1 One value for every ending

The legacy SDKs reported the start of a session three ways (see the table in
[file 01 §1.1](01-foundations.md#11-the-problem-drift)): Android returned a result object,
iOS threw, and the web called the same callback it used for results. A host developer had to
handle errors in two places on each platform, and the places differed per platform.

The replacement has one entry point per platform that returns one value for every ending,
errors included, and never throws:

```kotlin
suspend fun runSession(config: SessionConfig): SessionOutcome   // Kotlin
```
```swift
static func runSession(_ config: SessionConfig) async -> SessionOutcome   // Swift
```
```js
await runSession(config, { signal })   // resolves to { status: ... }; never rejects
```

The outcome is a closed set: success, the specific failures, cancelled (with a reason),
expired, blocked (with when to retry), and an error carrying a stage, a kind, a server code if
any, and a reference for support. On Kotlin and Swift it's a sealed class and an enum, so the
compiler makes the host handle every case.

The reasoning: one shape underneath (the flow's single outcome) exposed once per platform, and
no exception path for a host to forget. Each platform still gets its own idiom: a `suspend`
function, an `async` function, a promise.

```mermaid
flowchart LR
    subgraph LEG["legacy: errors at start, three ways"]
        direction TB
        LA["Android: a result object"]
        LI["iOS: thrown"]
        LW["Web: the same callback as results"]
    end
    subgraph NEW["replacement: one value for every ending"]
        direction TB
        EP["runSession<br/>suspend · async · promise<br/><i>never throws, never rejects</i>"] --> OUT["<b>SessionOutcome</b>, a closed set:<br/>success · the specific failures<br/>cancelled, with a reason · expired<br/>blocked, with when to retry<br/>error: stage, kind, server code, support reference"]
    end
    LEG -.-> TWO["errors handled in two places,<br/>different places per platform"]
    OUT -.-> CMP["sealed class / enum:<br/>the compiler makes the host<br/>handle every case"]

    style TWO fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style OUT fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 6.2 Cancellation means close

Each platform has a native way to cancel waiting work: cancelling a coroutine, a Swift `Task`,
an `AbortSignal`. The SDK makes all three mean the same thing: close the session, dismiss the
UI, and return `cancelled(hostClosed)`.

⚠️ That has a consequence on Android. A coroutine launched in an activity's lifecycle scope is
cancelled when the activity is destroyed, and rotating the screen destroys the activity unless
the app handles configuration changes itself. So a host that starts the session from the
activity's scope closes it on every rotation. Launching from the ViewModel's scope avoids this:
a ViewModel "caches state and persists it through configuration changes", and its scope's
coroutines are "automatically canceled if the ViewModel is cleared"
([Android, ViewModel](https://developer.android.com/topic/libraries/architecture/viewmodel),
[Android, Kotlin coroutines with lifecycle-aware components](https://developer.android.com/topic/libraries/architecture/coroutines)).
A Swift `Task` doesn't die on rotation, so the same rule is safe there. The integration docs
have to say this, because the API alone can't.

```mermaid
flowchart TD
    L{"where does the Android host<br/>launch runSession from?"}
    L -->|"the activity's lifecycle scope"| ROT["the screen rotates:<br/>the activity is destroyed<br/><i>unless the app handles<br/>configuration changes itself</i>"]
    ROT --> CAN["the coroutine is cancelled:<br/><b>session closed, cancelled(hostClosed),<br/>on every rotation</b>"]
    L -->|"the ViewModel's scope"| VM["<b>survives configuration changes</b><br/>cancelled only when the<br/>ViewModel is cleared"]
    CAN -.-> DOC["the API alone can't say this:<br/>the integration docs have to"]

    style CAN fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style VM fill:#1b4332,stroke:#95d5b2,color:#fff
    style DOC fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 6.3 Endings the host never sees

Some endings happen when nobody is listening. On Android, the system can kill the app's process
while the session is open, and when the user returns, Android recreates the activity from saved
state; the session's keys and state are gone. The waiting coroutine died with the process, so
the outcome has nowhere to go.

The SDK writes a small marker file when a session's screen opens and deletes it just before the
outcome is handed over. On the next launch, a static call on the SDK reports a
process-death error once for a session whose process died, then nothing. The details are the
interesting part:

- The marker holds no token and no personal data, only what's needed to recognise it.
- A marker counts only if the process that wrote it is gone (its process id and start time no
  longer match a running process), so a second process of the same app can't mistake a live
  session for a dead one.
- The outcome is posted only after the marker is deleted. A death in that short window loses the
  outcome rather than reporting a false process death.

```mermaid
flowchart TD
    OPEN["the session's screen opens"] --> W["write a marker file<br/><i>no token, no personal data</i>"]
    W --> DEL["delete the marker"] --> POST["post the outcome"]
    W -.->|"the process is killed"| NEXT["next launch: a static call on the SDK"]
    NEXT --> Q{"marker found, and its writer's<br/>process id and start time<br/>match no running process?"}
    Q -->|yes| PD["<b>report a process-death error, once</b><br/>then nothing"]
    Q -->|"no: the writer is still running"| LIVE["a live session in another<br/>process, not a dead one"]
    DEL -.->|"death in this window"| LOST["the outcome is lost,<br/>rather than a false process death"]

    style PD fill:#1b4332,stroke:#95d5b2,color:#fff
    style LOST fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

The general lesson: list every way a session can end, including the ones where the host's code
isn't running, and decide what the host learns about each.

## 6.4 No hidden globals

Shared code tends to grow process-wide state: a global model cache, a global thread pool, a
global logger, a singleton client. The SDK removed all of it in favour of an explicit handle,
an `Sdk` object the host creates and keeps, which owns the logger, the clock and the model store.
Sessions start from it and hold a reference to it.

The decision record lists what the globals had broken:

| Global state | What went wrong |
|---|---|
| A process-wide model cache | A second session reused models that a first session's key had unlocked, breaking the security model |
| A process-wide GPU policy | The first caller's choice was pinned for the life of the process |
| A process-wide UI context | Only one UI session per process |
| All of the above | Tests depended on the order they ran in |

The few exceptions that stay process-wide (a GPU runtime that can't be torn down, for instance)
are listed in an allowlist with a reason each, and a CI check fails on any global not in it. The
same pattern from [file 02 §2.5](02-layers-and-the-dependency-rule.md#25-enforcing-the-rules):
a rule a machine checks.

An explicit handle also answers questions a host will ask: what's shared between sessions
(whatever the handle owns), when memory is freed (when the handle is dropped, or when the host
asks it to release; see the [on-device performance course, file 08 §8.2](../on-device-performance/08-memory.md#82-giving-memory-back-when-asked)),
and what a test needs to set up (a handle with fakes).

## 6.5 A drop-in replacement

The new SDK had to work against the existing backend, unchanged, while the legacy SDKs kept
running during their deprecation. The decision: the backend contract stays exactly as it is,
"No deviations in routes, payloads, crypto, encodings or error codes". The stub backend from
[file 05](05-testing-without-devices.md) enforces it.

On the host side, the new entry point sits beside the legacy one on every platform. The legacy
API is deprecated in the first release and removed only in a major version, so hosts move on
their own schedule, and the legacy calls map onto the same machinery underneath.

When the contract does need to grow, the safe way is the one from
[file 03 §3.3](03-crossing-the-boundary.md#33-rules-for-a-boundary): add, never change. A new
optional field that an old server ignores, or a new mode the client requests explicitly, keeps
old clients and old servers working.

> **Teacher's aside.** People treat a public API as a list of functions. For an SDK it's mostly
> a list of promises: what you get back in every case, what cancelling does, what happens if the
> process dies, what's shared between two sessions. The functions are the easy part. Write the
> promises down, and make the types enforce as many of them as they can.

## Check yourself

1. Why is "returns one value for every ending and never throws" better for host developers than
   throwing on errors, even in languages where exceptions are normal?
2. An Android host launches `runSession` from `lifecycleScope`, and users report the session
   closing at random. What's happening, and what do you change in the docs and the sample app?
3. A host app asks: "if our process is killed during a session, how do we find out?" Answer
   it, and explain why the marker is deleted before the outcome is posted rather than after.
4. Explain how a process-wide model cache broke the security model when two sessions ran one
   after the other.
5. The backend team wants to add a field to a response. Under the drop-in rule, what must be
   true of the field, and what has to change in the stub and its fixtures?

(Answers in [`08-exercises.md`](08-exercises.md).)
