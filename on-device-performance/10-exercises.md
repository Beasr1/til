# 10. Exercises — worked answers

Answers to every **Check yourself** question, worked rather than stated, then some things to
try on your own devices and questions for going deeper.

## File 01 — Foundations

**1.** Three problems with the plan:

- The laptop's 60 fps may be the display's refresh rate, not the code's limit. A frame rate
  capped by the display says nothing about headroom, so "180 fps on the laptop" may not even
  be measurable.
- The ratio between laptop and phone isn't a constant. §1.4's table has the same model ten
  times slower on the mid-range phone, and a rule (more threads) that helped on the laptop and
  made the phone four times slower. What limits the phone may not exist on the laptop: a
  thread pool fighting slow cores, a GPU-bound frame, a slow driver.
- Optimising where the problem isn't optimises the wrong thing. The laptop will show you the
  laptop's bottleneck.

The plan that works: measure on the phone, find its bound (§1.5), and set the target there
(33.3 ms a frame for 30 fps).

**2.** Because users notice long before Android complains. Apple's tools start reporting at
250 ms, and Apple's own wording is that "even a few hundred milliseconds can make people feel
that an app is unresponsive". During those 300 ms no taps are handled and nothing new is drawn:
at 60 Hz that's about 18 frames shown twice. The ANR is the point where Android offers to kill
the app, not the point where users start to mind.

**3.** Any two of:

- **Smoothness.** The worker threads compete with the UI and render threads for cores. On an
  asymmetric phone a fork-join is also as slow as its slowest piece, so frame times get more
  variable ([file 03](03-cores-and-threads.md)).
- **Sustained speed.** Every core busy means more heat. The phone throttles after a minute and
  the change can end up slower than before ([file 02 §2.3](02-measuring-on-real-devices.md#23-heat)).
- **Responsiveness.** If the main thread has to wait for a core, input handling is late.

And the throughput gain itself may not exist on the phone: file 03 measured all-cores as four
to six times slower than one thread for several models.

**4.** Probably GPU-bound: the CPU is done after 6 ms and the frame still takes 29. It could
also be waiting (on a camera frame, say), which is why you check. Next: measure GPU time per
frame, with timer queries or a forced-wait upper bound (file 02 §2.4). If GPU time tracks the
29 ms, use leave-one-out to find which layer costs it (file 02 §2.6). Optimising the 6 ms of CPU
work would change nothing.

**5.** The table puts the flagship at 48 ms for the document detector and the 2019 mid-range
phone at 206 ms, both on one thread. At 48 ms a feature looks fine; at 206 ms it misses a 30 fps
budget six times over. Everything you tune on the flagship tells you about the flagship. The
older phone also has a different core layout (file 03) and less memory (file 08), so it fails in
ways the flagship never shows you. A used mid-range phone costs less than one week of bug
reports from users who own one.

## File 02 — Measuring on real devices

**1.** The 45 ms build. A p99 gap of 90 ms at 30 fps means that about once every hundred frames
(every three seconds or so) the screen freezes for nearly three frame times, which people see.
The average hides it because fps counts frames: 1 % of frames being slow barely moves the count,
and the other 99 % look the same in both builds.

**2.** Neither thing anyone wants to know. With one run at 4× and nineteen at 1×, the mean is
(4 + 19) / 20 = 1.15× the warm time: too high for steady state, far too low for the first run.
Report them separately: the first (cold) run on its own, and the warm median with p95 from the
runs after warm-up, stating how many runs were dropped and the conditions (§2.7).

**3.** You measured how long the CPU took to record the command, not how long the GPU took to
run it; GPU work is asynchronous. Without timer queries, force a wait: call `glFinish` or wait
on a fence after the span and time until it returns. That's an upper bound (it includes idle
time and queuing, and the wait changes the pipelining), so label it as one. Or use leave-one-out:
frame time with the draw removed.

**4.** It measured a cool phone. Ten seconds isn't enough to heat it; the user's session is.
The new algorithm may draw more power, so it throttles sooner and settles lower than the old
one. Redesign: run for the length of a real session or longer (several minutes), start every
run from the same cool, idle state, on battery, and record temperature or thermal headroom
alongside throughput. Report throughput over time (first ten seconds, after one minute, after
five), not one number.

**5.** The 0.7 ms. The decision is "what do we gain by removing them?", and only the build
without the passes measures that. The 5.4 ms includes the instrumentation's own setup and
flushes. The 2.4 ms is a fair measure of the passes as a span, but removing them saves less,
because the GPU overlaps work. The single-span number is still useful when you can't remove
the work at run time: the fallback rule in file 05 §5.5 measures the blur that way.

## File 03 — Cores and threads

**1.** The join waits for every piece. Splitting a 2 ms operation across all cores wakes idle
cores, each paying its wake-up latency before it does anything. Some pieces land on cores with
a quarter of the fast core's capacity (249 against 1024 on the Flip7), so each takes about four
times as long as the same piece on the fast core. The operation ends when the slowest piece
ends. Add the synchronisation of the join itself, and the total easily exceeds the 2 ms one fast
core would have taken. On one thread, the scheduler moves the busy thread to a fast core and
none of those costs apply.

**2.** Read `cpu_capacity` on both phones, then time the workload with 1, 2, 3 and all threads on
the new one, warm medians. You'd expect the new phone to be more asymmetric (the Flip7 has four
classes of core, from 249 to 1024) so a pool of ten threads hands more pieces to slow cores and
wakes more of them. One thread is likely the fastest. The fix is a pool size chosen from the
topology, not the core count (§3.4).

