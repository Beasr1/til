# 4. How much secret is in a secret

**Who can skip this:** if you can say why HKDF over a 62-bit token gives 62-bit security, what
turns online guessing into offline guessing, and how many random bits a UUIDv7 from your
language's standard library carries, skip to [file 05](05-what-a-quantum-computer-breaks.md).

## 4.1 The problem

A 256-bit key derived from something guessable is a guessable key. The cipher's key length says
how hard it is to search the key space; it says nothing about how hard it is to search the
inputs the key was derived from. Attackers search whichever is smaller.

This chapter is about measuring the smaller one. It's also the chapter that shows a classical
attack can be cheaper than a quantum one: no quantum computer is needed to break a system whose
real secret is 62 bits.

## 4.2 Entropy, in the only sense that matters here

**Entropy** here means: how many guesses, on average, would an attacker who knows everything
except the secret need? Measured in bits, so n bits means about 2^n possibilities, all equally
likely. A value drawn uniformly from a CSPRNG has as many bits of entropy as it has bits. A
value anyone can predict, like a timestamp, has close to none, however many bits it occupies.

Combined with [file 01](01-foundations.md) §1.7, a system's security strength can't exceed the
entropy of its weakest secret.

## 4.3 A KDF can't add entropy

The KDF in [file 03](03-key-exchange-and-key-derivation.md) §3.6 makes uniform-looking output
from lumpy input. It's easy to read that as "makes the input stronger". RFC 5869 rules it out
in one sentence:

