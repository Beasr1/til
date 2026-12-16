# 4. GPU or CPU

"Run it on the GPU" sounds like free speed. For large, parallel work it often is. For the
small models and short kernels typical of on-device features, it's a coin toss that varies
by phone, and the GPU path brings costs the CPU path doesn't: shader compiles, driver bugs,
hardware limits and a second code path to test. This chapter shows how the toss came out
across four devices, what the GPU path cost to get right, and how to decide.

## 4.1 Why the GPU can lose

A GPU is fast at doing the same thing to a lot of data at once. Getting work to it has fixed
costs: recording and submitting commands, launching each kernel, moving inputs to memory the
GPU can read and results back, and compiling each kernel the first time it runs. For a large
matrix multiply those costs vanish into the work. For a model that runs in 2 ms on the CPU,
they can be most of the time.

That's the usual explanation, and it predicts the pattern below: the GPU's advantage grows
with the size of the model, and shrinks or reverses on small ones. It doesn't predict which
phone will be which. That depends on the GPU, its driver and the software stack between your
code and it, and it has to be measured.

## 4.2 Four devices, seven models

Seven vision models, each timed warm on the GPU (through a cross-platform GPU compute
library) and on the CPU, medians in ms, GPU / CPU:

| Model | Apple M5 Max | iPhone 14 | Galaxy S24 Ultra | Galaxy Z Flip7 |
|---|---|---|---|---|
| Face detector | 3.4 / 4.0 | 12.3 / 3.1 | 8.9 / 11.6 | 16.6 / 21.3 |
| Face landmarks | 3.8 / 9.1 | 20.1 / 9.9 | 23.8 / 27.9 | 27.6 / 76.6 |
| Blendshapes | 1.0 / 0.8 | 9.8 / 1.3 | 8.7 / 2.5 | 7.7–14.7 / 11.4–33 |
| Occlusion | 2.2 / 5.8 | 22.8 / 7.8 | 15.0 / 10.1 | 21.0 / 35.5 |
| Document detector | 3.2 / 18.7 | 48.0 / 32.0 | 53.0 / 73.4 | 48.5 / 189 |
| Text detector | 12.6 / 54.9 | 157 / 148 | 186 / 531 | 205 / 834 |
| Text recogniser | 8.9 / 28.6 | 111 / 73 | 95 / 353 | 138 / 860 |

Read it by column. On the laptop the GPU wins everything but the tiniest model. On the
iPhone 14, through this library, the CPU wins every model. On the two Android flagships the
GPU wins the large text models by three to six times, and the small models are close or go
to the CPU.

