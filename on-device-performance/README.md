# On-Device Performance — Fast Enough on the Phones People Own

A course on making apps and libraries perform on real devices: phones with cores of different
speeds, GPUs whose drivers disagree, a thermal limit, an OS that kills what uses too much
memory, and users whose phones cost a fifth of the one in the office. It starts with what
"fast" means (five different qualities, each with its own budget), then how to measure on a
phone without fooling yourself, then the decisions that matter most: how many threads, GPU or
CPU, what to stop doing every frame, what to move out of start-up, how to keep the main thread
free, and how to give memory back.

**This is reference learning material.** It's about how devices, schedulers, GPUs and mobile
operating systems behave, not about any particular product. Where a lesson came from real
measurements, the case is described generically and labelled "one SDK".

I wrote this as a teacher, not as a peer. That means:

- I explain things you might already know. Skim if so.
- Why before how: the problem first, then the mechanism that explains it.
- Every chapter ends with **Check yourself** questions. Answers are in [10-exercises.md](10-exercises.md).
- Numbers are real but weren't measured for this course. They come from one SDK's performance
  notes, measured in 2026 on an Apple M5 Max laptop, Samsung Galaxy Z Flip7, S24 Ultra, A70
  and Note 8 phones, an iPhone X, 14 and 14 Pro, an iPad, a low-end Android payment terminal
  and a Huawei phone. They're single studies on specific devices: they show a shape, not a
  rate to quote. Where something wasn't measured, the text says so.

The examples are camera and on-device ML workloads, because they push every limit at once,
but the lessons apply to any app that draws, computes or starts up. It assumes you can build
an app and read a profiler's output. It links to the
[binary-size course](../binary-size/README.md) for dropping a whole dependency stack
(file 04 §4.4), archiving symbols (file 07 §7.3) and unwind tables (file 10).

## The primary sources

