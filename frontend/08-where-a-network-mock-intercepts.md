# 8. Where a network mock intercepts

Assumes file 01 §1.2 (the layers). The requests under test are mostly file 02's queries, but
nothing here depends on that chapter. If TCP connections and keep-alive are hazy, read
[http/01-foundations.md, "Connections, round trips and handshakes"](../http/01-foundations.md#connections-round-trips-and-handshakes)
first.

## 8.1 The problem

A component test suite: Vitest with jsdom, React, and MSW 3.0.3 answering the API through
`setupServer`, started with `onUnhandledFrame: "error"` so that any request without a handler
fails the test. (That's MSW 3's name for MSW 2's `onUnhandledRequest`;
[v3.0.0 release notes](https://github.com/mswjs/msw/releases/tag/v3.0.0).) One test failed at
random: now and then on its own, and every time in the full suite on one machine. Its POST
rejected like this (trimmed):

```
TypeError: fetch failed
  cause: AggregateError, code: 'ECONNREFUSED'
    Error: connect ECONNREFUSED ::1:3000
    Error: connect ECONNREFUSED 127.0.0.1:3000
```

The message says nothing; the cause says everything. `ECONNREFUSED` is the operating system
reporting that nothing listens on that port, so Node really did try to open a TCP connection.
There are two errors because `localhost` resolves to both `::1` and `127.0.0.1`, and Node's `net`
module tries each address in turn (`autoSelectFamily`, on by default) and reports every failure
together ([Node, `socket.connect()`](https://nodejs.org/api/net.html#socketconnectoptions-connectlistener)).
Port 3000 is the test page's own origin: Vitest's jsdom environment defaults the page URL to
`http://localhost:3000`
([vitest v5.0.5, `env/jsdom.ts:82`](https://github.com/vitest-dev/vitest/blob/v5.0.5/packages/vitest/src/integrations/env/jsdom.ts#L82);
jsdom's own default is `about:blank`), so a relative `fetch('/api/orders')` resolves there.
Nothing listens there in a test, and nothing should. The request was meant to be answered inside
the process.

So a request in a mocked suite reached the real network, and the option written to catch exactly
that stayed silent. It stayed silent because it never got the chance to judge the request: the
escape happened one layer below it, in a race inside the interception library
(`@mswjs/interceptors`), fixed in version 0.45.12.

The lesson that generalises is about layers. A mock catches requests at one point on their way
out, and its guarantees hold only for what passes through that point while it's looking. This
chapter compares the places a mock can sit (§8.2), shows how a socket-level mock decides what to
answer (§8.3), walks through the race (§8.4), shows how to diagnose an escape (§8.5), and ends
with the fix (§8.6).

The examples are TypeScript, run directly by Node 26.7, which strips the types itself
([Node, Modules: TypeScript](https://nodejs.org/api/typescript.html)). The subject is Node's own
HTTP stack, so there's no honest Go version.

## 8.2 Where a mock can sit

A request leaves your code in stages. Your code calls `fetch`. An HTTP client turns the call into
bytes: in Node that's undici, on which the global `fetch` is built
([Node, `fetch`](https://nodejs.org/api/globals.html#fetch)); in a browser, its network stack. A socket carries the bytes, and a server answers. A mock can cut in at any of those stages:

```
your code ──▶ fetch() ──▶ HTTP client ──▶ socket ──▶ network ──▶ server
                 ▲             ▲              ▲                     ▲
          1 stub the     3 Service Worker  2 socket-level      4 stub server
            function       (browser)         interception        on a local
                                             (Node)              port
```

The lower a mock cuts in, the more clients it covers and the more of your real client code runs,
but the less it knows at the moment it has to decide.

| Where | Example | Sees | Misses, or costs | When it goes wrong |
|---|---|---|---|---|
| **1. The function** | `vi.stubGlobal('fetch', …)` ([Vitest](https://vitest.dev/api/vi#vi-stubglobal)) | Calls that look `fetch` up when they run | `XMLHttpRequest`, `node:http`, undici called directly, and any reference saved before the stub. No real client code runs, so headers, encoding and redirects go untested | A missed request goes to the real network. I checked the saved-reference case in Node 26, replacing the global by hand: the global answered "stubbed" while the saved `fetch` made a real connection attempt |
| **2. The socket** (Node) | MSW 3's `setupServer` | Every connection made through Node's sockets. MSW is handed the requests the library can attribute to `node:http`, `XMLHttpRequest` or the patched global `fetch` (§8.3) | Must decide, for each connection and from the bytes the client writes, whether it's HTTP to answer or traffic to let through, sometimes before any bytes have arrived (§8.3). A `fetch` saved before `server.listen()` patched the global can't be attributed: in my runs it went to the real network unseen, on the old and fixed versions alike | Rare, timing-dependent escapes that change with the library's version |
| **3. A Service Worker** (browser) | MSW's browser worker | Requests from pages the worker controls, within its scope | Needs a real browser. A page loaded before the worker took control isn't controlled until it reloads or the worker calls `clients.claim()` ([MDN, Using Service Workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers)), and MSW warns that not awaiting `worker.start()` races the app's first requests ([MSW, Browser integration](https://mswjs.io/docs/integrations/browser)) | Early requests reach the real server |
| **4. A real server** | `http.createServer()` listening on port 0, with the app's base URL pointed at it | Everything sent to its address, through the real client and real sockets | The base URL must be configurable, and every test that uses one server shares its state. A request to some other hardcoded origin still goes out | Visibly: a connection to the wrong address, or a 404 from the stub. Nothing slips past it, because there's nothing to slip past |

Port 0 asks the operating system for "an arbitrary unused port"
([Node, `server.listen()`](https://nodejs.org/api/net.html#serverlistenport-host-backlog-callback)),
which is how a stub server avoids colliding with anything else on the machine.

MSW 3 in Node is row 2, and that's recent. `@mswjs/interceptors` moved its Node interception
down to the socket in 0.42.0 (July 2026), whose release notes say "Implements TCP/TLS wrap-based
interception" and "We are literally patching before the C++ bindings"
([v0.42.0](https://github.com/mswjs/interceptors/releases/tag/v0.42.0)). MSW 3 depends on the
0.45 line. The reason to go that low is that the real client runs: undici builds the real request
bytes and the interceptor parses them, so the test exercises the code production runs, for
`fetch`, `node:http` and `XMLHttpRequest` at once. The price is that the interceptor now stands
in for a server at the TCP level, where "is this HTTP?" has to be inferred.

## 8.3 How a socket-level mock decides what to answer

Here's what happens to one `fetch` call, from the `@mswjs/interceptors` source (0.45.12 unless
noted):

1. **The call gets a request context.** The patched `fetch` builds a `Request` and calls the real
   undici `fetch` inside `requestContext.run({ initiator: request, … }, …)`
   ([`fetch/node.ts:74`](https://github.com/mswjs/interceptors/blob/v0.45.12/src/interceptors/fetch/node.ts#L74)).
   `requestContext` is an `AsyncLocalStorage`
   ([`request-context.ts:10`](https://github.com/mswjs/interceptors/blob/v0.45.12/src/request-context.ts#L10)),
   Node's store that stays "coherent through asynchronous operations": anything started inside
   `run()` can read it later ([Node, AsyncLocalStorage](https://nodejs.org/api/async_context.html#class-asynclocalstorage)).
   That includes the socket undici opens for this request.
2. **The connection is held.** Undici opens a `net.Socket`. The interceptor catches the connect
   and keeps the socket in one of three states, `PENDING`, `CLAIMED` or `PASSTHROUGH`
   ([`net/socket-controller.ts:364–367`](https://github.com/mswjs/interceptors/blob/v0.45.12/src/interceptors/net/socket-controller.ts#L364-L367)).
   It records the request context the connection was opened in, as `connectionRequestContext`
   ([`http/source.ts:156`](https://github.com/mswjs/interceptors/blob/v0.45.12/src/interceptors/http/source.ts#L156)).
3. **The first bytes decide.** When the client writes, the interceptor looks at the first chunk.
   If it starts with an HTTP method, it parses the request and hands it to MSW, whose handler's
   response claims the socket and is written back as though a server sent it. If it doesn't, the
   connection is passed through to the real network.
4. **Someone has to own the request.** The parsed request's initiator comes from the request
   context, or is the bare socket when there's none
   ([`http/source.ts:232–234`](https://github.com/mswjs/interceptors/blob/v0.45.12/src/interceptors/http/source.ts#L232-L234)).
   MSW's `setupServer` applies interceptors for `node:http`, `XMLHttpRequest`, `fetch` and
   WebSocket ([msw v3.0.7, `setup-server.ts:17–20`](https://github.com/mswjs/msw/blob/v3.0.7/src/node/setup-server.ts#L17-L20)),
   and each forwards only its own kind: `initiator instanceof http.ClientRequest`
   ([`ClientRequest/index.ts:33`](https://github.com/mswjs/interceptors/blob/v0.45.12/src/interceptors/ClientRequest/index.ts#L33)),
   `initiator instanceof Request`
   ([`fetch/node.ts:38`](https://github.com/mswjs/interceptors/blob/v0.45.12/src/interceptors/fetch/node.ts#L38)).
   A request no interceptor owns never reaches MSW. That's why a `fetch` saved before the patch
   escapes: it runs outside any request context.

That leaves one awkward case: a client that opens a connection and writes nothing. In HTTP the
client speaks first, with the request line. Some protocols have the server speak first; the
source's example is "a SQL handshake", where a database client connects and waits for the
server's greeting. If the interceptor held every silent connection until bytes arrived, a
test process that also talks to a real database would hang. So before 0.45.12 (I read 0.45.9,
0.45.10 and 0.45.11) the rule was this:

> A client that waits for the server to speak first (e.g. a SQL handshake) starts reading without
> writing anything, so protocol detection never runs. Pass such connections through once the
> client reads and still no bytes have arrived. Clients that write after an async setup (e.g.
> Undici loading its parser) attach their readers right before writing; "setImmediate" lets those
> writes, including ones from nested ticks of the "connect" listeners, land first.
> — [`http/source.ts:629–637`, 0.45.11](https://github.com/mswjs/interceptors/blob/v0.45.11/src/interceptors/http/source.ts#L629-L637)

The code under that comment
([lines 639–661](https://github.com/mswjs/interceptors/blob/v0.45.11/src/interceptors/http/source.ts#L639-L661))
waits for the client to attach a `data` or
`readable` listener, schedules one `setImmediate`, and then calls `passthrough()` if the
connection is still pending and no bytes have shown it to be HTTP.

How long is one `setImmediate`? Node runs the callback "after I/O events' callbacks"
([Node, timers](https://nodejs.org/api/timers.html#setimmediatecallback-args)), in the event
loop's check phase, which comes "once the current **poll** phase completes"
([Node, The event loop](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick)).
In practice: a write made in the connection's connect handler lands first. A write that waits for
a timer, for a stream to produce data, or for anything else on a later trip round the loop does
not.

So "silent for one turn after it starts reading" stands in for "speaks a server-first protocol".
That guess is right for a database driver. The next section is about the HTTP clients it was
wrong for.

```mermaid
flowchart TD
    C["a connection opens<br/><i>the socket is held PENDING</i>"] --> FIRST{"what does the client do first?"}
    FIRST -->|"writes"| HTTP{"does the first chunk start<br/>with an HTTP method?"}
    FIRST -->|"starts reading,<br/>writes nothing"| SI["wait one setImmediate"]
    SI --> LATE{"written by then?"}
    LATE -->|yes| HTTP
    LATE -->|no| GUESS["<b>PASSTHROUGH</b><br/>a guess: it speaks server-first<br/><i>the rule before 0.45.12</i>"]
    HTTP -->|no| PT["PASSTHROUGH<br/>to the real network"]
    HTTP -->|yes| OWN{"does an interceptor own the initiator?<br/><i>taken from the request context</i>"}
    OWN -->|"yes: http.ClientRequest,<br/>Request …"| MSW["<b>handed to MSW</b><br/>its handler's response<br/>CLAIMS the socket"]
    OWN -->|"no: e.g. a fetch saved<br/>before the patch"| NEVER["never reaches MSW"]

    style MSW fill:#1b4332,stroke:#95d5b2,color:#fff
    style GUESS fill:#3a2410,stroke:#ffb703,color:#ffd6a5
    style NEVER fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

## 8.4 The race

Whether an HTTP client beats the check depends on when it writes. Undici (v8.9.0, the version
bundled in Node 26.7) writes at two different moments:

| Request | What undici writes, and when | Source |
|---|---|---|
| No body (a GET) | Request line and headers at once, as it dispatches the request onto the connection | `writeBuffer` calls `socket.write` with the header ([`client-h1.js:1510`](https://github.com/nodejs/undici/blob/v8.9.0/lib/dispatcher/client-h1.js#L1510)) |
| `fetch` with a body | Nothing until the body's first chunk arrives; then headers and chunk together | `fetch` passes the body on as an async generator ([`fetch/index.js:1987`](https://github.com/nodejs/undici/blob/v8.9.0/lib/web/fetch/index.js#L1987)), and `AsyncWriter.write` writes the header only `if (bytesWritten === 0)` ([`client-h1.js:1693`](https://github.com/nodejs/undici/blob/v8.9.0/lib/dispatcher/client-h1.js#L1693)) |

A small JSON body's first chunk arrived in time in all 200 of my runs (below). A body from a
stream, an upload, or a loop busy with something else may not. There's also a client that
writes nothing at all for a while: when a `fetch` is aborted mid-request, undici can open a new
connection to the same origin and leave it idle, and the next request to that origin is written
to it later. A comment on the upstream issue traces that through undici 7.29.1's source
([#862](https://github.com/mswjs/interceptors/issues/862)). I didn't re-read that code for undici
8, but the reproduction in §8.5 behaves the same on Node 26.7. Anything that aborts requests in
flight sets it up, and a component unmounting mid-fetch is exactly that.

Here is the late body, step by step, before the fix:

```mermaid
sequenceDiagram
    participant T as Test
    participant I as Interceptor
    participant U as undici
    participant N as Real network
    T->>I: fetch(POST /api/orders)
    I->>U: real fetch, inside the request context
    U->>I: open a connection: socket is PENDING
    U->>I: start reading the socket
    I->>I: schedule one setImmediate
    Note over U: the body's first chunk isn't ready yet
    rect rgb(255, 233, 168)
    I->>I: still no bytes, still PENDING: passthrough()
    I->>N: real connect to localhost:3000
    end
    U->>I: headers and body, one turn too late
    N-->>I: ECONNREFUSED from ::1 and 127.0.0.1
    I-->>U: forward the error, close the socket
    U-->>T: TypeError: fetch failed
    Note over T,I: no handler lookup failed, so onUnhandledFrame never runs
```

To see it without React or jsdom, point the request at a real server that answers nothing and
only counts connections. Every request has a handler, so the count should stay at zero:

```ts
// late-body.ts: does a POST whose body arrives late reach the mock?
import net from 'node:net';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

// A real server that counts connections and answers nothing.
// Every request below has a handler, so this should never see one.
let escaped = 0;
async function tripwire(): Promise<{ origin: string; close: () => void }> {
  const srv = net.createServer((socket) => { escaped++; socket.destroy(); });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address() as net.AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, close: () => srv.close() };
}

const server = setupServer(http.post('*/orders', () => HttpResponse.json({ ok: true })));
server.listen({ onUnhandledFrame: 'error' });

let seen = 0;
server.events.on('request:start', () => { seen++; });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

for (const delayMs of [0, 20]) {
  const { origin, close } = await tripwire();   // a new origin, so a new connection
  const body = new ReadableStream({
    async pull(controller) {
      await sleep(delayMs);                      // the body's first bytes come late
      controller.enqueue(new TextEncoder().encode('{"item":1}'));
      controller.close();
    },
  });
  const before = seen;
  try {
    const res = await fetch(`${origin}/orders`, { method: 'POST', body, duplex: 'half' } as RequestInit);
    console.log(`body after ${delayMs} ms: ${res.status}, seen by MSW: ${seen - before}`);
  } catch (e: any) {
    console.log(`body after ${delayMs} ms: ${e.message} (${e.cause?.code}), seen by MSW: ${seen - before}`);
  }
  close();
}
console.log(`connections that reached the real server: ${escaped}`);
server.close();
```

I ran it with `node late-body.ts` in two scratch projects, one with `msw` 3.0.3 and one with 3.0.7,
each pinning `@mswjs/interceptors` through npm's `overrides` field. On 0.45.11, three runs out of
three:

```
body after 0 ms: 200, seen by MSW: 1
body after 20 ms: fetch failed (UND_ERR_SOCKET), seen by MSW: 0
connections that reached the real server: 1
```

On 0.45.12, three out of three:

```
body after 0 ms: 200, seen by MSW: 1
body after 20 ms: 200, seen by MSW: 1
connections that reached the real server: 0
```

Neither run printed an MSW error. The failing request was never seen by MSW (`request:start`
didn't fire), and its connection reached the real server. `UND_ERR_SOCKET` is undici's socket
error, here with the message "other side closed", because the tripwire hangs up; against a port
with nothing listening, it would be `ECONNREFUSED`, as in §8.1. A variant posting a plain
`JSON.stringify(...)` body to a fresh origin each time escaped 0 times in 200 on both versions.

**Why only sometimes.** The rule applies only to a connection that hasn't carried HTTP yet: the
`setImmediate` callback checks `isHttpConnection === undefined` first
([`http/source.ts:647`, 0.45.11](https://github.com/mswjs/interceptors/blob/v0.45.11/src/interceptors/http/source.ts#L647)).
A request that rides a kept-alive connection the mock has already claimed never meets the check.
Undici keeps connections open and reuses them. `keepAliveTimeout` is the time "after which a
socket with no active requests times out", 4 seconds by default
([undici, Client](https://github.com/nodejs/undici/blob/v8.9.0/docs/docs/api/Client.md)), and a
pool creates a new connection only "when none is free and the `connections` limit has not been
reached", with no limit by default
([undici, Pool](https://github.com/nodejs/undici/blob/v8.9.0/docs/docs/api/Pool.md)). That's the
same kind of pool a Go `http.Transport` keeps
([go-services/02](../go-services/02-the-http-client.md)). So whether a given POST needed a new
connection depended on what else was in flight, what had just been aborted and how long the pool
had sat idle, and whether the client wrote in time depended on how busy the loop was. A lone run
and a full suite on a loaded machine differ in all of those.

```mermaid
flowchart TD
    REQ["a request from the code under test"] --> NEW{"does it need a <b>new</b> connection?"}
    NEW -->|"no: it rides a kept-alive connection<br/>the mock has already claimed"| SAFE["never meets the check"]
    NEW -->|yes| LATE{"does undici write before<br/>the one setImmediate runs?"}
    LATE -->|"yes: e.g. a GET,<br/>or a small JSON body"| MOCK["detected as HTTP, mocked"]
    LATE -->|"no: a body from a stream,<br/>or a connection left idle<br/>after an abort"| ESC["<b>passthrough:<br/>the request escapes</b>"]
    NEW -.-> N1["depends on what else is in flight,<br/>what was just aborted,<br/>how long the pool sat idle"]
    LATE -.-> N2["depends on how busy the loop is"]

    style SAFE fill:#1b4332,stroke:#95d5b2,color:#fff
    style MOCK fill:#1b4332,stroke:#95d5b2,color:#fff
    style ESC fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

**What happens after the passthrough.** The interceptor opens a real connection to wherever the
client was going: `localhost:3000`. Both addresses refuse, the interceptor forwards that error to
the client's socket, the socket closes, and whatever request undici has on it fails with
`fetch failed`. If something *does* listen on that port, such as a dev server left running, the
escaped request reaches it, and the test gets a real answer instead of an error. That's what the
tripwire above counts.

> ⚠️ A retry makes this pass. The reporter of the upstream issue noted that "a single retry of the
> failed request is a complete workaround, because the second attempt always goes through the
> interceptor" ([#862](https://github.com/mswjs/interceptors/issues/862)). That's the trap: the
> retry hides that a test in a mocked suite touched the network, and the next escape may land on a
> server that answers. Longer timeouts and test retries do the same: they make the failure rarer
> without touching its cause.

## 8.5 Diagnosing a request that escaped

**Read the cause, not the message.** `TypeError: fetch failed` covers every failure; the `cause`
tells you which layer gave up:

| `cause` of `fetch failed` | What happened |
|---|---|
| `InternalError: [MSW] Cannot bypass a request when using the "error" strategy for the "onUnhandledFrame" option.`, after `[MSW] Error: intercepted a request without a matching request handler` is printed | MSW saw the request and no handler matched. Fix the handlers |
| `ECONNREFUSED`, as an `AggregateError` with one error per address when the host is `localhost` | A real connection was attempted and nothing was listening. The interception layer let it through |
| `ENOTFOUND` (`getaddrinfo ENOTFOUND …`) | A real DNS lookup for the request's host. Same conclusion |

I produced the first row with MSW 3.0.7 and an empty handler list, and the other two with plain
`fetch` in Node 26.7.

**Turn on the interceptor's own log.** Its README documents
`DEBUG='interceptors:*' DEBUG_LEVEL=verbose`, which adds "verbose logs for socket packets, event
forwarding, and other internals"
([README, Debugging](https://github.com/mswjs/interceptors/blob/v0.45.12/README.md#debugging)).
The signature of this bug is a connection passed through before the client wrote to it. Trimmed,
from the aborted-request reproduction below on 0.45.11, pointed at a closed `localhost` port:

```
interceptors:fetch   [bfea47028c33d] error DOMException [AbortError]: This operation was aborted
interceptors:socket  socket.connect() [ [ { … port: '55641', host: 'localhost' } … ] ]
interceptors:socket  -> passthrough!
interceptors:socket  passthrough with empty writes buffer (state: 2)
interceptors:socket  real socket "error" event AggregateError [ECONNREFUSED]: …
interceptors:socket  real socket errored, forwarding AggregateError [ECONNREFUSED]: …
interceptors:socket  client socket closed!
```

State 2 is `PASSTHROUGH`, and "empty writes buffer" means the client hadn't written a single byte
when the verdict was made
([`net/socket-controller.ts:1481`, 0.45.11](https://github.com/mswjs/interceptors/blob/v0.45.11/src/interceptors/net/socket-controller.ts#L1481)).
A verbose log of the test in §8.1 failing shows the same sequence: a connection opened beside a
busy one, passed through with an empty write buffer about 5 ms later, then the forwarded
`ECONNREFUSED` about 15 ms after that. The log doesn't say which of §8.4's clients opened that
idle connection, and I haven't guessed.

**Check the version that's actually installed.** The lockfile decides that, not `package.json`.
`npm ls` shows the resolved version (this is from the pre-fix scratch project):

```
└─┬ msw@3.0.3
  └── @mswjs/interceptors@0.45.11 overridden
```

**Make escapes visible on purpose.** The tripwire in §8.4 turns an escape from a timing-dependent
`ECONNREFUSED` into a count you can assert on. Here it is aimed at the abort case, with one
request that completes (so undici keeps that origin's pool open) and one that is cancelled
mid-flight:

```ts
// abort-tripwire.ts: does cancelling in-flight requests make a real connection?
import net from 'node:net';
import { http, HttpResponse, delay } from 'msw';
import { setupServer } from 'msw/node';

let real = 0;
const tripwire = net.createServer((socket) => { real++; socket.destroy(); });
await new Promise<void>((resolve) => tripwire.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${(tripwire.address() as net.AddressInfo).port}`;

const server = setupServer(
  http.get('*/ok', () => HttpResponse.json({})),
  http.get('*/slow', async () => { await delay(200); return HttpResponse.json({}); }),
);
server.listen({ onUnhandledFrame: 'error' });

// One request completes and keeps its connection; another is cancelled mid-flight.
await Promise.all([
  fetch(`${origin}/ok`).then((res) => res.text()),
  fetch(`${origin}/slow`, { signal: AbortSignal.timeout(50) }).catch(() => {}),
]);
await delay(300);
console.log(`real connections: ${real}`);   // every request had a handler: expect 0
server.close();
tripwire.close();
```

It printed `real connections: 1` in five runs out of five on 0.45.11, and `real connections: 0` in
five out of five on 0.45.12. The same idea fits a test suite: a real server that counts
connections, the origin your tests resolve against pointed at it, and a check after each test
that the count is still zero.

## 8.6 The fix, and the general lesson

`@mswjs/interceptors` 0.45.12 (released 11 November 2026, through
[PR #903](https://github.com/mswjs/interceptors/pull/903), which closed
[#862](https://github.com/mswjs/interceptors/issues/862)) puts an early return in front of the
read-first rule:

> A connection opened by an intercepted HTTP client (e.g. `fetch`, `http.request()`) carries an
> HTTP request eventually, however late the client writes it (a deferred request body, a socket
> Undici reopens for an aborted request). Keep it pending for that write: only a client outside of
> any request context may be waiting for the server to speak first.
> — [`http/source.ts:629–643`, 0.45.12](https://github.com/mswjs/interceptors/blob/v0.45.12/src/interceptors/http/source.ts#L629-L643)

The test is `if (connectionRequestContext !== undefined) return`: the context recorded in step 2
of §8.3. The guess stays for connections opened outside any intercepted request, such as a
database driver's; for HTTP clients it's replaced by something the interceptor knows.

The fix gives something up, and the same comment says what: "An auxiliary connection a custom
agent opens for the request (e.g. in "createConnection") shares its context and is kept pending
too: nothing tells it apart from the request's own connection at this point." A server-first
connection opened from inside a request's context now waits instead of passing through. The
maintainers chose that over guessing.

```mermaid
flowchart LR
    S["a connection still silent<br/>after the client starts reading"]
    subgraph OLD["before 0.45.12"]
        direction TB
        O1["one setImmediate,<br/>still no bytes"] --> O2["<b>passthrough</b><br/>right for a database driver,<br/>wrong for an HTTP client<br/>that writes late"]
    end
    subgraph NEW["0.45.12"]
        direction TB
        N1{"connectionRequestContext<br/>!== undefined?"}
        N1 -->|"yes: opened by an<br/>intercepted HTTP client"| N2["<b>keep it pending</b><br/>for the write, however late"]
        N1 -->|"no: e.g. a database driver"| N3["the old rule:<br/>passthrough after one setImmediate"]
    end
    S --> OLD
    S --> NEW
    N2 -.-> COST["what it gives up: a server-first<br/>connection opened inside a request's<br/>context now waits too"]

    style O2 fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style N2 fill:#1b4332,stroke:#95d5b2,color:#fff
    style COST fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

Getting the fix needs care with version ranges. `msw` 3.0.7 declares
`"@mswjs/interceptors": "^0.45.11"`. Below 1.0, a caret range allows patch updates only:
`^0.2.3 := >=0.2.3 <0.3.0-0`
([node-semver, Caret Ranges](https://github.com/npm/node-semver#caret-ranges-123-025-004)). So
`^0.45.11` admits 0.45.11, which predates the fix. Upgrading `msw` brings the fix in because the
package manager resolves the newest matching version when it rewrites that lockfile entry, not
because the range requires it. Check the resolved version (§8.5). If you need a guarantee, an
override sets it: overrides "provide a way to replace a package in your dependency tree with
another version"
([npm, package.json `overrides`](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#overrides)),
and the scratch projects above used exactly that to pin each version.

> **Teacher's aside.** "Unhandled requests are errors" sounds like a promise about the test:
> nothing reaches the network. It's a promise about one layer: nothing that reaches *this layer*
> goes unanswered. Below it, something else decides what counts as a request at all, with its own
> rules, its own guesses and its own version. So when a mocked suite reaches the real network,
> "which handler is missing?" and "is the timeout too short?" are the wrong questions. Ask which
> layer let the request through and on what evidence. The answer is in that layer's source and
> changelog, not in your test.

## Check yourself

1. A test stubs the global `fetch` with `vi.stubGlobal`, but the API client module ran
   `const send = fetch` when it was imported. What happens when the component fetches? Now
   replace the stub with MSW 3's `setupServer`, with `server.listen()` still running after that
   import. Does the socket-level mock catch the request, and what does the answer tell you a
   socket-level interceptor needs besides the bytes?
2. With `onUnhandledFrame: "error"`, two tests fail with `TypeError: fetch failed`. One's cause is
   `InternalError: [MSW] Cannot bypass a request…`; the other's is an `AggregateError` with
   `ECONNREFUSED ::1:3000` and `ECONNREFUSED 127.0.0.1:3000`. Where did each request get to? For
   the second, explain why there are two errors and where port 3000 came from.
3. Under the pre-0.45.12 rule, trace three requests, each on a new connection: a GET, a `fetch`
   POST with a small JSON string as its body, and a `fetch` POST whose streamed body produces its
   first chunk after 20 ms. Which escape, and what decides it in undici's code?
4. The test passed on most lone runs but failed every time in the full suite on one machine. Name
   the two conditions a request must meet to escape, and say what about a full suite on a loaded
   machine makes each more likely.
5. A teammate says "`msw` 3.0.7 depends on `^0.45.11`, so upgrading guarantees the fix". What's
   wrong with that, what would you look at to confirm the fix is installed, and what would you add
   to `package.json` to make it a guarantee?
6. The fix keeps every connection opened inside a request context pending, however late the client
   writes. What does that give up, according to its own comment? Then design a check that doesn't
   depend on the interceptor at all and would have turned this flake into a clear, attributable
   failure.
