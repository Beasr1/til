# 7. The main thread

Every app has one thread that handles input and drives drawing. When it's busy or stuck,
taps do nothing and the screen freezes, however fast everything else is. This chapter covers
what the platforms measure, why "the main thread was away" can mean three different things,
and how to find out where it was on a phone in the field.

## 7.1 What the platforms watch

[File 01 §1.3](01-foundations.md#13-budgets) gave the thresholds: Apple's tools report a
hang when "the period of unresponsiveness for the main run loop exceeds 250 ms"; Android
raises an ANR when an input event hasn't been handled "within 5 seconds". Apple states the
usual cause plainly: "A hang is almost always the result of long-running work on the main
thread" ([Apple, Understanding hangs](https://developer.apple.com/documentation/xcode/understanding-hangs-in-your-app)).
Android: "When the UI thread of an Android app is blocked for too long, an "Application Not
Responding" (ANR) error is triggered"
([Android vitals, ANRs](https://developer.android.com/topic/performance/vitals/anr)).

The rule that follows is old and still the most broken: nothing slow runs on the main
thread. No file or network I/O, no model inference, no large decode, no lock that a
background thread might hold for long.

## 7.2 Busy, blocked or idle

A diagnostic that measures "time the main thread spent outside our event handlers" sounds
like a stall detector. It isn't, quite. That time includes three different states:

| State | What the thread is doing | Is it a problem? |
|---|---|---|
| **Busy** | Running code: ours, a framework's, the system's | Yes, if long |
| **Blocked** | Waiting inside a call: a lock, a driver, a synchronous I/O | Yes, if long |
| **Idle** | Asleep in the run loop, waiting for the next event or frame | No: that's the healthy state |

One SDK's journal recorded the gap between the end of one UI event and the start of the
next. On a desktop run it showed many 270–320 ms gaps, and sampling showed none of them were
stalls: the thread was asleep, waiting for the next frame. On several older iPhones the same
measure showed gaps of 2.8 to 4.6 seconds at launch. The same kind of cold-start gap, sampled
on an iPad, turned out to be a real block (§7.3); the iPhone gaps were still waiting to be
sampled when this was written.

To tell the states apart you need to know whether the run loop is asleep. On Apple
platforms, run-loop observers report when the loop is about to wait and when it wakes up. If
the thread hasn't reached "about to wait" for 200 ms, it's busy or blocked; if it's waiting,
it's idle.

## 7.3 Sampling a stuck thread

Knowing the main thread was busy for 3 seconds is the start. You need where. The technique:
a watchdog thread notices the main thread has been away from its run loop for longer than a
threshold (200 ms here), then samples the main thread's stack every few milliseconds (15 ms
here) until it returns, and records the innermost frames, the heaviest frames and the
heaviest whole stacks.

```mermaid
sequenceDiagram
    participant W as Watchdog thread
    participant M as Main thread
    M->>M: leaves its run loop
    Note over W: away longer than 200 ms?
    rect rgba(255, 143, 163, 0.18)
    loop every 15 ms, until it returns
        W->>M: sample the stack
    end
    end
    M->>M: back in its run loop
    W->>W: record the innermost frames, the heaviest<br/>frames and the heaviest whole stacks
```

Two things make this possible and cheap on Apple's arm64 devices:

- **Frame pointers are always there.** Apple's arm64 ABI requires that "The frame pointer
  register (x29) must always address a valid frame record", and so "stack traces are always
  meaningful, even without debug information"
  ([Apple, Writing ARM64 code for Apple platforms](https://developer.apple.com/documentation/xcode/writing-arm64-code-for-apple-platforms)).
  Walking a suspended thread's stack is following a linked list of saved frame pointers and
  return addresses.
- **Symbolication can happen later.** The sampler records image identifiers and offsets, not
  names. Your own frames are symbolicated with the release's archived symbols (see the
  [binary-size course, file 02 §2.5](../binary-size/02-whats-inside-a-binary.md#25-keep-what-you-strip)).
  System frames show as redacted on the device, but with the image's UUID and offset kept, the
  matching OS version's symbols can name them afterwards.

A sampler also tells you when the thread was blocked rather than busy: no samples land in
your code at all, and the stack sits in a system call. The cold-start stall in
[file 06 §6.3](06-start-up-and-warm-up.md#63-contention-the-first-frame-waits-behind-everything)
was found exactly this way: 2.7 seconds with the main thread parked in the GPU driver,
waiting behind pipeline compiles.

```mermaid
flowchart TD
    A["the main thread is away<br/>from its run loop"] --> Q1{"has it reached<br/>'about to wait'?<br/><i>a run-loop observer says</i>"}
    Q1 -->|"yes: it's waiting"| IDLE["<b>idle</b><br/>asleep, waiting for the next event or frame:<br/>the healthy state"]
    Q1 -->|"not for 200 ms"| SAMP["busy or blocked:<br/>sample its stack"]
    SAMP --> Q2{"where do the<br/>samples land?"}
    Q2 -->|"in running code: ours,<br/>a framework's, the system's"| BUSY["<b>busy</b><br/>that code is doing the work"]
    Q2 -->|"none in your code,<br/>the stack sits in a system call"| BLK["<b>blocked</b><br/>the fix is usually elsewhere:<br/>the thing it's waiting for"]
    BLK -.-> EX["2.7 s parked in the GPU driver,<br/>behind pipeline compiles"]

    style IDLE fill:#1b4332,stroke:#95d5b2,color:#fff
    style BLK fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 7.4 The platform's own reports

Both platforms collect hang reports from the field, so you don't have to build everything:

- **Apple MetricKit** delivers diagnostic payloads to the app, including hang diagnostics: "a
  diagnostic report for an app that is too busy to handle user input responsively", with the
  hang's duration and "The call stack for the app hang report"
  ([Apple, MXHangDiagnostic](https://developer.apple.com/documentation/metrickit/mxhangdiagnostic)).
  The class page now marks it deprecated in favour of a newer `HangDiagnostic`; check the
  current API for your deployment target. Reports only cover hangs past the OS's own
  threshold.
- **Android vitals** in the Play Console aggregates ANRs and slow and frozen frames from
  users' devices ([Android vitals](https://developer.android.com/topic/performance/vitals/anr)).

They're the right first stop. Their limits are their thresholds (shorter stalls aren't
reported), their delay (they arrive later or in aggregate), and their reach: an SDK inside
someone else's app doesn't see the host app's vitals console. A sampler of your own, writing
to your own diagnostics, fills those gaps.

> **Teacher's aside.** "The main thread was away for 300 ms" sounds like a stall, and people
> chase it. Often the thread was simply idle, asleep between frames. Before optimising,
> separate busy from blocked from idle, then look at the stack. Busy means your code or a
> framework is doing work there; blocked means it's waiting for something, and the fix is
> usually elsewhere: the thing it's waiting for.

## Check yourself

1. A diagnostic reports the main thread "away" for 300 ms between UI events, many times a
   session, on a desktop. What would you check before calling these stalls?
2. A stall sampler records no samples in your code for 2.7 seconds, and every stack ends in a
   driver call. Is the main thread busy or blocked, and where would you look for the cause?
3. Why does Apple's frame-pointer rule make an in-process stack sampler practical on iOS? What
   would you need on a platform without it?
4. Your SDK runs inside a customer's app. Why aren't the platform's hang and ANR reports enough
   for you, and what would you build?
5. List three operations that commonly end up on the main thread by accident, and where each
   should run instead.

(Answers in [`10-exercises.md`](10-exercises.md).)
