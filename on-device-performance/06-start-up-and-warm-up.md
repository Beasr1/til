# 6. Start-up and warm-up

Start-up is the one performance every user experiences, and the one developers see least:
their phones have warm caches and the app has been installed for weeks. This chapter breaks
start-up into phases, shows that the expensive phase is often not the one you'd guess, and
covers the cache that decides whether a GPU app starts in 0.1 seconds or 11.

## 6.1 Time it by phase

"The first screen takes ten seconds" isn't actionable. A timeline is: record a timestamp at
the start and end of each phase, on the device, and write them somewhere you can read later
(a log, a diagnostics file).

One SDK's preparation of seven vision models, on two iPhones with warm caches, broke down
like this:

| Phase | Share of preparation |
|---|---|
| Decrypt, parse, build and upload all seven models | about 0.15 s in total |
| Timing GPU against CPU for each model, to choose where it runs | about 97 % |

The phase everyone suspected (loading and decrypting the model files) was negligible. The
phase nobody thought of as start-up (a measurement routine) was almost all of it. On the
older phone, an iPhone X, the trials took about 5.5 seconds and ended by putting every model
on the CPU ([file 04 §4.3](04-gpu-or-cpu.md#43-what-the-gpu-path-cost)). Removing them was the
largest start-up win available, and nobody would have found it without the timeline.

## 6.2 Shader compilation and the pipeline cache

GPU code has to be compiled for the specific GPU before it runs, and the result is expensive
to produce. Drivers keep compiled pipelines in a cache, and APIs let apps keep their own. The
Vulkan specification describes the purpose: "Pipeline cache objects allow the result of
pipeline construction to be reused between pipelines and between runs of an application"
([Vulkan specification, Pipeline Cache](https://docs.vulkan.org/spec/latest/chapters/pipelines.html)).
Metal and OpenGL ES drivers keep similar caches of their own.

Whether that cache is warm decides start-up. The same app, 151 compute pipelines:

| Device | Cold cache | Warm cache |
|---|---:|---:|
| iPhone X (2017) | 11.5 s | about 0.1 s |
| iPhone 14 Pro (2022) | 3–6 s | about 0.04 s |

A factor of a hundred, and only cold-cache users see the bad number. The cache is cold after
a fresh install and after clearing caches, and probably after an OS update, which ships new
drivers. On iOS this cache survived installing the app over itself but not uninstalling it,
so a developer who reinstalls during testing never sees a cold start. Test start-up after
uninstalling, on the oldest phone you support.

```mermaid
stateDiagram-v2
    direction LR
    state "cold cache" as Cold
    state "warm cache" as Warm
    [*] --> Cold: fresh install
    Cold --> Warm: pipelines compiled once
    Warm --> Warm: app installed over itself (iOS)
    Warm --> Cold: uninstalled (iOS)
    Warm --> Cold: caches cleared
    Warm --> Cold: OS update, probably (new drivers)
    note left of Cold
        151 pipelines
        iPhone X 11.5 s
        iPhone 14 Pro 3–6 s
    end note
    note right of Warm
        iPhone X about 0.1 s
        iPhone 14 Pro about 0.04 s
    end note
    classDef bad fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    classDef good fill:#1b4332,stroke:#95d5b2,color:#fff
    class Cold bad
    class Warm good
```

The options, roughly in order of how much they help:

- **Compile less.** Every pipeline you don't need is one you don't compile. The SDK above
  later dropped its GPU path for these models entirely; its CPU library had all seven models
  ready in 47 ms on the iPhone 14 Pro and 149 ms on the iPhone X.
- **Compile what the first screen needs, first.** See §6.3.
- **Compile ahead, off the critical path,** while the user is doing something else (reading a
  consent screen, say), and measure nothing in that warm-up: its only job is to fill the
  cache.
- **Ship or save a pipeline cache** where the API allows it, so the second launch is warm even
  if the driver's own cache was cleared.

## 6.3 Contention: the first frame waits behind everything

On an iPad, the first frame of a cold launch didn't appear for several seconds. Sampling the
main thread showed no samples at all for 2.7 seconds: it wasn't computing, it was blocked.
The stack ended in the first frame's texture allocation, waiting inside the GPU kernel driver
behind 158 pipeline creations that had been started concurrently at launch.

Starting all the compiles at once looked like good parallelism. It meant the one piece of
work the user was waiting for, drawing the first screen, queued behind work that wouldn't be
needed for minutes. The fix was to compile the pipelines the current screen needs first and
the rest afterwards. The general rule: at start-up, order work by when the user will need
its result, and don't let background work share a queue with the first frame.

```mermaid
sequenceDiagram
    participant S as Start-up work
    participant M as Main thread
    participant D as GPU kernel driver
    rect rgba(255, 143, 163, 0.18)
    S->>D: 158 pipeline creations, all started at launch
    M->>D: allocate the first frame's texture
    Note over M: no samples at all for 2.7 s<br/>blocked, not computing
    D-->>M: texture, after the work queued ahead of it
    end
    rect rgba(149, 213, 178, 0.18)
    Note over S,D: the fix: order work by when the user needs its result
    S->>D: the pipelines the current screen needs
    M->>D: the first frame
    S->>D: the rest, afterwards
    end
```

## 6.4 Warm-up is not representative, in both directions

[File 02 §2.2](02-measuring-on-real-devices.md#22-warm-cold-and-the-first-run) said the first
runs are slow. That has two consequences for start-up work:

- **Don't make decisions from warm-up measurements.** A device judged during its first
  seconds is judged while it compiles shaders and ramps its clocks. [File 05 §5.5](05-doing-less-per-frame.md#55-decide-on-the-cost-of-the-thing-youd-remove)
  had a fallback rule that did exactly this and picked the wrong look for a whole session.
- **Don't measure start-up warm.** The user's start-up is cold. A dashboard of warm launches
  on developer phones reports a number no new user will ever see.

## 6.5 Do it later, or not at all

Much start-up work is there because it was easiest to put it there. For each phase, ask:

| Question | If yes |
|---|---|
| Does the first screen need it? | Keep it on the critical path, and make it fast |
| Is it needed soon, but not first? | Start it after the first frame, in the background |
| Is it needed only on some paths? | Load it on first use |
| Is it measuring something to make a choice? | Can the choice be made statically, cached, or dropped? |

The models in §6.1 are an example of the last row. A measurement that runs on every launch to
choose between two paths costs every user, every time. A static choice costs nobody at
start-up, and if it's wrong for some devices, that's worth knowing and fixing directly.

> **Teacher's aside.** People optimise start-up by guessing which step is heavy: usually
> loading files, because files feel slow. The two biggest costs in this chapter were a
> measurement routine and a compiler cache, neither of which looks like start-up work in the
> code. Put timestamps around every phase on a cold device before you change anything.

## Check yourself

1. A team spends a week making model files load faster. Start-up doesn't improve. Using §6.1,
   say what they should have done first and what they might have found.
2. Every developer reports that start-up is under a second. New users report ten seconds on
   older phones. Give two reasons from this chapter the developers never see the slow start.
3. Why did starting all 158 pipeline compiles concurrently at launch delay the first frame, and
   what ordering fixes it?
4. A warm-up routine runs each model once at start-up and records how long it took, then uses
   that to decide whether to use the GPU. What's wrong with deciding from those numbers?
5. Classify these start-up tasks using §6.5's table, and say what you'd do with each: loading
   the translation for the user's language; loading a face model used two screens later;
   timing the network to choose an upload quality; compiling the camera screen's shaders.

(Answers in [`10-exercises.md`](10-exercises.md).)
