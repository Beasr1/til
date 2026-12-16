# 1. Foundations — what "size" means and where the bytes come from

**Who can skip this:** if you can say why a binary's raw size, its download size and its
installed size differ, which of them a user pays for, and what's in a binary besides code,
skip to [file 02](02-whats-inside-a-binary.md). Everyone else: this chapter sets up the
vocabulary and the working loop the rest of the course uses. No later chapter is the first
place a core term appears.

## 1.1 The problem

Someone asks how big your library is. You build it and look:

| What you looked at | Bytes |
|---|---:|
| The debug build | 5,220,880 |
| The release build, Cargo's defaults | 522,056 |
| The release build with symbols stripped | 349,168 |
| That, compressed the way a store or CDN would (brotli) | 145,922 |

That's one small Rust program (a word counter, no dependencies) built for 64-bit Android
with Rust 1.100. Every row is an honest answer to "how big is it?", and the first is 36
times the last. If you don't say which size you mean, a conversation about size goes
nowhere: one person is quoting the debug build, another the download.

This course is about making shipped software smaller: native libraries, apps and
WebAssembly. Most of the examples are Rust, because its knobs are explicit and easy to
experiment with, but the mechanisms (sections, symbols, relocations, dead-code
elimination, compression, assets) are the same for C, C++, Swift and Go binaries.

## 1.2 Four sizes

| Size | What it is | Who sees it |
|---|---|---|
| **Raw size** | The file the build produced, on your disk | You |
| **Delivered size** (download size) | What crosses the network: the package after the store's or CDN's compression | The user's data plan, the store's limits |
| **Installed size** | What sits on the device after install: usually uncompressed, sometimes with a second copy of native libraries | The user's storage |
| **Per-session size** (web) | What one visit actually fetches, which can be much less than everything you host | Every visitor, every uncached visit |