> "The extract step in HKDF can concentrate existing entropy but cannot amplify entropy."
> — [RFC 5869](https://www.rfc-editor.org/rfc/rfc5869) §4

An attacker who wants the key just runs your KDF over every candidate input. HKDF is fast by
design, and the RFC says it doesn't try to be otherwise: "a slowing down mechanism is not part
of this specification" (§4). For human-chosen secrets you want a deliberately slow function
(Argon2, scrypt); for machine secrets you want enough entropy that slowness doesn't matter.

```mermaid
flowchart LR
    IN["secret input<br/><i>say, a 62-bit secret</i>"] --> KDF["HKDF<br/><i>fast, by design</i>"] --> KEY["256-bit key"]
    AT["attacker"] -->|"guess an input,<br/>run your KDF"| KDF
    KEY -.-> STR["<b>real strength: 62 bits</b><br/>the search is over the inputs,<br/>not the key space<br/><i>'can concentrate existing entropy<br/>but cannot amplify entropy'</i>"]
    KDF -.-> FIX["what does help:<br/>enough entropy in a machine secret,<br/>a deliberately slow function<br/>(Argon2, scrypt) for a human-chosen one"]

    style STR fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style FIX fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 4.4 Online and offline guessing

How fast an attacker can guess depends on how they find out whether a guess was right.

| Kind | How a guess is checked | Speed limit |
|---|---|---|
| **Online** | Send it to the server and see what happens | The server's rate limits, lockouts and patience |
| **Offline** | Compute something locally and compare with a value already captured | Only the attacker's hardware |

A secret that's only ever checked online can be quite short: a 6-digit PIN is fine behind a
three-tries lockout. The same secret becomes weak the moment something public lets an attacker
check guesses offline. Common ways that happens:

- a hash of the secret travels on the wire (as a header, a cache key, a log field);
- a message encrypted under a key derived from the secret travels on the wire and has
  recognisable structure (any AEAD tag works as a check: a wrong key fails to open);
- the secret appears in a database dump or a trace export.

Once guessing is offline, the only question is how much compute the attacker has.

```mermaid
flowchart LR
    SEC["the same short secret<br/><i>a 6-digit PIN</i>"]
    SEC --> ON["checked only by the server,<br/>behind a three-tries lockout"]
    ON --> FINE["<b>fine</b><br/>online: the server's limits<br/>bound the guessing"]
    SEC --> LK["something public lets guesses<br/>be checked locally:<br/>its hash on the wire, a message sealed<br/>under a key derived from it,<br/>a database dump or trace export"]
    LK --> WEAK["<b>weak</b><br/>offline: only the attacker's<br/>hardware bounds the guessing"]

    style FINE fill:#1b4332,stroke:#95d5b2,color:#fff
    style WEAK fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

## 4.5 Case study: a UUID as the secret

A common pattern: a backend mints a session token, hands it to a client, and the
client uses it both as an identifier and as a secret (it salts a key derivation, or it's the
only thing proving the client and server belong to the same session). The token is a UUID,
because UUIDs are what backends mint. How much secret is in it?

**UUIDv4** is random. [RFC 9562](https://www.rfc-editor.org/rfc/rfc9562) §5.4: an
implementation may "randomly generate the exact required number of bits for random_a, random_b,
and random_c (122 bits total)". 122 bits, comfortably past NIST's 112-bit floor.

**UUIDv7** is newer and popular because it sorts by creation time, which databases like. Its
layout (RFC 9562 §5.7):

```
 48 bits     4     12        2      62
 unix_ts_ms  ver   rand_a    var    rand_b
```

The timestamp is not secret. The 12 bits of `rand_a` are where implementations differ, because
§6.2 lets them spend those bits on ordering instead of randomness. Two standard libraries, read
from source:

**Go, `github.com/google/uuid`.** `NewV7` fills 16 bytes from the random source, then
overwrites the first 8: 48 bits of millisecond time, the version, and in `rand_a` the
sub-millisecond part of the clock:

```go
// Sequence number is between 0 and 3906 (nanoPerMilli>>8)
seq = (nano - milli*nanoPerMilli) >> 8
```

That's RFC 9562's "Method 3", which allows "additional clock precision available on the system
to substitute for up to 12 random bits immediately following the timestamp". So the random bits
left are the 62 of `rand_b`. The rest is time, and an attacker who knows roughly when the token
was made knows most of it.

**Python 3.14, `uuid.uuid7()`.** CPython uses a 42-bit counter (Method 1) across `rand_a` and
the top of `rand_b`, plus 32 random bits. On each new millisecond the counter is reseeded with
41 random bits (its top bit forced to 0); within the same millisecond it increments by one. Run
on CPython 3.14.6, four calls in a row:

```
01a27e62-7ead-738f-aa53-d703689802a0  ms=1797416713901 counter=978888939267 tail=689802a0
01a27e62-7ead-738f-aa53-d704e231e3dc  ms=1797416713901 counter=978888939268 tail=e231e3dc
01a27e62-7ead-738f-aa53-d705dc644622  ms=1797416713901 counter=978888939269 tail=dc644622
01a27e62-7ead-738f-aa53-d706f8d58bf1  ms=1797416713901 counter=978888939270 tail=f8d58bf1
```

The first token of a millisecond has 73 random bits. Every later one in the same millisecond
has 32 fresh random bits, and its counter is the previous token's plus one: anyone who sees one
token can predict its neighbours' counters. RFC 9562 §6.2 warns against exactly this:
"incrementing the counter by 1 SHOULD NOT be used by implementations that favor unguessability,
as the resulting values are easily guessable."

| Generator | Random bits in the token | Notes |
|---|---|---|
| UUIDv4 (any CSPRNG-backed library) | 122 | RFC 9562 §5.4 |
| UUIDv7, Go `google/uuid` | 62 | `rand_a` is sub-millisecond time: unknown to some attackers, but not random |
| UUIDv7, CPython 3.14, first in its millisecond | 73 | counter reseeded with 41 random bits |
| UUIDv7, CPython 3.14, later in the same millisecond | 32 new | counter = previous + 1 |

Neither library is wrong. They're doing what UUIDv7 is for: unique, sortable identifiers. The
RFC says what UUIDs aren't for, in its security considerations:

> "Implementations SHOULD NOT assume that UUIDs are hard to guess. For example, they MUST NOT
> be used as security capabilities (identifiers whose mere possession grants access)."
> — RFC 9562 §8

## 4.6 What 62 bits costs an attacker

Put the pieces together. Suppose a token from the Go library is the only secret in a session's
key derivation, and its SHA-256 travels as a header on every request (inside TLS, so the
attacker needs a recording of TLS they can break, or a log line, or a proxy that terminates it).
That hash is an offline oracle: guess a token, hash it, compare.

How fast is a guess? OpenSSL 3.6.4's benchmark on one Apple M5 core:

```
$ openssl speed -seconds 3 -bytes 64 -evp sha256
type             64 bytes
sha256          724806.96k
```

That's 724.8 million bytes a second in 64-byte inputs, about 11 million hashes a second (a UUID
string is 36 bytes, so one hash per guess). 2^62 is about 4.6 × 10^18 guesses. On that one core:
about 4 × 10^11 seconds, roughly 13,000 years. Spread over ten thousand cores, a little over a
year. A GPU hashes much faster than a CPU core; I haven't measured one, so I won't put a number
on it.

The time fields add to that search only as far as the attacker doesn't know when the token was
minted. Knowing the millisecond still leaves `rand_a`'s 3,907 sub-millisecond values, about 12
bits; knowing only the second adds about 10 more. So this attacker might face something like
2^74 to 2^84. A designer shouldn't count those bits, though. Time isn't a secret: it leaks
through a clear timestamp in the same request, a server log, a trace export or response timing,
and a protocol's strength shouldn't depend on nobody ever writing the time down precisely. The
guaranteed part is the 62 random bits.

The useful comparison isn't any one of those figures. It's that 62 bits is a budget question,
while NIST's floor is a different universe: 2^112 is 2^50, about 10^15, times more work. And
none of this needs a quantum computer. A protocol whose security rests on such a token gets a
classical work factor of about 2^62 out of it, whatever ciphers surround it.

> ⚠️ **"It's a UUID, so it's unguessable" is the trap.** UUIDs promise uniqueness. Whether a
> particular UUID is hard to guess depends on its version and on one library's choices about
> twelve bits. If something grants access or keys a cipher, it should be 128 or more bits
> straight from a CSPRNG. If the format must stay UUID-shaped for old clients, UUIDv4 gives
> 122.

## 4.7 Fixing it properly

Two separate fixes, and a good design does both:

1. **Mint secrets as secrets.** 128+ bits from the OS CSPRNG, or UUIDv4 if the shape is fixed.
2. **Don't let a bearer token be the only secret.** A token is a good identifier and a fine
   extra input to a key derivation. The secrecy of a session key should come from a real key
   exchange with a server key the client already trusts, so that knowing the token gets an
   attacker nothing on its own. [File 09](09-a-hybrid-session-of-your-own.md) puts the token
   in the KDF as one input among five, "never the only secret".

> **Teacher's aside.** Unique is not unpredictable. A database primary key, a request ID, a
> UUIDv7 and a sequence number are all unique and all, to different degrees, predictable,
> because that's what makes them good identifiers: they sort, they're dense, they encode
> time. Secrets need the opposite. When one value is asked to do both jobs, the identifier
> job wins quietly, usually in a library default nobody reads. Name which job each value
> does, and give the secret job its own value.

---

## Check yourself

1. A system derives an AES-256 key with HKDF-SHA256 from a 40-bit secret and a 32-byte random
   salt sent in the clear. A colleague says the 256-bit output means it's fine. What's the key's
   real strength, and what does the salt buy?
2. A 6-digit code is fine as a second factor checked by a server with lockout. The same code is
   used as the only input to derive a key that encrypts a file the attacker can download. Why
   is one fine and the other broken, given the code is identical?
3. A service mints tokens with Go's `google/uuid` `NewV7()` and sends `SHA-256(token)` as a
   header. An attacker has a recording that shows the header and the request's time to the
   second. Roughly how many bits must they search? Then say why the designer should still
   describe the token as a 62-bit secret, and name two ways the extra bits disappear.
4. A Python 3.14 service mints a burst of UUIDv7 session tokens in one millisecond for a batch
   import. An attacker gets one of them. What do they know about the others, and how much work
   is left to guess one?
5. Your backend's tokens must remain parseable by old clients that call `Uuid::parse`. What's
   the smallest change that raises their entropy past NIST's floor, and why is that not enough
   on its own for a protocol that keys its encryption from the token?

(Answers in [`12-exercises.md`](12-exercises.md).)
