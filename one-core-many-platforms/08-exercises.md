# 8. Exercises — worked answers

Answers to every **Check yourself** question, worked rather than stated, then some things to
try and questions for going deeper.

## File 01 — Foundations

**1.** The library can be correct and still be given different inputs:

- **The platform supplies the value.** The library takes the timestamp as an argument, and each
  platform's wrapper chose what to pass: Android passed device uptime, the others wall-clock
  time. The binding, not the library, drifted.
- **Different versions or features.** Android might run a different commit of the library, or
  build it with a different feature switched on.

Either way, "we share the library" told nobody what each platform actually sent.

**2.** For: the missing timeout came from one place, so one fix in the library fixes all three
platforms, and one test proves it. Against: sharing spread one mistake to every platform at once,
and nobody on any platform team wrote the code, so nobody noticed it missing. Sharing
concentrates both bugs and fixes; it doesn't remove the need to review and test the shared part.

**3.**

- **Retry policy for failed uploads:** share. It's behaviour that must match, and it's exactly
  the kind of thing that drifted.
- **Requesting camera permission:** keep native, behind a seam. The APIs and the user-facing
  rules differ per platform; the shared flow asks "do we have permission?" and gets an answer.
- **Whether manual entry is offered:** share. It drifted three ways in §1.1, one of which
  left users stuck.
- **How the result reaches the host:** shape shared, surface native. One outcome type
  underneath; a `suspend` function, an `async` function and a promise on top.

**4.** The shared part would be thin and the overhead fixed. A shared library needs a build that
produces it for both platforms, bindings in two languages, debugging across a language boundary,
and people who know the shared language. Dropbox found that overhead "more expensive than just
writing the code twice", and they were sharing much more. Date formatting and validators are
small, change rarely, and each platform has good native libraries for them. Write them twice,
and share a set of test vectors (inputs and expected outputs) so both implementations are
checked against the same cases.

**5.** One definition per key, owned by shared code: one name, one unit, documented with the key,
and the same for every platform. If a unit is unavoidable, put it in the name
(`sampling_duration_ms`). Then the sampling duration can't be milliseconds on one platform and
seconds on another, and a threshold can't go by three names.

## File 02 — Layers and the dependency rule

