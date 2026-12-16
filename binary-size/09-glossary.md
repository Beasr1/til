# 9. Glossary

Reference, not reading. Each entry points to the chapter that explains it.

## Sizes

| Term | Meaning | File |
|---|---|---|
| **Raw size** | The size of the file the build produced | [01 §1.2](01-foundations.md#12-four-sizes) |
| **Delivered size** (download size) | What crosses the network after the store's or server's compression | [01 §1.2](01-foundations.md#12-four-sizes) |
| **Installed size** | What occupies the device after installation; usually uncompressed | [01 §1.2](01-foundations.md#12-four-sizes) |
| **Per-session size** | What one web visit actually fetches | [01 §1.2](01-foundations.md#12-four-sizes), [07 §7.4](07-the-web.md#74-per-session-and-per-deploy) |
| **Deploy size** | Every file a web app hosts, whether or not any visit fetches it | [07 §7.4](07-the-web.md#74-per-session-and-per-deploy) |
| **MB / MiB** | 10^6 bytes / 2^20 bytes; they differ by about 5 % | [01 §1.4](01-foundations.md#14-mb-or-mib) |

## Inside a binary

| Term | Meaning | File |
|---|---|---|
| **ELF** | The binary format of Linux and Android | [02](02-whats-inside-a-binary.md) |
| **Section** | A named byte range in a binary, with a type and flags | [02 §2.1](02-whats-inside-a-binary.md#21-sections-and-the-one-flag-that-matters) |
| **Segment** | A group of sections the loader maps into memory together | [02 §2.1](02-whats-inside-a-binary.md#21-sections-and-the-one-flag-that-matters) |
| **`SHF_ALLOC`** | The ELF flag marking a section as occupying memory at run time; sections without it are for tools only | [02 §2.1](02-whats-inside-a-binary.md#21-sections-and-the-one-flag-that-matters) |
| **`.text`, `.rodata`, `.data`, `.bss`** | Machine code; read-only data; writable data; zero-filled data (no file space) | [02 §2.2](02-whats-inside-a-binary.md#22-a-real-binary-section-by-section) |
| **`.data.rel.ro`** | Pointers the loader fixes up and then makes read-only | [02 §2.7](02-whats-inside-a-binary.md#27-relocations-the-cost-of-a-pointer) |
| **Symbol** | A name attached to an address: a function, global or static | [02 §2.4](02-whats-inside-a-binary.md#24-symbols) |
| **`.symtab` / `.strtab`** | The full symbol table and its names; not allocated; removed by stripping | [02 §2.4](02-whats-inside-a-binary.md#24-symbols) |
| **`.dynsym`** | The dynamic symbol table the dynamic linker needs; survives stripping | [02 §2.4](02-whats-inside-a-binary.md#24-symbols) |
| **Debug information** (DWARF) | The `.debug_*` sections mapping machine code back to source, types and variables | [02 §2.3](02-whats-inside-a-binary.md#23-debug-information) |
| **Strip** | Removing non-allocated sections: debug information, and optionally the symbol table | [02 §2.4](02-whats-inside-a-binary.md#24-symbols) |
| **Build ID** | A hash the linker writes into an allocated note, used to match a stripped binary with its archived symbols | [02 §2.5](02-whats-inside-a-binary.md#25-keep-what-you-strip) |
| **Symbolication** | Turning raw addresses from a crash report into function names and lines, using archived symbols | [02 §2.5](02-whats-inside-a-binary.md#25-keep-what-you-strip) |
| **Unwind tables** (`.eh_frame`) | Per-function records of how to find the caller's frame; used by panics, exceptions and backtraces | [02 §2.6](02-whats-inside-a-binary.md#26-unwind-tables) |
| **`.gcc_except_table`** | Which cleanup code runs when unwinding passes through a function | [02 §2.2](02-whats-inside-a-binary.md#22-a-real-binary-section-by-section) |
| **Position-independent code** | Code that works at any load address; data pointers in it need relocations | [02 §2.7](02-whats-inside-a-binary.md#27-relocations-the-cost-of-a-pointer) |
| **Relocation** | An instruction to the loader to patch an address once the load address is known; 24 bytes each in standard 64-bit ELF (RELA) | [02 §2.7](02-whats-inside-a-binary.md#27-relocations-the-cost-of-a-pointer) |
| **RELR, APS2** | Compact relocation encodings: a bitmap, and Android's delta-encoded format | [04 §4.8](04-compiler-and-linker-settings.md#48-packed-relocations) |
| **Mach-O** | The binary format of Apple platforms; sections live in segments like `__TEXT` and `__DATA_CONST` | [02 §2.8](02-whats-inside-a-binary.md#28-mach-o-briefly) |
| **`__LINKEDIT`, export trie** | The Mach-O segment holding symbol tables and fix-ups; the compact list of exported names | [02 §2.8](02-whats-inside-a-binary.md#28-mach-o-briefly) |
| **Custom section** (wasm) | A named wasm section that doesn't affect semantics and may be ignored | [02 §2.9](02-whats-inside-a-binary.md#29-webassembly-briefly) |
| **Name section** (wasm) | The custom section holding function names; wasm's symbol table | [02 §2.9](02-whats-inside-a-binary.md#29-webassembly-briefly) |

## Measuring

| Term | Meaning | File |
|---|---|---|
| **Attribution** | Assigning a binary's bytes to files, sections, functions or crates | [03](03-measuring-and-attributing.md) |
| **Shallow size** | A function's own bytes | [03 §3.6](03-measuring-and-attributing.md#36-shallow-size-and-retained-size) |
| **Retained size** | What removing a function would save, including everything that becomes dead with it | [03 §3.6](03-measuring-and-attributing.md#36-shallow-size-and-retained-size) |
| **Dominator** | A node every path from the root to another node passes through | [03 §3.6](03-measuring-and-attributing.md#36-shallow-size-and-retained-size) |
| **Monomorphisation** | Compiling a generic function once per type it's used with | [03 §3.5](03-measuring-and-attributing.md#35-why-attribution-is-approximate) |

## Compiler and linker

| Term | Meaning | File |
|---|---|---|
| **`opt-level`** | Cargo's optimisation setting: `3` for speed, `"s"` and `"z"` for size (`"z"` also turns off loop vectorisation) | [04 §4.4](04-compiler-and-linker-settings.md#44-opt-level-s-and-z-smaller-and-slower) |
| **Codegen unit** | A piece of a crate optimised and compiled on its own; more units build faster and may produce bigger, slower code | [04 §4.3](04-compiler-and-linker-settings.md#43-codegen-units-and-lto) |
| **LTO** (link-time optimisation) | Optimising across compilation units at link time. Cargo: thin local (default), thin, fat | [04 §4.3](04-compiler-and-linker-settings.md#43-codegen-units-and-lto) |
| **Panic strategy** | `unwind` (panics can be caught) or `abort` (the process ends) | [04 §4.6](04-compiler-and-linker-settings.md#46-abort-on-panic-a-behaviour-change-that-saves-little) |
| **Dead-code elimination** | The linker dropping code and data unreachable from the roots (`--gc-sections`, `-dead_strip`) | [04 §4.7](04-compiler-and-linker-settings.md#47-dead-code-elimination-needs-roots) |
| **Exported symbol** | A symbol other binaries can see and call; every one is a root for dead-code elimination | [04 §4.7](04-compiler-and-linker-settings.md#47-dead-code-elimination-needs-roots) |
| **Visibility, version script, exported-symbols list** | Ways to limit exports on ELF and Apple platforms | [04 §4.7](04-compiler-and-linker-settings.md#47-dead-code-elimination-needs-roots) |
| **`build-std`** | Unstable Cargo option to rebuild the standard library with your settings | [04 §4.6](04-compiler-and-linker-settings.md#46-abort-on-panic-a-behaviour-change-that-saves-little) |

## Dependencies

| Term | Meaning | File |
|---|---|---|
| **Feature** | A named, additive switch in a crate that turns on code or dependencies | [05 §5.2](05-dependencies.md#52-features-are-additive-and-unified) |
| **Default features** | The features a crate turns on unless you say `default-features = false` | [05 §5.1](05-dependencies.md#51-one-dependency-three-sizes) |
| **Feature unification** | Cargo building each dependency once with the union of every feature anyone in the graph asked for | [05 §5.2](05-dependencies.md#52-features-are-additive-and-unified) |
| **Duplicate versions** | Two versions of one crate in a build: two copies of its code (`cargo tree -d`) | [05 §5.2](05-dependencies.md#52-features-are-additive-and-unified) |

## Assets

| Term | Meaning | File |
|---|---|---|
| **Fallback font** | A font tried when the chosen one lacks a character | [06 §6.2](06-assets-fonts-and-models.md#62-the-fonts-nobody-drew) |
| **Subsetting** | Cutting a font down to the characters and features you use | [06 §6.3](06-assets-fonts-and-models.md#63-subsetting) |
| **Hinting** | Instructions telling a rasteriser how to fit outlines to the pixel grid; dead weight if the renderer ignores them | [06 §6.3](06-assets-fonts-and-models.md#63-subsetting) |
| **Shaping** | Turning characters into positioned glyphs, using the font's layout tables (GSUB, GPOS) | [06 §6.3](06-assets-fonts-and-models.md#scripts-that-need-shaping) |
| **Reserved Font Name** (RFN) | A name an OFL font's licence reserves; modified versions, including subsets, can't use it | [06 §6.3](06-assets-fonts-and-models.md#licences) |
| **float16, int8 quantisation** | Storing model weights in 2 or 1 bytes instead of 4, at some risk to accuracy | [06 §6.4](06-assets-fonts-and-models.md#64-models) |

## The web

| Term | Meaning | File |
|---|---|---|
| **Content coding** | An HTTP compression applied to a response (`gzip`, `br`, `zstd`), named in `Content-Encoding` | [07 §7.1](07-the-web.md#71-content-codings) |
| **`Accept-Encoding`** | The request header listing the codings a browser can decode | [07 §7.1](07-the-web.md#71-content-codings) |
| **Static dictionary** (brotli) | A built-in 122,784-byte list of common strings that compressed data can refer to | [07 §7.1](07-the-web.md#71-content-codings) |
| **`wasm-opt`** | Binaryen's post-link optimiser for wasm | [07 §7.3](07-the-web.md#73-a-raw-size-win-that-grew-the-download) |
| **Content-hashed filename** | A file name containing a hash of its content, so it can be cached forever | [07 §7.5](07-the-web.md#75-caching-is-a-size-optimisation) |

## Keeping it small

| Term | Meaning | File |
|---|---|---|
| **Size budget** | A CI check that fails when the delivered size grows past a threshold | [08 §8.1](08-keeping-it-small.md#81-a-size-budget-in-ci) |
| **Contents check** | A check that every artefact contains what it must and nothing it mustn't | [08 §8.3](08-keeping-it-small.md#83-check-the-contents-not-just-the-size) |
| **Path remapping** | Rewriting build-machine source paths in the output (`--remap-path-prefix`) | [08 §8.3](08-keeping-it-small.md#83-check-the-contents-not-just-the-size) |
