# 3. Measuring and attributing

You can't shrink what you can't attribute. "The library is 25 MB" says nothing about what to
do next; "half the code is one GPU dependency we use as a fallback" does. This chapter is
about getting from the first sentence to the second, and about measuring the size your
users pay instead of the one on your disk.

## 3.1 Three levels of attribution

Work from coarse to fine. Each level tells you which part of the next level to open.

| Level | Question | Tool |
|---|---|---|
| Package | Which file in the APK, AAR, IPA or web bundle? | `unzip -lv`, `ls -l`, a script over the bundle |
| Section | Code, data, unwind tables, relocations or symbols? | `llvm-size -A` (ELF), `size -m` (Mach-O), a section parser (wasm) |
| Symbol | Which function, which crate? | `llvm-nm --print-size`, `cargo-bloat`, `twiggy` (wasm) |

The package level is the one people skip, and it's the one that finds the biggest wins.
[File 06](06-assets-fonts-and-models.md) is about a mobile package where 48 MB of fonts
nobody drew sat next to a 25 MB native library that everyone was trying to shrink.

```mermaid
flowchart LR
    PK["<b>package</b><br/>which file in the APK, AAR,<br/>IPA or web bundle?"] -->|"tells you which<br/>file to open"| SE["<b>section</b><br/>code, data, unwind tables,<br/>relocations or symbols?"]
    SE -->|"tells you which<br/>kind of bytes"| SY["<b>symbol</b><br/>which function,<br/>which crate?"]
    PK -.-> W["the level people skip,<br/>and the one with the biggest wins:<br/>48 MB of fonts nobody drew"]

    style PK fill:#1b4332,stroke:#95d5b2,color:#fff
    style W fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

## 3.2 Measure what ships

Compress your build the way the channel will, and report that. Here's the word-counter from
file 01 and its regex variant, raw and compressed (gzip at level 9, brotli at quality 11):

| Build | Raw | gzip -9 | brotli 11 |
|---|---:|---:|---:|
| Release, `strip = "none"` (debug info kept) | 4,569,592 | 1,094,675 | 735,330 |
| Release, defaults | 522,056 | 211,082 | 171,963 |
| Release, `strip = "symbols"` | 349,168 | 176,691 | 145,922 |
| + fat LTO, `opt-level = "z"`, abort on panic | 290,256 | 153,184 | 127,040 |
| With `regex`, fat LTO | 1,603,512 | 641,311 | 472,173 |
| Same, with packed relocations (RELR) | 1,435,056 | 623,740 | 463,695 |

Read down the columns and the ratios change. Stripping the symbol table removed 33 % of
the raw file and 15 % of the brotli download. Debug information compresses well, so
keeping it costs 4.3× in the download, not 8.7×. Packed relocations removed 168 KB raw and
8.5 KB compressed.

Which compressor? Match the channel. App stores compute download size their own way (Google
Play's `bundletool` estimate uses "a similar (but not identical) calculation" to Play
Console's: [Play Console Help](https://support.google.com/googleplay/android-developer/answer/9859372)).
Web servers send what the browser accepts, usually brotli or gzip ([file 07](07-the-web.md)).
For a quick estimate, `brotli -q 11` or `gzip -9` on the file is close enough to rank
changes. Use the channel's own tool when you're reporting numbers to people.

> **Teacher's aside.** Packed relocations are a real win, but a win in installed bytes, not
> download bytes. Relocation entries are highly regular (an address and a type, repeated
> thousands of times), so the store's compressor had already squeezed them. Whether a
> change is worth doing depends on which size you're paying for, and you can only know
> that if you've measured both. "It saved 10 %" without saying 10 % of what is the most
> common way size reports mislead.

## 3.3 Sections first

Before looking at individual functions, see which kind of bytes grew. `llvm-size -A` prints
every section with its size (on macOS use `size -m`; for wasm, a 30-line script that walks
the section headers will do):

```text
$ llvm-size -A sizelab
section              size
.rela.dyn          170976
.rodata            294680
.eh_frame           95248
.text              854068
.data.rel.ro       143192
...
```

That's the regex build. Compare it with the build without regex and the story's there before
any symbol is named: `.text` grew 3.8×, but `.rodata`, `.rela.dyn` and `.data.rel.ro` grew
13×, 22× and 24×. Something brought a lot of tables, and the tables are made of pointers.
That points at data, not code ([file 05 §5.3](05-dependencies.md#53-tables-cost-three-times)).

## 3.4 Symbols by crate

Each defined symbol has an address and a size, and Rust's mangled names carry the crate as
their first path segment. Group the sizes by crate and you have a rough map of who owns the
bytes. With an unstripped build:

```sh
llvm-nm --print-size --size-sort --demangle -t d target/.../sizelab \
  | awk '$3 ~ /[tTrRdD]/ { ... sum $2 by the first "::" segment of the name ... }'