**1.** The flow no longer builds without the Android crate, so it can't be built and tested on a
desktop runner, and the call is a seed for more platform-specific behaviour inside shared logic.
The checks that catch it: shared crates building for the desktop target in CI (the Android
dependency won't resolve there, or the code behind the check is never exercised), and a lint that
rejects raw target conditions in shared crates. The fix is a logging seam the platform layer
implements.

**2.** It's the proof that the shared layers have no platform dependencies, and it's where tests
run: on developers' laptops and on CI machines, fast, with no device. Without it, every test of
the flow would need an emulator or a phone.

**3.** Three ways pins drifted, and how one lockfile removes each:

- **Different commits.** Each platform took fixes on its own schedule. With one lockfile there is
  one version.
- **Different features.** A feature was on for two platforms and off for the third. One
  workspace builds shared crates with one feature set, and any platform difference is explicit
  and visible in one file.
- **Pins to commits that don't exist upstream.** Someone pinned a local or deleted branch. In one
  repository, the code is in the commit history, not pointed at.

**4.** What the core consumes: frames, each with a timestamp, its size and pixel format, and
orientation; a way to start and stop the stream; a way to ask for a still at higher resolution;
and the few controls the flow actually uses (torch on or off, perhaps focus at a point). What
stays out: every platform-specific knob (exposure modes, session presets, device-type
selection), the platform's buffer types, and threading. The adapter decides those. If a feature
needs a new control, add it to the trait when the flow needs it, not before.

**5.** A branch in the runner puts a platform fact into shared code: the runner now knows about
UIKit's threading. The next platform difference goes next to it, and the runner turns into a list
of platform cases. Behind a seam, the runner calls a platform port (`show_dialog`, `set_secure`,
whatever the operation is) and the iOS adapter queues the UIKit call onto the main queue in
order, without the runner waiting. The runner stays the same on every platform, and the iOS fact
lives in the iOS layer.

## File 03 — Crossing the boundary

**1.** JNI finds a field by its name and signature at run time. The Kotlin compiler doesn't know
native code reads the field, so the rename compiles, the native lookup fails at run time, and if
the native code ignores the failure the value is simply missing. (Code shrinkers that rename
fields cause the same failure in release builds only.) Ways to move the failure to build time:

- Don't read fields from native code. Pass values as arguments to the native function, or as one
  encoded message, so the compiler checks the call.
- Generate the binding from an interface description (UniFFI, for example), so both sides are
  generated from one definition and a rename regenerates both.
- At minimum, a test that runs every native lookup at start-up, so a broken name fails CI.

**2.** Because "never panics" is a claim about known inputs, and the boundary is where unknown ones
arrive: a server value nobody expected, a null string, a bug in a dependency. Without the catch,
the panic aborts the host's process, which is someone else's app. The caught panic becomes an
error value with a stage and a reference, is logged as a bug, and the session ends cleanly; the
state it left behind may be inconsistent, so don't carry on as if nothing happened.

**3.** It's wrong whenever the core didn't allocate the struct with the same allocator `free()`
uses, which in Rust is never guaranteed: a `Box` or an `Arc` has its own layout and allocator
rules (an `Arc` has reference counts in front of the data). The rule that avoids the question:
whoever allocates frees. The core exports a `result_free(ptr)` function and the Swift side calls
it, never `free()`.

**4.** At the end of the struct. Existing fields keep their position, type and meaning; you don't
reorder them, retype them or reuse one that went out of use (leave it in place and document it
as unused). An app compiled against the old header then reads the start of the struct exactly
as before and never looks at the new field.

**5.** Problems: it blocks the calling thread for a network round trip, which is often the main
thread, so the UI freezes and an ANR becomes possible; it holds a thread for the whole wait; and
it can't be cancelled. Redesign: the Kotlin API is a `suspend` function. The native call starts
the request on the core's own worker and returns at once; the result comes back through a
callback (or a completion the coroutine resumes on), and cancelling the coroutine sends a cancel
into the core.

## File 04 — A core without I/O

**1.** Every test involving expiry needs real time to pass, or tricks to fake the system clock,
and tests become slow and flaky. Time should enter as an argument: each call to `update`
receives `now`, stamped by the runner. Tests pass whatever time they want, and a deadline that's
30 seconds away takes no time at all to reach.

**2.** The flow never waits, sleeps or blocks, and never needs a second thread. It's called with
an input, returns effects, and returns control. That's exactly the shape the browser's single
thread and event loop need. The web runner performs effects with `fetch` and browser timers and
calls the flow when they complete, and the flow is the same code that runs on Android and iOS.

**3.** Against, for this SDK: the work is a few sequential requests and heavy computation, so a
reactor has little to wait on; the runtime adds threads per session, binary size and a second
scheduler beside the UI toolkit's; and the web build couldn't use most runtimes anyway. The state
machine already gives sequential logic and cancellation through effects and operation ids. They'd
be right for a server, or a client, juggling hundreds of concurrent connections and streams,
where waiting efficiently on lots of I/O is the main problem.

**4.** The runner was polled from the UI thread's event handler. While that thread was compiling
shaders, nothing polled the runner: network replies sat unprocessed, timers didn't fire, and the
next request wasn't sent. Moving the runner to its own thread only changed who calls it and how
the UI reads results (an inbox and a snapshot). The flow had never touched a thread, a clock or a
socket, so it didn't know or care which thread called it.

**5.** State: when the failure happens, the flow records the toast and a deadline,
`retry_at = now + 3 s`, and `next_deadline()` includes it. Effects: none for the timer itself;
the screen shows the toast through `view()`. Events: the runner arms its one timer for the
earliest deadline and, when it fires, sends a tick. On the tick with `now >= retry_at`, the flow
clears the toast and returns the effect that starts the retry (an `Api` call, say). Test: create
the flow with a manual clock, feed the failure, assert the toast, advance the clock by 3 s, send
a tick, and assert the toast is gone and the retry effect came out. No waiting.

## File 05 — Testing without devices

**1.** It can test the camera plumbing: frames arrive, the pipeline runs at the rate, nothing
leaks, start and stop work. It can't test anything that depends on content: detection, quality
checks, capture decisions, the flow's progress through capture. For those, replay recorded clips
of real captures (including failures recorded in the field), plus still images for specific
cases.

**2.** So the two can't drift apart silently. If the stub's tests and the client's tests each had
their own expected bytes, either side could change its encoding, update its own fixtures, and
still pass while the two no longer agree. With one set of byte-exact fixtures, a change on either
side fails a test on that side.

**3.** The real server presumably accepts one spelling. A forgiving stub lets a client that sends
the wrong one pass every test and fail in production. A stub is only useful if it's as strict as
the server; anything it forgives is a bug it hides.

**4.** For example:

- **A timeout or a hang:** catches a client with no request timeout, which all three legacy SDKs
  were.
- **A garbage or HTML body with an error status:** catches a client that assumes every error
  body parses, the kind of crash the survey found.
- **A response dropped after the server committed:** catches a client that retries a
  non-idempotent step blindly and does it twice, or gives up and leaves the server and the client
  disagreeing about where the session is.
- **A blocked session:** catches a client that can't detect a specific error code, as the
  Android SDK couldn't at some steps.

**5.** Three likely places:

- **The contract changed.** The real server has moved on since the fixtures were written: a new
  field, a changed code. Regenerate the fixtures from the current production contract and keep
  the stub tracking the server's source.
- **A quirk the stub doesn't model.** Middleware order, a header the proxy adds, a firewall
  page. Add it to the stub, with a fixture.
- **Environment, not contract.** TLS, DNS, a proxy, clock skew, real credentials. Those aren't a
  stub's job; cover them with a small set of staging tests, and record what the first one taught
  you.

## File 06 — The public API

**1.** A thrown error is a second path that the type system mostly doesn't show. Hosts forget it,
catch too broadly, or handle it on one platform and not another. One return value of a closed
type puts every ending in the same place, and in Kotlin and Swift the compiler forces a `when` or
`switch` to cover every case. It also means the same thing on all three platforms, which the
legacy SDKs didn't manage.

**2.** `lifecycleScope` is cancelled when the activity is destroyed, and a rotation (or any
configuration change the app doesn't handle) destroys and recreates the activity. Cancellation
means close, so every rotation ends the session. In the docs: state that the session must be
started from `viewModelScope` (or another scope that survives configuration changes) and why. In
the sample app: start it from a ViewModel, so the copied code is right.

**3.** "Call the SDK's interrupted-outcome method when your app starts. If a session's process
died before its outcome reached you, it returns a process-death error once; otherwise nothing.
The session can't resume; start a new one with a new token." The marker is deleted first so the
two failure windows err safely. Deleted then posted: a death between the two loses the outcome,
and the host sees nothing. Posted then deleted: a death between the two would leave the marker,
and the next launch would report a process death for a session whose outcome the host already
received. A missing report is better than a false one.

**4.** The cache was keyed by model, not by the key that unlocked it. The first session's key
decrypted the models into the process-wide cache. The second session, which might have had a
different key or none that should have unlocked them, found them already decrypted and used them.
Access to the models depended on what had run earlier in the process, not on the current
session's authority. With the store owned by an explicit handle and keyed by model and key
fingerprint, each session gets only what its own key unlocks.

**5.** It must be additive and optional: old clients must work if they ignore it, so it can't
change the meaning of existing fields, and no existing client behaviour can depend on it being
absent. The stub implements it exactly as the server does, the byte-exact fixtures are
regenerated to include it, and a scenario covers both an old client ignoring it and a new client
using it.

## Things to try

1. **Find the drift in two of your own clients.** Pick one feature that exists on two platforms,
   list every timer, retry, limit and error message in each, and put them side by side in a
   table.

2. **Draw your layers and check them.** For a cross-platform project you know, list the crates or
   modules, draw the dependencies, and find any that point up. Then try to build the shared ones
   for a desktop target.

3. **Turn one async function into a state machine.** Take a function that awaits two network
   calls with a timeout and rewrite it as `update(now, input) -> effects`. Write a test that runs
   the timeout path without waiting.

4. **Abort a host from Rust.** Export an `extern "C"` function that panics, call it from a small C
   or Swift program, and watch the process end. Then wrap the body in `catch_unwind` and return an
   error code instead.

5. **Make a stub strict.** For an API you call, write a stub that rejects anything the real
   server would reject, and see how many of your client's tests still pass.

## Questions worth asking me

- "Here's our module graph. Which dependencies point the wrong way, and how do we untangle them?"
- "Should we share the UI too, or only the logic? Here's what our app does."
- "Design the FFI surface for our core: here are the calls the host needs."
- "How do we generate Kotlin and Swift bindings, and what do we lose compared with hand-written
  ones?"
- "Convert this coroutine-based flow into a sans-I/O state machine."
- "What scenarios should our stub backend have, given these production incidents?"
- "Our SDK has global singletons. Which can stay, and how do we enforce that?"
- "How do we evolve the backend contract without breaking clients already in the field?"
