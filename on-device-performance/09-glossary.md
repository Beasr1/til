# 9. Glossary

Reference, not reading. Each entry points to the chapter that explains it.

## Budgets and bounds

| Term | Meaning | File |
|---|---|---|
| **Frame budget** | The time one frame may take: 16.7 ms at 60 Hz, 33.3 ms at 30 fps | [01 §1.3](01-foundations.md#13-budgets) |
| **Frozen frame** | Android's term for a frame that takes longer than 700 ms | [01 §1.3](01-foundations.md#13-budgets) |
| **Hang** | Apple's term for the main run loop being unresponsive; its tools report from 250 ms | [01 §1.3](01-foundations.md#13-budgets), [07 §7.1](07-the-main-thread.md#71-what-the-platforms-watch) |
| **ANR** | Application Not Responding: Android's error when an input event isn't handled within 5 s | [01 §1.3](01-foundations.md#13-budgets), [07 §7.1](07-the-main-thread.md#71-what-the-platforms-watch) |
| **CPU-bound / GPU-bound** | A thread is busy the whole time / the CPU finishes early and waits for the GPU | [01 §1.5](01-foundations.md#15-where-time-goes) |
| **Waiting / blocked** | Idle for I/O, a lock or a frame / stuck inside an OS or driver call | [01 §1.5](01-foundations.md#15-where-time-goes) |
| **Device spread** | The range of speed across the devices you support, which differs by kind of work | [01 §1.4](01-foundations.md#14-the-device-spread) |

## Measuring

| Term | Meaning | File |
|---|---|---|
| **Percentile (p50, p95, p99)** | The value below which 50, 95 or 99 % of samples fall; p99 frame gaps are the stutters people notice | [02 §2.1](02-measuring-on-real-devices.md#21-distributions-not-averages) |
| **Frame gap** | The time between two frames reaching the screen | [02 §2.1](02-measuring-on-real-devices.md#21-distributions-not-averages) |
| **Warm / cold run** | A run with caches filled and clocks up / the first run, with neither | [02 §2.2](02-measuring-on-real-devices.md#22-warm-cold-and-the-first-run) |
| **Governor** | The OS component that sets CPU clock speeds; it may start new work on a slow core at a low clock | [02 §2.2](02-measuring-on-real-devices.md#22-warm-cold-and-the-first-run) |
| **Thermal throttling** | The device lowering performance to shed heat | [02 §2.3](02-measuring-on-real-devices.md#23-heat) |
| **Thermal headroom** | Android's forecast of how long the current performance level can be held, 0.0 to 1.0 | [02 §2.3](02-measuring-on-real-devices.md#23-heat) |
| **GPU timer query** | A GPU-side measurement of how long a span of commands took | [02 §2.4](02-measuring-on-real-devices.md#24-gpu-time) |
| **Disjoint event** | A GPU state change (such as sleeping) that invalidates timer query results | [02 §2.4](02-measuring-on-real-devices.md#24-gpu-time) |
| **Forced wait** | Timing until the GPU has finished everything (`glFinish`, a fence); an upper bound | [02 §2.4](02-measuring-on-real-devices.md#24-gpu-time) |
| **Leave one out** | Removing one layer of work at a time and measuring what's left | [02 §2.6](02-measuring-on-real-devices.md#26-leave-one-out) |

## Cores and threads

| Term | Meaning | File |
|---|---|---|
| **big.LITTLE / asymmetric CPU capacity** | A processor with cores of different speeds | [03 §3.1](03-cores-and-threads.md#31-cores-of-different-speeds) |
| **CPU capacity** | A core's performance normalised against the fastest core (1024); `cpu_capacity` in sysfs | [03 §3.1](03-cores-and-threads.md#31-cores-of-different-speeds) |
| **EAS** | Energy Aware Scheduling: the Linux scheduler predicting the energy cost of where it places work | [03 §3.1](03-cores-and-threads.md#31-cores-of-different-speeds) |
| **Fork-join** | Splitting work into pieces across threads, then waiting for all of them | [03 §3.3](03-cores-and-threads.md#33-why-more-threads-lost) |
| **Pinning (affinity)** | Restricting a thread to particular cores | [03 §3.3](03-cores-and-threads.md#33-why-more-threads-lost) |
| **Global thread pool** | One process-wide pool shared by any code that doesn't ask for its own | [03 §3.5](03-cores-and-threads.md#35-your-pool-not-the-processs) |
| **Cross-origin isolation** | A browser mode, set by the COOP and COEP headers, that enables `SharedArrayBuffer` | [03 §3.6](03-cores-and-threads.md#36-threads-on-the-web) |
| **Document-Isolation-Policy** | A per-frame isolation header; Chrome desktop only | [03 §3.6](03-cores-and-threads.md#36-threads-on-the-web) |
| **Web Worker** | A browser background thread that communicates by messages, with no shared memory needed | [03 §3.6](03-cores-and-threads.md#36-threads-on-the-web) |

## The GPU and the frame

| Term | Meaning | File |
|---|---|---|
| **Dispatch overhead** | The fixed cost of getting work to the GPU: recording, submitting, launching, moving data | [04 §4.1](04-gpu-or-cpu.md#41-why-the-gpu-can-lose) |
| **Workgroup shared memory** | Fast memory shared by one group of GPU threads; its size is a device limit | [04 §4.3](04-gpu-or-cpu.md#43-what-the-gpu-path-cost) |
| **Capability check** | Comparing a device's reported limits and features with what your code needs, before using it | [04 §4.4](04-gpu-or-cpu.md#44-how-to-decide) |
| **Self-test** | Running the GPU path on known input at start-up and checking the output | [04 §4.4](04-gpu-or-cpu.md#44-how-to-decide) |
| **Hardware buffer** | Memory both the camera and the GPU can use, so frames reach the GPU without a CPU copy | [05 §5.2](05-doing-less-per-frame.md#52-dont-copy-what-you-can-share) |
| **Pass** | One trip of drawing over (part of) the screen | [05 §5.3](05-doing-less-per-frame.md#53-fewer-passes-sometimes) |
| **Tile-based rendering** | Rendering the screen a small region at a time in on-chip tile memory | [05 §5.3](05-doing-less-per-frame.md#53-fewer-passes-sometimes) |
| **Pixel density** | Physical pixels per density-independent unit; rendering at a lower one draws fewer pixels | [05 §5.4](05-doing-less-per-frame.md#54-find-whats-expensive-before-guessing) |

## Start-up

| Term | Meaning | File |
|---|---|---|
| **Phase timeline** | Timestamps at the start and end of each start-up phase, recorded on the device | [06 §6.1](06-start-up-and-warm-up.md#61-time-it-by-phase) |
| **Pipeline** | A compiled GPU program with its fixed state | [06 §6.2](06-start-up-and-warm-up.md#62-shader-compilation-and-the-pipeline-cache) |
| **Pipeline cache** | Stored compiled pipelines, reused between runs; cold after install and probably after OS updates | [06 §6.2](06-start-up-and-warm-up.md#62-shader-compilation-and-the-pipeline-cache) |
| **Contention** | Work the user is waiting for queued behind work they aren't | [06 §6.3](06-start-up-and-warm-up.md#63-contention-the-first-frame-waits-behind-everything) |
| **Critical path** | The work that must finish before the first usable screen | [06 §6.5](06-start-up-and-warm-up.md#65-do-it-later-or-not-at-all) |

## The main thread

| Term | Meaning | File |
|---|---|---|
| **Main thread (UI thread)** | The thread that handles input and drives drawing | [07](07-the-main-thread.md) |
| **Busy / blocked / idle** | Running code / waiting inside a call / asleep in the run loop | [07 §7.2](07-the-main-thread.md#72-busy-blocked-or-idle) |
| **Run-loop observer** | An Apple callback for run-loop state changes, such as about to wait and woke up | [07 §7.2](07-the-main-thread.md#72-busy-blocked-or-idle) |
| **Stall sampler** | A watchdog that samples the main thread's stack once it has been away past a threshold | [07 §7.3](07-the-main-thread.md#73-sampling-a-stuck-thread) |
| **Frame record** | The saved frame pointer and return address that let a stack be walked as a linked list | [07 §7.3](07-the-main-thread.md#73-sampling-a-stuck-thread) |
| **Symbolication** | Turning addresses into function names, using symbols archived from the build | [07 §7.3](07-the-main-thread.md#73-sampling-a-stuck-thread) |
| **MetricKit / Android vitals** | The platforms' field reports of hangs, ANRs and slow frames | [07 §7.4](07-the-main-thread.md#74-the-platforms-own-reports) |

## Memory

| Term | Meaning | File |
|---|---|---|
| **Cached process** | An Android app kept in memory in the background, first to be killed under pressure | [08 §8.1](08-memory.md#81-what-the-os-does) |
| **Jetsam** | The iOS mechanism that terminates apps to reclaim memory | [08 §8.1](08-memory.md#81-what-the-os-does) |
| **`onTrimMemory` level** | Android's signal to release memory; only `UI_HIDDEN` and `BACKGROUND` are delivered from API 34 | [08 §8.2](08-memory.md#82-giving-memory-back-when-asked) |
| **Memory warning** | iOS's signal to free memory before the limit is enforced | [08 §8.2](08-memory.md#82-giving-memory-back-when-asked) |
| **RSS** | Resident set size: all of a process's pages in RAM, shared or not | [08 §8.3](08-memory.md#83-which-number) |
| **Anonymous / file-backed** | Memory with no file behind it / pages mapped from a file, which the kernel can drop and re-read if clean | [08 §8.3](08-memory.md#83-which-number) |
| **PSS** | Proportional set size: resident pages, each divided by the number of processes sharing it | [08 §8.3](08-memory.md#83-which-number) |
| **Dirty / clean page** | A page that has been written to / one that hasn't (or still matches its file) | [08 §8.3](08-memory.md#83-which-number) |
| **Allocator retention** | Freed memory an allocator keeps for reuse instead of returning it to the OS | [08 §8.4](08-memory.md#84-teardown-takes-time) |
| **Slope** | Memory growth per open-use-close round; the leak signal | [08 §8.5](08-memory.md#85-leaks-show-as-a-slope) |
| **GC root** | A reference the garbage collector treats as live, keeping everything it reaches alive | [08 §8.5](08-memory.md#85-leaks-show-as-a-slope) |
| **JNI global reference** | A native-held reference to a Java object, valid until `DeleteGlobalRef` | [08 §8.5](08-memory.md#85-leaks-show-as-a-slope) |
| **Attached thread** | A native thread registered with the VM; it must detach before exiting | [08 §8.5](08-memory.md#85-leaks-show-as-a-slope) |
| **Unreleased bytes** | In a native heap profile, bytes allocated and not freed during the profile, by callstack | [08 §8.5](08-memory.md#85-leaks-show-as-a-slope) |
