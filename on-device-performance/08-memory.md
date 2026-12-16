# 8. Memory

On a phone, using too much memory rarely makes your code slower. It makes the OS act: your
app is killed in the background and starts from scratch when the user comes back, or it is
killed in the foreground and looks as if it crashed. None of that shows up in a benchmark.
This chapter covers how the platforms ask you to give memory back, which number to measure,
and how to tell a leak from a cache.

## 8.1 What the OS does

Android keeps recently used apps in memory as cached processes and reclaims them under
pressure: "As the system runs low on resources like memory, it kills processes in the cache."
Size matters: "The system also accounts for processes that hold onto the most memory and can
terminate them to free up RAM", and "The less memory your app consumes while in the cache, the
better its chances are not to be killed and to be able to quickly resume." Nothing is
guaranteed, though: "it's possible for cached processes to be terminated at any time no matter
their resource utilization"
([Android, Memory overview](https://developer.android.com/topic/performance/memory-overview)).

iOS warns first and then enforces a limit. "If the app is using too much memory, iOS sends it a
warning", and "The memory limit that triggers the exception depends on the device, and once an
app exceeds this limit, iOS terminates it"
([Apple, Reducing your app's memory use](https://developer.apple.com/documentation/xcode/reducing-your-app-s-memory-use)).
A foreground kill is the expensive one: "If the system jettisons your app due to memory
pressure while the app is visible, it will look like your app crashed"
([Apple, Identifying high-memory use with jetsam event reports](https://developer.apple.com/documentation/xcode/identifying-high-memory-use-with-jetsam-event-reports)).

Two things follow. Memory you hold while in the background shortens how long the app survives
there. And the limit depends on the device, so the low-end phones from
[chapter 1](01-foundations.md) hit it first.

## 8.2 Giving memory back when asked

On Android the hook is `onTrimMemory`, "Called when the operating system has determined that it
is a good time for a process to trim unneeded memory from its process"
([Android, ComponentCallbacks2](https://developer.android.com/reference/android/content/ComponentCallbacks2)).
It passes a level, and which levels arrive has changed:

| Level | What the docs say | Delivered on Android 14+? |
|---|---|---|
| `TRIM_MEMORY_RUNNING_MODERATE` (5), `_LOW` (10), `_CRITICAL` (15) | The app is running and the device is low on memory | No: "Apps are not notified of this level since API level 34" |
| `TRIM_MEMORY_UI_HIDDEN` (20) | "the process had been showing a user interface, and is no longer doing so. Large allocations with the UI should be released at this point" | Yes |
| `TRIM_MEMORY_BACKGROUND` (40) | "the process has gone on to the LRU list. This is a good opportunity to clean up resources that can efficiently and quickly be re-built if the user returns to the app" | Yes |
| `TRIM_MEMORY_MODERATE` (60), `_COMPLETE` (80) | Further down the cached list | No: not notified since API 34, deprecated in API 35 |

`onLowMemory` went the same way: since API level 34 it is never called (same page).

> ⚠️ Code that frees memory only when `level == TRIM_MEMORY_RUNNING_LOW` never runs on
> Android 14 and later. The docs warned against this all along: "You should never compare to
> exact values of the level, since new intermediate values may be added -- you will typically
> want to compare if the value is greater or equal to a level you are interested in." A
> handler written as `level >= TRIM_MEMORY_RUNNING_LOW` still fires on the UI-hidden and
> background levels, which are the ones still delivered.

```
  TRIM_MEMORY_* levels on Android 14+       ● still delivered    ○ not delivered since API 34

             5    10    15      20           40           60         80
             ○─────○─────○───────●────────────●────────────○──────────○───►
             RUNNING_*       UI_HIDDEN    BACKGROUND   MODERATE   COMPLETE
             (5, 10, 15)

  == RUNNING_LOW   ▲ 10 only: never sent, so the handler never runs
  >= RUNNING_LOW   ├──────────────────────────────────────────────────────►
                     still fires on UI_HIDDEN and BACKGROUND, which do arrive
```

On iOS the hook is the memory warning, `didReceiveMemoryWarningNotification`: "A notification
that posts when the app receives a warning from the operating system about low memory
availability"
([Apple](https://developer.apple.com/documentation/uikit/uiapplication/didreceivememorywarningnotification)).

A library that holds large things (models, decoded images, GPU buffers) should offer both an
explicit call and the automatic hooks:

- A public `releaseMemory()` that drops what can be rebuilt.
- The same call wired to `onTrimMemory` (with `>=`) on Android and to the memory warning on iOS.
- It never waits. If work in progress still holds the resource, it answers "in use" and
  returns. These hooks often arrive on the main thread, and blocking there to free memory turns
  a memory problem into a hang ([chapter 7](07-the-main-thread.md)).

```mermaid
flowchart TD
    H["the host calls releaseMemory()"] --> R
    A["Android: onTrimMemory,<br/>compared with &gt;="] --> R
    I["iOS: the memory warning"] --> R
    R{"does work in progress<br/>still hold the resource?"}
    R -->|no| DROP["drop what can be rebuilt:<br/>models, decoded images, GPU buffers"]
    R -->|yes| IU["<b>answer 'in use' and return</b><br/>never wait"]
    R -.->|"wait instead"| HANG["<b>a hang</b><br/>these hooks often arrive<br/>on the main thread"]

    style IU fill:#1b4332,stroke:#95d5b2,color:#fff
    style HANG fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

One SDK's release call, measured on a Mac at the end of a session with macOS's per-process
footprint counter:

| Moment | Footprint | GPU library's pools |
|---|---|---|
| Handle created | 50.2 MB | not open |
| End of session | 861.6 MB | 64.1 MB |
| Release succeeds (141 ms later, after six "in use" answers while the inference thread finished) | 818.8 MB | 8.8 MB |
| Three seconds later | 674.0 MB | 8.8 MB |

The call itself took 1 ms. Two things to notice. Most of the 188 MB came back after the call
returned, not during it (§8.4). And the GPU library kept 8.8 MB reserved even after its own
cleanup call: "released" often means "returned to a pool for reuse", not "returned to the OS".
What the remaining 674 MB was made of wasn't split; the window was still open.

## 8.3 Which number

"How much memory does it use?" has several answers, as "how big is it?" did for binaries.

| Counter | What it counts | Where |
|---|---|---|
| Resident set (RSS) | Pages of the process currently in RAM, shared or not, clean or dirty | Linux `VmRSS`; macOS/iOS task resident size |
| Anonymous vs file-backed resident | `VmRSS = RssAnon + RssFile + RssShmem`. File-backed pages (code, mapped assets) are clean: the kernel can drop them and read them back | Linux `/proc/<pid>/status` |
| PSS | Each resident page divided by the number of processes sharing it | Linux `smaps`, Android `dumpsys meminfo` |
| Dirty memory | Pages the app has written to | Apple's memory-use metric |

The kernel's definition of PSS: "the count of pages it has in memory, where each page is divided
by the number of processes sharing it. So if a process has 1000 pages all to itself, and 1000
shared with one other process, its PSS will be 1500"
([Linux, The /proc filesystem](https://docs.kernel.org/filesystems/proc.html)). Android
uses it as the headline: "This (PSS) total is what the system considers to be your physical
memory footprint" (Memory overview, above).

Apple describes its metric in terms of dirty pages: "iOS measures memory use as the number of
memory pages in use multiplied by page size, which is typically 16 KB". Freshly allocated
memory is "clean" until written; once written "it becomes “dirty,” and iOS dedicates RAM to
storing its content", and "Dirty memory contributes to the memory-use metric" (Reducing your
app's memory use, above).

So a resident-size reading and the number the OS limits you on can differ by everything that's
resident but clean: the code of every loaded library, fonts and models mapped from disk. One
iOS study read 31 MB before the first session and 159 MB after, from the task's resident size.
That shows the trend but says little about how close the app was to its limit. Use the counter
your platform's limit uses, and write its name next to every number you record.

```
  the whole box: the resident set (RSS), every page of the process in RAM, clean or dirty

  ┌────────────────────────────────┬─────────────────────────────────────┐
  │ dirty: pages the app has       │ resident but clean: the code of     │
  │ written to. iOS dedicates      │ every loaded library, fonts and     │
  │ RAM to storing them            │ models mapped from disk             │
  │                                │                                     │
  │ ▲ dirty memory contributes     │ ▲ file-backed: the kernel can drop  │
  │   to Apple's memory-use metric │   them and read them back           │
  └────────────────────────────────┴─────────────────────────────────────┘
  a resident-size reading and the number the OS limits you on can differ by the right-hand box
```

## 8.4 Teardown takes time

Closing a screen doesn't free its memory at that instant. Render threads finish their frame,
GPU resources are released asynchronously, and allocators keep freed pages for reuse. Android's
allocator, for example, has a "decay time" setting, where one option is to "Release the unused
pages at a device-specific interval", and an explicit purge to "immediately purge any memory
not in use"
([bionic `malloc.h`](https://android.googlesource.com/platform/bionic/+/refs/heads/main/libc/include/malloc.h)).

One early study read the host app's resident memory inside the callback that delivers the
closed screen's result, and recorded 140–200 MB still held. That callback can run before the
closed screen's render thread has finished tearing down, so the number may include memory that
was about to go.

Measure after things settle: wait a fixed time (the desktop release above returned another
145 MB in the three seconds after the call), or better, wait for the teardown signal you care
about. Then measure.

## 8.5 Leaks show as a slope

A single before-and-after pair can't tell a leak from a cache: both leave memory behind. Run
the open-use-close cycle many times in one process, sample after each close has settled, and
look at the shape. A step after the first session that stays flat is initialisation or a cache.
A slope is a leak.

```
  memory after each close has settled, round after round (schematic)

  a step, then flat: initialisation or a cache      a slope: a leak

  memory │                                         memory │                        ●
         │      ●─────●─────●─────●─────●                 │                  ●
         │      │                                         │            ●
         │      │                                         │      ●
         │ ●────┘                                         │ ●
         └──────────────────────────────► round           └──────────────────────────► round
```

One SDK ran this on a mid-range Android phone (Galaxy A70, Android 11): ten rounds of open,
run a session, close, with PSS sampled five seconds after each close.

```mermaid
flowchart LR
    A[Ten rounds,<br/>PSS after each] --> B{Slope?}
    B -- yes --> C[Heap dump:<br/>count instances,<br/>path to GC root]
    B -- yes --> D[Native heap profiler:<br/>unreleased bytes<br/>by callstack]
    C --> E[Fix one cause]
    D --> E
    E --> A
    B -- flat --> F[Done]
    style B fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

| Build | PSS after round 2 | After round 10 | Per round |
|---|---|---|---|
| Before | 163.7 MB | 247.3 MB | +10.4 MB |
| Release the activity reference and a static bitmap | 147.9 MB | 158.6 MB | +1.3 MB |
| Detach the native render thread from the VM before it exits | 145.8 MB | 153.0 MB | +0.9 MB |
| Free a per-session native structure | 143.3 MB | 146.8 MB | +0.44 MB |

The first heap dump (taken after a forced garbage collection) explained the 10 MB per round:
ten instances of the closed screen's activity, ten windows and ten full-screen bitmaps, about
95 MB of pixels. Following each activity's path to a GC root found two causes:

- A native global reference to each activity that was never deleted. A JNI global reference "is
  guaranteed to be valid until you call `DeleteGlobalRef`"
  ([Android, JNI tips](https://developer.android.com/training/articles/perf-jni)), so the
  activity and everything it pointed to stayed.
- A static field holding a snapshot bitmap of the last screen.

With both fixed the slope fell to 1.3 MB, and a second dump still showed ten activities, now
with no global reference on them. Their root paths went through thread objects: native render
threads that had exited while still attached to the VM. JNI tips is explicit: "Threads attached
through JNI must call `DetachCurrentThread()` before they exit", and for an attached thread "the
code you are running will never automatically free local references until the thread
detaches." Each dead thread stayed in the VM's thread list holding its local references, one
of which reached the activity. Nothing in the logs pointed at this; the dump's root paths did.

The last 0.4 MB per round was native memory, invisible to a Java heap dump. A native heap
profiler found it. Perfetto's heapprofd "tracks heap allocations & deallocations of an Android
process within a given time period" and reports "Unreleased malloc size: how many bytes were
allocated but not freed at this callstack"; it samples, "one allocation is sampled, on average,
every n bytes allocated", 4,096 by default
([Perfetto, Native heap profiler](https://perfetto.dev/docs/data-sources/native-heap-profiler)).
Started after round 2 and stopped after round 10, its unreleased bytes are a sampled estimate
of the growth over those rounds, by callstack. They pointed at a structure created per session
and never freed.

After the fixes, zero activities remained after round 10, and a second phone (Galaxy Note 8)
showed +0.36 MB per round. About 53 MB stayed above the pre-session baseline after the first
session and then stayed flat: the models kept warm on purpose (and freed by the release call
in §8.2), the graphics driver's process-wide pool (20 MB, set by the second session), and
file-backed pages of the library and fonts.

That remainder is the point of the first-session step: it's a decision, not a leak. Keep it if
warm models make the next session fast, document it, and give the host a way to release it.

> **Teacher's aside.** People hunt memory problems the way they hunt speed problems, with a
> benchmark of the feature. On a phone the symptoms turn up somewhere else: an app that
> restarts when you switch back to it, a crash report with no stack in your code, a slope that
> only matters on the fiftieth session. Those come from the OS acting on your footprint while
> your code isn't running. Measure across many sessions, after teardown, with the counter the
> OS uses.

## Check yourself

1. Your Android library frees its model cache in `onTrimMemory` when
   `level == TRIM_MEMORY_RUNNING_LOW`. On which Android versions does that code ever run, and
   how would you change it?
2. A release call blocks until the inference thread finishes so it can free the model. Why is
   that a bad design for a call the OS's memory warning triggers, and what should it do instead?
3. Memory after one session is 160 MB higher than before. Is that a leak? What measurement would
   tell you?
4. Two memory reports for the same build disagree by 80 MB. Give three reasons from this chapter
   they might both be right.
5. You measure memory straight after closing a screen and see little change. A colleague says
   the close path leaks. What would you do before agreeing?
6. A heap dump after ten rounds shows ten instances of a closed activity, but no JNI global
   reference holds any of them; each path to a GC root goes through a thread object, and none of
   those threads is running. What happened, and what is the fix?

(Answers in [`10-exercises.md`](10-exercises.md).)
