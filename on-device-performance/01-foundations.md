# 1. Foundations — what "fast" means on a device

**Who can skip this:** if you can name the frame budget at 30 and 60 fps, say what the OS
does when an app's main thread is stuck for 250 ms or 5 s, and explain why a benchmark on
your laptop says little about a mid-range phone, skip to [file 02](02-measuring-on-real-devices.md).
Everyone else: this chapter sets up the vocabulary, the budgets and the working loop the
rest of the course uses.

## 1.1 The problem

A feature runs well on the developer's laptop and on the flagship phone in the office.
Then it ships, and the reports come in from phones that cost a fifth as much: the camera
preview stutters, the first screen takes ten seconds, the phone gets hot, the app is killed
in the background. Nothing in the code changed between the office and the field. The
device did.

This course is about making apps and libraries perform on the devices people actually own:
phones, tablets and browsers, where the CPU cores aren't all equal, the GPU's driver has its
own opinions, the phone throttles when it's warm, and the OS kills you if you use too much
memory. The examples come from camera and on-device ML workloads, which push all of those
limits at once, but the lessons apply to any app that draws, computes or starts up.

## 1.2 Five things users feel

"Performance" is several different qualities, measured differently and fixed differently:

| Quality | What the user notices | Measured as |
|---|---|---|
| **Start-up** | Time from tap to a usable screen | Wall-clock time per phase (file 06) |
| **Smoothness** | Stutter in scrolling, animation or a camera preview | Frame times and their percentiles (file 05) |
| **Responsiveness** | Taps that do nothing for a moment, or a frozen screen | Main-thread stalls (file 07) |
| **Sustained speed** | A task that slows down after a minute; a hot phone | Throughput over minutes, temperature (file 02) |
| **Memory** | The app restarting when you come back to it, or crashing | Footprint, and what the OS does about it (file 08) |

A change can improve one and hurt another. More threads can raise throughput and wreck
smoothness; caching can speed start-up and cost memory. Say which quality you're working on.

## 1.3 Budgets

Some of these qualities have hard numbers, set by the display or by the OS.

