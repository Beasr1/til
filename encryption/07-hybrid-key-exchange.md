# 7. Hybrid key exchange — two locks, so either can fail

**Who can skip this:** if you can say what property a hybrid key exchange is supposed to have,
why "concatenate then KDF" is the standard combiner and XOR isn't, and why a protocol that lets
the peer pick classical *or* post-quantum isn't hybrid, skip to [file 08](08-hybrid-tls.md).

## 7.1 The problem

You have two key exchanges and you trust neither completely.

- **X25519** has had decades of analysis and hardened implementations. A quantum computer
  breaks it.
- **ML-KEM** resists quantum computers as far as anyone knows. It's young: standardised in 2024,
  and its implementations are newer still. Lattice cryptography has had surprises before, and
  so has every new implementation of anything.

Betting everything on X25519 loses to a future quantum computer. Betting everything on ML-KEM
loses to a cryptanalytic breakthrough or an implementation bug found next year. So do both, and
combine them so that an attacker has to break both.

## 7.2 The property you want

NIST states it in one line:

> "The desired property of hybrid techniques is that derived keys remain secure if at least one
> of the component schemes is secure."
> — [NIST IR 8547](https://csrc.nist.gov/pubs/ir/8547/final) §3.2.1

A quantum attacker who breaks X25519 still faces ML-KEM. A cryptanalyst who breaks ML-KEM still
faces X25519. The attack that works is the one that breaks both.

```mermaid
flowchart LR
    X["X25519<br/>shared secret<br/>(32 B)"] --> CAT["concatenate"]
    K["ML-KEM-768<br/>shared secret<br/>(32 B)"] --> CAT
    CAT --> KDF["KDF<br/>(HKDF / TLS key schedule)"]
    KDF --> KEY["session keys"]
    style KDF fill:#1b4332,stroke:#95d5b2,color:#fff
```

## 7.3 The combiner: concatenate, then KDF

The standard combiner is the simplest one that works: put the two secrets side by side and feed
them to the KDF as one input.

TLS's hybrid design, [RFC 9954](https://www.rfc-editor.org/rfc/rfc9954) §3.3: "The two shared
secrets are concatenated together and used as the shared secret in the existing TLS 1.3 key
schedule." NIST allows the same thing generically: if Z is a shared secret from an approved
scheme and T is any other shared secret, "The value Z'=Z||T may then be treated as a shared
secret" and run through an approved KDF, and the order may be reversed (IR 8547 §3.2.1, pointing
at SP 800-56C). That rule is why hybrid TLS can be FIPS-validated: the approved ML-KEM half
carries the approval, whatever the status of the X25519 half ([RFC 10024](https://www.rfc-editor.org/rfc/rfc10024)
§5 puts the ML-KEM secret first for that reason).

Why it works: the KDF is built from HMAC, which behaves as a pseudorandom function keyed by
either of its inputs. If an attacker doesn't know one of the two halves, the output looks
random to them, whatever they know about the other half. RFC 9954 §6 cites the formal version:
the construction "corresponds to the dual-PRF combiner of [BINDEL], which is shown to preserve
security under the assumption that the hash function is a dual-PRF".

Two conditions come with it:

| Condition | Why |
|---|---|
| Fixed-length inputs | "variable-length secrets are, generally speaking, dangerous" (RFC 9954 §6). Concatenating variable-length values is ambiguous (`ab‖c` vs `a‖bc`) and can leak through timing. With fixed lengths no prefix is needed; otherwise add a length prefix |
| A real KDF over the result | The concatenation isn't a key; the KDF is what makes it one |

### What not to do

**XOR the two secrets.** It looks equivalent (if either half is random, the XOR is random), and
for honestly generated secrets it is. But a KEM ciphertext comes from the network, and an attacker
who can steer one component's output can sometimes cancel the other. Giacon, Heuer and Poettering
showed the XOR combiner doesn't preserve chosen-ciphertext security for KEMs and proposed
combiners that hash in the ciphertexts ([KEM Combiners](https://eprint.iacr.org/2018/024), PKC 2018).

**Use one secret to encrypt the other.** Nesting (wrap the ML-KEM secret in a key from X25519)
makes security depend on the outer layer's details and gains nothing over concatenation.

## 7.4 What else goes into the hash

The bare concatenation of two shared secrets is enough *inside TLS*, because TLS also hashes the
whole handshake transcript, every key share and ciphertext included, into the key schedule
([file 03](03-key-exchange-and-key-derivation.md) §3.8). An attacker who changes a key share
changes the transcript, and the keys disagree.

A standalone hybrid KEM has no surrounding transcript, so it has to bind the public values
itself. **X-Wing**, a hybrid of X25519 and ML-KEM-768 proposed to the IRTF's Crypto Forum Research Group
([draft-connolly-cfrg-xwing-kem](https://datatracker.ietf.org/doc/draft-connolly-cfrg-xwing-kem/)),
hashes the ML-KEM secret, the X25519 secret, the X25519 ciphertext and public key, and a label,
with SHA3-256. It leaves the ML-KEM ciphertext out, and says why: for the concrete choice of
ML-KEM-768, ML-KEM's own construction already binds its ciphertext, so hashing it again adds
cost and no security (the draft's §6 has the argument). The X25519 values have no such
protection, so they go in.

```mermaid
flowchart LR
    subgraph TLS["inside TLS"]
        direction TB
        T1["ML-KEM secret ‖ X25519 secret<br/><i>bare concatenation</i>"] --> T2["<b>TLS key schedule</b>"]
        T3["transcript hash:<br/>every key share and ciphertext"] --> T2
    end
    subgraph XW["X-Wing, a standalone hybrid KEM"]
        direction TB
        X1["ML-KEM secret, X25519 secret,<br/>X25519 ciphertext and public key,<br/>a label"] --> X2["<b>SHA3-256</b>"]
        X3["ML-KEM ciphertext — left out<br/><i>ML-KEM-768 already binds it</i>"]
    end
    TLS -.-> N1["the surrounding transcript<br/>binds the public values"]
    XW -.-> N2["no transcript around it,<br/>so it binds the X25519 values itself"]

    style T2 fill:#264653,stroke:#8ecae6,color:#fff
    style X2 fill:#4a2545,stroke:#e0aaff,color:#fff
```

For your own protocol the safe rule is the one from file 03: hash a transcript of everything
both sides sent, into the KDF's salt. Then you don't need to reason component by component about
what's bound.

## 7.5 Hybrid is not "either"

A protocol that offers classical and post-quantum key exchange as alternatives, and uses
whichever the peer picks, is not hybrid. Each session uses one algorithm, and an attacker who can
influence the choice picks the weak one. NIST draws the same line: approaches where parties
"negotiate which algorithms to use in each session … are not considered hybrid solutions if each
session only uses a single cryptographic algorithm for key establishment" (IR 8547 §3.2).

```mermaid
sequenceDiagram
    participant C as Client
    participant AT as Attacker
    participant S as Server
    rect rgba(255, 143, 163, 0.18)
    Note over C,S: either — classical or post-quantum, whichever the peer picks
    C->>AT: offers classical or post-quantum
    AT->>S: influences the choice
    S->>C: classical only
    Note over C,S: one algorithm for this session — a quantum computer breaks X25519 and reads it
    end
    rect rgba(149, 213, 178, 0.18)
    Note over C,S: hybrid — both, in every session
    C->>S: X25519 share + ML-KEM share
    S->>C: X25519 share + ML-KEM ciphertext
    Note over C,S: the attack that works is the one that breaks both
    end
```

There's a legitimate place for "either" during a transition, where a new client must still talk
to an old server. That's a downgrade path, and [file 10](10-rolling-out-a-crypto-change.md) is
about when one is acceptable and how to remove it.

## 7.6 What hybrid costs

| Cost | Size of it |
|---|---|
| Bytes | Both key shares, every handshake: about 1.2 KB more each way for X25519 + ML-KEM-768 |
| CPU | Both computations; ML-KEM's is small. Rarely the bottleneck |
| Complexity | Two libraries, two sets of input checks, more code to review |
| Time | IR 8547: "hybrid solutions are typically expected to be temporary measures that lead to a second transition to cryptographic tools that use only PQC algorithms" (§3.2). You'll migrate again |

That last row is where the standards bodies disagree. NIST calls hybrid temporary. Germany's BSI
and France's ANSSI have recommended hybrid key exchange for the transition period and say it
should stay until standalone post-quantum algorithms have earned enough confidence. The NSA's
CNSA 2.0 targets ML-KEM-1024 on its own and doesn't require hybrid. I've read the European
positions and the CNSA 2.0 summary through secondary write-ups ([Fraunhofer AISEC comparison](https://www.aisec.fraunhofer.de/en/spotlights/Competence-Center-PQC/developments-in-pqc.html)),
not the primary documents, so check those before quoting them. The practical upshot today is the
same everywhere: hybrid is the default on the public internet, and nobody is asked to remove it
yet.

## 7.7 Where you'll meet it

| Deployment | What's combined | Where |
|---|---|---|
| TLS 1.3 group X25519MLKEM768 | X25519 + ML-KEM-768, concatenated into the key schedule | Browsers, CDNs, OpenSSL 3.5+, Go 1.24+, rustls ([file 08](08-hybrid-tls.md)) |
| Signal's PQXDH | X25519 + a post-quantum KEM (the spec's example is CRYSTALS-Kyber-1024, ML-KEM's predecessor) in the initial key agreement | [signal.org/docs/specifications/pqxdh](https://signal.org/docs/specifications/pqxdh/) |
| Apple iMessage PQ3 | Post-quantum key in setup, plus periodic post-quantum rekeying, because the keys are too big to send with every message | [security.apple.com/blog/imessage-pq3](https://security.apple.com/blog/imessage-pq3/) |
| X-Wing | A packaged hybrid KEM for protocols that want one KEM interface | IRTF CFRG draft |
| An app-layer session envelope | X25519 + ML-KEM in both directions, plus a session token, through HKDF | [File 09](09-a-hybrid-session-of-your-own.md) |

> **Teacher's aside.** Hybrid gets described as a hedge against ML-KEM's maths being broken,
> and that's the less likely failure. The more likely one is an implementation bug in brand-new
> code: a side channel, a missing check, a decapsulation that misbehaves on one CPU. Hybrid
> covers that too, for free, because the X25519 half doesn't care how the ML-KEM half failed.
> It works in the other direction as well: if your X25519 code had a bug nobody noticed, the
> ML-KEM half has been quietly covering it. Two independent locks protect you from your own
> mistakes as much as from the attacker's cleverness.

---

## Check yourself

1. Write down, for each of these attackers, whether a correctly built X25519 + ML-KEM-768 hybrid
   protects against them: (a) a CRQC owner with a recording; (b) a mathematician who breaks
   module-LWE next year; (c) both at once. Which assumption does each case lean on?
2. A design computes `key = HKDF(ss_x25519 XOR ss_mlkem)`. The secrets are both 32 bytes. Why
   might this look safe, and why do the combiner papers reject it for KEMs?
3. TLS concatenates the two secrets with no length prefix and doesn't hash the ciphertexts into
   the combiner. A standalone hybrid KEM like X-Wing does hash the X25519 public key and
   ciphertext. Why does one need it and the other not?
4. A protocol advertises "post-quantum support": the client offers both a classical-only and a
   ML-KEM-only mode, and the server picks. A reviewer says this isn't hybrid. Explain the attack
   that makes it matter, and what the protocol would need to be hybrid.
5. Your security team wants to drop the X25519 half "because ML-KEM is the standard now and
   hybrid is temporary". Make the case for keeping it a while longer, and say what evidence
   would justify removing it.

(Answers in [`12-exercises.md`](12-exercises.md).)
