# 2. Measuring on real devices

A phone is a noisy instrument. Its clocks ramp up and down, it moves work between fast and
slow cores, it throttles when warm, and what it's pointed at changes how much work there
is. A measurement that ignores those gives you a number, just not one that means anything.
This chapter is about getting numbers you can compare.

## 2.1 Distributions, not averages

Users don't feel the average frame. They feel the bad ones. A preview that delivers 33 ms
frames with one 70 ms frame every second averages fine and looks broken.

Report frame times (or the gaps between frames) as percentiles:

| Percentile | What it tells you |
|---|---|
| p50 (median) | The typical frame |
| p95 | The slow frames, one in twenty |
| p99 | The stutters people notice and complain about |

Here's one camera screen on a 2019 mid-range phone, 60-second windows, before and after a
set of fixes ([file 05](05-doing-less-per-frame.md)):

| Build | fps | Frame gap p50 / p95 / p99 (ms) |
|---|---:|---|
| Before | 23.3 | 40.3 / 65.3 / 70.5 |
| After | 23.8 | 36.8 / 57.8 / 62.9 |

The frame rate barely moved. The p95 and p99 dropped by 7–8 ms. That's what users would
notice, and an fps counter alone would have hidden it.

## 2.2 Warm, cold and the first run

The first run of anything on a phone is unrepresentative, in both directions:

- **It's slower.** Caches are empty, shaders compile, and the CPU governor may start the work
  on a slow core at a low clock and only move it once the load persists. One placement
  routine deliberately didn't time a model's first CPU run because "a phone's governor starts
  it on slow cores".
- **It's what users see first.** Start-up is a cold run by definition.

So measure both, separately, and say which a number is. Benchmarks of steady-state speed
discard the first runs and report warm medians. Start-up measurements do the opposite: they
clear caches (or reinstall) and time the cold path, because that's the user's experience
after an install or an OS update ([file 06](06-start-up-and-warm-up.md)).

## 2.3 Heat

