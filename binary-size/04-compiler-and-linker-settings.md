# 4. Compiler and linker settings

Compiler flags are the first thing people reach for and usually not the biggest lever. They
are the most reliable one, though: they apply to all your code at once, and they're one line
each. This chapter measures each setting on the same two programs, says what it costs, and
flags the one that changes behaviour rather than size.

The programs: the word-counter from file 01 (no dependencies), and the same program with the
`regex` crate, built for 64-bit Android (`aarch64-linux-android`) with Rust 1.100.1 and the
NDK r30 linker. Speed was measured on an Apple M5 laptop. These are two small programs on
one machine, so treat the percentages as illustrations of direction, not constants. Run the
experiment on your own binary before believing any number here, including these.

## 4.1 What `release` already does

Cargo's `release` profile defaults
([Cargo Book, Profiles](https://doc.rust-lang.org/cargo/reference/profiles.html#release)):

| Setting | Default | What it means |
|---|---|---|
| `opt-level` | `3` | Optimise for speed |
| `debug` | `false` | Generate no debug information |
| `strip` | `"none"` (but see file 02 §2.3) | Remove nothing |
| `lto` | `false` | "Thin local LTO": across the crate's own codegen units only |
| `codegen-units` | `16` | Split each crate into 16 pieces compiled in parallel |
| `panic` | `"unwind"` | Panics unwind the stack and can be caught |
| `incremental` | `false` | |

Every setting below is a change from this baseline.

## 4.2 One program, every setting

The word-counter, adding one setting per row:

| Profile | Bytes | Change from the row above |
|---|---:|---:|
| `dev` (debug build) | 5,220,880 | |
| `release` defaults | 522,056 | −90 % |
| + `strip = "symbols"` | 349,168 | −33 % |
| + `lto = "fat"`, `codegen-units = 1` | 307,392 | −12 % |
| + `opt-level = "s"` | 293,184 | −4.6 % |
| `opt-level = "z"` instead | 292,160 | −0.3 % |
| + `panic = "abort"` | 290,256 | −0.7 % |

Stripping wins because a third of the file was symbol table ([file 02 §2.4](02-whats-inside-a-binary.md#24-symbols)).
Everything after it acts on the code, and the code here is mostly the standard library
([file 03 §3.4](03-measuring-and-attributing.md#34-symbols-by-crate)), which these settings
can only partly reach (§4.6).

With `regex`, there's more code of your own build to work on, and LTO and codegen units
matter more. Every row here has `strip = "symbols"` and `opt-level = 3` unless it says
otherwise:

| `lto` | `codegen-units` | Bytes | vs default | Clean build |
|---|---:|---:|---:|---:|
| `false` (default) | 16 | 1,910,672 | | 3.7 s |
| `false` | 1 | 1,642,496 | −14 % | |
| `"thin"` | 16 | 1,930,816 | +1 % | |
| `"thin"` | 1 | 1,655,592 | −13 % | |
| `"fat"` | 1 | 1,603,512 | −16 % | 7.7 s |
| `"fat"`, + `opt-level = "z"`, `panic = "abort"` | 1 | 1,352,224 | −29 % | 5.8 s |

## 4.3 Codegen units and LTO

The compiler optimises one **codegen unit** at a time. Splitting a crate into 16 lets 16
cores work at once, at a price the Cargo Book states plainly: "More code generation units
allows more of a crate to be processed in parallel possibly reducing compile time, but may
produce slower code." It can also produce bigger code. A function that's used from two
units gets a copy in each, and an inlining decision in one unit can't see what the other
needed. One codegen unit cut the regex build by 14 % on its own.

**Link-time optimisation** (LTO) goes further: it optimises across crates, so a dependency's
functions can be inlined into yours and anything unused anywhere can be dropped before
code generation. Cargo's options
([Cargo Book, Profiles: lto](https://doc.rust-lang.org/cargo/reference/profiles.html#lto)):

| Value | Cargo's description |
|---|---|
| `false` | "Performs "thin local LTO" which performs "thin" LTO on the local crate only across its codegen units. No LTO is performed if codegen units is 1 or opt-level is 0." |
| `"thin"` | "Performs "thin" LTO … similar to "fat", but takes substantially less time to run while still achieving performance gains similar to "fat"." |
| `true` / `"fat"` | "Performs "fat" LTO which attempts to perform optimizations across all crates within the dependency graph." |
| `"off"` | "Disables LTO." |

Notice the promise in the `"thin"` row is about performance, not size. On the regex build,
thin LTO with 16 codegen units was 1 % bigger than the default; it inlined more across
crates and dropped less. One mobile SDK measured the same pattern on a 70 MB native
library: thin LTO with 16 codegen units came out larger than no cross-crate LTO, and fat
LTO with one codegen unit was the smallest of the three. If size is the goal, the
combination that reliably wins is fat LTO with one codegen unit.

The cost is build time and parallelism. Fat LTO with one unit doubled the regex build's
clean build here (3.7 s to 7.7 s), and on large codebases it's minutes, all on one core at
the end. That's why it belongs in the release profile and not in the one developers build
twenty times a day.

## 4.4 `opt-level` "s" and "z": smaller and slower

Cargo's descriptions: `"s"`: "optimize for binary size"; `"z"`: "optimize for binary size,
but also turn off loop vectorization." And the warning that comes with them: "There may be
surprising results, such as level `3` being slower than `2`, or the `"s"` and `"z"` levels
not being necessarily smaller"
([Cargo Book, Profiles: opt-level](https://doc.rust-lang.org/cargo/reference/profiles.html#opt-level)).
The min-sized-rust guide agrees: "In some cases the `"s"` level may result in a smaller
binary than `"z"`" ([min-sized-rust](https://github.com/johnthagen/min-sized-rust)).

They save size by inlining less, unrolling less and (for `"z"`) not vectorising loops. All
three are speed optimisations, so the question is how much speed you give up. The regex
build for macOS (fat LTO, one codegen unit), counting words and matching dates in 77 MB of
text, median of five runs:

| `opt-level` | Bytes | Time | Size | Speed |
|---|---:|---:|---:|---:|
| `3` | 1,427,936 | 256 ms | | |
| `"s"` | 1,262,720 | 277 ms | −12 % | 8 % slower |
| `"z"` | 1,132,784 | 445 ms | −21 % | 74 % slower |

The lost vectorisation that Cargo names is one plausible cause of `"z"`'s slowdown; less
inlining in the hot loop is the other. I didn't profile which mattered here, and on a
different workload the split would be different. What generalises is the shape: `"s"` was a
modest trade, `"z"` bought another 9 % of the original size (10 % off the `"s"` build) for a large
slowdown.

```
  the regex build for macOS, fat LTO, one codegen unit, 77 MB of text

  opt-level      bytes                              time
  3          1,427,936  ████████████████████         256 ms  ██████████
  "s"        1,262,720  █████████████████▋   −12 %   277 ms  ██████████▉        8 % slower
  "z"        1,132,784  ███████████████▉     −21 %   445 ms  █████████████████▍ 74 % slower
```

> ⚠️ Size builds get measured for size and shipped without anyone timing them. If a size
> profile touches code that runs per frame, per request or per byte, time it on the slowest
> device you support before shipping. A compromise that works: optimise the whole build for
> size and the hot crates for speed, with a per-package override:
> `[profile.release.package.<hot-crate>] opt-level = 3`. Cargo allows overrides for
> `opt-level` but not for `lto` or `panic` ("Overrides cannot specify the `panic`, `lto`, or
> `rpath` settings").

## 4.5 Strip

Covered in [file 02 §2.3–2.5](02-whats-inside-a-binary.md#23-debug-information): set
`strip = "symbols"` in the release profile, archive an unstripped copy or a split debug file
under its build ID, and never write `strip = "none"` thinking it's the default. On the
word-counter it was the largest single setting, a third of the file.

## 4.6 Abort on panic: a behaviour change that saves little

With `panic = "unwind"`, a panic walks back up the stack running destructors, and code can
stop it with `std::panic::catch_unwind`. With `panic = "abort"`, the process ends on the
spot. The size argument for abort: "`rustc` can be instructed to abort immediately rather
than unwind, which removes the need for this extra unwinding code"
([min-sized-rust](https://github.com/johnthagen/min-sized-rust)).

On the word-counter it saved 1,904 bytes, 0.7 %. `.gcc_except_table` went from 3,920 to
3,572 bytes and `.eh_frame` from 24,920 to 24,612; most of both stayed. The reason is that
the standard library isn't compiled with your profile. "Rust ships pre-built copies of the
standard library (`libstd`) with its toolchains", and with a pre-built copy "it's not
possible to remove portions of `libstd` that are not used in a particular application (e.g.
LTO and panic behaviour)" (min-sized-rust). Rebuilding the standard library with your
settings needs the unstable `-Zbuild-std` on a nightly toolchain, and removing panic
message formatting needs a further nightly-only option (`panic=immediate-abort`).

What abort costs is behaviour:

- **Recovery points stop working.** A library that runs jobs on its own threads can catch a
  panicking job and report an error instead of dying. Under abort, the same bug kills the
  whole process. In a library, that's the host app.
- **FFI boundaries change less than you'd think.** Since Rust 1.81, "the non-unwind ABIs
  (e.g., "C") will now abort on uncaught unwinds"
  ([Announcing Rust 1.81.0](https://blog.rust-lang.org/2024/09/05/Rust-1.81.0/)). A panic
  that escapes a plain `extern "C"` function aborts under either strategy. Only boundaries
  that catch the panic first behave differently: the Rust `jni` crate's entry-point helper,
  for one, runs the body under `catch_unwind` and can turn a panic into a Java
  `RuntimeException`. Under abort there's nothing left to catch.
- **Tests don't see it.** "Tests, benchmarks, build scripts, and proc macros ignore the
  `panic` setting" ([Cargo Book, Profiles: panic](https://doc.rust-lang.org/cargo/reference/profiles.html#panic)),
  so your test suite won't tell you which recoveries you just turned into crashes.

```mermaid
flowchart LR
    BUG["a job on the library's<br/>own thread panics"]
    BUG -->|"panic = #quot;unwind#quot;"| UW["the stack unwinds,<br/>running destructors.<br/>catch_unwind stops it"]
    UW --> ERR["<b>reported as an error</b><br/>instead of dying"]
    BUG -->|"panic = #quot;abort#quot;"| AB["the process ends<br/>on the spot"]
    AB --> DEAD["<b>the host app dies</b>"]
    AB -.-> T["tests ignore the panic setting:<br/>the suite won't show it"]
    AB -.-> SAVE["what it bought on the<br/>word-counter: 1,904 bytes, 0.7 %"]

    style ERR fill:#1b4332,stroke:#95d5b2,color:#fff
    style DEAD fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style T fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

> **Teacher's aside.** `panic = "abort"` sits in every list of size settings, next to
> `strip` and `lto`, as if it were the same kind of thing. It isn't. The others change how
> the same program is encoded. This one changes what the program does when something goes
> wrong. Decide it by walking every place your code catches a panic, not by the byte count,
> which for most Rust binaries built on the pre-built standard library is under 1 %.

## 4.7 Dead-code elimination needs roots

The linker can drop functions and data nothing refers to. On ELF that's `--gc-sections`
("Enable garbage collection of unused sections", `ld.lld --help`); Apple's linker calls it
`-dead_strip`. Rust asks for it by default: `-C link-dead-code` keeps dead code, and its
default is "remove dead code"
([rustc book, Codegen options](https://doc.rust-lang.org/rustc/codegen-options/index.html#link-dead-code)).

What counts as dead depends on where the search starts. Apple's `ld(1)` man page puts it in
one line: `-dead_strip` will "Remove functions and data that are unreachable by the entry
point or exported symbols." Every **exported symbol** is a root. If a library exports
everything, nothing is dead.

A C experiment shows it. A shared library with one API function and one helper nobody
calls, which reads a 64 KB table, built with the NDK's clang 21 at `-O2`:

| Build | Bytes | Exported |
|---|---:|---|
| Default (everything visible) | 71,336 | `api_entry`, `helper_nobody_calls` |
| + `--gc-sections` | 70,744 | both: the helper is exported, so it's a root |
| + a version script exporting only `api_entry` | 4,912 | `api_entry` |
| `-fvisibility=hidden`, `api_entry` marked visible, `--gc-sections` | 4,920 | `api_entry` |

Garbage collection alone did nothing. Restricting the exports made the helper and its table
unreachable, and the linker removed both.

```mermaid
flowchart LR
    subgraph ALL["everything visible, + --gc-sections"]
        direction TB
        A1(["<b>root</b>: api_entry"])
        A2(["<b>root</b>: helper_nobody_calls<br/><i>exported, so a root</i>"]) --> AT[("64 KB table")]
    end
    subgraph ONLY["a version script exports only api_entry"]
        direction TB
        B1(["<b>root</b>: api_entry"])
        B2["helper_nobody_calls<br/><i>no longer a root:<br/>unreachable</i>"] --> BT[("64 KB table<br/><i>unreachable</i>")]
    end
    ALL -.-> S1["70,744 bytes<br/>nothing is dead"]
    ONLY -.-> S2["<b>4,912 bytes</b><br/>the linker removed both"]

    style S1 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style S2 fill:#1b4332,stroke:#95d5b2,color:#fff
```

The ways to say "export only these" differ by platform:

| Platform | Mechanism |
|---|---|
| ELF (Linux, Android) | `-fvisibility=hidden` plus explicit visibility on the API, or a linker version script (`--version-script`) |
| Apple | `-exported_symbols_list`: "All other global symbols will be treated as if they were marked as `__private_extern__` (aka visibility=hidden)" (`ld(1)`) |
| Rust | `cdylib` and `staticlib` outputs decide their exports differently; check what actually got exported, especially from a `staticlib` that another linker turns into a framework |

Check with `llvm-nm -D --defined-only` (ELF) or `nm -gU` (Mach-O). One iOS framework built
from a Rust static library exported 13,381 global symbols; their names and the export
trie took 2.4 MB of the binary, for an API that needed a few hundred.

## 4.8 Packed relocations

[File 02 §2.7](02-whats-inside-a-binary.md#27-relocations-the-cost-of-a-pointer) showed
that a 64-bit ELF relocation costs 24 bytes per pointer. Most relocations in a
position-independent library are the simplest kind (add the load address to the value
here) and sit at regular intervals, which is what packed formats exploit:

| Format | Encoding | Android support |
|---|---|---|
| Standard RELA | 24 bytes per entry | All |
| Android packed (APS2) | Delta-encoded stream | "available from API level 23" |
| RELR | A bitmap of which words need the load address added | "experimental support … in API level 28, but using SHT_ and DT_ constants in the space reserved for OS private use"; "API level 30 added support for ELF files using the official SHT_ and DT_ constants" |

(Android quotes from [bionic, Android changes for NDK developers](https://android.googlesource.com/platform/bionic/+/master/android-changes-for-ndk-developers.md).)
With `lld`, the flag is `--pack-dyn-relocs=[none,android,relr,android+relr]`.

On the regex build:

| Relocations | `.rela.dyn` (+ `.relr.dyn`) | File | brotli |
|---|---:|---:|---:|
| Standard | 170,976 | 1,603,512 | 472,173 |
| APS2 | 22,052 | 1,454,584 | |
| RELR (linked for API 28) | 72 + 2,320 | 1,435,056 | 463,695 |

That's 10 % of the file and 1.8 % of the download (file 03's aside). The catch is the
minimum OS version: RELR needs a minimum API level of 28 or 30 depending on the encoding,
and a library that supports older devices can use APS2 at most. The same bionic page records
an ordering bug before API 35 when both kinds are combined, so read it before using
`android+relr`.

```mermaid
flowchart TD
    Q{"the minimum Android API level<br/>your library supports?"}
    Q -->|"30 and up"| R30["<b>RELR</b><br/>the official SHT_ and DT_ constants"]
    Q -->|"28 or 29"| R28["<b>RELR</b>, linked for API 28:<br/>constants in the space<br/>reserved for OS private use"]
    Q -->|"23 to 27"| APS["Android packed (APS2)<br/>a delta-encoded stream"]
    Q -->|"below 23"| RELA["standard RELA<br/>24 bytes per entry"]
    R28 -.-> SAVE["regex build: 10 % of the file,<br/>1.8 % of the download"]
    R30 -.-> BOTH["android+relr together:<br/>an ordering bug before API 35.<br/>Read the bionic page first"]

    style R30 fill:#1b4332,stroke:#95d5b2,color:#fff
    style BOTH fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 4.9 What not to bother with, mostly

- **Executable packers** like UPX compress the binary and decompress it on every launch.
  The guide that lists it is careful: "It claims to typically reduce binary size by 50-70%,
  but the actual result depends on your executable", and warns that packed binaries get
  flagged by antivirus heuristics because malware uses the same packer (min-sized-rust). For
  anything delivered through a store or CDN, the channel was already compressing the
  download, so a packer mostly moves the decompression cost onto every launch.
- **Rebuilding the standard library** (`-Zbuild-std`, `panic=immediate-abort`, `#![no_std]`)
  reaches the part of the binary no stable setting can, and min-sized-rust walks through it.
  It's nightly-only, and it's worth it for embedded targets and tiny wasm modules. For a
  mobile library that's several megabytes of your own code and dependencies, the standard
  library is a fixed and modest share; one 19 MB library measured it at 17 % of the code.

## Check yourself

1. Thin LTO is documented as achieving "performance gains similar to fat". Why doesn't that
   mean it gives size gains similar to fat, and what did this chapter measure?
2. A team switches the whole release build to `opt-level = "z"` and the package shrinks
   20 %. Two weeks later, frame processing on low-end phones is slower. What would you
   propose instead, and which Cargo feature makes it possible?
3. Explain why `panic = "abort"` saved under 1 % on the word-counter, and what would have to
   change for it to save much more.
4. A library catches panics in its worker threads and reports them as errors. Someone
   proposes `panic = "abort"` for 0.5 % size. Walk through what happens to an app using the
   library when a worker hits an out-of-bounds index, under each strategy.
5. A shared library is built with `--gc-sections` and an unused 2 MB table is still in it.
   Give two reasons this can happen, and how to check each.
6. Your Android library supports API 24 and up. Which relocation packing can you use, and
   how much would you expect it to save in the download compared with installed size? Why
   the difference?

(Answers in [`10-exercises.md`](10-exercises.md).)