| Source | What it settles | Link |
|---|---|---|
| **Android vitals** | The 16 ms frame budget, frozen frames (700 ms), ANRs (5 s) | [Slow rendering](https://developer.android.com/topic/performance/vitals/render), [ANRs](https://developer.android.com/topic/performance/vitals/anr) |
| **Apple, Understanding hangs** | The 250 ms hang threshold, the 100 ms perception bar, the usual cause | <https://developer.apple.com/documentation/xcode/understanding-hangs-in-your-app> |
| **Linux kernel, scheduler docs and sysfs ABI** | Asymmetric CPU capacity, Energy Aware Scheduling, `cpu_capacity` | [Capacity](https://docs.kernel.org/scheduler/sched-capacity.html), [EAS](https://docs.kernel.org/scheduler/sched-energy.html), [ABI](https://www.kernel.org/doc/Documentation/ABI/testing/sysfs-devices-system-cpu) |
| **Android, Thermal API** | Throttling, thermal headroom and its caveats | <https://developer.android.com/games/optimize/adpf/thermal> |
| **Khronos, `EXT_disjoint_timer_query`** | GPU timer queries on OpenGL ES, and when their results are invalid | <https://registry.khronos.org/OpenGL/extensions/EXT/EXT_disjoint_timer_query.txt> |
| **MDN, web.dev, Chrome blog** | `SharedArrayBuffer`, cross-origin isolation, Document-Isolation-Policy | [MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer), [COOP/COEP](https://web.dev/articles/coop-coep), [DIP](https://developer.chrome.com/blog/document-isolation-policy) |
| **Apple, tile-based deferred rendering** | Tile memory and why some passes are nearly free | <https://developer.apple.com/documentation/metal/tailor-your-apps-for-apple-gpus-and-tile-based-deferred-rendering> |
| **Vulkan specification, Pipelines** | Pipeline caches | <https://docs.vulkan.org/spec/latest/chapters/pipelines.html> |
| **Apple, Writing ARM64 code for Apple platforms** | Frame pointers always valid, so stacks can be walked | <https://developer.apple.com/documentation/xcode/writing-arm64-code-for-apple-platforms> |
| **Apple MetricKit** | Field hang diagnostics | <https://developer.apple.com/documentation/metrickit/mxhangdiagnostic> |
| **Android, memory and JNI docs** | Cached-process kills, PSS, `onTrimMemory` levels, global references, detaching threads | [Memory overview](https://developer.android.com/topic/performance/memory-overview), [ComponentCallbacks2](https://developer.android.com/reference/android/content/ComponentCallbacks2), [JNI tips](https://developer.android.com/training/articles/perf-jni) |
| **Apple, memory docs** | Memory warnings, the dirty-memory metric, jetsam | [Reducing memory use](https://developer.apple.com/documentation/xcode/reducing-your-app-s-memory-use), [Jetsam reports](https://developer.apple.com/documentation/xcode/identifying-high-memory-use-with-jetsam-event-reports) |
| **Linux, The /proc filesystem** | RSS, anonymous and file-backed memory, PSS | <https://docs.kernel.org/filesystems/proc.html> |
| **Perfetto, Native heap profiler** | Unreleased bytes by callstack, sampling | <https://perfetto.dev/docs/data-sources/native-heap-profiler> |

## Reading order

### Part 1 — The model (prerequisite for everything else)

| # | File | After this you can… |
|---|------|---------------------|
| 1 | [Foundations — what "fast" means on a device](01-foundations.md) | Name the five qualities and their budgets, explain why a laptop benchmark misleads, and say which of four places the time is going |
| 2 | [Measuring on real devices](02-measuring-on-real-devices.md) | ⭐ Report percentiles, separate cold from warm, account for heat, measure GPU time honestly, and find the expensive layer by leaving one out |

### Part 2 — Where the work runs

| # | File | After this you can… |
|---|------|---------------------|
| 3 | [Cores and threads](03-cores-and-threads.md) | ⭐ Explain why one thread can beat ten on a phone, choose a pool size from the topology, own your threads in a library, and plan for one thread on the web |
| 4 | [GPU or CPU](04-gpu-or-cpu.md) | Predict when the GPU loses, compare against your best CPU number, and decide on the full cost of a GPU path |

### Part 3 — The frame and the launch

| # | File | After this you can… |
|---|------|---------------------|
| 5 | [Doing less per frame](05-doing-less-per-frame.md) | Stop redoing unchanged work, share camera buffers with the GPU, know when merging passes pays, and trigger a fallback on the cost of what it removes |
| 6 | [Start-up and warm-up](06-start-up-and-warm-up.md) | Time start-up by phase, see the cold pipeline cache your users see, order work so the first frame isn't queued behind the rest, and move work later |

### Part 4 — Staying responsive and alive

| # | File | After this you can… |
|---|------|---------------------|
| 7 | [The main thread](07-the-main-thread.md) | Tell busy from blocked from idle, sample a stuck thread's stack in the field, and know what the platforms' own reports miss |
| 8 | [Memory](08-memory.md) | Handle trim levels and memory warnings without the Android 14 trap, pick the right counter, measure after teardown, and find a leak from its slope |

### Reference

| # | File | |
|---|------|--|
| 9 | [Glossary](09-glossary.md) | Look things up |
| 10 | [Exercises & answers](10-exercises.md) | Worked answers to every Check yourself, plus things to try |

## If you're short on time

- **"It's slow on cheap phones":** [file 01](01-foundations.md) §1.4–1.5, then
  [file 02](02-measuring-on-real-devices.md) §2.1 and §2.6, then [file 05](05-doing-less-per-frame.md).
- **Someone wants to move work to the GPU or onto more threads:**
  [file 03](03-cores-and-threads.md) §3.2–3.4, then [file 04](04-gpu-or-cpu.md) §4.2 and §4.4.
- **New users report slow start-up:** [file 06](06-start-up-and-warm-up.md) §6.1–6.3, then
  [file 07](07-the-main-thread.md) §7.3.
- **The app gets killed or memory grows:** [file 08](08-memory.md) §8.2 and §8.5.

## The one-paragraph summary of everything

Performance on a device is five qualities (start-up, smoothness, responsiveness, sustained
speed and memory), each with its own budget: 16.7 ms a frame at 60 Hz, a hang from 250 ms on
Apple's tools, an ANR at 5 s, and a memory limit the OS sets per device. Decide on the slowest
device you support, measured there, because phones differ from laptops by different amounts
for different work and some rules flip. Measure distributions (p95 and p99 frame gaps, not
average fps), keep cold and warm runs apart, run long enough to get hot, time the GPU with
timer queries or label a forced wait as an upper bound, and find the expensive layer by
leaving one out (half of one camera frame was text and buttons). On phones with cores of
different speeds, a fork-join is as slow as its slowest piece, so for many small operations
one thread beat ten; choose the pool from `cpu_capacity`, not device lists, and own your
threads in a library. On the web, plan for one thread unless the whole frame chain is
cross-origin isolated. The GPU wins large models and loses small ones, varies by phone, and
brings compile time, driver bugs and limits that must be checked; compare against your best
CPU number and decide on the full cost (one SDK dropped its GPU path). Per frame, skip work
whose input didn't change, share camera buffers instead of copying, and trigger fallbacks on
the cost of what they remove, measured after warm-up. At start-up, time each phase on a cold
device (the cost was a measurement routine and a cold pipeline cache, 11.5 s against 0.1 s),
put the first frame's work first, and move the rest later. Keep the main thread free, tell
busy from blocked from idle before chasing a stall, and sample stacks in the field. For
memory, give it back when asked (compare trim levels with `>=`: Android 14 stopped sending the
running levels), never block to do so, measure the counter the OS limits on after teardown
settles, and look for a slope across many sessions: a step is a cache, a slope is a leak.

## How to use me

Ask anything, including:

- "Here are frame-gap percentiles for two builds on our slowest phone. Which is better?"
- "Our inference library uses one thread per core. How should we pick the count?"
- "Should this model run on the GPU? Here are timings from three phones."
- "Here's a cold-start timeline. Where would you cut first?"
- "Our stall detector reports 300 ms gaps. How do we tell whether they're real?"
- "Memory grows a little every session. Here's a heap dump summary: what's holding it?"
- "Is my mental model right? Here's what I think `onTrimMemory` levels mean…"

I'll add files here as we go if a topic earns its own page.