A phone can't sustain its peak. Android's thermal guidance: "Devices can only maintain a
high level of performance for a limited amount of time before being thermally throttled",
and "Once the device overheats, the workload must drop below the sustainable performance
level in order to dissipate heat"
([Android, Thermal API](https://developer.android.com/games/optimize/adpf/thermal)).

It happens faster than people expect. On the camera screen above, the phone's application
processor went from 33 °C to 50 °C in the 60-second measurement window. A benchmark that
runs for ten seconds measures a phone that hasn't warmed up; the user's five-minute session
runs on one that has.

Android 11 and later expose a forecast: `getThermalHeadroom` "predicts how long the device
can maintain the current performance level without overheating", returning a value from
"0.0f (no throttling, `THERMAL_STATUS_NONE`) to 1.0f (heavy throttling,
`THERMAL_STATUS_SEVERE`)" (same page), with the caveat that "Some devices might not fully
support this technology yet and return `THERMAL_STATUS_NONE` regardless". Record temperature
or headroom alongside your timings, and for sustained workloads measure for minutes.

## 2.4 GPU time

CPU time is easy to measure: read a clock before and after. GPU work is asynchronous. The
CPU records commands and moves on, and the GPU runs them later. A CPU timestamp around a draw
call measures how long it took to record, not to render.

Two ways to measure the GPU:

| Method | What it measures | Catch |
|---|---|---|
| **GPU timer queries** | The GPU's own time for a span of commands | Not every GPU supports them; results can be invalidated |
| **Force a wait** (`glFinish`, or waiting on a fence) | CPU time until the GPU has finished everything | An upper bound: includes idle time and queuing, and the wait itself changes the pipelining |

```mermaid
sequenceDiagram
    participant C as CPU
    participant G as GPU
    rect rgba(255, 143, 163, 0.18)
    Note over C: read the CPU clock
    C->>G: record the draw commands
    Note over C: read the CPU clock again<br/>= time to record, not to render
    end
    Note over C: moves on
    rect rgba(149, 213, 178, 0.18)
    G->>G: runs the commands, later
    Note over G: a timer query measures this:<br/>the GPU's own time for the span
    end
    C->>G: force a wait (glFinish, or a fence)
    G-->>C: everything finished
    Note over C,G: the wait's CPU time is an upper bound:<br/>idle time and queuing are in it too
```

On OpenGL ES, timer queries come from `EXT_disjoint_timer_query`, which "provides a query
mechanism that can be used to determine the amount of time it takes to fully complete a set
of GL commands". The "disjoint" part is a warning: "Disjoint operations occur whenever a
change in the GPU occurs that will make the values returned by this extension unusable for
performance metrics", for instance because "mobile GPUs need to proactively try to conserve
power, which might cause the GPU to go to sleep". After a disjoint event, "all time values
that were filled since the previous disjoint check should be considered undefined"
([Khronos, EXT_disjoint_timer_query](https://registry.khronos.org/OpenGL/extensions/EXT/EXT_disjoint_timer_query.txt)).
Check the flag and throw away the affected samples.

Some GPUs don't support the extension at all (a PowerVR GPU in one low-end Android device
measured here didn't). There you're left with the forced-wait upper bound, and you should say so next
to the number.

```mermaid
flowchart TD
    Q{"does this GPU support<br/>timer queries?<br/><i>EXT_disjoint_timer_query on OpenGL ES</i>"}
    Q -->|yes| TQ["time the span with<br/>GPU timer queries"]
    TQ --> D{"disjoint flag set?<br/><i>e.g. the GPU went to sleep<br/>to save power</i>"}
    D -->|no| OK["<b>keep the samples</b><br/>the GPU's own time"]
    D -->|yes| X["<b>throw away every sample</b><br/>since the previous check:<br/>those values are undefined"]
    Q -->|"no, like the PowerVR GPU<br/>in one low-end device"| FW["force a wait<br/>(glFinish, or a fence)"]
    FW --> UB["<b>an upper bound</b><br/>say so next to the number"]

    style OK fill:#1b4332,stroke:#95d5b2,color:#fff
    style X fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style UB fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 2.5 Measuring changes what you measure

Instrumentation has a cost, and on small spans it can be bigger than the thing measured.
Timing each of six small blur passes separately on OpenGL ES read 5.4 ms for the whole blur,
about 0.5 ms per pass, because each timed pass needs its own setup and flush. Timing the six
as one span read 2.4 ms. Leaving the passes out altogether saved 0.7 ms of a 29 ms frame. All
three numbers are "the blur's cost", and they differ by a factor of eight.

```
  "the blur's cost", three ways (six small passes, OpenGL ES, a 29 ms frame)

  each pass timed separately   5.4 ms  ███████████████████████████
  the six timed as one span    2.4 ms  ████████████
  saved by leaving them out    0.7 ms  ███▌
```

Rules that follow:

- Measure the largest span that answers your question.
- Compare against a build with the work removed, not only against the instrumented number.
- Keep measuring code out of shipping builds, or make it switchable at run time, so it
  doesn't stay in the user's frame budget.

## 2.6 Leave one out

When a frame is GPU-bound and you don't know what's expensive, remove one layer at a time
and measure what's left. The same camera screen, all fixes applied, GPU time per frame (p50):

| Left out | GPU ms | Saved |
|---|---:|---:|
| Nothing | 29.1 | |
| The camera feed pass | 22.1 | 7.0 |
| The outlines | 27.2 | 1.9 |
| The chrome: header, footer, buttons, links | 15.3 | 13.8 |
| All of the above | 9.8 | 19.3 |

Nearly half the frame was the text and buttons around the camera, not the camera. That's
the kind of result you don't guess. [File 05](05-doing-less-per-frame.md) shows what to do
with it.

## 2.7 Conditions

Write down, with every run, what would change the result:

| Condition | Why it matters |
|---|---|
| Device, OS version, build | Different drivers, schedulers, compilers |
| Warm-up time before measuring | The first seconds include compiles and clock ramp-up |
| Charging or on battery, battery level | Charging adds heat of its own; if you can't avoid it (USB for logging), say so |
| Screen state, brightness | Display work and heat |
| Idle time before the run | Heat left over from the previous run |
| The scene in front of the camera | The camera's frame rate drops in dim light (10 fps against 25–30 in the runs here), and some work runs per frame |
| One run at a time | Two runs on one phone, or a busy build machine on a desktop, share CPU and heat |

The camera row deserves a second look. In dim light, the same phone delivered 10 camera
frames a second instead of 25–30, and every per-frame cost dropped with it. A performance
test that points the phone at a dark desk is testing a lighter workload.

## Check yourself

1. Two builds both average 30 fps on a camera screen. One has a p99 frame gap of 45 ms and
   the other 90 ms. Which do users prefer, and why doesn't the average show it?
2. A benchmark runs a model 20 times and reports the mean. On a phone, the first run takes
   four times as long as the rest. What does the mean represent, and how would you report
   this instead?
3. You time a draw call with the CPU clock and get 0.3 ms. The frame is still slow. What did
   you measure, and how would you measure the GPU side on a phone without timer queries?
4. A ten-second benchmark shows a new algorithm 15 % faster than the old one on a phone.
   Users report the phone gets hot and the feature slows down after a minute. What did the
   benchmark miss, and how would you redesign it?
5. Instrumented, a set of passes reads 5.4 ms; as one span, 2.4 ms; removed, the frame gets
   0.7 ms faster. Which number would you use to decide whether to remove the passes, and why?

(Answers in [`10-exercises.md`](10-exercises.md).)
