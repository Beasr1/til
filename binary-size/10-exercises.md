# 10. Exercises — worked answers

Answers to every **Check yourself** question, worked rather than stated, then some things
to try with your own binaries and questions for going deeper.

## File 01 — Foundations

**1.** Three measurements that give those numbers at once:

- 25 MB is the raw stripped native library for one architecture, and 18 MB was the same
  library before a change.
- 17 MB is the delivered package for that architecture: the library compressed, plus assets.
- Or 18 → 25 MB is a package containing two architectures, and 17 MB is one architecture's
  share.

Other legitimate splits: unstripped versus stripped, installed versus download, MB versus
MiB (25 MB is 23.8 MiB). The fix is the same whichever applies: every size report names the
artefact, the architecture, whether it's compressed and the unit.

**2.** The removed bytes were ones the compressor was already encoding cheaply: repetitive,
regular data such as relocation entries, symbol names with long shared prefixes, or debug
information. A compressor charges each byte roughly for how surprising it is. Bytes that
were cheap to compress were contributing little to the download, so removing them removes
little. File 03 measured packed relocations: −10.5 % of the raw file, −1.8 % of its brotli
download.

**3.** Two costs on other people:

- The integrator's budget. The SDK's megabytes count against the host app's store limits,
  including the limit on downloads over a mobile connection, and against the host team's
  own size targets.
- The integrator's start-up time and storage. A bigger library takes longer to load and
  more space on every device the host app is installed on.

**4.** Each number becomes 1,000,000 / 1,048,576 ≈ 0.954 of what it was, a drop of about
4.6 %. Nothing changed but the unit. Exact bytes are unambiguous, comparable across tools
(`ls`, `stat`, store consoles) and diffable without anyone remembering which divisor a
script used. Convert for display, never in storage.

**5.**

| Kind | Can `strip` remove it? | Why |
|---|---|---|
| Code | No | Allocated; the program needs it |
| Read-only data | No | Allocated; the program reads it |
| Loader metadata | No | Allocated; the loader reads relocations and `.dynsym`, the panic machinery reads unwind tables |
| Tool metadata | Yes | Not allocated; only tools read the symbol table and debug information |
| Assets | No | They're separate files. `strip` operates on the binary |

## File 02 — What's inside a binary

**1.** `.eh_frame` is allocated (`readelf -S` shows the `A` flag), and that alone says it's
read at run time, not debug-only. Without it, a panic can't unwind: destructors don't run
and `catch_unwind` can't catch anything, so the process aborts. Backtraces, profilers and
crash reporters that walk the stack with it stop working too. The section-header check
generalises: if a section has `SHF_ALLOC`, removing it changes the program.

**2.** At run time, nothing. The sections aren't allocated, so they're never mapped: no
memory, no start-up work. They do cost installed storage, so that drops by the full 30 %.
The download drops by less, because symbol names compress well. In file 02's word-counter,
removing `.symtab` and `.strtab` took 33 % off the raw file and 15 % off the brotli download.

**3.** Two different binaries now share one key: the original release and the hotfix build.
Either the hotfix's copy overwrote the original's or vice versa. A crash from one is then
symbolicated against the other's symbols, which gives wrong function names, or matches
nothing. They should key the archive on the **build ID**, the hash the linker writes into an
allocated note (`--build-id` in lld). It survives stripping, it's unique per binary and it
appears in crash reports.

**4.** Each `&str` is a pointer and a length, 16 bytes, so the table is 48,000 bytes in
`.data.rel.ro`. The length is a plain number, but the pointer is an absolute address, so it
needs a relocation: 3,000 RELA entries at 24 bytes is 72,000 bytes in `.rela.dyn`. The
string bytes themselves sit in `.rodata`. Total: about 120 KB plus the string data, of which
72 KB exists only because the library is position-independent. With RELR the 72 KB becomes
a bitmap of a few hundred bytes, if the pointers are at regular intervals.

**5.** Since Cargo 1.77, a profile with `debug` off and `strip` unset behaves as if
`strip = "debuginfo"`, to remove the standard library's pre-built debug information. Writing
`strip = "none"` sets it explicitly, so that implied stripping doesn't happen. On the
word-counter that's 522,056 bytes versus 4,569,592. The two statements reconcile like this:
the profiles page gives the setting's default value, `"none"`, and the changelog describes
what Cargo does when the setting is absent. "Unset" and "set to the default" are different
states.