**3.** `cpu_capacity` describes the hardware the code is running on, today. A list describes
the phones someone tested, when they tested them. Failure modes: a phone released after the
list was written gets the default (all cores) and runs slowly; a model name sold with different
chips in different markets gets the wrong entry; and nobody notices, because the list fails
silently on exactly the phones you don't own.

**4.** §3.1: the energy-aware scheduler already moves a single busy thread to a fast core. Pinning
asks for something that was already happening, so it adds nothing (48 ms unpinned against 56 ms
pinned for the document detector). It can also hurt: a pinned thread can't move when that core
is busy with other work.

**5.** Promise: it works single-threaded in every browser, and uses threads where the page is
cross-origin isolated (the host sends COOP and COEP, for the whole chain of frames) or where
Document-Isolation-Policy is available (Chrome on desktop, from 137). You can't promise more,
because an iframe can't isolate itself if the host page doesn't. Design: run the heavy work in a
Web Worker, which needs no shared memory, so the page's main thread stays free for input and
drawing. Detect isolation at run time (`crossOriginIsolated`) and load a threaded build only when
it's true. Coarse independent tasks can also run in separate workers, passing data by message,
as long as the copying costs less than the parallelism gains.

## File 04 — GPU or CPU

**1.** §4.1: the GPU has fixed costs per launch (recording, submitting, launching kernels, moving
data) and wins on the amount of parallel work. The text models are large: hundreds of
milliseconds of CPU work (531 and 353 ms), so the fixed costs vanish and the GPU's throughput
wins by three to four times. Blendshapes takes 2.5 ms on the CPU. The GPU's fixed costs alone
are more than that, so it takes 8.7 ms however fast its arithmetic is.

**2.** Re-measure the CPU with its best configuration on that phone: one thread if the cores are
asymmetric, or whatever pool size measures fastest, warm, under the same conditions. The
conclusion can flip. On the Flip7, face landmarks took 76.6 ms on the CPU with the all-cores
pool and 23.0 ms with one thread, against 30.7 ms on the GPU. "Twice as fast" was against a
handicapped CPU.

**3.** It checked correctness: no errors, no NaN or infinity, the right output shape, maybe
agreement with the CPU within a tolerance. It didn't check speed, and a slow GPU produces
correct results. Add a speed criterion, without paying for timing trials on every launch: for
example, compare the GPU's warm inference time in the session against the CPU's expected time
and switch to the CPU if it's far slower, or measure once after warm-up and cache the decision
per device and driver version so later launches pay nothing.

