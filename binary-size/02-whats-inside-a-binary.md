# 2. What's inside a binary

"Strip it" is the first advice anyone gives about a large binary. Strip what? A binary is a
container of named sections, and some of them are needed to run while others are
there only for debuggers. Until you can list the sections and say which kind each one is,
you can't tell a free win from a change that breaks crash reports.

The examples use **ELF**, the format of Linux and Android binaries, because its tools are
the easiest to read. Apple's Mach-O and WebAssembly get their own sections at the end; the
ideas carry over.

## 2.1 Sections, and the one flag that matters

An ELF file is a header, then a list of **sections**: named byte ranges, each with a type
and flags. The linker groups the sections that get loaded into **segments**, which the
loader maps into memory.

The flag that sorts sections into "needed to run" and "not" is `SHF_ALLOC`. The System V
ABI defines it: "The section occupies memory during process execution. Some control
sections do not reside in the memory image of an object file; this attribute is off for
those sections"
([System V gABI, Sections](https://refspecs.linuxfoundation.org/elf/gabi4+/ch4.sheader.html)).

So there are two kinds of bytes in the file:

- **Allocated sections** are mapped when the program runs. Removing one changes the
  program.
- **Non-allocated sections** are never mapped. They're read only by tools: debuggers,
  profilers, `nm`, crash symbolicators. Removing them doesn't change what the program does.

Stripping removes non-allocated sections. Nothing else.

## 2.2 A real binary, section by section

Here's the word-counter from file 01, built for 64-bit Android with Rust's release profile
and listed with `llvm-size -A` (sections over 2 KB):

| Section | Bytes | Allocated? | What it holds |
|---|---:|:-:|---|
| `.text` | 245,232 | yes | Machine code |
| `.rodata` | 20,864 | yes | Read-only data: string literals, constant tables |
| `.eh_frame` | 33,984 | yes | Unwind tables (§2.6) |
| `.eh_frame_hdr` | 5,804 | yes | A search index into `.eh_frame` |
| `.gcc_except_table` | 13,916 | yes | Which cleanup code to run when unwinding passes through a function |
| `.rela.dyn` | 11,280 | yes | Relocations (§2.7) |
| `.data.rel.ro` | 7,392 | yes | Pointers the loader fixes up, then makes read-only |
| `.data`, `.bss` | 2,784, 2,272 | yes | Writable globals; `.bss` is zero-filled and takes no file space |
| `.symtab` | 74,688 | no | The full symbol table (§2.4) |
| `.strtab` | 98,058 | no | The names those symbols point at |

The file is 522,056 bytes. A third of it, `.symtab` and `.strtab`, is never loaded.

```
  the word-counter's release build, 522,056 bytes, to scale

  ├──────────── the rest of the file ────────────┤├──── never loaded ────┤
  ████████████████████████████████████████████████░░░░░░░░░░░░░░░░░░░░░░░░
  .text 245,232 · .eh_frame 33,984 ·               .strtab 98,058
  .rodata 20,864 · .rela.dyn 11,280 · …            .symtab 74,688
  the allocated sections: mapped when it runs      not allocated: tools only
                                                   ← strip removes these
```

The System V ABI's descriptions are short and worth knowing by heart. `.rodata` holds
"read-only data that typically contribute to a non-writable segment in the process image".
`.bss` holds "uninitialized data that contribute to the program's memory image. By
definition, the system initializes the data with zeros when the program begins to run"
(same gABI page). That's why `.bss` costs memory but no file space.

## 2.3 Debug information

The debug build of the same program is 5,220,880 bytes. Most of the difference is seven
sections whose names start `.debug_`: `.debug_str` (1.94 MB), `.debug_info` (1.27 MB),
`.debug_ranges` (0.75 MB), `.debug_line` (0.52 MB) and three small ones, 4.55 MB in all.
This is **DWARF** debug information, which maps machine code back to source files, lines,
types and variables. None of it is allocated.

It's 87 % of the debug build, and the code itself is barely bigger than in release
(`.text` 291,664 bytes against 245,232). Debug builds aren't big because of unoptimised
code. They're big because of the map back to the source.

Rust's precompiled standard library carries its own debug information, so even a release
build with `debug = false` would contain it unless something removes it. Since Cargo 1.77,
something does: "Disabling debuginfo now implies strip = "debuginfo" (when strip is not
set) to strip pre-existing debuginfo coming from the standard library, reducing the default
size of release binaries considerably"
([Cargo changelog, 1.77](https://doc.rust-lang.org/nightly/cargo/CHANGELOG.html)).

> ⚠️ "When strip is not set" is literal. The profiles page lists `strip`'s default as
> `"none"` ([Cargo Book, Profiles](https://doc.rust-lang.org/cargo/reference/profiles.html#strip)),
> so writing `strip = "none"` looks like restating the default. It isn't. On the
> word-counter, the release build is 522,056 bytes with `strip` unset and 4,569,592 bytes
> with `strip = "none"` written out: the standard library's debug information comes back.

```mermaid
flowchart TD
    P{"[profile.release],<br/>debug = false. What does<br/>it say about strip?"}
    P -->|"nothing: strip is unset"| U["since Cargo 1.77, implies<br/>strip = #quot;debuginfo#quot;"]
    U --> S1["<b>522,056 bytes</b><br/>the standard library's<br/>debug information removed"]
    P -->|"strip = #quot;none#quot;, written out<br/><i>looks like restating the default</i>"| N["nothing is stripped"]
    N --> S2["<b>4,569,592 bytes</b><br/>the standard library's<br/>debug information comes back"]

    style S1 fill:#1b4332,stroke:#95d5b2,color:#fff
    style S2 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

## 2.4 Symbols

A **symbol** is a name attached to an address: a function, a global, a static. There are two
symbol tables, and they have different jobs.

| Table | Allocated? | Who reads it | Strip removes it? |
|---|:-:|---|:-:|
| `.dynsym` + `.dynstr` | yes | The dynamic linker, to resolve what the binary imports and exports | No: the program wouldn't load |
| `.symtab` + `.strtab` | no | `nm`, debuggers, profilers, crash tools | Yes |

The gABI: `.dynsym` "holds the dynamic linking symbol table"; `.strtab` "holds strings, most
commonly the strings that represent the names associated with symbol table entries"; and
`.symtab` has the `SHF_ALLOC` bit only "if the file has a loadable segment that includes
the symbol table … otherwise, that bit will be off" (same gABI page). In practice it's off.

Cargo's `strip` setting has three values
([Cargo Book, Profiles](https://doc.rust-lang.org/cargo/reference/profiles.html#strip)):

| Value | Removes | Word-counter release build |
|---|---|---:|
| `"none"` | Nothing | 4,569,592 |
| `"debuginfo"` | Debug information (and, in practice, the default when `debug = false` and `strip` is unset) | 522,056 |
| `"symbols"` | Debug information and the full symbol table | 349,168 |

What you lose with `"symbols"`: function names in anything that reads the binary, which
includes the native stack traces in crash reports. That's fixable, as long as you keep a
copy of what you removed.

## 2.5 Keep what you strip

The usual practice is to ship the stripped binary and archive an unstripped copy (or a
separate debug file) for every release. A crash report from the field carries raw
addresses; a symbolication tool maps them back to function names and lines using the
archived copy.

The tools need to know which archived file goes with which shipped binary. That's what a
**build ID** is for: a hash the linker writes into a small allocated note section, so it
survives stripping. The crash report includes it, and the tool looks up the debug file by
it. With LLVM's `lld` the flag is `--build-id` (it's in `ld.lld --help`).

The archived files are large. In one mobile SDK's release, the stripped Android library was
67.5 MB and its separate debug file was 345 MB. That's the artefact store's problem, not
the user's.

> **Teacher's aside.** Stripping doesn't make crashes undebuggable. Losing the symbol file
> does. The failure mode is a release pipeline that strips correctly and archives nothing,
> or archives files without a build ID, so nobody can prove which debug file matches which
> binary. Get the archive right first. Then strip without a second thought.

```mermaid
flowchart TD
    B["release build"] --> SH["<b>stripped binary</b>, shipped<br/>build ID in an allocated note section:<br/>it survives stripping"]
    B --> AR[("unstripped copy or separate<br/>debug file, archived<br/>under its build ID")]
    SH --> CR["crash report from the field:<br/>raw addresses + the build ID"]
    CR --> SYM["symbolication tool looks up<br/>the debug file by build ID"]
    AR --> SYM
    SYM --> OUT["<b>function names and lines</b>"]
    B -.-> FAIL["archive nothing, or files without a build ID:<br/><b>nobody can prove which debug file<br/>matches which binary</b>"]

    style OUT fill:#1b4332,stroke:#95d5b2,color:#fff
    style FAIL fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

## 2.6 Unwind tables

When Rust panics (or C++ throws), the runtime walks back up the stack, running destructors
in each frame it passes through. To do that it needs to know, for any instruction address,
how to find the caller's frame. That's what `.eh_frame` holds. The Linux Standard Base: "When
using languages that support exceptions, such as C++, additional information must be
provided to the runtime environment that describes the call frames that must be unwound
during the processing of an exception. This information is contained in the special
sections .eh_frame and .eh_framehdr"
([LSB 5.0, Exception Frames](https://refspecs.linuxfoundation.org/LSB_5.0.0/LSB-Core-generic/LSB-Core-generic/ehframechpt.html)).
`.eh_frame_hdr` holds "a binary search table of pointers to the .eh_frame records" (same
page), so the lookup is fast.

These sections are allocated and needed at run time, so stripping doesn't touch them. They're
also used by anything that captures a backtrace: a panic message with a stack trace, a
profiler, a crash reporter. [File 04 §4.6](04-compiler-and-linker-settings.md#46-abort-on-panic-a-behaviour-change-that-saves-little)
shows why switching Rust to abort-on-panic removes much less of them than you'd expect.

## 2.7 Relocations: the cost of a pointer

Shared libraries and modern executables are **position-independent**: the loader can put
them at any address. Code handles that with addressing relative to the current instruction.
Data can't. A table of pointers (a list of string slices, say) holds absolute addresses,
and the loader has to write the real address into each entry after it picks where the
library goes. Each entry needs a **relocation**, an instruction to the loader: "at this
offset, write the load address plus this addend".

On 64-bit ELF a standard relocation (`Elf64_Rela`) is three 8-byte fields, 24 bytes, to fix
up one 8-byte pointer. A table of 7,000 pointers costs 56 KB of pointers plus 168 KB of
relocations. The fixed-up pointers live in `.data.rel.ro`, which the loader makes read-only
after it's done.

This isn't hypothetical. Adding the `regex` crate with its default features to the
word-counter ([file 05](05-dependencies.md)) brings Unicode tables, and the binary's
relocation section goes from 7,632 bytes to 170,976, about 7,100 entries. `.data.rel.ro`
goes from 5,928 to 143,192 bytes. Those tables cost three times over: the data, the
pointers to it, and the relocations for the pointers.

```
  one entry in a table of pointers, in a position-independent 64-bit ELF library

  .rodata        the data itself, which the pointer points at

  .data.rel.ro   ┌────────┐
                 │   8 B  │  the pointer: the loader writes the real address,
                 └────────┘  then makes it read-only

  .rela.dyn      ┌────────┬────────┬────────┐
                 │   8 B  │   8 B  │   8 B  │  one Elf64_Rela, 24 bytes: "at this offset,
                 └────────┴────────┴────────┘  write the load address plus this addend"

  a table of 7,000 pointers     56 KB of pointers  +  168 KB of relocations
  adding regex's Unicode tables .data.rel.ro    5,928 → 143,192 bytes
                                .rela.dyn       7,632 → 170,976 bytes, about 7,100 entries
```

There are compact encodings for relocations (RELR and Android's APS2), covered in
[file 04 §4.9](04-compiler-and-linker-settings.md#48-packed-relocations). They shrink
the 24-byte entries to a bitmap or a delta-encoded stream.

## 2.8 Mach-O, briefly

Apple platforms use **Mach-O**. Sections live inside named segments, written
`__SEGMENT,__section`. The same word-counter with regex, built for an Apple-silicon Mac
and listed with `size -m`:

| Segment / section | Bytes | ELF counterpart |
|---|---:|---|
| `__TEXT,__text` | 822,188 | `.text` |
| `__TEXT,__const` | 271,348 | `.rodata` |
| `__TEXT,__cstring` | 18,337 | part of `.rodata` (C strings) |
| `__TEXT,__eh_frame` | 89,296 | `.eh_frame` |
| `__TEXT,__unwind_info` | 14,264 | Apple's compact unwind index |
| `__TEXT,__gcc_except_tab` | 21,240 | `.gcc_except_table` |
| `__DATA_CONST,__const` | 145,400 | `.data.rel.ro` |
| `__LINKEDIT` (segment) | 32,768 | Symbol tables, export information, fix-ups |

The one Mach-O detail that trips people up: the symbol table and the **export trie** (the
list of exported names) live in `__LINKEDIT`, and an iOS framework that accidentally exports
every global carries a lot of it. [File 04 §4.8](04-compiler-and-linker-settings.md#47-dead-code-elimination-needs-roots)
has the numbers.

## 2.9 WebAssembly, briefly

A `.wasm` module is a sequence of sections with numeric IDs: types, imports, functions,
code, data, and so on. Section 0 is a **custom section**, which carries a name and arbitrary
bytes. The spec is explicit that custom sections "do not contribute to, or otherwise affect,
the WebAssembly semantics" and "may be ignored by an implementation"
([WebAssembly spec, Custom Sections](https://webassembly.github.io/spec/core/appendix/custom.html)).

The one that matters for size is the **name section**: "The purpose of this section is to
attach printable names to definitions in a module, which e.g. can be used by a debugger or
when parts of the module are to be rendered in text form" (same page). It's wasm's `.symtab`.

The word-counter with regex, built for `wasm32-unknown-unknown` with the default release
profile, is 1,333,281 bytes: code 745,490, data 412,780 and a name section of 171,454
(13 %). With `strip = "symbols"` the name section is gone and the module is 1,161,592
bytes. The cost is the same as on native: a trap's stack trace shows function indices
instead of names.

## Check yourself

1. A teammate proposes removing `.eh_frame` from a release library with `objcopy` to save
   space, since "it's just debug stuff". What breaks, and how would you have known from the
   section headers alone?
2. A release binary is 30 % `.symtab` and `.strtab`. Explain what removing them saves at
   run time (memory, start-up) and what it saves in the download.
3. A team strips their Android libraries and archives the unstripped copies under the
   release's version number. Six months later a crash comes in from a build made from a
   hotfix branch with the same version. What goes wrong, and what should they have keyed
   the archive on?
4. Explain why a 3,000-entry table of `&'static str` in a position-independent library costs
   more than 3,000 × 16 bytes, and estimate the total on 64-bit ELF with ordinary RELA
   relocations.
5. Someone sets `strip = "none"` in `[profile.release]` "to be explicit about the default"
   and the binary grows tenfold. What happened, and how do the Cargo Book's two statements
   about the default reconcile?
6. A wasm module has a 2.7 MB name section in a 20 MB file. The brotli download of the
   stripped module is 3.6 MB. Without measuring, would you expect stripping to save more or
   less than 2.7 MB of download? Why?

(Answers in [`10-exercises.md`](10-exercises.md).)