**6.** Much less than 2.7 MB. The name section is text, function names with long shared
prefixes, and it compresses well. In this course's wasm module the name section was
171,454 bytes raw and stripping it saved 20,230 bytes of brotli, about 12 % of its raw size.
If the 2.7 MB section compressed similarly, stripping would save roughly 0.3 MB of the
download. It's an estimate from one module, so measure; but it won't be 2.7 MB.

## File 03 — Measuring and attributing

**1.** The other 60 % of the package. If the library is 40 %, then assets, other libraries or
a second architecture are the majority, and no `opt-level` touches them. List the package's
files by compressed size first. Within the library, look at sections and crates before
flags. Flags act on code by tens of percent; a single unused asset or dependency can be
larger than all of it.

**2.** Two reasons `core` can top the table:

- Generic instantiations. `Vec`, iterators, slice sorting, `Option` and `Result` methods are
  compiled for your types, and the copies carry `core` or `alloc` names.
- Formatting. `core::fmt` is used by every `format!`, `println!`, panic message and `Debug`
  derive in the program, including those in dependencies.

To tell which, read the biggest `core` symbols with demangling on. Instantiations name the
type parameters, often your own types or a dependency's. Formatting machinery shows up as
`core::fmt::…` functions with no type parameters. Removing a use and measuring confirms it.

**3.** The function's shallow size counts only its own bytes, and it's still reachable. If
other callers, or other roots such as exported functions, can reach it, then your call
didn't dominate it and removing your call freed nothing. Or the big function wasn't the
problem: it was dominated by something you didn't remove. Measure the retained size of your
entry points into the dependency: the bytes dominated by the calls you control. That's what
removing them would save.

**4.** Places outside the sized symbols:

| Where | Tool |
|---|---|
| Unnamed read-only data: string literals, constant tables without symbols | `llvm-size -A` (compare `.rodata` with the symbols in it) |
| Unwind tables: `.eh_frame`, `.eh_frame_hdr`, `.gcc_except_table` | `llvm-size -A`, `llvm-readelf -S` |
| Relocations: `.rela.dyn` | `llvm-size -A`, `llvm-readelf -r` |
| Dynamic symbol and string tables, headers, alignment padding | `llvm-readelf -S`, `llvm-readelf -l` |

**5.** Packed relocations on the regex build: the raw file dropped from 1,603,512 to
1,435,056 bytes (−10.5 %), and the brotli download from 472,173 to 463,695 (−1.8 %). A raw-only
report shows a 10 % win; users got under 2 %. The opposite case is a transformation that
removes redundancy the compressor was already exploiting and leaves the rest less
regular. File 07's `wasm-opt -O3` cut the raw module 10 % and grew the brotli download from
243,673 to 245,101 bytes.

## File 04 — Compiler and linker settings

**1.** The promise is about speed: thin LTO does enough cross-crate inlining to get most of
fat LTO's performance. Inlining copies code into callers, which can grow the binary, and
with 16 codegen units the code is still split into pieces that each keep their own copies.
On the regex build, thin LTO with 16 units was 1 % bigger than the default; fat LTO with one
unit was 16 % smaller. One SDK saw the same order on a 70 MB library.

**2.** Optimise most of the build for size and the hot code for speed, with a per-package
profile override:

```toml
[profile.release]
opt-level = "z"

[profile.release.package.image-pipeline]
opt-level = 3
```

Overrides work for `opt-level` (not for `lto` or `panic`). Then measure frame time on the
slowest supported phone and size together, and adjust which crates get level 3. Also try
`"s"` before `"z"`: in this course it gave up 12 % of size for 8 % of speed, against `"z"`'s
21 % for 74 %.

**3.** The word-counter's code is mostly the standard library, which ships pre-built with
its own unwinding code and tables. `panic = "abort"` only changes how your crates are
compiled, so it removed the landing pads in a few kilobytes of your code and left the
standard library's unwind tables alone (`.eh_frame` went from 24,920 to 24,612 bytes). To
save more, the standard library itself would have to be rebuilt with abort (`-Zbuild-std`
with `panic_abort` on nightly, plus `panic=immediate-abort` to drop message formatting), or
the binary would have to be mostly your own code, so the share you can change is larger.