**4.** A list protects only against phones someone has already seen fail. The next phone with the
same limit isn't on it. And the limit is something the device reports: Vulkan's
`maxComputeSharedMemorySize`, WebGPU's `maxComputeWorkgroupStorageSize`. The check compares the
reported limit with what the kernel needs (18,432 bytes here) and refuses the GPU path if it's
smaller. Worth knowing: 16,384 bytes is the minimum Vulkan guarantees and WebGPU's default
limit, so a kernel that needs more isn't portable unless it checks.

**5.** It took about 97 % of model preparation and about 5.5 seconds on an iPhone X, every launch,
for every user, and on that phone it picked the CPU for every model anyway. It's also noisy: the
trials run while the device is cold, the governor may start work on slow cores, the thread pool
configuration skews the CPU side, and heat changes the answer later in the session. Instead:
decide statically per platform from measurements on representative devices, guard the GPU path
with capability checks and a correctness self-test, and cache any run-time decision. Or, as the
SDK in the chapter did, drop the path whose full cost doesn't pay.

## File 05 — Doing less per frame

**1.** Compute the page's state at each tick, compare it with what's on screen, and refresh only
when it differs. On the terminal that took the UI thread from 46 % to 30 %. The pattern
elsewhere: a timer or event that triggers a full rebuild "to be safe". Look for work whose input
didn't change since it last ran, and skip it or cache its result.

**2.** On a tile-based GPU, the second pass's blending happens in on-chip tile memory, and the
tile is written to device memory once at the end. The extra pass costs little bandwidth, so
merging it saves little. On a GPU where the extra pass costs a round trip to device memory (read
what the first pass wrote, write it back blended), each full-screen pass is a full-screen read
and write, and merging saves that trip: about 1 ms on the mid-range phone.

**3.** The GPU runs behind the CPU. When you upload the new frame, the previous frame's draw that
samples the same texture may not have run yet. The driver must then either make the CPU wait
until the GPU has finished with the texture, or copy it behind your back so both versions exist.
A fresh texture has no such dependency. On a CPU, nothing else is still reading the buffer, so
reuse just saves an allocation. The usual compromise on a GPU is a small ring of two or three
textures used in turn.

**4.**

- **Cache the chrome in a texture** and draw it as one quad until it changes: up to 10 ms of
  the 13.8 saved. It costs memory, a texture the size of the chrome's area (a full 1080 × 2400
  RGBA screen would be about 10 MB), and the bugs of invalidation: something that changes and
  isn't redrawn. No quality loss if it's rendered at full density.
- **Render at a lower pixel density** (2.0 instead of 2.625 pixels per unit): about 42 % fewer
  pixels for every layer whose cost scales with pixels. It costs sharpness: text and lines
  soften, which needs a designer's agreement. It saves memory too, since the framebuffer is
  smaller.

**5.** Two separate failures:

- **It measures the total frame, not the blur.** It removes the blur whenever anything else is
  slow. On the mid-range phone the blur cost 0.7 ms of 29, so going solid made the screen
  uglier and gained nothing.
- **It measures during warm-up.** The first two seconds include shader compiles and the GPU's
  clock ramping up, so a device that would be fine is judged slow for the whole session.

The rule to write instead: measure the blur's own passes, as one span, after warm-up (the two
seconds after the first two), and switch to solid only if they exceed a limit set as a product
decision (3 ms in the chapter). Where the GPU has no timer queries, use a forced-wait upper bound
and say that's what it is.

## File 06 — Start-up and warm-up

**1.** Put timestamps around every phase of start-up on a cold device, before changing anything.
They might have found what §6.1 found: loading the model files took about 0.15 s in total, and
almost all of the time went somewhere nobody thought of as start-up, such as a routine that timed
GPU against CPU, or shader compiles on a cold pipeline cache.

**2.** Any two of:

- **Their pipeline cache is warm.** It's cold only after a fresh install, after clearing caches
  and probably after an OS update. On iOS it survived installing over the app, so a developer
  who reinstalls during testing never sees a cold start (11.5 s against 0.1 s on an iPhone X).
- **Their phones are newer.** The same cold start was 3–6 s on an iPhone 14 Pro and 11.5 s on an
  iPhone X.
