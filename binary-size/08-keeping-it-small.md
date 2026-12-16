# 8. Keeping it small

Size doesn't regress in one dramatic change. It creeps: a dependency bump that turns on a
default feature, a resource directory copied whole, a profile tweak someone made for a
debugging session and forgot. Nobody notices any one of them. A year later an audit finds
40 % of the package is waste, and nobody can say when it arrived. This chapter is about
making the creep visible as it happens, and about where to spend effort when you do act.

## 8.1 A size budget in CI

The check is simple, and it only works if it measures the right thing:

1. Build the release artefacts exactly as you ship them, for each platform.
2. Measure the delivered size: each package compressed the way its channel compresses it
   ([file 03 §3.2](03-measuring-and-attributing.md#32-measure-what-ships)).
3. Compare with the same measurement on the main branch or the last release.
4. Fail if the growth passes a threshold, and print the diff: which file in the package,
   which section, which crates ([file 03 §3.7](03-measuring-and-attributing.md#37-diff-two-builds)).
5. Let a pull request raise the budget, with the reason written down.

The fifth step is what makes the check survivable. Some growth is worth it, and a budget
that can't move gets switched off. A budget that moves only with a written reason turns
every increase into a decision someone made.

```mermaid
flowchart TD
    B["<b>1. Build</b> the release artefacts<br/>exactly as you ship them, per platform"]
    M["<b>2. Measure the delivered size</b><br/>each package compressed the way<br/>its channel compresses it"]
    C["<b>3. Compare</b> with the main branch<br/>or the last release"]
    Q{"growth past<br/>the threshold?"}
    PASS(["pass"])
    FAIL["<b>4. Fail, and print the diff</b><br/>which file, which section, which crates"]
    RAISE["<b>5. The pull request raises the budget</b><br/>with the reason written down"]
    B --> M --> C --> Q
    Q -->|no| PASS
    Q -->|yes| FAIL
    FAIL -.->|"growth worth it"| RAISE
    RAISE -.-> WHY["every increase becomes<br/>a decision someone made"]

    style M fill:#1b4332,stroke:#95d5b2,color:#fff
    style RAISE fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 8.2 Thresholds

A threshold in percent catches a large relative change in a small artefact and misses a
slow drift in a large one. A threshold in bytes does the opposite. Using both, and failing
on whichever trips first, covers each one's blind spot.

Before choosing a threshold, build the same commit twice with the same pinned toolchain,
profile and features (§8.4) and compare. If the two differ, find out why before tolerating
it as noise. Common causes are things that leak into the binary from the build machine,
such as absolute source paths in panic messages and debug information, or timestamps.

## 8.3 Check the contents, not just the size

A size budget has a blind spot: it passes, happily, when the package gets smaller because
something it needed went missing. A model file dropped by a packaging change makes the
package smaller and the app broken.

So pair the budget with a **contents check**. Every artefact is listed and checked against
two lists before anything is reported, installed or published:

| List | Examples |
|---|---|
| Must contain | The native library for every target architecture, each model, the fonts your text styles name, licence notices |
| Must not contain | Fallback fonts nobody draws, unstripped binaries, debug-only files, test keys, files with local build paths in them |

The fonts case from [file 06 §6.2](06-assets-fonts-and-models.md#62-the-fonts-nobody-drew)
is the argument for the second list: one platform's packaging honoured the toolkit's list
and another copied every resource directory. A check that failed on any font outside the
expected seven would have caught it the day it happened.

```mermaid
flowchart TD
    D["a packaging change drops a model file"] --> S["the package gets smaller"]
    S --> SB["size budget: <b>passes</b><br/>and the app is broken"]
    S --> CC["contents check, <b>must contain</b>:<br/>each model. <b>Fails</b>"]
    F["every resource directory copied:<br/>fallback fonts in the package"] --> CC2["contents check, <b>must not contain</b>:<br/>fallback fonts nobody draws. <b>Fails</b>"]

    style SB fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style CC fill:#1b4332,stroke:#95d5b2,color:#fff
    style CC2 fill:#1b4332,stroke:#95d5b2,color:#fff
```

Local build paths deserve their own line on the second list, because stripping doesn't
remove them. They live in allocated read-only data, as the file names in panic messages.
The stripped regex build from this course contains 67 absolute paths into the build
machine's home directory, all from dependencies' source files. The standard library's
paths read `/rustc/<commit>/library/…` instead, because the toolchain was built with them
rewritten. rustc's `--remap-path-prefix` does the same for yours: it will "Remap source path
prefixes in all output, including compiler diagnostics, debug information, macro
expansions, etc." ([rustc book, Command-line arguments](https://doc.rust-lang.org/rustc/command-line-arguments.html#--remap-path-prefix-remap-source-paths-in-output)).
It costs nothing in size, and it removes one way that builds of the same commit on different
machines differ.

> **Teacher's aside.** People think of a size check as a guard against growth. It's half a
> guard. Size is a single number, and a single number can't tell "smaller because we removed
> waste" from "smaller because we lost a file". The contents check is the half that says
> what's in the package; the size check is the half that says how much. Run both, and treat
> a surprise in either direction as a failure until someone explains it.

## 8.4 Record how it was built

Two size measurements are comparable only if they were built the same way. Write down, with
every release artefact:

- the commit, and whether the tree had uncommitted changes;
- the compiler and linker versions (Rust, NDK, Xcode, Binaryen);
- the profile and the enabled features;
- the target triple and minimum OS version;
- a hash of each artefact.

A text file in the package or beside it is enough. Without it, "the library grew 2 MB
between releases" can't be told apart from "the release was built with a different NDK".

## 8.5 The levers, ranked

Everything this course measured, roughly in the order worth trying. "One SDK" figures are
from a mobile SDK's size audit; the others are this course's experiments.

| Lever | What it bought | Cost or risk | File |
|---|---|---|---|
| Remove assets nothing uses | Fallback fonts: delivered package 74.5 → 40.2 MB (one SDK) | Characters outside your fonts render as boxes | [06](06-assets-fonts-and-models.md) |
| Remove an unused dependency stack | GPU stack: delivered package −42 % (one SDK) | Losing a code path; measure that it's really unused or slower | [05](05-dependencies.md) |
| Trim dependency features or switch crates | `regex` 1,296 KB → 392 KB (no default features) → 71 KB (`regex-lite`) | Behaviour can change at run time | [05](05-dependencies.md) |
| Strip symbols | −33 % raw, −15 % brotli | None, if you archive the symbols by build ID | [02](02-whats-inside-a-binary.md), [04](04-compiler-and-linker-settings.md) |
| Smaller model number formats, compress before encrypting | −8.2 MB across a model set (one SDK) | Accuracy; re-evaluate on hard cases | [06](06-assets-fonts-and-models.md) |
| Subset fonts | Noto Sans to Latin-1: −92 % of the font | Missing characters; shaping errors if features are dropped; licence names | [06](06-assets-fonts-and-models.md) |
| Restrict exports so dead code can go | C experiment: 71 KB → 4.9 KB; 2.4 MB of exported names in one iOS framework | Forgetting to export something the host needs (a link or load failure) | [04](04-compiler-and-linker-settings.md) |
| Fat LTO, one codegen unit | −16 % raw (regex build) | Build time (2× here) | [04](04-compiler-and-linker-settings.md) |
| `opt-level = "s"` / `"z"` | −12 % / −21 % raw | 8 % / 74 % slower in the benchmark | [04](04-compiler-and-linker-settings.md) |
| Packed relocations | −10 % raw, −1.8 % brotli | Minimum OS version | [04](04-compiler-and-linker-settings.md) |
| `panic = "abort"` | −0.7 % | Turns caught panics into crashes | [04](04-compiler-and-linker-settings.md) |
| `wasm-opt -Oz` after a stripped build | −12 % raw, +0.6 % brotli | Build time, for nothing in the download | [07](07-the-web.md) |

The first three rows are bigger than everything below them combined, and they're the ones
that need a person to look at the package. The rest is configuration you set once.

## 8.6 What size costs elsewhere

Every lever above trades something. The trades worth checking before shipping:

| Cost | Where it came from in this course | How to check |
|---|---|---|
| Speed | `opt-level = "z"`: 74 % slower on one workload | Time the hot paths on the slowest supported device |
| Build time | Fat LTO doubled a clean build; minutes on large codebases | Keep it in the release profile, not the everyday one |
| Debuggability | Stripping without archiving the symbols | Symbolicate a real crash from a release build before you need to |
| Behaviour | `panic = "abort"`; trimmed features failing at run time | Tests that exercise every recovery path and every feature you use |
| Compatibility | RELR needs a minimum Android API level | Check the minimum OS version every flag requires |

One compatibility constraint runs the other way. Android has supported devices with 16 KB
memory pages since Android 15, and Google Play says "all apps targeting Android 15 (API
level 35) and higher must support 16 KB memory page sizes on 64-bit devices"; NDK r28 and
later "compile 16 KB-aligned by default"
([Android developers, Support 16 KB page sizes](https://developer.android.com/guide/practices/page-sizes)).
Don't undo that to save padding. On this course's regex build, 16 KB and 4 KB alignment
produced files of exactly the same size (1,603,512 bytes); the brotli download differed by
769 bytes, in favour of 16 KB.

## Check yourself

1. A CI size check fails a pull request by 0.4 %. The author says it's noise. What would
   you check before agreeing, and what would make you disagree?
2. A packaging refactor makes the Android package 6 MB smaller and passes the size budget.
   A week later QA reports that one feature does nothing. How did the size check miss it,
   and what check would have caught it?
3. Two release builds of the same commit, made a month apart, differ by 900 KB. List what
   you'd compare first, and what you should have recorded at the time to make this a
   one-minute question.
4. Using the levers table, plan the first week of size work on a mobile package nobody has
   audited. What do you do on day one, and what do you leave for last?
5. A colleague proposes `opt-level = "z"`, `panic = "abort"` and `wasm-opt -Oz` together as
   a "size profile" for every platform. For each, say what you'd want measured or checked
   before agreeing.

(Answers in [`10-exercises.md`](10-exercises.md).)
