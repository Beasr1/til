# 5. Doing less per frame

Anything that happens once per frame happens 30 or 60 times a second. A 5 ms cost that
nobody would notice once is a sixth of a 30 fps budget, every frame, for as long as the
screen is open. This chapter works through one real camera screen on low-end Android
devices: three fixes that shipped, two that were proposed, and a fallback rule that first
removed the wrong thing.

The devices: a 2019 mid-range phone (Galaxy A70, Adreno 612 GPU) and a low-end Android
payment terminal with a PowerVR GPU. The screen shows the camera feed with a translucent
overlay and some text and buttons around it.

## 5.1 Don't redo work when nothing changed

The screen was driven by a 100 ms tick from the app's state machine, and every tick refreshed
the whole page. In this UI toolkit a refresh re-evaluated the page's script: about 16 ms of
work per tick, a third of the terminal's UI thread in a profile, to produce a page identical
to the one already on screen most of the time.

The fix was to compute the page's state at each tick, compare it with what's shown, and
refresh only when they differ (a countdown step, a capture flash). On the mid-range phone,
UI-thread CPU went from 19.5 % to 14.0 %. On the terminal's document page it went from 46 %
to 30 %.

The general form of the bug is a timer or event that triggers a full rebuild "to be safe".
It's invisible on a fast device and dominant on a slow one. Look for work whose input didn't
change since the last time it ran.

## 5.2 Don't copy what you can share

Camera frames arrive in memory the camera stack owns. The original path copied each frame
into the app's memory, then uploaded it to a GPU texture: a full-frame copy and a full-frame
upload, 25–30 times a second.

Android lets the GPU read a camera buffer directly, through hardware buffers that both the
camera and the GPU can use. The fix imported each frame's buffer as a texture with no CPU
copy and no upload (Android 8 and later; older versions keep the copy). The colour conversion
from the camera's YUV format to RGB stayed in the app's own shader, and was checked against
the copy path's output to within 0.3–0.6 levels out of 255.

On the terminal this was the frame-rate gain: 21.1 to 23.5 fps on the document page with
this fix alone. The fallback copy path taught a smaller lesson too. Uploading each new frame
into the same texture the previous frame had sampled was slower (15.2 fps against 21.1) than
allocating a fresh one. Reusing a resource the GPU may still be reading can force the driver
to wait or copy behind your back.

```mermaid
flowchart LR
    subgraph OLD["original path, 25–30 times a second"]
        direction TB
        C1[("camera frame<br/><i>in memory the camera stack owns</i>")] --> CP["full-frame copy<br/>into the app's memory"]
        CP --> UP["full-frame upload<br/>to a GPU texture"]
        UP --> S1["app's shader:<br/>YUV to RGB"]
    end
    subgraph NEW["hardware buffer, Android 8 and later"]
        direction TB
        C2[("camera frame<br/><i>in a buffer both the camera<br/>and the GPU can use</i>")] --> IM["<b>imported as a texture</b><br/>no CPU copy, no upload"]
        IM --> S2["app's shader:<br/>YUV to RGB<br/><i>within 0.3–0.6 levels out of 255<br/>of the copy path</i>"]
    end
    OLD -.-> OV["older Android versions<br/>keep the copy"]
    NEW -.-> GAIN["terminal, document page:<br/>21.1 → 23.5 fps from this fix alone"]

    style CP fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style UP fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style IM fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 5.3 Fewer passes, sometimes

The translucent overlay was drawn as a separate pass over the camera feed. Merging it into the
feed's own shader (blend the overlay over the pixel before writing it) removes one full-screen
pass of reads and writes. On the mid-range phone's GPU it saved about 1 ms per frame. On the
terminal's PowerVR GPU it saved nothing measurable.

The difference is the GPU's design. Many mobile GPUs, PowerVR and Apple's among them, render
in tiles: they process a small region of the screen at a time in fast memory on the chip.
Apple's description: "Tile memory is fast, temporary storage that resides on the GPU itself.
After the GPU finishes rendering each tile into tile memory, it writes the final result to
device memory", and it "saves time and energy by avoiding accessing device memory as much as
possible"
([Apple, Tailor your apps for Apple GPUs and tile-based deferred rendering](https://developer.apple.com/documentation/metal/tailor-your-apps-for-apple-gpus-and-tile-based-deferred-rendering)).
On such a GPU, a second pass that blends over the first can stay in tile memory, so merging
the passes saves little. Where blending costs a trip to device memory, merging saves that
trip. The same optimisation is worth 1 ms on one GPU and nothing on another, which is the
reason to measure each class of device you care about.

## 5.4 Find what's expensive before guessing

After those three fixes, the mid-range phone was still GPU-bound at 29 ms a frame. The
leave-one-out breakdown from [file 02 §2.6](02-measuring-on-real-devices.md#26-leave-one-out)
said where it went: 13.8 ms was the text and buttons around the camera, and 7 ms the camera
feed itself. The text was drawn by evaluating curve outlines for every text pixel, at the
phone's full density of 2.625 pixels per density-independent unit.

Two proposals followed. Neither was built, so their savings are estimates:

- **Cache what doesn't change.** The header, footer and links change a few times per screen.
  Rendering them once into a texture and drawing that as a single quad until they change would
  have saved up to 10 ms of the 13.8.
- **Draw fewer pixels.** Rendering the screen at 2.0 pixels per unit instead of 2.625 and
  letting the compositor scale it up cuts the pixel count by about 42 % ((2.0 / 2.625)² ≈
  0.58), for every layer whose cost scales with pixels. Text and lines soften slightly, so
  it needs a designer's eye.

```
  the mid-range phone after the three fixes: one frame's GPU time, in ms

                     0         5         10        15        20        25     29
                     ├─────────┼─────────┼─────────┼─────────┼─────────┼───────┤
  whole frame        ██████████████████████████████████████████████████████████  29
  text and buttons   ███████████████████████████▋                                13.8
  camera feed        ██████████████                                              7

  each measured by leaving it out (file 02 §2.6), so each bar starts at zero