- **Their measurements are warm.** A dashboard of warm launches on developer phones reports a
  number no new user sees (§6.4).

**3.** All 158 pipeline creations went into the GPU driver at once, and the first frame's texture
allocation waited inside the same driver behind them. The main thread was blocked for 2.7
seconds on work nobody would need for minutes. The fix: compile the pipelines the current screen
needs first, and the rest afterwards, in the background. Order start-up work by when the user
needs its result, and keep background work out of the first frame's queue.

**4.** First runs aren't representative. They include compiles and cold caches, and the governor
may start the work on a slow core at a low clock (file 02 §2.2). Either path can look worse than
it is, and the decision then holds for the whole session. The measuring also adds to start-up
itself. Decide from measurements after warm-up, or statically, or cache the decision.

**5.**

- **Translation for the user's language:** the first screen needs it. Keep it on the critical
  path and make it fast: load only that language.
- **Face model used two screens later:** needed soon, not first. Start loading after the first
  frame, in the background, so it's ready when the screen opens.
- **Timing the network to choose an upload quality:** measuring to make a choice. Can it be made
  statically, cached, or dropped? It could be decided at upload time from the upload's own
  progress, or from the last session's result, instead of blocking start-up.
- **Compiling the camera screen's shaders:** if the camera screen is the first screen, they're
  on the critical path. If it comes later, compile them in the background while the user is on
  the earlier screens, measuring nothing during that warm-up.

## File 07 — The main thread

**1.** Whether the thread was idle. Use a run-loop observer (was the loop waiting?) or sample the
stack during a gap. If the thread was asleep in the run loop waiting for the next frame or event,
it's idle, which is healthy. The desktop case in §7.2 was exactly that: 270–320 ms gaps, none of
them stalls.

**2.** Blocked: no samples in your code and every stack parked in a driver call means it's waiting,
not computing. Look for what it's waiting behind. Other work holding the same driver resource is
the usual answer, like the 158 pipeline compiles in file 06 §6.3. The fix is usually to reorder
or defer that other work, not to change the code that's waiting.

