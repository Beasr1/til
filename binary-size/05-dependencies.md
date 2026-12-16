# 5. Dependencies decide most of the size

In the word-counter from file 03, the program's own code was 1.2 % of the binary. That's
typical, not extreme: in almost every shipped binary, most of the code belongs to someone
else. The settings in file 04 shrink all code by tens of percent. Choosing dependencies
decides whether that code is there at all, and the differences are whole multiples.

## 5.1 One dependency, three sizes

The word-counter again, this time matching dates with a regular expression, built with fat
LTO and stripped for 64-bit Android. Three ways to get a regex engine:

| Dependency | Bytes | Added |
|---|---:|---:|
| None | 307,392 | |
| `regex-lite` | 378,368 | +71 KB |
| `regex`, `default-features = false, features = ["std"]` | 699,736 | +392 KB |
| `regex`, default features | 1,603,512 | +1,296 KB |

Same pattern, same answer, an 18× spread in what it cost. The default features of `regex`
are, from its manifest, `"std"`, `"perf"`, `"unicode"` and `"regex-syntax/default"`. `perf`
turns on several search strategies (a lazy DFA, a one-pass DFA, a backtracker, literal
prefilters); `unicode` turns on the Unicode data tables. Both make sense for a general
library. A program that matches ASCII dates needs neither.

```
  what each way of getting a regex engine added to the 307,392-byte word-counter

  regex-lite                     +71 KB  ██
  regex, features = ["std"]     +392 KB  ██████████▉
  regex, default features     +1,296 KB  ████████████████████████████████████
```