⚠️ The Flip7's CPU column was measured with the all-cores thread pool from
[file 03 §3.2](03-cores-and-threads.md#32-one-thread-beat-ten). Re-measured with one thread,
face landmarks took 23.0 ms on the CPU against the GPU's 30.7, and the decision flipped. The
CPU number you compare against has to be your best CPU number, or the comparison is rigged.

```mermaid
flowchart LR
    subgraph RIG["CPU timed with the all-cores pool"]
        direction TB
        R1["face landmarks, Galaxy Z Flip7<br/>GPU 27.6 ms · CPU 76.6 ms"] --> R2["GPU wins"]
    end
    subgraph FAIR["CPU re-measured with one thread"]
        direction TB
        F1["face landmarks, Galaxy Z Flip7<br/>GPU 30.7 ms · CPU 23.0 ms"] --> F2["<b>CPU wins:<br/>the decision flips</b>"]
    end
    RIG -.->|"same model, same phone"| FAIR

    style R2 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style F2 fill:#1b4332,stroke:#95d5b2,color:#fff
```

Not every phone's GPU is close. On one Huawei phone (Kirin 9000S), a face frame took about
405 ms on its GPU against about 20 ms on its CPU, twenty times slower.

## 4.3 What the GPU path cost

Speed is half the story. The other half is what it took to make the GPU path work at all on
the phones in the field:

- **Hardware limits.** A 2019 mid-range phone's GPU reported 16 KiB of workgroup shared
  memory. The library's matrix-multiply kernel asked for 18,432 bytes, and the launch failed
  inside the library. The failure left the GPU state unusable and document capture analysed
  nothing. The fix was a capability check that refuses GPUs below the kernel's requirement.
- **Driver compiler bugs.** On one phone's GPU, the OpenGL ES shader compiler silently
  dropped writes to a struct passed `inout` when another argument read the same struct.
  Certain strokes in the UI drew nothing. There was no compile error and no warning; it was
  found by rendering offscreen and reading the pixels back.
- **Start-up.** Every kernel compiles on first use, and on a cold driver cache that can take
  seconds ([file 06](06-start-up-and-warm-up.md)).
- **Deciding.** Choosing GPU or CPU per model by timing both at start-up took about 97 % of
  the models' preparation time. On an iPhone X it cost about 5.5 seconds, only to put every
  model on the CPU.

The first of those, as a chain of cause and effect:

```mermaid
flowchart TD
    HW["2019 mid-range phone's GPU:<br/>16 KiB of workgroup shared memory"] --> L["the launch fails<br/>inside the library"]
    K["the library's matrix-multiply kernel<br/>asks for 18,432 bytes"] --> L
    L --> ST["GPU state left unusable"]
    ST --> NO["<b>document capture analysed nothing</b>"]
    FIX["<b>capability check</b><br/>refuse GPUs below the<br/>kernel's requirement"] -.->|"the fix: never get here"| L

    style NO fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style FIX fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 4.4 How to decide

The options, from most to least work at run time:

| Approach | Pros | Cons |
|---|---|---|
| Time both on the device at start-up, pick the faster | Right for that device, today | Seconds of start-up; noisy (heat, clocks, the thread pool) |
| Correctness self-test on the GPU; use it if it passes | Catches broken drivers and limits; cheap | Doesn't check speed: a slow GPU passes |
| Capability checks (limits, features) before trying | Cheap; no device lists | Only catches what you know to check |
| A list of device models | Simple | Stale the day a new phone ships; encodes guesses |
| One path for everyone | Simplest, one thing to test | Leaves speed on the table on some devices |

The SDK in these measurements tried most of them in turn. Timing trials went first, because
of their start-up cost. Then a self-test that failed only on errors, NaN or infinity, or the
wrong output shape, combined with capability checks; never a device list. In the end it
dropped the GPU path for these models altogether; every platform now runs them on an
optimised CPU library. The GPU's wins on two flagships didn't pay for the start-up time, the
driver workarounds and the package size (removing the GPU stack cut the delivered Android
package by 42 %: [binary-size course, file 05 §5.5](../binary-size/05-dependencies.md#55-whole-stacks)).

That's not a general verdict on GPUs. A different workload, with bigger models and more of
them per frame, could come out the other way. It's an example of deciding on the full cost
of a path, measured on the devices you support, rather than its best-case speed.

```mermaid
flowchart TD
    B["<b>your best CPU number</b><br/><i>one thread, on big.LITTLE phones</i>"] --> W{"on the devices you support,<br/>does the GPU win?"}
    W -->|no| CPU["<b>one CPU path</b><br/>one thing to test"]
    W -->|yes| P{"does the win pay for the full cost?<br/>start-up compiles, driver workarounds,<br/>hardware limits, a second path to test,<br/>package size"}
    P -->|no| CPU
    P -->|yes| G["GPU path, guarded:<br/>capability checks before trying,<br/>then a correctness self-test"]
    G -.-> GN["never a device list.<br/>The self-test doesn't check speed:<br/>a slow GPU passes"]
    CPU -.-> SDK["the SDK here: dropped the GPU path<br/>for these models. Delivered Android<br/>package −42 %"]

    style P fill:#1b4332,stroke:#95d5b2,color:#fff
    style GN fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

> **Teacher's aside.** "The GPU is faster" is a statement about throughput on large parallel
> work, usually measured on a desktop. On a phone, for small models, it's a per-device,
> per-model empirical question, and the GPU path has costs the speed chart doesn't show:
> compile time at start-up, drivers that fail in new ways, hardware limits, and a second
> path that doubles your testing. Count all of it before you choose.

## Check yourself

1. Using §4.1's reasoning, explain why the GPU wins the text models on the S24 Ultra by a wide
   margin but loses the blendshapes model.
2. A colleague benchmarks GPU against CPU on a phone and finds the GPU twice as fast. You find
   their CPU numbers used a thread pool with one thread per core. What would you re-measure,
   and why might the conclusion change?
3. A self-test that compares GPU output with CPU output passes on a phone whose GPU takes
   405 ms per frame. What did the self-test check, what didn't it, and what would you add?
4. Why is a list of known-bad GPU models a poor way to protect against the 16 KiB workgroup
   memory problem? What check replaces it?
5. Timing both paths at start-up gives the right answer for each device. Argue against it,
   using numbers from this chapter, and say what you'd do instead.

(Answers in [`10-exercises.md`](10-exercises.md).)
