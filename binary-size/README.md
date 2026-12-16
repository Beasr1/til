# Binary Size — Making Shipped Software Smaller

A course on the question every mobile, SDK and web team eventually gets asked: **why is it
this big, and what can we do about it?** It starts with what "size" even means (raw,
delivered, installed, per-session), takes a binary apart section by section, shows how to
attribute bytes to files, sections and crates, then works through the levers in the order
they usually pay: assets nobody uses, dependencies and their features, symbols, compiler and
linker settings, relocations, and the web's own rules. It ends with how to keep a binary
small once you've made it so.

**This is reference learning material.** It's about how binaries, linkers, compressors and
delivery channels work, not about any particular product. Where a lesson came from a real
audit, the case is described generically and labelled "one SDK".

I wrote this as a teacher, not as a peer. That means:

- I explain things you might already know. Skim if so.
- Why before how: the problem first, then the mechanism that answers it.
- Every chapter ends with **Check yourself** questions. Answers are in [10-exercises.md](10-exercises.md).
- Numbers are real. Most come from experiments run for this course in December 2026: a small
  Rust program built with Rust 1.100.1 for 64-bit Android with the NDK r30 toolchain (clang 21,
  `lld`) and for `wasm32-unknown-unknown`, a small C library built with the same clang, fonts
  subset with HarfBuzz 14.5, wasm optimised with Binaryen 131, and compression with brotli
  1.2.0, zstd 1.5.7, xz 5.8.4, lz4 1.10.0 and Apple gzip 479, timed on an Apple M5. They're
  small programs on one machine: they show a shape, not a rate to quote. Where I couldn't
  verify something, the text says so.

Examples are mostly Rust because its settings are explicit, but the mechanisms are the same
for C, C++, Swift and Go. It assumes you can build software and read a `Cargo.toml`. It
links to the [Rust course](../rust/README.md) for generics (file 04) and features (file 08),
the [HTTP course](../http/README.md) for caching (file 08), and the
[encryption course](../encryption/README.md) for compress-before-encrypt (file 02 §2.7).

## The primary sources