```

## 5.5 Decide on the cost of the thing you'd remove

The screen had a fallback for weak devices: replace the blurred translucent overlay with a
solid one. The first rule switched to solid when the whole frame's GPU time, over the
screen's first two seconds, was above 16 ms.

It picked solid on the mid-range phone, where the blur cost 0.7 ms of a 29 ms frame: the
frame was expensive because of the camera feed and the text, which the solid overlay kept.
It also picked solid on the terminal from its first two seconds, which were warm-up: shader
compiles and the GPU's clock ramping up.

The rule that replaced it measures the blur's own passes, for two seconds after the first
two, and keeps the blur unless they cost more than a set limit (3 ms, a product decision).
Measured: the mid-range phone's blur cost 2.4 ms and kept the blur; the terminal's cost about
7 ms (an upper bound, since its GPU has no timer queries) and went solid.

```mermaid
flowchart LR
    subgraph FIRST["the first rule"]
        direction TB
        A1{"whole frame's GPU time,<br/>first two seconds,<br/>over 16 ms?"}
        A1 -->|"mid-range phone: yes"| A2["<b>solid</b>, though the blur was<br/>0.7 ms of a 29 ms frame"]
        A1 -->|"terminal: yes"| A3["<b>solid</b>, judged on warm-up:<br/>shader compiles, clock ramping up"]
    end
    subgraph SECOND["the rule that replaced it"]
        direction TB
        B1{"the blur's own passes,<br/>for two seconds after the first two,<br/>over 3 ms?<br/><i>a product decision</i>"}
        B1 -->|"mid-range phone: 2.4 ms"| B2["<b>keeps the blur</b>"]
        B1 -->|"terminal: about 7 ms,<br/>an upper bound"| B3["<b>solid</b>"]
    end

    style FIRST fill:transparent,stroke:#ff8fa3,stroke-width:2px
    style SECOND fill:transparent,stroke:#95d5b2,stroke-width:2px
    style A2 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style A3 fill:#3a2410,stroke:#ffb703,color:#ffd6a5
    style B2 fill:#1b4332,stroke:#95d5b2,color:#fff
```

The general lesson is in the rule's shape, not its number. A fallback that removes feature X
should be triggered by the cost of X, measured after warm-up. A trigger based on the total
frame cost removes X whenever anything else is slow, gains almost nothing, and makes the app
look worse for no reason.

> **Teacher's aside.** People look at an fps counter, see a low number, and reach for the
> nearest expensive-sounding thing: the blur, the shadow, the animation. The frame budget is
> usually spent by several ordinary things nobody thinks of as expensive, like text and a
> full-screen copy. Measure where the milliseconds go first, then remove the things that
> actually cost them.

## Check yourself

1. A screen refreshes its whole layout on every 100 ms tick. On a flagship nobody notices. On
   a low-end device the UI thread is at 46 %. What would you change, and what's the general
   pattern to look for elsewhere?
2. Merging two full-screen passes saves 1 ms on one GPU and nothing on another. Explain the
   difference in terms of where blending happens.
3. Reusing the same texture for every camera frame was slower than allocating a new one. Why
   can reuse be slower on a GPU, when on a CPU it would be the obvious saving?
4. A frame is 29 ms on the GPU and the text and buttons account for 13.8 ms. Propose two
   changes, and say what each costs in quality or memory.
5. A weak-device fallback triggers on "frame GPU time over 16 ms in the first two seconds".
   Give two separate ways this rule makes the wrong decision, and the rule you'd write
   instead.

(Answers in [`10-exercises.md`](10-exercises.md).)