`regex-lite` exists for exactly this. Its README: "The primary purpose of this crate is to
provide an alternative regex engine for folks that are unhappy with the binary size and
compilation time of the primary `regex` crate." It gets there by "choosing not to optimize
searches and to opt out of functionality such as robust Unicode support"
([regex-lite README](https://github.com/rust-lang/regex/tree/master/regex-lite)). Its
author's own measurement (older versions): `regex` with only `std` added 373 KB to 565 KB
depending on version, `regex-lite` 94 KB. The direction matches the table above.

> ⚠️ With `default-features = false`, the `regex` pattern `\d` no longer works, because
> `\d` means "any Unicode digit" by default and the Unicode tables are gone. The build still
> succeeds. `Regex::new(r"\d{4}")` returns an error at run time: "Unicode-aware Perl class
> not found (make sure the unicode-perl feature is enabled)". Writing `(?-u)\d` asks for
> ASCII digits and works. Trimming features can turn a size change into a behaviour change
> that only shows up when the code runs, so trim with a test that compiles every pattern
> (or exercises every feature) you rely on.

## 5.2 Features are additive and unified

Cargo features only ever add code, and they're merged across the whole build: "When a
dependency is used by multiple packages, Cargo will use the union of all features enabled on
that dependency when building it"
([Cargo Book, Features](https://doc.rust-lang.org/cargo/reference/features.html#feature-unification)).
The [Rust course, file 08 §8.3](../rust/08-cargo-and-project-hygiene.md#83-features-additive-and-unified)
covers the mechanics. For size, the consequence is blunt: turning a feature off in your
manifest does nothing if any other crate in the graph turns it on.

```mermaid
flowchart LR
    YOU["your manifest<br/>turns the feature off"] --> U{"Cargo builds the dependency<br/>with the <b>union</b> of every<br/>feature enabled on it"}
    OTHER["any other crate<br/>in the graph turns it on"] --> U
    U --> ON["<b>the feature is on</b><br/>your opt-out did nothing"]
    ON -.-> TREE["cargo tree -e features -i:<br/>who asked for what"]

    style ON fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style TREE fill:#1b4332,stroke:#95d5b2,color:#fff
```

`cargo tree` shows who asked for what. `-i` ("Show the reverse dependencies for the given
package") and `-e features` ("Show features enabled by each dependency") together answer "why
is this here, with these features":

```text
$ cargo tree -e features -i regex-syntax
regex-syntax v0.8.11
├── regex v1.13.1
│   └── sizelab v0.1.0
│       └── sizelab feature "full-regex" (command-line)
│   ├── regex feature "default"
│   │   └── sizelab feature "full-regex" (command-line)
│   ├── regex feature "unicode"
│   │   └── regex feature "default" (*)
│   ├── regex feature "unicode-age"
│   │   └── regex feature "unicode" (*)
│   ...
```

Read it bottom-up: `unicode-age` is on because `unicode` is on, because `default` is on,
because this package's `full-regex` feature asked for `regex/default`. In a real graph the
last line is often some other crate's manifest, and the fix belongs there (or in a
conversation with its maintainer).

Two other checks worth running whenever the size moves:

- `cargo tree -d`: "Show only dependencies which come in multiple versions". Two versions of
  the same crate are two copies of its code.
- The default features of every direct dependency. A crate's defaults are chosen for the
  common case, which may not be yours.

## 5.3 Tables cost three times

The jump from 700 KB to 1.6 MB in §5.1 is mostly Unicode tables, and file 03's section
comparison already said so: `.rodata` grew 13× and the relocation section 22×. Tables of
ranges, of strings and of slices are data, and in a position-independent binary every
pointer in them needs a relocation ([file 02 §2.7](02-whats-inside-a-binary.md#27-relocations-the-cost-of-a-pointer)).
You pay for the data, the pointers and the relocations.

Two lessons follow. When a dependency's cost is mostly `.rodata`, `.data.rel.ro` and
`.rela.dyn`, look for its data features (Unicode, time zones, locales, character sets)
rather than its code. And packed relocations ([file 04 §4.8](04-compiler-and-linker-settings.md#48-packed-relocations))
help most in exactly these binaries.

## 5.4 The standard library is a dependency too

File 03's attribution showed `gimli`, `addr2line`, `rustc_demangle` and `miniz_oxide` taking
31 % of the word-counter, ten times the program itself. They're the standard library's own
dependencies. Its manifest lists them under a comment, "Dependencies of the `backtrace`
crate", and gates the symboliser behind a `backtrace` feature, with a
`backtrace-trace-only` alternative to "Disable symbolization in backtraces. For use with
-Zbuild-std"
([std's Cargo.toml](https://github.com/rust-lang/rust/blob/1.100.1/library/std/Cargo.toml)).
That's what prints function names when a panic shows a stack trace.

You can't turn this off on stable Rust: the standard library is pre-built, and its features
are fixed. It's a fixed cost of roughly 70 KB on 64-bit ARM. That's a lot in a 300 KB
program and noise in a 20 MB library. Know it's there so you don't hunt for it in your own
code.

## 5.5 Whole stacks

The largest dependency costs aren't single crates. They're stacks: one crate you added,
and the forty it brought.

One mobile SDK's audit found that half the code in its native library (27 of 55 MB of
sized symbols) was a GPU compute stack: a tensor framework, its kernel compiler, a shader
translator and a graphics API layer. The SDK used it as one of several ways to run small
vision models, and on the phones it was measured on, the plain CPU path was as fast or
faster. Removing the stack took the native library from 67.6 MB to 25.4 MB raw and the
delivered Android package from 30.8 MB to 17.9 MB, a 42 % cut. No compiler setting comes
close.

Two things made that dependency easy to miss. It was a fallback, so nothing failed when it
went unused, and its cost was spread over thirty crate names, none of which looked big on
its own. A per-crate table sorted by size shows thirty medium rows. Grouped by "what brought
this in", it shows one enormous row. When attributing, group transitive dependencies under
the direct dependency that pulled them in.

```mermaid
flowchart LR
    subgraph FLAT["per-crate table, sorted by size"]
        direction TB
        C1["crate · medium"]
        C2["crate · medium"]
        C3["… thirty medium rows,<br/>none big on its own"]
    end
    subgraph GROUP["grouped by what brought it in"]
        direction TB
        G1["<b>the GPU compute stack: one enormous row</b><br/>tensor framework, kernel compiler,<br/>shader translator, graphics API layer<br/><i>27 of 55 MB of sized symbols</i>"]
    end
    FLAT -->|"the same data, regrouped"| GROUP
    GROUP -.-> CUT["<b>removed</b>: native library 67.6 → 25.4 MB raw,<br/>delivered Android package 30.8 → 17.9 MB, −42 %"]

    style G1 fill:#3a2410,stroke:#ffb703,color:#ffd6a5
    style CUT fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 5.6 Gating code inside a dependency

Sometimes the dependency is right and part of it isn't. Generic code is compiled for every
type it's used with ([Rust course, file 04](../rust/04-traits-and-generics.md)), and some
crates instantiate everything up front: every pixel format, every integer width, every
algorithm variant.

The same audit found an image-resizing crate compiling convolution kernels for 16- and
32-bit pixel formats the SDK never passed it, plus a 512 KB lookup table those kernels used.
Gating them behind a new feature (on by default, so the crate's other users saw no change,
and off in this build) removed 1.57 MB raw from the 64-bit ARM library and 0.39 MB from the
delivered package. The ratio is the file 03 lesson again: the removed code compressed well.

When a crate doesn't have the feature you need, adding one is often a small patch, and a
reasonable thing to offer upstream: default on, so nobody else's build changes.

## 5.7 The cheapest time to say no

Removing a dependency later means finding every use, replacing it and re-testing. Not adding
it costs one decision. So measure at the moment you add one:

1. Build the release profile before and after `cargo add`, and look at the delivered
   size (file 03 §3.2).
2. Try `default-features = false` and add back only what you use.
3. Look for a smaller crate that does the part you need (`regex-lite`, or a hand-written
   parser for a fixed format).
4. Run `cargo tree -d` for duplicates.

Then put the number in the pull request. A dependency that adds 1.3 MB might still be worth
it; the point is that someone decided, instead of finding out in an audit a year later.

> **Teacher's aside.** People think of a dependency's size as a property of the crate. It's
> a property of the crate plus the features enabled on it by everyone in your graph, minus
> whatever your code never reaches and the linker can prove. The same `regex` cost 392 KB or
> 1,296 KB depending on one line in a manifest. Size questions are always "this dependency,
> configured this way, used this way, for this target".

## Check yourself

1. You set `default-features = false` on a dependency and the binary doesn't change at all.
   Give two possible reasons and the command that tells you which.
2. A crate's size shows up mostly in `.rodata`, `.data.rel.ro` and `.rela.dyn`, with little
   `.text`. What kind of feature would you look for first, and why do those three sections
   move together?
3. Explain why a per-crate size table can hide a dependency that's 40 % of the binary, and
   how you'd group the data to see it.
4. `cargo tree -d` shows two versions of the same crate. Why does that cost size, and what
   are your options for removing one?
5. A colleague says the standard library's backtrace symboliser is wasted space because
   "we strip symbols anyway". Is that reasoning right? What does the symboliser need, what
   does it produce in a stripped binary, and what would you weigh before trying to remove it?

(Answers in [`10-exercises.md`](10-exercises.md).)
