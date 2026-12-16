# 6. Assets: fonts and models

When people say "binary size" they mean the code, and the code is often not the biggest
thing in the package. Fonts, machine-learning models and images ride along beside it, they
can each be tens of megabytes, and no compiler setting touches them. This chapter covers
the two that grow largest in mobile and web packages, and one rule about compression that
applies to any asset you encrypt.

## 6.1 Why fonts are big

A font is a table of glyph outlines plus the rules for arranging them. Its size is roughly
the number of glyphs times the complexity of each, and both vary by orders of magnitude
between scripts:

| Font (measured December 2026) | Glyphs | File | Biggest table |
|---|---:|---:|---|
| Noto Sans Regular (Latin, Greek, Cyrillic) | 3,884 | 621,572 B | `glyf` (outlines) 428,798 B |
| Noto Kufi Arabic Regular | 1,388 | 227,732 B | |
| STHeiti Medium (Chinese, a macOS system font; 2 faces in one file) | 51,835 | 55.8 MB | `glyf` 53.2 MB |
| Apple Color Emoji (macOS system font) | 3,844 | 192.1 MB | `sbix` (bitmaps) 191.1 MB |

Chinese, Japanese and Korean fonts carry tens of thousands of glyphs, each with more strokes
than a Latin letter: about 1 KB of outline per glyph in the Chinese font above, against
about 110 bytes in Noto Sans. Colour emoji fonts can be the largest of all when they store
each emoji as pictures at several sizes; 99.5 % of the Apple font is its `sbix` bitmap
table. (The two Apple fonts are system fonts, measured here only for scale. Apps don't ship
them; they use them from the OS.)

## 6.2 The fonts nobody drew

UI toolkits often register **fallback fonts**: when the chosen font lacks a character, the
renderer tries the next font in the chain, so a Chinese name or an emoji still renders
instead of an empty box. A toolkit that wants to work everywhere out of the box will
register CJK and emoji fallbacks in its default theme, and its packaging step will ship
them.

That's what one mobile SDK's audit found. Its toolkit's default theme registered a CJK
font in two weights (about 19 MB each) and a colour emoji font (about 10.6 MB). Together
they were 48 MB raw and 33 MB compressed in the Android library package. The SDK's own text
styles named only its own seven fonts, so nothing ever drew a glyph from the fallbacks. One
platform's packaging honoured the toolkit's list of fonts to ship; another copied every
resource directory regardless. Switching to a font set with no fallbacks took the delivered
Android package from 74.5 MB to 40.2 MB.