**Frames.** A display refreshing at 60 Hz shows a new frame every 1000 / 60 = 16.7 ms. If
your frame isn't ready, the previous one is shown again, and the user sees a stutter. At
30 fps the budget is 33.3 ms. Android's guidance: "your app must render frames in under
16ms to achieve 60 frames per second (fps)", and "Frozen frames are UI frames that take
longer than 700ms to render"
([Android vitals, Slow rendering](https://developer.android.com/topic/performance/vitals/render)).

**The main thread.** Both platforms watch the thread that handles input and drawing:

| Platform | Threshold | What happens |
|---|---|---|
| Apple | 250 ms | "Most of Apple's developer tools start reporting issues when the period of unresponsiveness for the main run loop exceeds 250 ms" ([Apple, Understanding hangs](https://developer.apple.com/documentation/xcode/understanding-hangs-in-your-app)) |
| Android | 5 s | An ANR when "your app has not responded to an input event (such as a key press or screen touch) within 5 seconds" ([Android vitals, ANRs](https://developer.android.com/topic/performance/vitals/anr)) |

Apple adds a perception bar: "A delay of less than 100 ms in a discrete user interaction is
rarely noticeable, but even a few hundred milliseconds can make people feel that an app is
unresponsive" (same page). The ANR is the point where Android offers to kill your app; users
have given up long before.

```
  the frame and main-thread numbers above, on one clock

     16.7 ms ┤ one frame at 60 Hz: miss it and the previous frame is shown again
     33.3 ms ┤ one frame at 30 fps
      100 ms ┤ Apple: a delay shorter than this is "rarely noticeable"
      250 ms ┤ Apple's tools start reporting a hang
      700 ms ┤ Android: a frozen frame
         5 s ┤ Android: an ANR, the point where it offers to kill your app
             ▼ users have given up long before
```

**Memory.** No fixed number, which makes it harder. The OS decides from the device's total
memory and what else is running ([file 08](08-memory.md)).

## 1.4 The device spread

The reason a laptop benchmark misleads isn't only that phones are slower. It's that they're
slower by different amounts for different work, and that some rules flip.

The same ML model (a document detector), on the CPU, warm, median:

| Device | Threads | Time |
|---|---:|---:|
| Apple M5 Max laptop | 18 | 19.5 ms |
| Apple M5 Max laptop | 1 | 33.7 ms |
| Samsung Galaxy Z Flip7 (2025) | 1 | 48 ms |
| Samsung Galaxy Z Flip7 | all 10 | 189 ms |
| Samsung Galaxy A70 (2019, mid-range) | 1 | 206 ms |

Two lessons are already in that table. The mid-range phone is ten times slower than the
laptop. And on the laptop more threads helped, while on the phone using all its cores made
the model four times slower than using one. [File 03](03-cores-and-threads.md) explains why.
A rule learned on the laptop ("parallelise it") was wrong on the target.

So the first rule of this course: decide on the slowest device you support, measured on that
device. Keep a few real phones covering the range (an old mid-range Android phone, a current
flagship, an older iPhone) and measure there.

> **Teacher's aside.** People treat the laptop as a fast phone and scale its numbers down.
> It isn't one. Phones have cores of different speeds, a scheduler that moves work between
> them, GPUs from several vendors with drivers of uneven quality, and a thermal limit the
> laptop's fan hides. A laptop number tells you whether code is correct and roughly what it
> costs. It doesn't tell you which design wins on the phone.

## 1.5 Where time goes

When something is slow, the time is going to one of four places. Finding which is most of the
work:

| Bound | Symptom | First tool |
|---|---|---|
| **CPU-bound** | A thread is busy the whole time | A CPU profiler, per-thread CPU time |
| **GPU-bound** | The CPU finishes the frame early and waits; frame time tracks GPU time | GPU timer queries (file 02 §2.4) |
| **Waiting** | Threads are idle: for I/O, a lock, the network, a camera frame | Thread state sampling, timestamps around waits |
| **Blocked in the system** | A thread is stuck inside an OS or driver call | Sampling the thread's stack (file 07) |

A frame that takes 29 ms can be 29 ms of GPU work with the CPU idle for most of it. Optimising
the CPU side of that frame changes nothing. [File 05](05-doing-less-per-frame.md) has a real
breakdown.

## 1.6 The working loop

1. Pick the quality and the device: "camera preview smoothness on the 2019 mid-range phone".
2. Measure it there, as a distribution, under stated conditions ([file 02](02-measuring-on-real-devices.md)).
3. Find the bound: CPU, GPU, waiting or blocked.
4. Change one thing.
5. Measure again, on the same device, under the same conditions, and check the other four
   qualities didn't get worse.

```mermaid
flowchart TD
    Q["<b>1. Pick the quality and the device</b><br/><i>camera preview smoothness on the<br/>2019 mid-range phone</i>"]
    M["<b>2. Measure it there</b><br/>as a distribution, under stated conditions"]
    B{"<b>3. Find the bound</b>"}
    CPU["CPU-bound"]
    GPU["GPU-bound"]
    WAIT["waiting"]
    BLK["blocked in the system"]
    C["<b>4. Change one thing</b>"]
    R["<b>5. Measure again</b><br/>same device, same conditions"]
    Q --> M --> B
    B --> CPU --> C
    B --> GPU --> C
    B --> WAIT --> C
    B --> BLK --> C
    C --> R
    R -.-> B
    R -.-> O["check the other four qualities<br/>didn't get worse"]
    M -.-> L["not on the laptop:<br/>its numbers don't say which<br/>design wins on the phone"]

    style M fill:#1b4332,stroke:#95d5b2,color:#fff
    style O fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## Check yourself

1. A camera screen hits 60 fps on a laptop and 22 fps on a mid-range phone. A colleague says
   the phone is "about three times slower" and proposes optimising until the laptop does
   180 fps. What's wrong with that plan?
2. Why does a 300 ms stall on the main thread matter, when Android doesn't report an ANR
   until 5 s?
3. A change moves image processing onto all CPU cores. Throughput rises 30 % on a laptop.
   Name two of §1.2's qualities that could get worse on a phone, and why.
4. A frame takes 29 ms. The CPU-side code for the frame takes 6 ms. What's the likely bound,
   and what would you measure next?
5. Your team owns one test phone, a current flagship. Make the case for buying an older
   mid-range phone, using this chapter's table.

(Answers in [`10-exercises.md`](10-exercises.md).)