| Source | What it settles | Link |
|---|---|---|
| **Cargo Book, Profiles** | `opt-level`, `lto`, `codegen-units`, `panic`, `strip` and their defaults; overrides | <https://doc.rust-lang.org/cargo/reference/profiles.html> |
| **Cargo changelog, 1.77** | Debug info off now implies `strip = "debuginfo"` when `strip` is unset | <https://doc.rust-lang.org/nightly/cargo/CHANGELOG.html> |
| **Cargo Book, Features; `cargo tree`** | Feature unification; `-i`, `-e features`, `-d` | <https://doc.rust-lang.org/cargo/reference/features.html>, <https://doc.rust-lang.org/cargo/commands/cargo-tree.html> |
| **rustc book** | `-C link-dead-code` default, `--remap-path-prefix` | <https://doc.rust-lang.org/rustc/codegen-options/index.html>, <https://doc.rust-lang.org/rustc/command-line-arguments.html> |
| **min-sized-rust** | The catalogue of Rust size techniques, `build-std`, the pre-built standard library's limits | <https://github.com/johnthagen/min-sized-rust> |
| **System V gABI, Sections** | `SHF_ALLOC`, `.symtab`, `.strtab`, `.dynsym`, `.rodata`, `.bss` | <https://refspecs.linuxfoundation.org/elf/gabi4+/ch4.sheader.html> |
| **Linux Standard Base, Exception Frames** | `.eh_frame` and `.eh_frame_hdr` | <https://refspecs.linuxfoundation.org/LSB_5.0.0/LSB-Core-generic/LSB-Core-generic/ehframechpt.html> |
| **Android bionic, changes for NDK developers** | APS2 from API 23, RELR from API 28 / 30 | <https://android.googlesource.com/platform/bionic/+/master/android-changes-for-ndk-developers.md> |
| **Android developers** | 16 KB page sizes; uncompressed native libraries | <https://developer.android.com/guide/practices/page-sizes>, <https://developer.android.com/topic/performance/reduce-apk-size> |
| **Apple, Reducing your app's size; Play Console Help** | Download size versus installed size, as each store defines them | [Apple](https://developer.apple.com/documentation/xcode/reducing-your-app-s-size), [Google Play](https://support.google.com/googleplay/android-developer/answer/9859372) |
| **WebAssembly spec, Custom Sections** | Custom sections don't affect semantics; the name section | <https://webassembly.github.io/spec/core/appendix/custom.html> |
| **RFC 9110, RFC 7932, RFC 8878** | Content codings; brotli and its static dictionary; zstd | <https://www.rfc-editor.org/rfc/rfc9110>, <https://www.rfc-editor.org/rfc/rfc7932>, <https://www.rfc-editor.org/rfc/rfc8878> |
| **twiggy guide; cargo-bloat** | Retained size and dominators; what per-crate attribution can and can't do | [twiggy](https://github.com/AlexEne/twiggy), [cargo-bloat](https://github.com/RazrFalcon/cargo-bloat) |
| **HarfBuzz; OFL FAQ** | `hb-subset`; subsetting as modification, Reserved Font Names | <https://harfbuzz.github.io/>, <https://openfontlicense.org/ofl-faq/> |
| **ONNX Runtime docs** | float16 conversion and int8 quantisation, and their accuracy caveats | [Float16](https://onnxruntime.ai/docs/performance/model-optimizations/float16.html), [Quantization](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html) |
| **NIST, binary prefixes** | MB versus MiB | <https://physics.nist.gov/cuu/Units/binary.html> |

## Reading order

### Part 1 — The model (prerequisite for everything else)

| # | File | After this you can… |
|---|------|---------------------|
| 1 | [Foundations — what "size" means](01-foundations.md) | Say which of four sizes a number is, who pays for each, and what kinds of bytes a shipped artefact is made of |
| 2 | [What's inside a binary](02-whats-inside-a-binary.md) | Read a section listing, say what stripping removes and what it can't, archive symbols by build ID, and explain why a table of pointers costs three times |
| 3 | [Measuring and attributing](03-measuring-and-attributing.md) | ⭐ Measure the delivered size, attribute bytes to files, sections and crates, know where attribution lies, and use retained size |

### Part 2 — The code

| # | File | After this you can… |
|---|------|---------------------|
| 4 | [Compiler and linker settings](04-compiler-and-linker-settings.md) | Choose `strip`, LTO, codegen units and `opt-level` with their costs measured, treat `panic = "abort"` as the behaviour change it is, restrict exports so dead code can go, and pack relocations |
| 5 | [Dependencies decide most of the size](05-dependencies.md) | ⭐ Trim features, find who turned them on, spot a whole stack hiding across thirty crate names, and decide at add time |

### Part 3 — Beyond the code

| # | File | After this you can… |
|---|------|---------------------|
| 6 | [Assets: fonts and models](06-assets-fonts-and-models.md) | Find fonts nobody draws, subset safely (including Arabic), shrink model weights, compress before encrypting, and pick a codec by decode time |
| 7 | [The web is different](07-the-web.md) | Precompress at build time, strip wasm, test whether `wasm-opt` earns its place in the download, and trade deploy size for session size |

### Part 4 — Keeping it small

| # | File | After this you can… |
|---|------|---------------------|
| 8 | [Keeping it small](08-keeping-it-small.md) | Run a size budget and a contents check in CI, record builds so sizes are comparable, and rank the levers by what they buy and cost |

### Reference

| # | File | |
|---|------|--|
| 9 | [Glossary](09-glossary.md) | Look things up |
| 10 | [Exercises & answers](10-exercises.md) | Worked answers to every Check yourself, plus things to try |

## If you're short on time

- **Someone just asked "why is the SDK 40 MB?":** [file 01](01-foundations.md) §1.2, then
  [file 03](03-measuring-and-attributing.md) §3.1–3.2, then [file 08](08-keeping-it-small.md) §8.5.
- **You're about to tune compiler flags:** [file 04](04-compiler-and-linker-settings.md) §4.2–4.4
  and §4.6. Read §4.6 before touching `panic`.
- **You're adding a dependency:** [file 05](05-dependencies.md) §5.1, §5.2 and §5.7.
- **You ship to the web:** [file 07](07-the-web.md), then [file 06](06-assets-fonts-and-models.md) §6.6.

## The one-paragraph summary of everything

"Size" is four numbers: raw (the file), delivered (what the store or server compresses and
sends), installed (what sits on the device) and, on the web, per-session (what one visit
fetches); users pay the last three, so measure those, in bytes, and say which. A binary is
code, read-only data, loader metadata (relocations, dynamic symbols, unwind tables), tool
metadata (symbol tables, debug information) and, beside it, assets; stripping removes only
the non-allocated tool metadata, so archive it by build ID for crash symbolication, and
never write `strip = "none"` thinking it's Cargo's default (since 1.77 an unset `strip`
removes the standard library's debug information). In position-independent code every
pointer in a table costs a 24-byte relocation, which packed formats (APS2, RELR) shrink by
about 10 % of the file and 2 % of the download. Attribute before changing anything: package
files first, then sections, then symbols by crate, remembering that inlining, generics and
unnamed data blur the crate column and that a function's retained size, not its shallow
size, is what removing it saves. The biggest levers are almost always outside the compiler:
assets nobody uses (48 MB of fallback fonts in one SDK), whole dependency stacks (a GPU
stack that was half the code), and default features (`regex` costs 1,296 KB with them,
392 KB without, 71 KB as `regex-lite`). Among settings, stripping and fat LTO with one
codegen unit are safe; `opt-level` "s" and "z" trade speed (8 % and 74 % slower in one
benchmark); `panic = "abort"` is a behaviour change that saves under 1 % on the pre-built
standard library; and exported symbols are roots that stop dead-code elimination. Assets
shrink by subsetting fonts (keeping layout features for scripts like Arabic and respecting
OFL font names), storing model weights as float16 or int8 (checking accuracy on hard cases),
compressing before encrypting, and choosing codecs by decode time. On the web, precompress
at build time, strip the name section, and measure compressed bytes, because `wasm-opt`
shrank a module 10 % raw and grew its brotli download. Keep it small with a CI size budget
on delivered bytes plus a contents check, since a size check alone passes when a required
file goes missing.

## How to use me

Ask anything, including:

- "Here's `llvm-size -A` for our library before and after the upgrade. What grew?"
- "Which of these crates would you remove first, and what would you measure?"
- "Explain retained size again with our call graph: …"
- "Is `panic = "abort"` safe for this library? Here are the places we catch panics: …"
- "Our iOS framework exports thousands of symbols. Walk me through restricting them."
- "Design a contents check for our Android, iOS and web artefacts."
- "Which codec for our encrypted models, given these timings on our slowest phone?"
- "Is my mental model right? Here's what I think `strip` does…"

I'll add files here as we go if a topic earns its own page.
