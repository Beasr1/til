# 3. Cores and threads

On a laptop, splitting work across all cores is usually a win. On many phones it's a loss,
sometimes a large one, and the reason is in the hardware: a phone's cores aren't equal. This
chapter explains the hardware, shows a measured case where one thread beat ten, and ends
with threads on the web, where you may not get any.

## 3.1 Cores of different speeds

Most phone processors combine a few fast, power-hungry cores with several slow, efficient
ones. Arm's name for the arrangement is big.LITTLE, and the Linux kernel calls such machines
**asymmetric CPU capacity** systems: "Heterogeneous systems are also called asymmetric CPU
capacity systems, as they contain CPUs of different capacities", where "CPU capacity is a
measure of the performance a CPU can reach, normalized against the most performant CPU in
the system" ([Linux kernel, Capacity Aware Scheduling](https://docs.kernel.org/scheduler/sched-capacity.html)).

The scheduler on these phones is energy-aware. "Energy Aware Scheduling (or EAS) gives the
scheduler the ability to predict the impact of its decisions on the energy consumed by
CPUs", and it "operates only on heterogeneous CPU topologies (such as Arm big.LITTLE)"
([Linux kernel, Energy Aware Scheduling](https://docs.kernel.org/scheduler/sched-energy.html)).
In practice, a single busy thread gets moved to a fast core, and light or short-lived work
lands on slow ones.

Linux exposes each core's capacity in sysfs as `/sys/devices/system/cpu/cpuX/cpu_capacity`
("information about CPUs heterogeneity",
[kernel ABI, sysfs-devices-system-cpu](https://www.kernel.org/doc/Documentation/ABI/testing/sysfs-devices-system-cpu)).
Two phones measured below, with their capacities:

| Phone | Cores (count × capacity) |
|---|---|
| Samsung Galaxy Z Flip7 (2025) | 2 × 249, 5 × 628, 2 × 731, 1 × 1024 |
| Samsung Galaxy A70 (2019) | 6 × 510, 2 × 1024 (6 online at the time) |

## 3.2 One thread beat ten

An ML inference library split each operation of a model across a thread pool with one
thread per core. Run with different pool sizes on each phone, warm medians in ms:

| Galaxy Z Flip7 | Doc detector | Text detector | Text recogniser | Face detector | Face landmarks |
|---|---:|---:|---:|---:|---:|
| 1 thread | **48** | **340** | **181** | **5.0** | **16.7** |
| 2 threads | 351 | 570 | 384 | 16.3 | 57.5 |
| 3 threads | 391 | 1,176 | 682 | 13.7 | 48.1 |
| 4 threads | 330 | 1,021 | 798 | 12.6 | 70.6 |
| 10 threads (all) | 189 | 876 | 527 | 27.5 | 101.6 |
| 1 thread, pinned to the fastest core | 56 | 331 | 190 | 5.3 | 17.4 |

| Galaxy A70 | Doc detector | Text detector | Text recogniser | Face detector | Face landmarks |
|---|---:|---:|---:|---:|---:|
| 1 thread | **206** | **1,429** | 595 | **14.9** | **53.8** |
| 2 threads | 224 | 1,543 | **587** | 17.3 | 69.8 |
| 6 threads (all online) | 218 | 1,460 | 646 | 17.1 | 75.0 |

One thread was fastest, or level, for every model on both phones. On the newer phone, the
default (all ten cores) made the document detector four times slower and face landmarks six
times slower. A few threads were worse still: two and three threads made the document
detector seven and eight times slower than one.

On a symmetric machine the same library behaved as expected: the document detector took
19.5 ms on 18 threads of an Apple M5 Max against 33.7 ms on one.

## 3.3 Why more threads lost

The library split every operation, including the many small ones, across the pool, and
then waited for all the pieces (a **fork-join**). On an asymmetric phone each split pays
twice:

- **Waking cores.** Idle cores are asleep or clocked down. Each split wakes some, often
  slow ones, and pays their wake-up latency before any work happens.
- **Waiting for the slowest.** The join can't finish until every piece is done. A piece
  that lands on a core with a quarter of the capacity of the fast one holds up the whole
  operation, while the fast core sits finished and idle.

```
  one small operation, forked across the pool, then joined (schematic, not to scale)

                 split                                               join
                   │                                                  │
  fast core        ├─ work ─┤········ finished, idle, waiting ········│
  slow core        ├─ wake-up ─┤──────────────── work ────────────────┤
  slow core        ├─ wake-up ─┤─────────── work ────────────┤········│
                   │                                                  │
                   └────── the join waits for the slowest piece ──────┘
```

With large, long operations the split still pays off, because the work dwarfs the overhead.
A vision model on a phone is hundreds of small operations per frame, and the overhead won.

Two things that didn't help:

- **Pinning.** Binding the single thread to the fastest core (`sched_setaffinity`) was no
  faster than leaving it alone: the scheduler already moved one busy thread to a fast core.
  Pinning three threads to the three fast cores was still slower than one unpinned thread.
- **Blaming something else.** The slowdown was first put down to a GPU runtime open in the
  same process competing for the fast cores. Measured with one thread, an open GPU runtime
  cost nothing. The thread pool was the cause. Measure the hypothesis before acting on it.

## 3.4 A policy from topology, not device names

The fix that shipped: read the core capacities at start-up and choose a pool size from them.

| Topology | Pool |
|---|---|
| Cores of different capacities (big.LITTLE) | One thread, not pinned |
| Symmetric cores, or no topology information | One thread per core |

It reads `cpu_capacity` (falling back to each core's maximum frequency) and never consults
a list of device models. Device lists go stale the week a new phone ships, and they encode
a guess about the hardware rather than the hardware. The same principle comes back in
[file 04](04-gpu-or-cpu.md) for GPUs.

```mermaid
flowchart TD
    S["at start-up, read each core's <b>cpu_capacity</b><br/><i>falling back to each core's maximum frequency</i>"]
    S --> Q{"do the cores have<br/>different capacities?"}
    Q -->|"yes: big.LITTLE"| ONE["<b>one thread, not pinned</b>"]
    Q -->|"no: symmetric cores,<br/>or no topology information"| PER["one thread per core"]
    S -.-> NL["never a list of device models:<br/>stale the week a new phone ships"]
    PER -.-> IOS["<b>left open:</b> iOS has no sysfs,<br/>so an iPhone gets one thread per core.<br/>Not measured"]

    style ONE fill:#1b4332,stroke:#95d5b2,color:#fff
    style IOS fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

One case was left open: Apple's chips also mix performance and efficiency cores, but iOS
has no sysfs, so the rule above gives an iPhone one thread per core. That wasn't measured.
It's the kind of gap worth writing down rather than assuming away.

> **Teacher's aside.** "Use all the cores" is advice from symmetric machines. On an
> asymmetric phone, the cost of splitting work is set by the slowest core you hand a piece
> to, and the benefit by how big the pieces are. For many small operations the right number
> of threads can be one. Treat the thread count as something you measure per device class,
> not a constant you set once.

## 3.5 Your pool, not the process's

Many parallelism libraries share one process-wide thread pool by default. In the case above,
the library's default was exactly that: a global pool with a thread per core, used by any
code that didn't say otherwise.

For a library that runs inside someone else's app, a shared global pool is a problem twice
over. Its size is set by whoever touches it first, and its threads compete with the host
app's own work. The fix was for the inference engine to own its pool and run every inference
inside it, so its size was its own decision and nothing leaked into the global one. If you
ship a library, own your threads.

## 3.6 Threads on the web

In a browser, WebAssembly threads need `SharedArrayBuffer`, and that needs isolation. MDN:
"To use shared memory your document must be in a secure context and cross-origin isolated"
([MDN, SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)).
Cross-origin isolation exists because "Some web APIs increase the risk of side-channel
attacks like Spectre", and it's turned on with two response headers,
`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`
([web.dev, COOP and COEP](https://web.dev/articles/coop-coep)).

The catch for anything embedded in someone else's page: "The entire chain of the documents,
including parent frames and child frames, must be cross-origin isolated, too" (same page).
A widget or SDK running in an iframe can't isolate itself if the host page doesn't send the
headers. Chrome added a way out, Document-Isolation-Policy, which "applies per frame and
makes no requirements of subframes", but it is "shipping in Chrome 137 for desktop only"
([Chrome blog, Document-Isolation-Policy](https://developer.chrome.com/blog/document-isolation-policy)).
Other browsers don't have it.

So if your code runs embedded, plan for one thread. Move heavy work into a Web Worker, which
needs no shared memory (messages are copied or transferred), so at least the page's main
thread stays free for input and drawing. Treat threaded builds as an optional extra for the
browsers and hosts that allow them.

```mermaid
flowchart TD
    T["WebAssembly threads"] --> SAB["need <b>SharedArrayBuffer</b>"]
    SAB --> Q{"secure context, and the <b>entire chain</b><br/>of documents cross-origin isolated?<br/><i>parent frames and child frames</i>"}
    Q -->|yes| MT["threaded build<br/><i>an optional extra</i>"]
    Q -->|no| ONE["<b>plan for one thread</b><br/>heavy work in a Web Worker:<br/>no shared memory, messages copied or transferred<br/><i>the page's main thread stays free</i>"]
    Q -.-> HDR["isolation is two response headers:<br/>Cross-Origin-Opener-Policy: same-origin<br/>Cross-Origin-Embedder-Policy: require-corp"]
    ONE -.-> EMB["in an iframe you can't isolate yourself<br/>if the host page doesn't send them.<br/>Document-Isolation-Policy is per frame,<br/>but shipping in Chrome 137 for desktop only"]

    style ONE fill:#1b4332,stroke:#95d5b2,color:#fff
    style EMB fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## Check yourself

1. Explain, in terms of the join, why splitting a 2 ms operation across all cores of a
   big.LITTLE phone can make it slower than running it on one core.
2. Your library's thread count is set to the number of cores. A user reports it's slower on
   their new 10-core phone than on their old 8-core one. What would you measure, and what
   would you expect to find?
3. Why is "one thread on big.LITTLE, one per core otherwise" decided from `cpu_capacity`
   rather than from a list of phone models? Give a failure mode of the list.
4. A teammate says pinning the inference thread to the fastest core must help. The
   measurement says it doesn't. Explain why, from §3.1.
5. Your web SDK runs in an iframe on customers' pages. Product wants it multi-threaded in
   every browser. What can you promise, and what design gets most of the benefit without
   shared memory?

(Answers in [`10-exercises.md`](10-exercises.md).)
