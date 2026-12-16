# 4. A core without I/O

The drift table in [file 01](01-foundations.md#11-the-problem-drift) was mostly timers,
retries and error handling: logic tangled with I/O and threads, written three times on three
concurrency models. To write that logic once, it has to stop depending on any of them. Android
has coroutines and threads, iOS has dispatch queues and Swift concurrency, and the web has one
thread and an event loop. Logic that does no I/O runs on all of them. This chapter shows how.

## 4.1 Sans-I/O

The idea has a name from the Python networking world: sans-I/O. Such a protocol
implementation "contains no code that does any form of network I/O or any form of asynchronous
flow control"; it is "defined entirely in terms of synchronous functions returning synchronous
results" ([Sans-I/O, How to](https://sans-io.readthedocs.io/how-to-sans-io.html)). The payoff
is given in one word, "reusability": such libraries "allow for reuse by other code regardless of
their I/O decisions" ([Sans-I/O](https://sans-io.readthedocs.io/)). And testing gets easy: "it
becomes extremely simple to write tests that validate the correctness of the implementation",
with "no risk of non-determinism in the tests" (How to, above).

Gary Bernhardt's screencast "Functional Core, Imperative Shell" (2012) describes the same split
for application code: decisions in a pure core, effects in a thin shell around it.

## 4.2 The flow as a state machine

Applied to a whole user-facing flow, sans-I/O gives a state machine that takes inputs and
returns the effects it wants performed:

```rust
impl Flow {
    fn new(start: Start, now: Now) -> (Flow, Vec<Effect>);
    fn update(&mut self, now: Now, input: Input) -> Vec<Effect>;
    fn view(&self) -> Screen;                   // what the UI should show
    fn next_deadline(&self) -> Option<Instant>; // the earliest timer it needs
}

enum Input { Intent(Intent), Event(Event) }     // taps from the UI; results from the runner
enum Effect {
    Api { op: OpId, call: ApiCall },            // send this request, tell me the answer
    Camera(CameraCmd), Vision(VisionCmd),
    Cancel(OpId),                               // stop that request
    Log(LogEvent),
    Finish(Outcome),                            // exactly once
}
```

That's a simplified version of the SDK's real interface. Three properties matter:

- **It never performs I/O.** It asks for a request by returning `Effect::Api` and learns the
  answer when an `Event` arrives later, tagged with the same operation id.
- **Time is an argument.** Every call receives `now`. The flow never reads a clock, so a test
  controls time completely.
- **Deadlines are data.** Session expiry, capture timeouts, gesture windows, "retry in 3 s"
  toasts: the flow keeps each as a timestamp in its state, and `next_deadline` returns the
  earliest. The runner arms one timer for it and sends a tick when it fires. There are no timer
  handles to cancel or leak, and a test just advances a manual clock and ticks.

```mermaid
flowchart LR
    UI[UI] -->|intents| F[Flow<br/>pure]
    F -->|screen| UI
    F -->|effects| R[Runner]
    R -->|events: results,<br/>ticks| F
    R --> N[Network]
    R --> C[Camera, ML, NFC]
    style F fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 4.3 The runner

The runner is the imperative shell. It owns the threads and the I/O: it executes each effect
(a request on a network worker thread, a frame into an ML worker, `fetch` on the web) and feeds
results back as events. It's the only layer above the core with threads.

One request, and one deadline, through that loop:

```mermaid
sequenceDiagram
    participant UI
    participant F as Flow (pure)
    participant R as Runner
    participant N as Network
    UI->>F: update(now, Intent)
    rect rgba(149, 213, 178, 0.18)
    F-->>R: an Api effect, with an op id
    R->>N: the request, on a network worker thread
    N-->>R: the reply
    R->>F: update(now, Event), tagged with the same op id
    Note over F: never performed the I/O itself
    end
    F-->>UI: view(), the screen to show
    F-->>R: next_deadline(), the earliest timer it needs
    R->>R: arm one timer
    R->>F: a tick, when it fires
```

Keeping I/O out of the flow has a security benefit too. The session token and custom headers go
to the runner's network worker and never enter the flow, so nothing that logs or snapshots the
flow's state can leak them.

## 4.4 No async runtime

The SDK chose not to use an async runtime at all. Its reasons, from the decision record: "ML is
CPU/GPU-bound and network is a few sequential requests, so a reactor buys nothing", and a
runtime "would add a runtime thread per session, size and a second scheduler beside" the UI
toolkit's own.

That's a judgement about this workload, not a rule. An async runtime earns its place when
there's a lot of concurrent I/O to wait on, such as a server with thousands of connections. A
mobile flow with a few requests in sequence and heavy computation doesn't have that problem, and
the web build has neither threads nor most runtimes anyway. The state machine gives the
benefits people want from `async` (sequential-looking logic, cancellation) through effects and
operation ids instead.

## 4.5 Moving the runner

At first the runner and the flow ran on the UI thread, polled from the UI toolkit's event
handler. On a 2019 mid-range phone, the first launch spent 4.5 seconds compiling shaders on
that thread, and the session stalled with it: network replies, timers and the next request all
waited for the UI thread.

The fix moved the flow and the runner to their own thread, an actor with one inbox. The UI
sends intents into the inbox; after each batch the actor publishes an immutable snapshot of
what to show and wakes the UI, which reads it with one atomic load and no lock. One detail
keeps it coherent: the UI only accepts a snapshot that has taken in every intent it sent, so it
never draws a state older than its own taps.

```mermaid
flowchart LR
    subgraph BEFORE["at first: flow and runner on the UI thread"]
        direction TB
        SC["first launch, 2019 mid-range phone:<br/>4.5 s compiling shaders"] --> UT["the UI thread<br/><i>polls the flow and runner from<br/>the UI toolkit's event handler</i>"]
        UT --> ST["<b>the session stalls</b><br/>network replies, timers and the<br/>next request all wait"]
    end
    subgraph AFTER["the fix: an actor on its own thread"]
        direction TB
        UI2["UI thread"] -->|"intents"| IN[("one inbox")]
        IN --> ACT["<b>actor thread</b><br/>flow + runner"]
        ACT -->|"after each batch: an immutable<br/>snapshot, then wake the UI"| UI2
    end
    ACT -.-> CO["the UI reads it with one atomic load,<br/>no lock, and accepts only a snapshot<br/>that has taken in every intent it sent"]
    AFTER -.-> FL["<b>the flow didn't change</b><br/>it never knew which thread it ran on"]

    style ST fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style ACT fill:#1b4332,stroke:#95d5b2,color:#fff
    style FL fill:#1b4332,stroke:#95d5b2,color:#fff
```

Measured on a Mac, the UI thread's time in the session's calls fell from a median of 41 µs
(p95 about 240 µs) to 14 µs (p95 19 µs). On the web, which has no threads, the same actor runs
on the page's thread, handling each message at once.

The move was a change to the runner and the UI adapter only. The flow didn't change, because it
never knew which thread it ran on. That's the sans-I/O design paying off a second time.

## 4.6 Replay

A pure flow plus a record of its inputs is a reproducible session. The SDK records every intent
and event in a session journal. Replaying a journal through the flow gives the same effects in
the same order. Running one deterministic session both ways, polled directly and through the
actor, produced byte-identical records except for the session's random key exchange, which
differs between any two runs by design.

That turns field bugs into tests: record the session where it went wrong, replay it on a laptop,
fix, and keep the journal as a regression test.

> **Teacher's aside.** People see the effects-and-events style as ceremony compared with writing
> `let reply = api.send(req).await`. The ceremony is the point. Writing time, I/O and
> cancellation as explicit data puts them where tests can reach them, and those are exactly the
> things the three hand-written SDKs disagreed about: timeouts, retries, what happens when two
> things race. Code that `await`s inline hides them inside a runtime.

## Check yourself

1. A function in the flow calls the system clock to check whether the session has expired. What
   becomes hard to test, and how should time enter instead?
2. Why does a sans-I/O flow make the web port easier, given that the browser gives you one
   thread?
3. A teammate proposes adding an async runtime so the flow can await network calls directly.
   Make the case against for this SDK, and describe a project where they'd be right.
4. A 4.5-second shader compile on the UI thread stalled the session's network replies. Explain
   why, and why moving the runner to its own thread didn't require changing the flow.
5. Design a "retry in 3 seconds" toast in this model: what's in the flow's state, which effects
   and events are involved, and how a test checks it without waiting three seconds.

(Answers in [`08-exercises.md`](08-exercises.md).)