```

The word-counter, which has no dependencies, built with fat LTO:

| Crate | Bytes | Share |
|---|---:|---:|
| `core` | 59,662 | 25.7 % |
| `std` | 55,979 | 24.1 % |
| `gimli` | 33,524 | 14.4 % |
| `rustc_demangle` | 19,776 | 8.5 % |
| `libunwind` | 13,864 | 6.0 % |
| `addr2line` | 9,628 | 4.1 % |
| `miniz_oxide` | 9,024 | 3.9 % |
| `alloc` | 8,068 | 3.5 % |
| Names with no Rust path (C runtime, compiler builtins) | 6,504 | 2.8 % |
| `sizelab` (the program itself) | 2,700 | 1.2 % |
| Total of sized symbols | 232,305 | |

The program's own code is 1.2 %. `gimli`, `addr2line`, `rustc_demangle` and `miniz_oxide`
are the standard library's backtrace symboliser, the code that turns addresses into
function names when a panic prints a stack trace. Together they're 31 % of this program
([file 05 §5.4](05-dependencies.md#54-the-standard-library-is-a-dependency-too)).

```
  the word-counter's sized symbols by crate, fat LTO      ◆ = the backtrace symboliser

  core                     █████████████████████████▊  25.7 %
  std                      ████████████████████████▏   24.1 %
  gimli                 ◆  ██████████████▍             14.4 %
  rustc_demangle        ◆  ████████▌                    8.5 %
  libunwind                ██████                       6.0 %
  addr2line             ◆  ████▏                        4.1 %
  miniz_oxide           ◆  ███▉                         3.9 %
  alloc                    ███▌                         3.5 %
  C runtime, builtins      ██▊                          2.8 %
  sizelab (the program)    █▎                           1.2 %

  ◆ together: 31 %. The program's own code: 1.2 %