On the web the same fallbacks were in the deploy but cost visitors nothing: the toolkit
fetched a fallback font only on a glyph miss, and none ever happened. That's the
per-deploy and per-session distinction from [file 01 §1.2](01-foundations.md#12-four-sizes),
and it shows why the package level of attribution ([file 03 §3.1](03-measuring-and-attributing.md#31-three-levels-of-attribution))
is where to start.

```mermaid
flowchart TD
    TH["the toolkit's default theme registers fallbacks:<br/>a CJK font in two weights, about 19 MB each,<br/>and a colour emoji font, about 10.6 MB"]
    TH --> PKG["packaging, differently per platform:<br/>one honoured the toolkit's list of fonts to ship,<br/>another copied every resource directory"]
    PKG --> AND["<b>Android library package:<br/>48 MB raw, 33 MB compressed</b>"]
    TH --> WEB["web: in the deploy, fetched only<br/>on a glyph miss, and none happened.<br/>Cost visitors nothing"]
    ST["the SDK's text styles name<br/>only its own seven fonts"] --> NONE["nothing ever drew a glyph<br/>from the fallbacks"]
    AND --> NONE
    NONE --> FIX["<b>a font set with no fallbacks</b><br/>delivered Android package 74.5 → 40.2 MB"]

    style AND fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style WEB fill:#264653,stroke:#8ecae6,color:#fff
    style FIX fill:#1b4332,stroke:#95d5b2,color:#fff
```

Three checks would have caught it early:

- **Is it registered, and is it packaged?** These are separate decisions, often made in
  separate places, sometimes differently per platform.
- **Is it ever loaded?** Most text stacks can log font loads. Walk every screen in every
  language with logging on.
- **Does the package contain only what you expect?** A packaging check that fails when an
  unexpected font appears ([file 08 §8.3](08-keeping-it-small.md#83-check-the-contents-not-just-the-size)).

> ⚠️ Removing fallbacks has a visible cost: any character your fonts lack renders as a box.
> If user-entered or server-supplied text can contain names in other scripts or emoji,
> decide that deliberately, per field, rather than discovering it in a bug report.

## 6.3 Subsetting

The fonts you do ship can be **subset**: cut down to the characters you use. The tool most
people use is HarfBuzz's `hb-subset` ("Subsets font files", [HarfBuzz manual](https://harfbuzz.github.io/)).
Measured with `hb-subset` 14.5:

| Font and subset | Glyphs | Bytes | brotli |
|---|---:|---:|---:|
| Noto Sans Regular, whole | 3,884 | 621,572 | 244,123 |
| Latin-1 + common punctuation, all layout features | 389 | 52,828 | 26,165 |
| Same, `hb-subset`'s default feature list | 242 | 34,180 | 18,170 |
| Same, all features, hinting dropped | 389 | 34,676 | 18,008 |
| Noto Kufi Arabic Regular, whole | 1,388 | 227,732 | 75,701 |
| Arabic blocks + joiners and bidi controls, all features | 1,115 | 172,884 | 57,014 |
| Same, hinting dropped | 1,115 | 96,080 | 36,775 |

The command for the first subset row:

```sh
hb-subset NotoSans-Regular.ttf \
  --unicodes="U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201D,U+2026,U+20AC" \
  --layout-features='*' -o NotoSans-Latin.ttf
```

What the table shows:

- **Subsetting pays when the font covers scripts you don't use.** Noto Sans shrank 92 %,
  because it carries Greek, Cyrillic, Vietnamese and more. The Arabic font shrank only 24 %:
  it's an Arabic font, and an Arabic UI uses most of it.
- **Layout features are glyphs too.** The default feature list kept 242 glyphs instead of
  389: the other 147 are alternates reachable only through features like small capitals or
  stylistic sets. Keep the features your design uses.
- **Hinting is a large share of a hinted font.** Hinting instructions tell a rasteriser how
  to snap outlines to the pixel grid at small sizes. If your text renderer doesn't execute
  them (check its source), they're dead weight, and dropping them took another 34 % off
  Noto Sans and 44 % off the Arabic font.

Do it once, offline, and commit the result with the exact command next to it. Fonts don't
change between builds, so subsetting at build time buys nothing but a dependency.

### Scripts that need shaping

Arabic letters change shape depending on their neighbours, and some pairs form ligatures.
That's done by the font's layout tables (GSUB and GPOS) during **shaping**. Subset away the
wrong features or tables and text still renders, just wrongly. `hb-shape` makes it visible.
The word سلام, shaped with three versions of the Arabic font:

```text
whole font                   [uni0645=3+649|uni0627.fina.rlig=2+362|uni0644.medi.rlig=1+347|uni0633.init=0+878]
subset, default features     [gid68=3+649|gid7=2+362|gid65=1+347|gid29=0+878]
subset, no layout features   [gid61=3+649|gid886=1+709|gid28=0+878]
```

The default-feature subset produces the same four glyphs with the same advances as the
whole font (the names are gone because subsetting drops the glyph-name table). With layout
features removed, the lam and alef merge into one different glyph and the word comes out as
three. Keep whole Unicode blocks for the script, the presentation-form blocks, the joiners
(U+200C, U+200D) and the bidi controls, and check shaped output against the original for
real strings from your UI.

### Licences

Most open fonts use the SIL Open Font License, and subsetting counts as modification. The
OFL FAQ: "Removing any parts of the font when delivering a webfont to a browser, including
unused glyphs and smart font code, is considered modification. This is permitted by the OFL
but would not normally allow the use of RFNs"
([OFL FAQ §2.6](https://openfontlicense.org/ofl-faq/)). An RFN is a **Reserved Font Name**:
if the font's licence declares one, your modified version can't use that name, and the FAQ
says "you need to change the internal names of the font to your own font name when making
your modified version" (§3.1). Check the licence file for a Reserved Font Name before you
ship a subset under the original name.

## 6.4 Models

On-device ML models are mostly weights: millions of numbers, conventionally stored as
32-bit floats. Two standard ways to shrink them change the number format:

| Format | Bytes per weight | What the documentation says |
|---|---:|---|
| float32 | 4 | The usual training format |
| float16 | 2 | "Converting a model to use float16 instead of float32 can decrease the model size (up to half) and improve performance on some GPUs." "There may be some accuracy loss, but in many models the new accuracy is acceptable." ([ONNX Runtime, Float16](https://onnxruntime.ai/docs/performance/model-optimizations/float16.html)) |
| int8 | 1 | "Quantization in ONNX Runtime refers to 8 bit linear quantization of an ONNX model." "Quantization is not a loss-less transformation. It may negatively affect a model's accuracy." ([ONNX Runtime, Quantization](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html)) |

"Up to half" because not everything in a model file is a weight. The accuracy caveat is the
real cost, and it isn't uniform: a model can keep its average accuracy and lose it on the
inputs you care most about. Re-run your own evaluation set after converting, and compare on
the hard cases, not only the average.

In one SDK, converting a set of vision models to float16 weights, two of them to int8, and
compressing them before encryption (next section) removed 8.2 MB from the package.

## 6.5 Compress before you encrypt

Models and other assets are sometimes encrypted in the package. Encrypted data looks
random, and random data doesn't compress. That means the store's compression and the zip
format both do nothing for an encrypted asset, and the only place compression can happen
is before encryption. The [encryption course, file 02 §2.7](../encryption/02-aead-and-nonces.md#27-compress-before-you-encrypt)
demonstrates it: 90,000 bytes of text gzip to 345, while the same text encrypted gzips to
more than it started.

The order is compress, then encrypt; on load, decrypt, then decompress. For model weights
and static assets the usual compression side channels don't apply: those attacks need
attacker-controlled data compressed alongside a secret, and a model file isn't that. The
encryption chapter explains when they do.

```mermaid
flowchart LR
    subgraph WRONG["encrypt, then compress"]
        direction TB
        W1["asset"] --> W2["encrypt<br/><i>the result looks random</i>"] --> W3["store and zip compression<br/><b>do nothing</b>"]
    end
    subgraph RIGHT["compress, then encrypt"]
        direction TB
        R1["asset"] --> R2["<b>compress</b>"] --> R3["encrypt"] --> R4["ship"]
        R4 --> R5["on load: decrypt,<br/>then decompress"]
    end
    WRONG -.-> EX["90,000 bytes of text gzip to 345.<br/>Encrypted first, they gzip to<br/>more than they started"]

    style W3 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style R2 fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 6.6 Choosing a codec

Once you're compressing assets yourself, you pick the codec, and decode time matters as
much as ratio: the app decompresses on every launch, on the user's slowest phone. Measured
on an 89 MB file of machine code (a compiler library) on an Apple M5, one thread,
decompression timed through each tool's command line (best of three, including process
start):

| Codec and level | Compressed | Ratio | Compress | Decompress |
|---|---:|---:|---:|---:|
| lz4 -9 | 35.5 MB | 39.8 % | 0.5 s | 38 ms |
| gzip -9 | 31.0 MB | 34.7 % | 3.4 s | 94 ms |
| zstd -3 | 28.7 MB | 32.1 % | 0.2 s | 66 ms |
| zstd -19 | 21.0 MB | 23.5 % | 18.4 s | 75 ms |
| brotli -q 11 | 18.6 MB | 20.8 % | 122.6 s | 153 ms |
| xz -9 | 17.5 MB | 19.6 % | 19.2 s | 589 ms |

(Tool versions: lz4 1.10.0, Apple gzip 479, zstd 1.5.7, brotli 1.2.0, xz 5.8.4.)

Different data gives different ratios, but the pattern is typical. zstd at a high level
decodes about as fast as at a low one: the effort goes into compressing, once, at build
time. brotli and xz are smaller still and slower to decode, xz by a lot. lz4 is fastest and
largest.

Lower is smaller; further left decodes faster:

```
  89 MB of machine code, Apple M5, one thread: compressed size against decode time

   compressed
      36 MB ┤          ● lz4 -9
            │
      32 MB ┤
            │                        ● gzip -9
      28 MB ┤                ● zstd -3
            │
      24 MB ┤
            │
      20 MB ┤                   ● zstd -19
            │                         brotli -q 11 ●           ● xz -9
      16 MB ┤
            └┬───────────┬────────────┬────────────┬──────╱╱───┬────►
             0          50           100          150         589  ms to decompress
```

For assets compressed once and decoded on every launch, a high zstd level is the usual
balance. The phone matters: one measurement of the same 16 MB of model files took about
four times as long to decode on a mid-range phone's fastest core as on a laptop. Two other
things can decide it. The decoder's code size counts against you too. And a decoder written
in the same language as the rest of your code may be a little slower than the C reference
but saves a C toolchain in builds for targets like WebAssembly.

> **Teacher's aside.** People treat compression as something the delivery channel does for
> you, so assets "don't count". The channel compresses what it can see. It can't see
> inside encrypted files, it applies one general-purpose codec to everything, and it
> decompresses into the installed size, which the user pays for on their storage. Assets you
> compress yourself before encrypting, with a codec chosen for decode time, are the one
> case where you control all of that.

## Check yourself

1. A Latin-only app ships Noto Sans whole. Estimate what subsetting to Latin-1 saves, and
   say why the same exercise on an Arabic app's Arabic font saves much less.
2. A font audit shows a 10 MB emoji font in your package. Nobody remembers adding it. What
   three questions would you answer before removing it, and what does each one rule out?
3. You subset an Arabic font with no layout features and the text still appears. Why might
   it still be wrong, and how would you check?
4. A team converts its models to int8 and the package shrinks 70 %. The overall accuracy
   metric drops 0.3 points. Is that enough to ship? What would you look at first?
5. An app encrypts its models with AES-GCM and ships them in a zip at maximum compression.
   The models barely shrink. Explain why, what order the steps should be in, and whether
   the fix weakens the encryption.
6. You need to compress 15 MB of assets that every app launch decompresses on low-end
   phones. Using the codec table, argue for one codec and level, and say what you'd measure
   before committing.

(Answers in [`10-exercises.md`](10-exercises.md).)