**3.** Because a valid frame pointer is always there, walking a suspended thread's stack is
following a linked list of frame records from x29: cheap, safe and needing no unwind tables or
debug information on the device. Names come later, from archived symbols. Without the rule
you'd need unwind information at run time, parsed from the binary's unwind tables, which is
slower and must be shipped ([binary-size course, file 02 §2.6](../binary-size/02-whats-inside-a-binary.md#26-unwind-tables)).
Or you build with frame pointers kept, which covers your own code but not system libraries
built without them.

**4.** The reports go to the host app's developer, not to you. They only cover stalls past the
platform's threshold (250 ms, 5 s), they arrive later or in aggregate, and they don't say which
library the time was in. Build an in-SDK watchdog that samples the main thread once it has been
away past a threshold (200 ms in the chapter, sampling every 15 ms), records image identifiers
and offsets, and writes to your own diagnostics, symbolicated later with your archived symbols.

**5.** Any three, with where they belong:

- Synchronous file I/O: reading a config, a model or a database. Move it to a background thread
  or an async API.
- Network calls, including a "quick" synchronous one. Background, always.
- Decoding a large image, or running inference. A worker thread, with the result posted back.
- Parsing a large JSON payload. Background.
- Waiting on a lock a background thread holds for long. Restructure so the main thread receives
  a message instead of waiting.

## File 08 — Memory

**1.** Only on Android 13 (API 33) and earlier. From API 34 apps aren't notified of
`TRIM_MEMORY_RUNNING_LOW` at all. Compare with `>=` and handle the levels that are still
delivered, as the docs' own example does:

```kotlin
override fun onTrimMemory(level: Int) {
    if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) {
        releaseRebuildableResources()
    } else if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
        releaseUiResources()
    }
}
```

Also offer an explicit release call, so the host app can free the memory when it knows best.

**2.** Memory warnings and trim callbacks usually arrive on the main thread. Blocking there until an
inference finishes (206 ms for the document detector on the mid-range phone in file 01) is a hang,
caused by a call meant to help. Instead, try to take the resource without waiting. If it's in use,
answer "in use" at once and let the caller retry (the measured release got six "in use" answers
in 141 ms before succeeding), or set a flag so the inference thread drops the resource when it
finishes.

**3.** Not by itself. A one-time step can be initialisation, caches, models kept warm or a driver's
pool. Run open-use-close ten times in one process, sample after each close has settled, and look
at the shape. Flat after the first session: a cache or initialisation, which is a decision to
document and make releasable. A slope: a leak, which a heap dump and a native heap profiler will
locate.

**4.** Any three:

- **Different counters.** RSS counts shared pages in full; PSS divides them among the processes
  sharing them.
- **Resident against dirty.** Clean file-backed pages (library code, mapped fonts and models)
  count as resident but not in a dirty-memory metric.
- **Different moments.** One was sampled before teardown finished, the other after it settled
  (the desktop release returned another 145 MB in the three seconds after the call).
- **Allocator and pool retention.** Freed memory still held by the allocator or a GPU library's
  pool counts as resident until it's purged.

**5.** Wait for teardown to settle (a fixed delay, or the teardown's own completion signal) and
measure again. Then run the cycle ten times and look for a slope. Little change straight after
closing may be asynchronous teardown, or a deliberate cache that stays flat. Only growth across
rounds shows a leak, and the heap dump then names it.

**6.** Native threads that had attached to the VM exited without calling `DetachCurrentThread`.
They stayed in the VM's thread list, and an attached thread's local references are "never
automatically" freed until it detaches, so each dead thread's references stayed as GC roots, one
of them reaching the activity. The fix: detach before the thread exits, after its last JNI call.
JNI tips suggests a `pthread_key_create` destructor so it runs however the thread ends. Long-lived
attached threads should also delete the local references they create. Check the fix with the same
heap dump: zero instances after ten rounds.

## Things to try

1. **Frame percentiles on your slowest phone.** `adb shell dumpsys gfxinfo <package>` prints
   frame-time statistics for an app; add `framestats` for per-frame timings
   ([Android, dumpsys](https://developer.android.com/tools/dumpsys)). Run a screen for 60 seconds
   and compare p50 with p99.

2. **Read your phone's core layout:**

   ```sh
   adb shell 'for c in /sys/devices/system/cpu/cpu[0-9]*; do echo "$c $(cat $c/cpu_capacity)"; done'
   ```

   Then time something parallel in your app with one thread, two, and all of them.

3. **Watch heat change a result.** Run the same benchmark for ten seconds and for five minutes,
   from a cool start, and compare the first ten seconds with the last minute.

4. **Fire trim levels at your app.** `adb shell am send-trim-memory <package> RUNNING_LOW`, then
   `HIDDEN` and `BACKGROUND`, and check what your handler did with each. On Android 14 and later,
   check whether the real system ever sends the first one.

5. **Draw your own slope.** Open, use and close a screen ten times, run
   `adb shell dumpsys meminfo <package>` five seconds after each close, and plot TOTAL PSS. If it
   climbs, take `adb shell am dumpheap <pid> /data/local/tmp/app.hprof` and count instances of the
   screen's classes.

6. **See a cold start.** Uninstall your app, install it, and time the first launch to a usable
   screen on the oldest phone you have. Launch again and compare.

## Questions worth asking me

- "Here are frame-gap percentiles before and after a change. Is the difference real or noise?"
- "Our library uses a thread pool sized to the core count. How do we choose the size per device,
  and what do we do on iOS, which has no sysfs?"
- "Should this model run on the GPU? Here are CPU and GPU timings from three phones."
- "Where does our start-up time go? Here's a cold-launch timeline."
- "Design a stall sampler for Android, where frame pointers aren't guaranteed."
- "Our memory grows 2 MB per session. Here's a heap dump summary. What's holding it?"
- "Which memory counter should our dashboards use on Android, iOS and the web?"
- "How do we keep performance from regressing in CI when the real problems only show up on
  phones?"
- "What changes when our code runs inside someone else's app instead of our own?"