```

## 3.5 Why attribution is approximate

The table above is useful and slightly wrong, in known ways:

- **Inlining.** When the compiler inlines a function, its code becomes part of the caller.
  A `regex` helper inlined into your `main` is counted as yours.
- **Generics.** Generic code is compiled where it's used, for each type it's used with. Its
  mangled name usually belongs to the crate that defined the generic (`core`, `alloc`), so
  `core`'s 26 % above is partly code that exists only because this program used a
  `HashMap<&str, usize>` and sorted a `Vec`. The [Rust course, file 04](../rust/04-traits-and-generics.md)
  covers why generics multiply code.
- **Data without symbols.** String literals and some constant tables have no sized symbol.
  The regex build's sized symbols add up to 862,767 bytes in a 1,603,512-byte file; the rest
  is headers, unnamed data, unwind tables and relocations.
- **Merging.** Fat LTO and identical-code folding can merge functions, so one body answers
  to several names.
- **Parsing.** Demangled names like `<&rustc_demangle::Demangle as core::fmt::Display>` need
  care to attribute; a naive split gives you a "crate" called `&rustc_demangle`.

The tools say so themselves. `cargo-bloat`, which does this grouping for Cargo builds,
"Supports ELF (Linux, BSD), Mach-O (macOS) and PE (Windows) binaries", says "WASM is not
supported", and is frank about its crate column: "numbers above are a result of guesswork.
They are not 100% correct and never will be"
([cargo-bloat README](https://github.com/RazrFalcon/cargo-bloat)). Use attribution to find
where to look, then confirm by removing the thing and measuring.

## 3.6 Shallow size and retained size

A function's **shallow size** is its own bytes. That's what `nm` prints, and it can badly
understate what the function costs. The wasm profiler twiggy's guide uses a small `pow`
function that calls two huge ones, `soft` and `fluffy`, which nothing else calls: "if `pow`
were removed, then `soft` and `fluffy` would both become dead code and get removed as well.
Therefore, `pow`'s "real" size is huge, even though it doesn't look like it at a glance"
([twiggy guide, Dominators and Retained Size](https://github.com/AlexEne/twiggy/blob/master/guide/src/concepts/dominators-and-retained-size.md)).

The **retained size** is what removing a function would actually save: "how much space
would be saved if I removed it and all the functions that become dead code after its
removal" ([twiggy README](https://github.com/AlexEne/twiggy)). It's computed with
**dominators**: "vertex A is said to dominate vertex B if every path in the graph from R to
B includes A", where the roots are "the `main` function (for executables) or publicly
exported functions (for libraries)" (twiggy guide, same page).

```mermaid
flowchart TD
  main["main (root)"] --> parse["parse_args<br/>small"]
  main --> pow["pow<br/>shallow: small<br/>retained: huge"]
  pow --> soft["soft<br/>huge"]
  pow --> fluffy["fluffy<br/>huge"]
  main --> log["log"]
  log --> fmt["format helpers"]
  parse --> fmt
  style pow fill:#3a2410,stroke:#ffb703,color:#ffd6a5,stroke-width:2px
```

`pow` dominates `soft` and `fluffy`, so its retained size includes both. Neither `log` nor
`parse_args` dominates the format helpers, because each has another path to them, so
removing one of those callers saves nothing of the helpers.

twiggy fully supports wasm and has "partial, work-in-progress support" for ELF and Mach-O
"when they have DWARF debug info"
([twiggy guide, Supported Binary Formats](https://github.com/AlexEne/twiggy/blob/master/guide/src/supported-binary-formats.md)).
The project has moved from the `rustwasm` organisation, whose old guide URLs now return 404,
to the repository linked here, which is archived. The concepts hold for any tool.

## 3.7 Diff two builds

A single attribution table is a snapshot. The question you usually have is "what changed",
and the answer is a diff: the same table for two builds, sorted by the change. Keep the
unstripped build of every release (you need it for crash reports anyway,
[file 02 §2.5](02-whats-inside-a-binary.md#25-keep-what-you-strip)) and you can diff any
two of them. [File 08](08-keeping-it-small.md) turns this into a check that runs on every
change.

## Check yourself

1. A package-level listing shows the native library is 40 % of an app's download. A
   colleague starts experimenting with `opt-level`. What should you look at first, and why?
2. A symbol-by-crate table shows `core` as the biggest crate in your binary. You don't call
   anything unusual from `core`. Give two reasons it can still be the biggest, and how you'd
   tell which applies.
3. Removing a dependency's largest function (by shallow size) saved almost nothing. Explain
   with dominators why that can happen, and what you'd measure instead.
4. A build's sized symbols add up to 55 % of the file. Where is the other 45 %? Name at
   least three places, and the tool you'd use to see each.
5. Your release pipeline only reports raw sizes. Construct an example, using numbers from
   this chapter, where a change that looks like a 10 % improvement in that report is under
   2 % for users. Then say what kind of change could shrink the raw file and grow the
   download ([file 07](07-the-web.md) has a real one).

(Answers in [`10-exercises.md`](10-exercises.md).)