**4.** With `unwind`: the index panics, the worker thread's stack unwinds, running
destructors, until the worker's `catch_unwind` stops it. The library reports an error to
the caller, and the app shows a failure for that one operation and keeps running. With
`abort`: the index panics and the process ends immediately with an abort signal. The host
app crashes, the library never reports anything, and the app's crash reporter records a
native crash. The test suite won't show the difference, because tests ignore the `panic`
setting.

**5.** Reasons an unused table survives `--gc-sections`:

- It's reachable from a root you didn't intend: an exported symbol, a constructor, or a
  function you think is dead but isn't. Check exports with `llvm-nm -D --defined-only`, and
  ask the linker: `ld.lld --why-live=<symbol>` will "Report a chain of references preventing
  garbage collection".
- It shares a section with something live. Without `-ffunction-sections -fdata-sections`
  (C) the compiler can put several objects in one section, and the linker keeps or drops
  whole sections. Check the object files' sections with `llvm-readelf -S`, or list what was
  removed with `--print-gc-sections`.

**6.** APS2 (Android's packed format, available from API 23). RELR needs API 28 with the
OS-private constants, or 30 with the official ones. Expect a large saving in installed size
on a relocation-heavy library (10 % on the regex build) and a small one in the download
(1.8 %). Relocation entries are highly regular, so the store's compressor had already
squeezed most of them; the installed copy is uncompressed and keeps the full 24 bytes each.

## File 05 — Dependencies

**1.** Possible reasons:

- Feature unification. Another crate in the graph depends on the same crate with default
  features, and Cargo builds it once with the union.
- The defaults didn't matter. The features you turned off only added code your program
  never reached, and the linker was already removing it.

`cargo tree -e features -i <crate>` shows which packages enable which features on it. If a
`default` edge still appears from somewhere else, it's unification.

**2.** Data features: Unicode tables, time-zone data, locales, character sets. The three
sections move together because tables of strings and slices are pointer-heavy. The bytes
sit in `.rodata`. The tables of pointers to them sit in `.data.rel.ro`, because they need
fixing up at load. Each pointer needs a relocation in `.rela.dyn`.

**3.** A stack arrives as many crates. Each is a medium-sized row in a per-crate table, and
none looks alarming. The 40 % only appears when you add them up. Group every transitive
crate under the direct dependency that brought it in (`cargo tree` gives the mapping), and
sort the groups.

**4.** To the compiler, two versions are two different crates. Both are compiled, and both
copies of their code and data end up in the binary, minus whatever each one leaves unused.
Options:

- Update so both dependents resolve to one semver-compatible version
  (`cargo update -p <crate>`).
- Upgrade the dependent that holds the old one, or ask its maintainer to.
- Use a `[patch]` while waiting for upstream.
- Drop one of the dependents.

**5.** It's mostly right about the effect and wrong about the conclusion. The symboliser
turns addresses into names using the binary's symbol table and debug information. In a
binary stripped of both it finds next to nothing, so it prints addresses or `<unknown>`,
and its roughly 70 KB do little. But on stable Rust it can't be removed: it's part of the
pre-built standard library. Removing it means nightly `-Zbuild-std` with
`backtrace-trace-only`. Weigh the nightly toolchain in your release pipeline against 70 KB.
That's worth it in a 300 KB embedded binary or a tiny wasm module, and not in a 20 MB
library. Development builds, which aren't stripped, use it to print useful backtraces.

## File 06 — Assets: fonts and models

**1.** Noto Sans went from 621,572 bytes to 52,828 with all layout features kept, and to
about 35 KB with hinting dropped as well: over 90 %. It's a pan-European font carrying
Greek, Cyrillic and extended Latin a Latin-only app never draws. An Arabic font is mostly
Arabic, and an Arabic UI uses most of it, so subsetting keeps most glyphs (1,115 of 1,388)
and saves about 24 %. For that font, dropping hinting is the larger lever (another 44 %),
if the renderer ignores hints.

**2.** Three questions:

- Who registers it? Your text styles, or a toolkit's default theme. If your styles never
  name it, nothing in your design needs it.
- Is it ever loaded? Turn on the text stack's font-load logging and walk every screen in
  every language. If it never loads, nothing at run time needs it today.
- Can user or server text need it? Free-text input, names from a server. If yes, removing it
  turns emoji into boxes in those fields, and that's a product decision, not a size one.

Then find out how it got in. A packaging step that copies whole resource directories will
put it back.

**3.** With no layout features, the font's joining forms and ligatures aren't applied the
way its designer specified. HarfBuzz may fall back to Unicode's presentation forms, or
letters may stay unjoined, so the text renders but with the wrong shapes or the wrong number
of glyphs. In file 06 the word سلام came out as three glyphs instead of four. Check by
shaping real strings from your UI with `hb-shape` against the original font and the subset,
and compare the glyph sequences and advances. Then look at it on screen.

**4.** Not on its own. An average can hide a large drop on a small slice. Look first at the
cases the product cares most about: hard inputs (poor light, unusual devices, specific
categories), the error rates at your operating threshold rather than the overall metric,
and per-class results. If the drop is concentrated, keep the sensitive layers in float16
(mixed precision) or that model in float16, and quantise the rest.

**5.** AES-GCM output is indistinguishable from random bytes, and random bytes don't
compress, so the zip's compressor finds nothing to remove. The order should be compress,
then encrypt; on load, decrypt, then decompress. For static assets this doesn't weaken the
encryption. Compression side channels need an attacker to get their own data compressed
together with a secret and watch the length, and a shipped model file has no attacker
input. The compressed length is visible, but the file ships to every user anyway.

**6.** A high zstd level, such as 19. It decodes about as fast as a low level (75 ms against
66 ms on 89 MB in the table) because the effort is spent compressing, once, at build time.
Its ratio is close to brotli's at quality 11 (23.5 % against 20.8 %), and it decodes in half
the time. xz is slightly smaller and eight times slower to decode, a bad trade for every
launch. lz4 decodes fastest but is 70 % larger than zstd 19. Before committing, measure on
your actual assets and on the slowest supported phone: cold decode time, the decoder's peak
memory, the code size the decoder adds to the binary, and the ratio.

## File 07 — The web is different

**1.** Precompress static files at build time, at the highest levels (brotli 11, gzip 9), and
serve the stored `.br` or `.gz` that matches `Accept-Encoding`. That moves the two minutes of
brotli effort out of every request. Keep on-the-fly compression only for responses
generated per request, such as API JSON and server-rendered HTML, and use a low, fast level
there. The right level depends on your server's CPU budget, so measure time to first byte
at a couple of settings.

**2.** Both tools remove redundancy, and they overlap. Much of what `wasm-opt` removes
(repeated instruction sequences, dead or duplicate code) is what brotli was already
encoding cheaply. Rearranging the code can also make the remainder less regular, so brotli
finds fewer long repeats. The raw size drops by the full amount; the compressed size drops
by only what brotli couldn't already remove, which can be nothing or less than nothing.

**3.** Not slower at all, as far as download goes: each browser fetches one variant, chosen
by feature detection, so per-session size is unchanged. The doubled deploy costs hosting
storage and build time. What would affect users is the size of the variant they fetch, how
long it takes to compile, whether the variant choice changes between visits and defeats the
cache, and whether the feature detection itself adds a round trip before the download
starts.

**4.** For this chapter's module, the name section was 171,454 bytes raw and cost 20,230
bytes of brotli per uncached visit, about 8 % of the module's download. A large module with
a 2.7 MB name section might cost roughly 0.3 MB per visit. The alternative: ship the
stripped module, keep the unstripped one for each release, and have error reports send
function indices and the release identifier. Symbolicate them on the server against the
archived module.

**5.** Split the bundle by how often each part changes. Put the version string and other
per-release values in a small entry file. Put libraries and rarely changing code in
separate chunks. Give every chunk a content-hashed filename and serve it with
`Cache-Control: max-age=31536000, immutable`. A typical release then changes the entry
file and the chunks whose code changed, and returning visitors download only those. Don't
put build timestamps or version strings inside the large chunks, or every release changes
their hash.

## File 08 — Keeping it small

**1.** First, whether the build is reproducible: build the same commit twice with the
pinned toolchain and compare. If those are byte-identical, 0.4 % isn't noise. Second, the
diff attribution: which file, section and crates grew. Disagree if the attribution points at
something concrete (a new dependency, a default feature switched on by a version bump, a
new table), or if same-commit rebuilds show no variation at all. Agree only if repeat builds
of an unchanged commit really do vary by that much, and then fix that variation (§8.2),
because it hides real growth.

**2.** A size budget only counts bytes, and a missing file makes the package smaller, so the
check passed. A contents check with a must-contain list (every model, every native library
per architecture, the fonts the styles name) would have failed the build the day the file
went missing.

**3.** Compare the build records: commit and tree state, compiler and linker versions (Rust,
NDK or Xcode, Binaryen), profile, features, target and minimum OS version, environment
variables such as `RUSTFLAGS`, and the lockfile. If none of those were recorded, you're
reconstructing them from CI logs. A text file in the package with all of them, plus each
artefact's hash, makes this a one-minute diff.

**4.** Day one: list the delivered package's files by compressed size, and look for assets
nothing uses. Then attribute the native library by section and by crate, grouped by direct
dependency, and look for whole stacks and default features you don't need. Set up stripping
with symbol archiving if it isn't there, and add the size budget and contents check so the
wins stay won. Later in the week: fat LTO with one codegen unit, export restriction, packed
relocations. Last, because each needs measurements beyond size: `opt-level` "s" or "z"
(speed on slow devices), `panic = "abort"` (an audit of every recovery point), and model
quantisation (accuracy on hard cases).

**5.**

- `opt-level = "z"`: time the hot paths on the slowest supported device. It was 74 % slower
  on one workload here. Try `"s"`, and per-crate overrides for hot code.
- `panic = "abort"`: audit every `catch_unwind`, worker-thread recovery and FFI wrapper that
  catches panics, because each one becomes a crash. The test suite won't tell you. Expect
  under 1 % saving with the pre-built standard library.
- `wasm-opt -Oz`: it only applies to the wasm target. Measure the compressed download, not
  the raw size; here it grew the brotli download slightly. Keep it only if it improves the
  download, load time or speed.

## Things to try

1. **Reproduce file 04's table on your own binary.** Add profiles that inherit from
   `release` and change one setting each:

   ```toml
   [profile.p-strip]
   inherits = "release"
   strip = "symbols"

   [profile.p-lto]
   inherits = "p-strip"
   lto = "fat"
   codegen-units = 1

   [profile.p-z]
   inherits = "p-lto"
   opt-level = "z"
   ```

   Build each with `cargo build --profile p-…`, record raw and `brotli -q 11` sizes, and time
   a representative workload. Which setting is worth it for you?

2. **Attribute by crate.** On an unstripped release build:

   ```sh
   llvm-nm --print-size --size-sort --demangle -t d path/to/binary \
     | awk '$3 ~ /[tTrRdD]/ { sz = $2 + 0; name = ""
            for (i = 4; i <= NF; i++) name = name " " $i
            sub(/^ /, "", name); sub(/^<?&?/, "", name)
            split(name, a, "::"); c = a[1]; sub(/ as .*/, "", c)
            if (name !~ /::/) c = "(no Rust path)"
            tot[c] += sz; all += sz }
          END { for (k in tot) printf "%9d %5.1f%%  %s\n", tot[k], 100 * tot[k] / all, k }' \
     | sort -rn | head -20
   ```

   Then group the rows by direct dependency using `cargo tree`.

3. **Find what keeps something alive.** Pick a large function you believe is unused and link
   with `-C link-arg=-Wl,--why-live=<mangled-name-glob>` (lld). Read the chain.

4. **Subset a font you ship** with `hb-subset`, once with `--layout-features='*'` and once with
   the defaults. Shape a few real strings from your UI against each with `hb-shape` and
   compare.

5. **Look for build paths in your release binary:** `strings -a binary | grep "$HOME"`. Then
   add `--remap-path-prefix` and look again.

6. **Check a wasm pipeline's last step.** Compress your module with brotli before and after
   `wasm-opt`, and see whether the step earns its place in the download.

## Questions worth asking me

- "Here's `llvm-size -A` output for two builds. What changed and where should I look?"
- "Which of these dependencies would you cut first, given this per-crate table?"
- "Is `opt-level = "s"` worth it for this library? Here's what it does in the hot loop."
- "How do I set up symbol archiving and build IDs for Android, iOS and wasm together?"
- "Our iOS framework exports thousands of symbols. How do I restrict it without breaking the
  host app?"
- "What's the cost of shipping the standard library's backtrace symboliser on our target,
  and is `build-std` worth it here?"
- "Design a size budget and contents check for our release pipeline."
- "Which codec should our encrypted assets use, given these decode times on our slowest
  phone?"
- "How does Apple's app thinning interact with what we ship in a framework?"
- "What would a size regression look like in our crash-free rate or install funnel, and how
  would we tell?"
