# 2. The build cache

## The question Docker asks

On every build, Docker walks the instructions top to bottom and asks at each one:

> Is this instruction, executed on top of exactly this parent layer, something I
> have already done?

- **Yes** → reuse the stored layer. Instant.
- **No** → execute it, store the result.

## The rule that explains everything

> **Once one instruction misses the cache, every instruction after it also misses.**

Not because Docker is lazy — because it *cannot* know better. Step 5's saved
result was computed on top of step 4's filesystem. If step 4 produced something
different this time, step 5's stored output describes a world that no longer
exists. It has to be discarded.

```mermaid
flowchart TD
    N["next instruction, top to bottom"] --> Q{"this instruction, on <b>exactly</b><br/>this parent layer —<br/>done it before?"}
    Q -->|yes| H["<b>CACHED</b><br/>reuse the stored layer — instant"]
    H --> N
    Q -->|no| M["<b>MISS</b><br/>execute it, store the result"]
    M --> C["<b>every later instruction misses too</b><br/>their stored layers were computed<br/>on a parent that no longer exists"]

    style H fill:#1b4332,stroke:#95d5b2,color:#fff
    style C fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

You'll see this in build output as a run of `CACHED` lines that stops abruptly
and never resumes:

```
 => CACHED [2/6] RUN apt-get update && apt-get install -y cmake
 => CACHED [3/6] COPY Cargo.toml Cargo.lock ./
 => [4/6] RUN cargo build --release            ← miss
 => [5/6] COPY crates/ crates/                 ← miss, because 4 missed
 => [6/6] RUN cargo build --bin imgsvc          ← miss, because 5 missed
```

## The practical consequence: ordering is the design

Because a miss cascades downward, you order instructions by **how often they
change**, cheapest and most stable first:

```dockerfile
FROM rust:1.88-bookworm         # ~never
RUN apt-get install -y cmake    # rarely
COPY Cargo.toml Cargo.lock ./   # occasionally
RUN <build dependencies>        # slow, but only when the line above changes
COPY crates/ crates/            # constantly
RUN cargo build --bin imgsvc     # fast
```

Invert the last four lines and every one-character source edit reinstalls your
toolchain.

## How Docker decides "unchanged" — and this is the important part

It depends on the instruction:

```mermaid
flowchart LR
    I{"which instruction?"}
    I -->|RUN| K1["key = the <b>command string</b>, verbatim<br/><i>never executed to check</i>"]
    I -->|"COPY / ADD"| K2["key = a <b>checksum of the<br/>copied files' contents</b>"]
    I -->|FROM| K3["key = the resolved<br/>base-image <b>digest</b>"]
    I -->|"ENV / WORKDIR / LABEL"| K4["key = the <b>literal string</b>"]

    K1 -.-> T1["same string → cached for months,<br/>even when a re-run would<br/>fetch a newer package"]
    K2 -.-> T2["<b>timestamps are not in the checksum</b><br/>touch changes nothing<br/><i>— the whole of chapter 5</i>"]

    style T1 fill:#3a2410,stroke:#ffb703,color:#ffd6a5
    style T2 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

**`RUN`** — the cache key is the **command string**, verbatim. Docker does not
execute it to see what would happen. This is why:

```dockerfile
RUN apt-get update && apt-get install -y curl
```

can be cached for months and quietly install a stale `curl`: the string never
changed, so Docker never re-ran it, so `apt-get update` never fetched a new index.
Adding a comment to the line changes the string and forces a re-run.

**`COPY` / `ADD`** — the cache key is a **checksum of the copied files' contents**.

And the Docker documentation is explicit about what is *not* in that checksum:

> the last-modified and last-accessed times of the file(s) are not considered

Read that twice. It is the whole of chapter 5.

**`FROM`** — the resolved base image digest.

**`ENV`, `WORKDIR`, `LABEL`** — the literal string.

## The consequence you can test in ten seconds

```bash
touch src/main.rs
docker build .
```

Everything comes back `CACHED`. You changed the file's timestamp, not its
contents, so the `COPY` checksum is identical and Docker sees nothing new.

This is correct behaviour and it is also exactly the trap in chapter 5, because
your *compiler* may care enormously about that timestamp.

## Cache on a fresh machine

CI runners usually start with **no layer cache at all**. Every build is a
complete miss from line 1. This matters more than it sounds: a Dockerfile that
works fine on your laptop, where the expensive layers have been cached for weeks,
takes a completely different path on a cold runner — including, sometimes, a
path that is broken. Chapter 5 is precisely that case.

```mermaid
flowchart LR
    DF["the same Dockerfile"] --> LAP["<b>your laptop</b><br/>expensive layers cached for weeks<br/>→ those steps don't run"]
    DF --> CI["<b>fresh CI runner</b><br/>no layer cache<br/>→ every step runs, from line 1"]
    CI -.-> BR["a path your laptop hasn't taken<br/>in weeks — sometimes a broken one<br/><i>chapter 5 is that case</i>"]

    style BR fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

You can push and pull the cache explicitly:

```bash
docker build --cache-from myregistry/app:cache -t myregistry/app:latest .
```

---

## Check yourself

1. You edit line 30 of a 40-line Dockerfile. How many instructions re-run?
2. You edit line 3. How many re-run?
3. Your `RUN apt-get update && apt-get install -y nginx` layer was cached six
   months ago. What version of nginx do you get today, and why?
4. `touch main.rs && docker build .` reports everything `CACHED`. Is that a bug?
5. Why might a Dockerfile that works on your laptop produce a different image on
   a fresh CI runner, with no change to the Dockerfile?
