# 7. The web is different

A native app is downloaded once per version. A web app can be downloaded on every visit
that misses the cache, and the server, not a store, decides how it's compressed. Two things
follow. Per-session size matters more than total size, and the compression is yours to
configure. This chapter covers both, with WebAssembly as the running example because it's
where native-sized binaries meet the web.

## 7.1 Content codings

HTTP compresses with **content codings**. RFC 9110: "Content-Encoding is primarily used to
allow a representation's data to be compressed without losing the identity of its
underlying media type", and the browser says what it can decode with `Accept-Encoding`,
which "indicates the content codings acceptable in a response"
([RFC 9110 §8.4](https://www.rfc-editor.org/rfc/rfc9110#section-8.4),
[§12.5.3](https://www.rfc-editor.org/rfc/rfc9110#section-12.5.3)). The three you'll meet:

| Coding | Specification | Notes |
|---|---|---|
| `gzip` | RFC 1952 | Universal; the baseline |
| `br` (brotli) | [RFC 7932](https://www.rfc-editor.org/rfc/rfc7932) | "considerably better than the gzip program" in ratio (§1.1). Ships a built-in dictionary of common strings |
| `zstd` | [RFC 8878](https://www.rfc-editor.org/rfc/rfc8878) | "akin to gzip" (§1); the RFC registers it as a content coding |

Brotli's built-in **static dictionary** is one reason it does well on small text files: a
reference in the compressed stream can point into a fixed list of words instead of
something seen earlier in the file. Its "length is 122,784 bytes" (RFC 7932, Appendix A),
and it begins `timedownlifeleftbackcodedatashowonlysitecity…`: English words and fragments
of web text. HTML, CSS and JavaScript are what it was built for; machine code and wasm
are unlikely to find much in it.

The other thing brotli is known for is slow compression at its highest quality. In the
codec table in [file 06 §6.6](06-assets-fonts-and-models.md#66-choosing-a-codec), quality 11
took two minutes on 89 MB, against 3.4 seconds for gzip at level 9. That rules out doing it
per request, and it doesn't need to be done per request: compress static files once at
build time, at the highest level, store the `.br` and `.gz` beside the original, and have
the server pick the one the browser accepts. Reserve on-the-fly compression, at low levels,
for responses that are actually dynamic.

```mermaid
sequenceDiagram
    participant B as Build
    participant S as Server
    participant W as Browser
    rect rgba(149, 213, 178, 0.18)
    Note over B: brotli 11 is slow: two minutes on 89 MB.<br/>So once, at build time
    B->>S: each static file, with its .br and .gz beside it,<br/>compressed at the highest level
    end
    W->>S: a request, with Accept-Encoding:<br/>the codings it can decode
    S-->>W: the stored file it accepts,<br/>with Content-Encoding
    Note over S,W: only actually dynamic responses are<br/>compressed on the fly, at low levels
```

## 7.2 WebAssembly sections

[File 02 §2.9](02-whats-inside-a-binary.md#29-webassembly-briefly) introduced the wasm
module's sections and the name section, wasm's symbol table. The word-counter with `regex`,
built for `wasm32-unknown-unknown`:

| Build | Raw | gzip -9 | brotli 11 | zstd -19 |
|---|---:|---:|---:|---:|
| Release defaults (with name section) | 1,333,281 | 394,367 | 263,903 | 286,299 |
| `strip = "symbols"` | 1,161,592 | 368,870 | 243,673 | 264,510 |
| + `wasm-opt -O3` | 1,048,184 | 363,701 | 245,101 | 264,699 |
| + `wasm-opt -Oz` instead | 1,027,524 | 360,460 | 245,057 | 265,300 |
| Fat LTO, `opt-level = "z"`, stripped | 870,201 | 288,320 | 200,231 | 216,161 |
| + `wasm-opt -Oz` | 797,887 | 285,143 | 200,353 | 217,497 |

(`wasm-opt` from Binaryen version 131.)

Stripping the name section saved 13 % raw and 8 % in brotli. The cost is the same as
stripping a native binary: a trap's stack trace shows function indices, not names. The fix
is the same as well. Keep the unstripped module for the release, and symbolicate traps
against it.

## 7.3 A raw-size win that grew the download

Binaryen's `wasm-opt` is a post-link optimiser for wasm, and it's in most wasm build
pipelines. On the stripped module above, `-O3` cut 10 % of the raw size and `-Oz` cut 12 %.
The brotli download got slightly bigger in both cases: 243,673 bytes before, 245,101 and
245,057 after.

That's not a bug in either tool. The likely explanation is overlap: `wasm-opt` removed
redundancy that brotli was already removing, and in rearranging the code it made the
remainder slightly less regular, so brotli found fewer long repeats. I haven't verified
that mechanism in detail; the measurement is what matters, and it says the second step
gained nothing from the first.

It doesn't mean `wasm-opt` is useless. A smaller raw module is less for the browser to
parse and compile after the download, and `-O3` can make code faster. But if you added it
to shrink the download, measure the download (file 03 §3.2) before keeping it. Here the
compiler settings from file 04 did what `wasm-opt` didn't: fat LTO with `opt-level = "z"`
cut the brotli download by 18 %. Mind file 04's speed warning, which applies to wasm too.

```
  the regex word-counter as wasm: raw bytes against brotli 11 bytes, what users download

                               raw                         brotli 11
  stripped                 1,161,592  ████████████████     243,673  ████████████████
  + wasm-opt -O3           1,048,184  ██████████████▌      245,101  ████████████████▏  ← grew
  + wasm-opt -Oz instead   1,027,524  ██████████████▏      245,057  ████████████████▏  ← grew
  fat LTO, "z", stripped     870,201  ████████████         200,231  █████████████▏     −18 %
```

> **Teacher's aside.** This is the clearest case of the course's main lesson. Two
> optimisations that each look good alone can overlap almost completely. You only find out
> by measuring the quantity the user pays for, after both, and seeing that the second one
> didn't move it. Whenever a pipeline has a compressor at the end, every earlier size step
> needs to prove itself in compressed bytes.

## 7.4 Per-session and per-deploy

On the web you host every file, but each visit fetches only what it uses. That splits
size into two budgets, and some choices trade one against the other:

| Choice | Deploy size | Per-session size |
|---|---|---|
| Build two variants of a wasm module (with and without SIMD), pick one by feature detection | Doubles that module | Unchanged: each browser fetches one |
| Lazily loaded fallback fonts, fetched only on a missing glyph ([file 06 §6.2](06-assets-fonts-and-models.md#62-the-fonts-nobody-drew)) | Grows by the fonts | Zero, until a glyph is missing |
| Split a large feature into its own module, loaded on first use | Slightly larger (module overhead) | Smaller for visits that never use it |
| One bundle with everything | Smallest | Largest |

Deploy size costs storage and CDN fees, which are usually cheap. Per-session size costs every
visitor time and data, and it's what decides whether a slow connection gets through the
first screen. When in doubt, spend deploy size to save session size.

## 7.5 Caching is a size optimisation

A visit that hits the cache downloads nothing. For files whose content never changes under a
given name, the usual pattern is to put a hash of the content in the filename and serve it
with `Cache-Control: max-age=31536000, immutable`. A new build produces new names, and old
names stay valid for as long as anyone holds them. The [HTTP course, file 08](../http/08-caching-and-revalidation.md#freshness-reuse-without-asking)
covers the mechanics and the traps.

For size, the consequence is that returning visitors pay only for what changed. A design
that changes one large file on every release (a single bundle with a version string inside
it) makes every release a full download. A design with stable, separately cached pieces
makes most releases small.

```mermaid
flowchart LR
    subgraph ONE["one bundle, version string inside"]
        direction TB
        O1["a new release"] --> O2["the one large file changes"]
        O2 --> O3["<b>every release is<br/>a full download</b>"]
    end
    subgraph SPLIT["stable pieces, a content hash in each filename"]
        direction TB
        S1["a new release"] --> S2["new builds produce new names,<br/>old names stay valid"]
        S2 --> S3["<b>returning visitors pay<br/>only for what changed</b>"]
    end
    SPLIT -.-> CC["Cache-Control: max-age=31536000, immutable"]

    style O3 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style S3 fill:#1b4332,stroke:#95d5b2,color:#fff
```

## Check yourself

1. Your server compresses every response with brotli quality 11 on the fly, and time to
   first byte has gone up. What would you change, and which responses still need on-the-fly
   compression?
2. Explain, without measuring, why `wasm-opt -Oz` can shrink a module's raw size by 12 % and
   leave its brotli size unchanged or slightly larger.
3. A team ships two variants of every wasm module, with and without SIMD, and the deploy
   doubles. Their manager asks how much slower the site got for users. What's the answer,
   and what would actually affect users?
4. A web app stops stripping its wasm name section so that error reports carry function
   names. Estimate the cost per visit from this chapter's numbers, and describe a way to
   get names in error reports without paying it.
5. A single-page app puts its version string inside the main bundle, and every release
   invalidates a 3 MB cached file. Propose a structure that makes a typical release cost
   returning visitors a fraction of that.

(Answers in [`10-exercises.md`](10-exercises.md).)