The stores say plainly which one they count. Apple's guide to app size: "The uncompressed
size is equivalent to the size of the installed app on the device, and the compressed size
is the download size of your app"
([Apple, Reducing your app's size](https://developer.apple.com/documentation/xcode/reducing-your-app-s-size)).
Google Play: "All Google Play size limits are based on the compressed download size, as
calculated by Play Console upon uploading your app bundle"
([Play Console Help, Optimize your app's size](https://support.google.com/googleplay/android-developer/answer/9859372)).

On the web there's a fifth number that only the operator sees: the **deploy size**, every
file you host. A site can host a 50 MB bundle and have each visit fetch 3 MB of it. The two
are optimised differently ([file 07](07-the-web.md)).

> **Teacher's aside.** People quote the raw size because it's the one in front of them, then
> optimise it. Some of the most effective-looking raw-size wins barely move the download,
> because the bytes they removed compressed to almost nothing anyway. In
> [file 04](04-compiler-and-linker-settings.md) a linker flag removes 168 KB from a 1.6 MB
> binary and 8.5 KB from its brotli download. Decide which size you're paying for before you
> start, and measure that one.

## 1.3 Who pays

Size costs different people different things:

- **The user's data and patience.** A download on a metered or slow connection. Apple notes
  that "the App Store limits the size of the apps they can install over a mobile connection"
  (same Apple page).
- **The user's storage.** The installed size, which is usually larger than the download.
- **Start-up.** Bytes that have to be read, mapped, relocated or (for WebAssembly) compiled
  before the first frame. A smaller binary isn't automatically faster to start, but one
  with fewer bytes of code and fewer pointers to fix up has less work to do at load time
  ([file 02 §2.7](02-whats-inside-a-binary.md#27-relocations-the-cost-of-a-pointer)).
- **Someone else's budget, if you ship a library.** An SDK lives inside another team's app.
  Its megabytes count against their store limits and their conversion rate, and they'll
  notice before you do.

## 1.4 MB or MiB

Two unit systems are in everyday use, and tools mix them freely. NIST: the binary prefixes
"were derived from the SI prefixes for positive powers of ten", and "1 MiB = 2^20 B =
1 048 576 B" ([NIST, Prefixes for binary multiples](https://physics.nist.gov/cuu/Units/binary.html)).

| Written | Means | 4,569,592 bytes is |
|---|---|---|
| MB (megabyte) | 10^6 bytes | 4.57 MB |
| MiB (mebibyte) | 2^20 bytes | 4.36 MiB |

The 5 % gap at mega grows to 7 % at giga. It's enough to make a "regression" out of nothing
when one report uses `ls -lh` and another uses a spreadsheet. This course keeps exact bytes
in tables and uses MB (10^6) in prose. Do the same, or at least say which you mean.

## 1.5 What a binary is made of

A shipped artefact is five kinds of bytes. Every technique in this course removes or
shrinks one of them:

| Kind | Examples | Needed at run time? | Chapter |
|---|---|---|---|
| **Code** | Your functions, your dependencies', the standard library's | Yes, the parts that can be reached | [04](04-compiler-and-linker-settings.md), [05](05-dependencies.md) |
| **Read-only data** | String literals, lookup tables, Unicode tables | Yes | [02](02-whats-inside-a-binary.md), [05](05-dependencies.md) |
| **Loader metadata** | Relocations, the dynamic symbol table, unwind tables | Yes: the loader or the panic/exception machinery reads it | [02](02-whats-inside-a-binary.md), [04](04-compiler-and-linker-settings.md) |
| **Tool metadata** | The full symbol table, debug information | No: only debuggers, profilers and crash symbolicators read it | [02](02-whats-inside-a-binary.md) |
| **Assets** | Fonts, ML models, images, shipped beside the binary | Yes, if anything loads them | [06](06-assets-fonts-and-models.md) |

Then the delivery channel compresses the package. That's why the same change can be large
in raw bytes and small in delivered bytes: the channel was already removing most of the
redundancy.

```mermaid
flowchart LR
  src["Source + dependencies"] --> link["Compile and link"]
  link --> raw["Raw binary<br/>(code, data, metadata)"]
  raw --> strip["Strip tool metadata"]
  strip --> pkg["Package<br/>(+ fonts, models, images)"]
  pkg --> comp["Store / CDN compression"]
  comp --> dl["Delivered download"]
  dl --> inst["Installed on device"]
  style dl fill:#3a2410,stroke:#ffb703,color:#ffd6a5,stroke-width:2px
```

## 1.6 The working loop

Size work goes wrong in two predictable ways: tuning compiler flags while a 40 MB font sits
in the package, and making a change that looks good in raw bytes and does nothing to the
download. The loop that avoids both:

1. Measure the delivered artefact, compressed the way your channel compresses it
   ([file 03 §3.2](03-measuring-and-attributing.md#32-measure-what-ships)).
2. Attribute it. Which file in the package, which section in the binary, which crate
   among the symbols ([file 03](03-measuring-and-attributing.md)).
3. Change one thing, starting with the biggest bucket.
4. Re-measure size and speed. Several size settings make code slower
   ([file 04 §4.4](04-compiler-and-linker-settings.md#44-opt-level-s-and-z-smaller-and-slower)),
   and you won't see it unless you look.

The biggest buckets are usually, in order: assets nobody uses, whole dependencies or
dependency features nobody needs, and tool metadata nobody stripped. Compiler and linker
settings come after those. They're reliable, but they work in tens of percent on the code
alone. [File 08](08-keeping-it-small.md) puts the levers side by side with what each one
bought in this course's experiments.

```mermaid
flowchart TD
    M["<b>1. Measure the delivered artefact</b><br/>compressed the way your channel compresses it"]
    A["<b>2. Attribute it</b><br/>which file in the package, which section<br/>in the binary, which crate among the symbols"]
    C["<b>3. Change one thing</b><br/>biggest bucket first"]
    R["<b>4. Re-measure size and speed</b>"]
    M --> A --> C --> R
    R -.-> M
    M -.->|"skip it"| F2["a change that looks good in raw bytes<br/>and does nothing to the download"]
    A -.->|"skip it"| F1["tuning compiler flags while a<br/>40 MB font sits in the package"]
    C -.-> BK["usual order: assets nobody uses, then<br/>dependencies or features nobody needs,<br/>then tool metadata nobody stripped,<br/>then compiler and linker settings"]

    style M fill:#1b4332,stroke:#95d5b2,color:#fff
    style F1 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style F2 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

## Check yourself

1. A colleague reports "the library grew from 18 MB to 25 MB" and another says "it's still
   17 MB". Both are right. Name three different measurements that could produce those
   numbers.
2. Why can a change remove 10 % of a binary's raw bytes and only 1 % of its download?
   Describe the property of the removed bytes that makes this happen.
3. You ship an SDK, not an app. Give two costs of its size that land on someone other than
   your users' data plans.
4. A size dashboard switches from a script that divides by 1,000,000 to one that divides by
   1,048,576, and every number drops. By how much, and why would you rather keep exact bytes
   in the dashboard?
5. For each of the five kinds of bytes in §1.5, say whether `strip` can remove it, and why
   or why not.

(Answers in [`10-exercises.md`](10-exercises.md).)
