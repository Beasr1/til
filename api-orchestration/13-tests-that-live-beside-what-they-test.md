# 13. Tests that live beside what they test

Assumes [file 01](01-foundations.md) for the vocabulary and request-style workflows, and
[file 06 §6.9](06-describing-apis.md#69-one-call-shared-versions-that-never-change-pinned) for
revisions that never change. §13.4 leans on
[file 03 §3.5 and §3.6](03-mapping-data-between-steps.md#35-preview-and-execution-must-use-the-same-evaluator),
one evaluator with guardrails; §13.6 on
[file 10 §10.1](10-every-way-ends-in-an-answer.md#101-three-moments-to-check-editing-publishing-running),
Publish as the gate, and [file 12 §12.4](12-retiring-what-others-still-use.md#124-check-then-act),
a check made inside the publish; §13.7 on
[file 08 §8.4](08-recording-a-run-and-following-it-live.md#84-runs-a-crash-interrupts), runs a crash
interrupts.

## The problem

A workflow is a composition of other people's APIs, and the person whose job is to say "this
works" is usually QA. Here's their week:

1. An engineer saves revision 7 of `get-profile`. Revision 6 is the one served.
2. QA writes cases over their environment's data: customer 1001 answers 200 with tier `gold`; a
   customer with no loyalty record answers `tier: null`; an unknown id answers 404.
3. QA runs them on revision 7. One fails, and QA files it with the run that shows which step got
   what.
4. The engineer saves revision 8. QA runs the same cases on it, untouched. They pass: that's the
   sign-off.
5. Weeks later the CRM the workflow calls has a new version. QA runs the cases on the published
   revision to find out what broke.

An engine that only has a Run button, one input at a time, fails that week three ways.

- **Nothing is kept or checked.** Each run is one input and a person reading the answer. Nothing
  says what the answer should have been, so step 4's "the same cases" doesn't exist.
- **Cases can't follow the work.** If the cases are part of the revision, adding one makes a
  revision, collides with the engineer's draft, and has to be carried forward into 8 by hand.
- **Nothing says it was tested.** Publish checks the definition's shape
  ([10 §10.1](10-every-way-ends-in-an-answer.md#101-three-moments-to-check-editing-publishing-running)),
  and nothing records that QA ran anything, so Publish can't ask.

The fix is a **test suite**: tests, each an input and checks on the answer, run live against the
real APIs of QA's environment, kept beside the workflow, and read by Publish. Most of this chapter
is the set of choices that design is made of, each with a real alternative: mocked or live
(§13.1), where a test's writes land (§13.2), where tests live (§13.3), what a check is (§13.4),
what a test runs (§13.5), what Publish reads (§13.6), and how a suite runs (§13.7). §13.8 is how
to find out whether the tests that check all this are any good, and §13.9 a small trick for
keeping a demo honest.

```mermaid
flowchart LR
    r7["revision 7"] -->|"QA runs the suite"| f["1 of 3 fails"]
    f -->|"engineer fixes"| r8["revision 8"]
    r8 -->|"the same tests"| p["3 of 3 pass"]
    p --> gate{"Publish reads<br/>the latest whole run"}
    gate -->|"passed, as the suite stands"| served["revision 8 served"]
    served -->|"an upstream changes"| again["the same tests,<br/>on the published one"]
    style gate fill:#264653,stroke:#8ecae6,color:#fff
```

## 13.1 Mocked or live

The first instinct of anyone who has written unit tests is to mock the upstreams: give each step
a canned response, run the workflow, check the answer. It's fast, it's repeatable, and it never
touches anyone's data. It also tests the wrong thing for QA.

A mocked test shows that the workflow's own logic is right *given* the responses you wrote: the
branches, the mappings, the answer chosen. It can't show that the APIs still answer that way,
because the mock is your belief about the API, not the API. AWS's own tool for this says so
plainly. Step Functions Local can run a state machine against mocked service integrations, and its
documentation warns: "Step Functions Local doesn't enforce the mocks to be the same as the real
APIs", and "Step Functions Local doesn't validate if mocked response structures conform to actual
service response structures. You must ensure that your mocked responses conform to actual
responses before testing"
([Using mocked service integrations](https://docs.aws.amazon.com/step-functions/latest/dg/sfn-local-test-sm-exec.html)).

| | Mocked | Live |
|---|---|---|
| What a pass shows | the logic is right for the responses you wrote | the workflow works against the APIs as they are today |
| Catches a renamed field upstream | no: the mock still has the old name | yes |
| Catches an expired credential, a changed status, a new rate limit | no | yes |
| Repeatable | yes | only as far as the environment's data and uptime are |
| Writes | none | real ones, in some environment (§13.2) |
| Whose tool | the engineer's, while building | QA's, before a release |

QA's job is the APIs, so QA's tests are live. Mocked tests stay an engineer's tool. The two can
mix, and AWS's tool shows how: its example mock file has a test case called `HybridPath` that
"mocks the output of `LambdaState`. After `LambdaState` runs successfully and receives mocked data
as a response, `SQSState` performs an actual service call to the resource specified in
production." That's the capability a live suite needs next, for the one step that can't be called
for real in a test: an SMS to a real phone, a payment API with no sandbox, or an upstream you
want to see fail. It's a separate feature, with its own design, and this chapter leaves it out
(§13.10).

One caveat about the source: the same page says "Step Functions Local does **not** provide feature
parity and is **unsupported**." It's quoted here for the design it documents, not as a tool to
pick.

## 13.2 One deployment per environment

A live test writes. QA's case "create a loyalty record, then read it back" creates a record
somewhere, so before anything else: where do a test's writes land? Three designs.

| Design | Where a test's writes land | What it costs | Who does it this way |
|---|---|---|---|
| **One deployment per environment**, each calling its own environment's APIs | in QA's environment, because QA's deployment only knows QA's URLs and credentials | moving a workflow from one deployment to the next is its own problem, and a pass in one says nothing about another | — |
| **Environments inside one product** | wherever the test's chosen environment points | everything environment-specific has to carry an environment, and production's credentials sit in the same product as QA's tests | Apigee |
| **One deployment calling production**, writes mocked | nowhere, for the steps that are mocked | someone has to decide which steps write, the writes go untested, and QA reads production data | — |

Apigee is the clearest case of the second. "An Apigee environment is a software environment,
within an organization, for creating and deploying API proxies", and its advice is to "Develop and
test your API proxies in your Apigee development environments, and then deploy them to Apigee
integration test and production environments." One proxy goes to each: "You must deploy an API
proxy to an environment before it can be accessed", and "You can deploy an API proxy to a single
environment or to multiple environments"
([Apigee: environments](https://docs.cloud.google.com/apigee/docs/api-platform/fundamentals/environments-overview)).

Postman puts the environment on the client side, as a set of values chosen per run: "an
environment is a set of one or more variables that you can reference when sending requests",
useful "if you're sending a request to a test server or a production server". Switching is one
choice: "When you switch between environments, all of the variables in your requests and scripts
will use the values from the current environment"
([Postman: managing environments](https://learning.postman.com/docs/sending-requests/variables/managing-environments/)).

One deployment per environment is the first design taken to its end: the deployment *is* the
environment. A test calls whatever its deployment calls, so there's no variable to set wrong and no
production credential for a QA test to pick up by mistake, because QA's deployment never held one.
The price is in the cost column. The question "QA passed this in their deployment; may production
publish it?" has no answer until workflows can move between deployments, and §13.10 leaves it open.

## 13.3 Where the tests live

A workflow has revisions that never change
([06 §6.9](06-describing-apis.md#69-one-call-shared-versions-that-never-change-pinned)). Tests can
go in one of two places.

- **Inside each revision.** The tests are part of the definition. Saving a test makes a revision,
  and revision 8 has whatever tests were carried into it.
- **Beside the workflow.** The tests belong to the workflow, not to any revision. QA edits them
  in place, and a suite runs them on whichever revision you pick.

Both are respectable, and each is somebody's norm. Code takes the first: unit tests sit in the
same repository as the code and change in the same commit, so a test can never disagree with the
code it was written for. A Postman collection is the second: it's a client's file, kept apart from the
API it calls. AWS's mock file is the second too. Its test cases are keyed by the state machine's
name, not a version: "The field name is the name of the state machine and value is an object
containing a single field named `TestCases`"
([Step Functions Local](https://docs.aws.amazon.com/step-functions/latest/dg/sfn-local-test-sm-exec.html)).

| | Inside each revision | Beside the workflow |
|---|---|---|
| Adding a test | makes a revision; can clash with the engineer's draft ([06 §6.8](06-describing-apis.md#68-optimistic-concurrency-etag-if-match-and-412)'s 412) | changes the suite only |
| Revision 8 | has the tests someone carried forward | runs the same tests as 7, untouched |
| The published revision, after an upstream changes | its tests are the ones it was published with | runs the suite as it is now |
| Who can edit tests | whoever can edit the workflow | QA, without touching the workflow |
| A test and a revision disagree | can't happen: they're one snapshot | can: a test reading a field revision 7 lacks just fails |
| Re-running an old result exactly | the revision holds its tests | needs a copy of each test as it ran (§13.7) |

The disagreement in the beside column is real and has to be lived with. If revision 8 adds
`body.loyalty.since`, a test QA writes for it fails on revision 7, and that failure looks like
a bug until someone reads it. Inside a revision, that test would only exist on 8. The cost is the
mirror image: inside, step 5 of the week, "run QA's current cases on what's published", can't be
asked at all, because the published revision carries the cases it was published with.

```mermaid
flowchart LR
    subgraph IN["inside each revision"]
        direction TB
        I7["revision 7<br/><i>its own tests</i>"]
        I8["revision 8<br/><i>the tests someone carried forward</i>"]
        IP["the published revision<br/><i>the tests it was published with</i>"]
    end
    subgraph BESIDE["beside the workflow"]
        direction TB
        SUITE[("<b>the suite</b><br/>QA edits it in place")]
        SUITE -->|"the same tests"| B7["revision 7"]
        SUITE -->|"the same tests"| B8["revision 8"]
        SUITE -->|"the same tests"| BP["the published revision"]
    end
    IP -.-> CANT["step 5, QA's current cases<br/>on what's published:<br/><b>can't be asked</b>"]
    B7 -.-> DISAGREE["a test for a field revision 8 added<br/>fails on 7, and looks like a bug<br/>until someone reads it"]

    style SUITE fill:#1b4332,stroke:#95d5b2,color:#fff
    style CANT fill:#6a1b1b,stroke:#ff8fa3,color:#fff
    style DISAGREE fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

> **Teacher's aside.** The two places answer different questions. Tests inside a revision ask
> "does this revision do what its author meant?", which is why code keeps its unit tests in the
> same commit. Tests beside the workflow ask "does this revision do what its callers rely on?",
> and that question has to be asked with the same tests every time, of every revision, or it
> isn't being asked. That second question is QA's. A suite whose tests change with every revision
> can't tell you that revision 8 still does what 7 did.

## 13.4 A check is a row

A test is a name, an input (the body a caller would send), and checks on the answer. A check reads
one thing from the answer and compares it with a value. That's three fields, a **check row**:
a path, a matcher, a value.

| Path | Reads |
|---|---|
| `status` | the answer's status |
| `headers.<name>` | a header, by its name in lower case |
| `body`, `body.<field>` | the body, or a field of it, read as an expression reads one |
| `ms` | how long the run took |

| Matcher | Holds when the value at the path | Postman's version |
|---|---|---|
| equals | equals the value, objects and arrays too | `pm.expect(responseJson.name).to.eql("Jane")` |
| contains | is text holding the value, or an array holding an item equal to it | `pm.expect(jsonData.areas).to.include("goods")` |
| exists | is there at all | `pm.expect({a: 1}).to.have.property('a')` |
| below, above | is a number less, or more, than the value | `pm.expect(pm.response.responseTime).to.be.below(200)` |

The Postman column is quoted from its
[test examples](https://learning.postman.com/docs/tests-and-scripts/write-scripts/test-examples/),
which point to Chai for the rest: "Refer to the Chai Assertion Library Docs for a complete overview
of assertion syntax options." Postman's checks are code. A row is the same comparison as data,
which QA can fill in without writing a script, an agent can write
([file 07](07-agents-that-build-workflows.md)), and an editor can show.

A row isn't enough for everything, so a check can also be an expression of its own, true or false
over the answer: `status >= 200 and status < 300`.

### One language, one evaluator

Here's the design point. Every row is **compiled into the same expression language the engine
already uses**, JSONata here, and every check, row or expression, is evaluated by the one sandboxed
evaluator, with the guardrails of
[03 §3.6](03-mapping-data-between-steps.md#36-guardrails-time-depth-and-size).

Why not write `equals` in Go and `contains` in Go and be done? Because then there are two meanings
of equals: the one a mapping uses and the one a check uses. Does `404` equal `"404"`? Is `null`
there? Does `["goods"]` equal `["goods"]`? An evaluator answers each of those, and a hand-written
matcher answers them again, possibly differently, which is
[03 §3.5](03-mapping-data-between-steps.md#35-preview-and-execution-must-use-the-same-evaluator)'s
lesson about two evaluators in a new place. Compiled, a row and the expression a QA engineer types
can't mean different things, because they're the same thing.

Here's the compiler, and each row run over one answer, as I ran it with Go 1.26.5 and
[gnata](https://github.com/recolabs/gnata) v0.6.3, the Go JSONata from file 03. This one is Go
only: its point is the evaluator, and file 03 §3.4 already shows one in each language.

```go
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/recolabs/gnata"
)

// Row is one check on a test's answer: a path, a matcher and a value, or,
// with Expr set, an expression of its own.
type Row struct {
	Path, Is, Value string // Value is JSON: 404, "not found", ["goods"]
	Expr            string
}

// pathOf turns a row's path into JSONata over the answer. A header's name
// goes in lower case, as the answer keeps them, and in backticks, as it
// often holds a dash.
func pathOf(p string) string {
	if name, ok := strings.CutPrefix(p, "headers."); ok {
		return "headers.`" + strings.ToLower(name) + "`"
	}
	return p
}

// compile turns a row into one JSONata expression that is true when the
// check holds. JSON is JSONata, so the value goes in as it is.
func compile(r Row) string {
	if r.Expr != "" {
		return r.Expr
	}
	p, v := pathOf(r.Path), r.Value
	switch r.Is {
	case "equals":
		return fmt.Sprintf("%s = %s", p, v)
	case "contains":
		return fmt.Sprintf(`($type(%[1]s) = "string" and $type(%[2]s) = "string" and $contains(%[1]s, %[2]s))`+
			` or ($type(%[1]s) = "array" and %[2]s in %[1]s)`, p, v)
	case "exists":
		return fmt.Sprintf("$exists(%s)", p)
	case "below":
		return fmt.Sprintf(`$type(%[1]s) = "number" and %[1]s < %[2]s`, p, v)
	case "above":
		return fmt.Sprintf(`$type(%[1]s) = "number" and %[1]s > %[2]s`, p, v)
	}
	panic("unknown matcher " + r.Is)
}

// eval compiles src with guardrails on, as every expression in the engine
// is, and evaluates it over doc. Undefined comes back as nil.
func eval(src string, doc []byte) (any, error) {
	e, err := gnata.Compile(src, gnata.WithTimeout(50*time.Millisecond), gnata.WithStack(50), gnata.WithSequence(10_000))
	if err != nil {
		return nil, err
	}
	return e.EvalBytes(context.Background(), doc)
}

// show writes a value as a failed check reports it: JSON, or "nothing".
func show(v any) string {
	if v == nil {
		return "nothing"
	}
	b, _ := json.Marshal(v)
	return string(b)
}

var wanted = map[string]string{"equals": "%s", "contains": "containing %s", "exists": "something", "below": "below %s", "above": "above %s"}

// check is how row r went over doc: passed, or what it found.
func check(r Row, doc []byte) string {
	holds, err := eval(compile(r), doc)
	switch {
	case err != nil:
		return "error: " + err.Error()
	case holds == true:
		return "passed"
	case r.Expr != "":
		return "failed"
	}
	found, _ := eval(pathOf(r.Path), doc)
	want := wanted[r.Is]
	if strings.Contains(want, "%s") {
		want = fmt.Sprintf(want, r.Value)
	}
	return fmt.Sprintf("%s: expected %s, found %s", r.Path, want, show(found))
}

func main() {
	// The answer as the caller got it, and how long the run took.
	doc := []byte(`{"status": 200, "headers": {"content-type": "application/json"},
		"body": {"tier": null, "areas": ["goods"], "count": "7"}, "ms": 431}`)
	rows := []Row{
		{Path: "status", Is: "equals", Value: `404`},
		{Path: "status", Is: "equals", Value: `"200"`},
		{Path: "headers.Content-Type", Is: "contains", Value: `"json"`},
		{Path: "body.title", Is: "contains", Value: `"not found"`},
		{Path: "body.areas", Is: "contains", Value: `"goods"`},
		{Path: "body.areas", Is: "equals", Value: `["goods"]`},
		{Path: "body.tier", Is: "exists"},
		{Path: "body.tier", Is: "equals", Value: `null`},
		{Path: "body.count", Is: "below", Value: `10`},
		{Path: "ms", Is: "below", Value: `2000`},
		{Expr: `status >= 200 and status < 300`},
	}
	for _, r := range rows {
		typed := r.Expr
		if typed == "" {
			typed = strings.TrimSpace(r.Path + " " + r.Is + " " + r.Value)
		}
		fmt.Printf("%-37s %s\n", typed, check(r, doc))
	}

	fmt.Println("\nWhat three of them compiled to:")
	for _, i := range []int{0, 2, 8} {
		fmt.Println(" ", compile(rows[i]))
	}

	// Without its type guard, below would compare a string with a number.
	_, err := eval(`body.count < 10`, doc)
	fmt.Println("\nUnguarded, body.count < 10 is", err)
}
```

```
status equals 404                     status: expected 404, found 200
status equals "200"                   status: expected "200", found 200
headers.Content-Type contains "json"  passed
body.title contains "not found"       body.title: expected containing "not found", found nothing
body.areas contains "goods"           passed
body.areas equals ["goods"]           passed
body.tier exists                      passed
body.tier equals null                 passed
body.count below 10                   body.count: expected below 10, found "7"
ms below 2000                         passed
status >= 200 and status < 300        passed

What three of them compiled to:
  status = 404
  ($type(headers.`content-type`) = "string" and $type("json") = "string" and $contains(headers.`content-type`, "json")) or ($type(headers.`content-type`) = "array" and "json" in headers.`content-type`)
  $type(body.count) = "number" and body.count < 10

Unguarded, body.count < 10 is T2009: the operands of the "<" operator must be both numbers or both strings
```

Four things in that output are decisions, and each one came from the evaluator, not from code
written for checks:

- **`"200"` isn't `200`.** The value is JSON, so a quoted number is text, and JSONata doesn't
  convert. A form can soften this for QA (read `404` as a number and `vip` as text), but what's
  stored and compared is JSON.
- **`exists` is true for `null`.** In JSONata `null` is a value, so a field that's there and null
  exists. "No loyalty record answers `tier: null`" is `body.tier equals null`, not `exists`.
- **The type guards turn an error into a failure.** Without `$type(...) = "number"`, a `below` over
  text is error T2009, and the check reports how the expression broke instead of what it found.
  With it, the row fails and says `found "7"`, which is the thing QA needs to read.
- **Header names go in lower case.** "Field names are case-insensitive"
  ([RFC 9110 §5.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-5.1)), and Go's own
  `CanonicalHeaderKey` writes them as `Content-Type`
  ([net/http](https://pkg.go.dev/net/http#CanonicalHeaderKey)), so the answer the checks read keeps
  each name in lower case, and the path QA types is lowered to match. §13.8 shows how that line
  went untested at first.

### What a failed row says, and what it keeps

A failed row says what it found: `status: expected 404, found 200`. That's the difference between a
check QA can act on and a red light. It means a check is compiled twice, once into the expression
that decides, and once into the bare path that reports.

What it found came from an API, so it's kept the way everything else a run keeps is: masked
([08 §8.9](08-recording-a-run-and-following-it-live.md#89-what-a-run-keeps-of-a-secret)). If a
check fails on a field holding a secret, the value mustn't land in the test's result in the clear
when the run's own record has it masked. The test's input and expected values are a different case:
they're QA's own test data, typed by QA, and kept as typed.

### The contract, on every test

A workflow's answer can promise a schema, its contract with callers
([file 06](06-describing-apis.md#62-openapi-31-and-why-json-schema-matters)). When the answer a test
gets promises one, the test checks the body against it, and a mismatch fails the test even when
every row passed. QA writes nothing for it, and it catches the change no row was looking at: a
field that became a string, or vanished.

## 13.5 Test what the caller gets

A test is only worth what its answer is worth. If a test runs the workflow one way and real
callers are answered another, a pass is about the wrong program. So each test runs as the
serving path would:

- **its input is validated** against the workflow's input schema, so a bad input gets the 400 a
  caller would get, and a check can read it. A refused input never starts a run, so that result
  has an answer and no run behind it;
- **every call is real**, through the same outbound client every run uses
  ([file 05](05-calling-urls-you-dont-control.md));
- **the answer is made by the code that answers real callers**, error bodies and problem details
  ([10 §10.5](10-every-way-ends-in-an-answer.md#105-one-shape-for-every-error)) included.

The third is where it's tempting to cut a corner. The test runner has the run's outcome in hand,
and building an answer from it looks like ten lines. But those ten lines are a second copy of
whatever the serving handler does: which status a failed run gets, which headers go out, what an
error body looks like. They'll agree on the day they're written.

So don't build the answer; capture it. Move "make the answer for this outcome" into one function
that writes to an `http.ResponseWriter`. The serving handler calls it with the real writer. The
test runner calls it with a **response recorder**: a writer that keeps the status, headers and
body instead of sending them. Go's standard library has one, `httptest.ResponseRecorder`, "an
implementation of http.ResponseWriter that records its mutations for later inspection in tests"
([httptest](https://pkg.go.dev/net/http/httptest)). As the doc says, it's built for tests; in a
server, a recorder of your own is a dozen lines: a header map, a status, a buffer. Either way, one
function writes every answer, and a test checks exactly what a caller would have got.

```mermaid
flowchart TD
    OUTCOME["a run's outcome"] --> MAKE["<b>one function</b><br/>make the answer for this outcome<br/><i>writes to an http.ResponseWriter</i>"]
    MAKE -->|"the real writer"| SERVE["the serving handler:<br/>sent to the caller"]
    MAKE -->|"a response recorder"| TEST["the test runner:<br/>status, headers and body kept<br/>for the checks"]
    OUTCOME -.->|"the corner to cut"| COPY["the runner builds its own answer:<br/>a second copy of the serving handler<br/><i>they agree on the day they're written</i>"]

    style MAKE fill:#1b4332,stroke:#95d5b2,color:#fff
    style COPY fill:#6a1b1b,stroke:#ff8fa3,color:#fff
```

A test of the tests follows naturally: serve a request, run the same input as a test, and compare
the two answers, refusals included.

Why not call the served URL itself? Because it serves only the published revision, and QA's whole
point is to test revision 8 *before* it's published. Running in process, as the serving path
would, on a chosen revision, is what lets a test reach a revision no caller can.

## 13.6 Gating a release on the suite

The suite becomes a sign-off when Publish reads it. That's
[10 §10.1](10-every-way-ends-in-an-answer.md#101-three-moments-to-check-editing-publishing-running)'s
gate, checking something new: not the definition's shape, but what QA's runs found. Three designs:

| Design | Publish takes | What a pass means | What it costs |
|---|---|---|---|
| No gate | no time | nothing: QA's sign-off is a habit | a revision can ship untested |
| Run the suite at Publish | minutes, calling real APIs | the APIs worked at that moment | Publish waits on every upstream, fails when one is flaky, and writes to QA's data each time someone publishes |
| **Read the latest whole run** | one query | the suite as it stands passed on this revision, at some time before | a pass can be stale: the upstream may have changed since |

The third calls nothing at Publish, so Publish stays a fast, local decision, and its staleness is
the honest kind: the gate says "tested", not "works right now". Step 5 of the week, running the
suite again after an upstream changes, is how staleness is dealt with, and §13.10 says what isn't.

### The rule

A revision may be published if the workflow has no tests in use, or if **the revision's latest
run of the whole suite passed every test in use, as each test stands now**. A test QA no longer
wants is archived, not deleted, as [file 12](12-retiring-what-others-still-use.md) argues, and an
archived test isn't in use. In detail:

- **the latest whole run, on this revision.** A run of one test alone is how QA writes a test; it
  doesn't count. Stitching passes together from several runs would sign off tests that ran
  against different states of the upstreams and the data;
- **as each stands now.** A test added, changed or restored since that run started has no
  result that speaks for it. Its result, if any, is about a test that no longer exists in that
  form;
- **no result counts as changed.** A test added after the run has no result in it, and so does
  every test when the suite never ran. One rule covers both;
- **a run still going doesn't count yet.**

```mermaid
flowchart TD
    PUB["Publish revision N"] --> ANY{"any tests in use?<br/><i>an archived test isn't</i>"}
    ANY -->|"no"| OK(["publish"])
    ANY -->|"yes"| LATEST{"N's latest run<br/>of the <b>whole</b> suite"}
    LATEST -->|"still going"| GOING["refused: it doesn't count yet"]
    LATEST -->|"ended, or none"| EACH{"each test in use: a result<br/>in that run, and not changed<br/>since the run started?"}
    EACH -->|"no result, or changed since"| CHANGED["<b>refused: changed since</b><br/><i>no result counts as changed:<br/>with no run, that's every test</i>"]
    EACH -->|"a result, and it failed"| FAILED["refused: failed"]
    EACH -->|"every one passed"| OK
    LATEST -.-> ALONE["a run of one test alone<br/>doesn't count"]
    PUB -.-> NOTHING["reads what QA's runs left behind<br/>and calls nothing"]

    style OK fill:#1b4332,stroke:#95d5b2,color:#fff
    style CHANGED fill:#3a2410,stroke:#ffb703,color:#ffd6a5
```

GitHub's branch protection makes the same move for code. "Required status checks must have a
`successful`, `skipped`, or `neutral` status before collaborators can make changes to a protected
branch", and its strict setting, "Require branches to be up to date before merging", means "The
branch **must** be up to date with the base branch before merging"
([GitHub: about protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)).
There, a pass on code that has since changed doesn't count. Here, a pass by tests that have since
changed doesn't count.

### Changed since, from two timestamps

Each test has an `updated_at`, moved when it's added, changed or restored. A restore counts
because it changes what the suite is. A save that changes nothing doesn't move it: otherwise
clicking Save on an untouched test would throw away QA's sign-off. Each suite run has a
`started_at`. A test changed since the run is one whose `updated_at` is later than the run's
`started_at`, or one with no result in that run.

> ⚠️ **Compare with when the run started, not when it ended.** A run that starts at 10:05 runs
> test 1 at 10:06. QA edits test 1 at 10:07; the run ends at 10:10. Against the end, the edit
> looks older than the run, and the run's pass of the *old* test 1 signs off the new one. Against
> the start, the edit is newer, and the test counts as changed. If the runner reads every test
> once, when it starts, the start is exact: nothing edited after it ran in that run. If it reads
> each test when that test's turn comes, the start is too strict, as a test edited at 10:05:30 did
> run in its new form and still counts as changed. That costs a re-run, never a false pass.

```
        10:05            10:06            10:07            10:10
run       ┣━━━━━━━━━━━━━━━━┿━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┫
       starts         runs test 1                          ends
QA                                          ▲
                                      edits test 1

against the end:    10:07 is before 10:10 → the edit looks older than the run,
                    and the run's pass of the old test 1 signs off the new one
against the start:  10:07 is after 10:05  → the edit is newer: test 1 counts as changed
```

Here's the decision, as I ran it with Go 1.26.5. Times are minutes past midnight, to keep it short.

```go
package main

import (
	"fmt"
	"strings"
)

// Test is one of QA's tests, as it stands. UpdatedAt moves when it's
// added, changed or restored; a save that changes nothing leaves it.
type Test struct {
	Name      string
	UpdatedAt int // minutes past midnight, to keep the example short
}

// SuiteRun is one run of tests on one revision, kept for good.
type SuiteRun struct {
	Revision  int
	Whole     bool // the whole suite, not one test run alone
	StartedAt int
	Ended     bool
	Passed    map[string]bool // each test's result, by name; absent: none
}

// Gate says whether revision may be published: "" if it may, or why not.
// It reads what QA's runs left behind and calls nothing.
func Gate(tests []Test, runs []SuiteRun, revision int) string {
	if len(tests) == 0 {
		return "" // a workflow with no tests publishes as before
	}
	var latest *SuiteRun // the revision's latest run of the whole suite
	for i := range runs {
		if runs[i].Revision == revision && runs[i].Whole {
			latest = &runs[i]
		}
	}
	var failed, changed []string
	for _, t := range tests {
		passed, has := false, false
		if latest != nil {
			passed, has = latest.Passed[t.Name]
		}
		switch {
		case !has || t.UpdatedAt > latest.StartedAt: // no result counts as changed
			changed = append(changed, t.Name)
		case !passed:
			failed = append(failed, t.Name)
		}
	}
	switch {
	case latest != nil && !latest.Ended:
		return fmt.Sprintf("the suite is still running on revision %d", revision)
	case len(failed)+len(changed) == 0:
		return "" // no `latest != nil` here: with no run, every test is changed
	case latest == nil:
		return fmt.Sprintf("the suite hasn't run on revision %d", revision)
	}
	var why []string
	if len(failed) > 0 {
		why = append(why, "failed: "+strings.Join(failed, ", "))
	}
	if len(changed) > 0 {
		why = append(why, "changed since: "+strings.Join(changed, ", "))
	}
	return strings.Join(why, "; ")
}

func at(h, m int) int { return h*60 + m }

// verdict writes what Gate said as a person reads it.
func verdict(why string) string {
	if why == "" {
		return "publish"
	}
	return "refused: " + why
}

func main() {
	tests := []Test{{"gold customer", at(9, 0)}, {"no loyalty record", at(9, 5)}, {"unknown id", at(9, 10)}}
	var runs []SuiteRun
	say := func(when string, revision int) {
		fmt.Printf("%-34s %s\n", when, verdict(Gate(tests, runs, revision)))
	}

	fmt.Printf("%-34s %s\n", "a workflow with no tests", verdict(Gate(nil, nil, 7)))
	runs = append(runs, SuiteRun{7, true, at(9, 20), true,
		map[string]bool{"gold customer": true, "no loyalty record": false, "unknown id": true}})
	say("rev 7, after the 09:20 run", 7)
	say("rev 8, saved with the fix", 8)
	runs = append(runs, SuiteRun{8, false, at(9, 40), true, map[string]bool{"no loyalty record": true}})
	say("rev 8, after one test alone", 8)
	runs = append(runs, SuiteRun{8, true, at(9, 50), true,
		map[string]bool{"gold customer": true, "no loyalty record": true, "unknown id": true}})
	say("rev 8, after the 09:50 run", 8)
	tests[2].UpdatedAt = at(10, 0)
	say("rev 8, a test edited at 10:00", 8)
	runs = append(runs, SuiteRun{8, true, at(10, 5), false, map[string]bool{"gold customer": true}})
	say("rev 8, the 10:05 run going", 8)
	runs[len(runs)-1].Ended = true
	runs[len(runs)-1].Passed["no loyalty record"] = true
	runs[len(runs)-1].Passed["unknown id"] = true
	say("rev 8, after the 10:05 run", 8)
	tests = append(tests, Test{"slow upstream", at(10, 30)})
	say("rev 8, a test added at 10:30", 8)
}
```

```
a workflow with no tests           publish
rev 7, after the 09:20 run         refused: failed: no loyalty record
rev 8, saved with the fix          refused: the suite hasn't run on revision 8
rev 8, after one test alone        refused: the suite hasn't run on revision 8
rev 8, after the 09:50 run         publish
rev 8, a test edited at 10:00      refused: changed since: unknown id
rev 8, the 10:05 run going         refused: the suite is still running on revision 8
rev 8, after the 10:05 run         publish
rev 8, a test added at 10:30       refused: changed since: slow upstream
```

Read it as QA's week, compressed into a morning. Revision 8 is refused until a *whole* run passes:
the 09:40 run of one test alone changes nothing. The 09:50 pass stops counting the moment a test is
edited at 10:00, though the revision didn't change at all. And the last line is the rule doing
double duty: `slow upstream` has no result in the 10:05 run, so it's changed, by the same branch
that makes a suite that never ran refuse.

Look at the comment on the line that lets a revision through. The obvious guard, "and there was a
run", isn't there, and doesn't need to be: with no run, no test has a result, so every test is
changed and the line can't be reached with an empty list. §13.8 is about how that was found.

The other three languages print the same nine lines.

<details><summary>Rust</summary>

Standard library only, built with rustc 1.98.1 and `--edition 2024`, clean under clippy and
rustfmt.

```rust
use std::collections::HashMap;

/// One of QA's tests, as it stands. `updated_at` moves when it's added,
/// changed or restored; a save that changes nothing leaves it.
struct Test {
    name: &'static str,
    updated_at: u32, // minutes past midnight, to keep the example short
}

/// One run of tests on one revision, kept for good.
struct SuiteRun {
    revision: u32,
    whole: bool, // the whole suite, not one test run alone
    started_at: u32,
    ended: bool,
    passed: HashMap<&'static str, bool>, // each test's result; absent: none
}

/// Whether `revision` may be published: `None` if it may, or why not.
/// It reads what QA's runs left behind and calls nothing.
fn gate(tests: &[Test], runs: &[SuiteRun], revision: u32) -> Option<String> {
    if tests.is_empty() {
        return None; // a workflow with no tests publishes as before
    }
    // The revision's latest run of the whole suite.
    let latest = runs.iter().rfind(|r| r.revision == revision && r.whole);
    let (mut failed, mut changed) = (Vec::new(), Vec::new());
    for t in tests {
        let result = latest.and_then(|r| r.passed.get(t.name).map(|&p| (r, p)));
        match result {
            // No result counts as changed.
            None => changed.push(t.name),
            Some((r, _)) if t.updated_at > r.started_at => changed.push(t.name),
            Some((_, false)) => failed.push(t.name),
            Some((_, true)) => {}
        }
    }
    match latest {
        Some(r) if !r.ended => {
            return Some(format!("the suite is still running on revision {revision}"));
        }
        // No `latest.is_some()` here: with no run, every test is changed.
        _ if failed.is_empty() && changed.is_empty() => return None,
        None => return Some(format!("the suite hasn't run on revision {revision}")),
        _ => {}
    }
    let mut why = Vec::new();
    if !failed.is_empty() {
        why.push(format!("failed: {}", failed.join(", ")));
    }
    if !changed.is_empty() {
        why.push(format!("changed since: {}", changed.join(", ")));
    }
    Some(why.join("; "))
}

fn at(h: u32, m: u32) -> u32 {
    h * 60 + m
}

/// What `gate` said, as a person reads it.
fn verdict(why: Option<String>) -> String {
    why.map_or("publish".into(), |w| format!("refused: {w}"))
}

fn run(
    revision: u32,
    whole: bool,
    started_at: u32,
    ended: bool,
    passed: &[(&'static str, bool)],
) -> SuiteRun {
    let passed = passed.iter().copied().collect();
    SuiteRun {
        revision,
        whole,
        started_at,
        ended,
        passed,
    }
}

fn main() {
    let (g, n, u) = ("gold customer", "no loyalty record", "unknown id");
    let mut tests = vec![
        Test {
            name: g,
            updated_at: at(9, 0),
        },
        Test {
            name: n,
            updated_at: at(9, 5),
        },
        Test {
            name: u,
            updated_at: at(9, 10),
        },
    ];
    let mut runs: Vec<SuiteRun> = Vec::new();
    let say = |when: &str, tests: &[Test], runs: &[SuiteRun], revision| {
        println!("{when:<34} {}", verdict(gate(tests, runs, revision)));
    };

    say("a workflow with no tests", &[], &[], 7);
    runs.push(run(
        7,
        true,
        at(9, 20),
        true,
        &[(g, true), (n, false), (u, true)],
    ));
    say("rev 7, after the 09:20 run", &tests, &runs, 7);
    say("rev 8, saved with the fix", &tests, &runs, 8);
    runs.push(run(8, false, at(9, 40), true, &[(n, true)]));
    say("rev 8, after one test alone", &tests, &runs, 8);
    runs.push(run(
        8,
        true,
        at(9, 50),
        true,
        &[(g, true), (n, true), (u, true)],
    ));
    say("rev 8, after the 09:50 run", &tests, &runs, 8);
    tests[2].updated_at = at(10, 0);
    say("rev 8, a test edited at 10:00", &tests, &runs, 8);
    runs.push(run(8, true, at(10, 5), false, &[(g, true)]));
    say("rev 8, the 10:05 run going", &tests, &runs, 8);
    let last = runs.last_mut().unwrap();
    last.ended = true;
    last.passed.extend([(n, true), (u, true)]);
    say("rev 8, after the 10:05 run", &tests, &runs, 8);
    tests.push(Test {
        name: "slow upstream",
        updated_at: at(10, 30),
    });
    say("rev 8, a test added at 10:30", &tests, &runs, 8);
}
```

`Iterator::rfind` walks from the back, so it finds the latest matching run without a loop that
overwrites a variable.

</details>

<details><summary>C++</summary>

C++20 and the standard library only, built with Apple clang 21 and
`-std=c++20 -Wall -Wextra -Wpedantic`, no warnings, and run clean under
`-fsanitize=address,undefined`.

```cpp
#include <cstdio>
#include <map>
#include <optional>
#include <string>
#include <vector>

// One of QA's tests, as it stands. updated_at moves when it's added,
// changed or restored; a save that changes nothing leaves it.
struct Test {
    std::string name;
    int updated_at; // minutes past midnight, to keep the example short
};

// One run of tests on one revision, kept for good.
struct SuiteRun {
    int revision;
    bool whole; // the whole suite, not one test run alone
    int started_at;
    bool ended;
    std::map<std::string, bool> passed; // each test's result; absent: none
};

std::string join(const std::vector<std::string>& names) {
    std::string out;
    for (const auto& n : names) out += (out.empty() ? "" : ", ") + n;
    return out;
}

// Whether revision may be published: nullopt if it may, or why not.
// It reads what QA's runs left behind and calls nothing.
std::optional<std::string> gate(const std::vector<Test>& tests,
                                const std::vector<SuiteRun>& runs, int revision) {
    if (tests.empty()) return std::nullopt; // no tests: publishes as before
    const SuiteRun* latest = nullptr;       // the latest run of the whole suite
    for (const auto& r : runs)
        if (r.revision == revision && r.whole) latest = &r;
    std::vector<std::string> failed, changed;
    for (const auto& t : tests) {
        const bool* passed = nullptr; // its result in that run, if it has one
        if (latest)
            if (auto it = latest->passed.find(t.name); it != latest->passed.end()) passed = &it->second;
        if (!passed || t.updated_at > latest->started_at) // no result counts as changed
            changed.push_back(t.name);
        else if (!*passed)
            failed.push_back(t.name);
    }
    const std::string rev = std::to_string(revision);
    if (latest && !latest->ended) return "the suite is still running on revision " + rev;
    // No `latest &&` here: with no run, every test is changed.
    if (failed.empty() && changed.empty()) return std::nullopt;
    if (!latest) return "the suite hasn't run on revision " + rev;
    std::string why;
    if (!failed.empty()) why = "failed: " + join(failed);
    if (!changed.empty()) why += (why.empty() ? "" : "; ") + std::string("changed since: ") + join(changed);
    return why;
}

int at(int h, int m) { return h * 60 + m; }

// What gate said, as a person reads it.
std::string verdict(const std::optional<std::string>& why) {
    return why ? "refused: " + *why : "publish";
}

int main() {
    std::vector<Test> tests{
        {"gold customer", at(9, 0)}, {"no loyalty record", at(9, 5)}, {"unknown id", at(9, 10)}};
    std::vector<SuiteRun> runs;
    auto say = [&](const char* when, int revision) {
        std::printf("%-34s %s\n", when, verdict(gate(tests, runs, revision)).c_str());
    };

    std::printf("%-34s %s\n", "a workflow with no tests", verdict(gate({}, {}, 7)).c_str());
    runs.push_back({7, true, at(9, 20), true,
                    {{"gold customer", true}, {"no loyalty record", false}, {"unknown id", true}}});
    say("rev 7, after the 09:20 run", 7);
    say("rev 8, saved with the fix", 8);
    runs.push_back({8, false, at(9, 40), true, {{"no loyalty record", true}}});
    say("rev 8, after one test alone", 8);
    runs.push_back({8, true, at(9, 50), true,
                    {{"gold customer", true}, {"no loyalty record", true}, {"unknown id", true}}});
    say("rev 8, after the 09:50 run", 8);
    tests[2].updated_at = at(10, 0);
    say("rev 8, a test edited at 10:00", 8);
    runs.push_back({8, true, at(10, 5), false, {{"gold customer", true}}});
    say("rev 8, the 10:05 run going", 8);
    runs.back().ended = true;
    runs.back().passed.insert({{"no loyalty record", true}, {"unknown id", true}});
    say("rev 8, after the 10:05 run", 8);
    tests.push_back({"slow upstream", at(10, 30)});
    say("rev 8, a test added at 10:30", 8);
}
```

`latest` is a pointer into `runs`, which is safe only because nothing is pushed onto `runs` while
`gate` runs: a `push_back` that reallocates would leave it dangling.

</details>

<details><summary>JavaScript</summary>

An ES module, run with Node 26.7.0, no packages, formatted with Prettier 3.9.10.
`Array.prototype.findLast` finds the latest matching run.

```js
// A test is { name, updatedAt }: updatedAt moves when it's added, changed or
// restored, and a save that changes nothing leaves it. Times are minutes
// past midnight, to keep the example short.
// A suite run is { revision, whole, startedAt, ended, passed }, where whole
// means the whole suite, not one test run alone, and passed maps each
// test's name to its result: absent, none.

// gate says whether revision may be published: null if it may, or why not.
// It reads what QA's runs left behind and calls nothing.
function gate(tests, runs, revision) {
  if (tests.length === 0) return null; // no tests: publishes as before
  // The revision's latest run of the whole suite.
  const latest = runs.findLast((r) => r.revision === revision && r.whole);
  const failed = [];
  const changed = [];
  for (const t of tests) {
    const passed = latest?.passed.get(t.name); // undefined: no result
    // No result counts as changed.
    if (passed === undefined || t.updatedAt > latest.startedAt)
      changed.push(t.name);
    else if (!passed) failed.push(t.name);
  }
  if (latest && !latest.ended)
    return `the suite is still running on revision ${revision}`;
  // No `latest &&` here: with no run, every test is changed.
  if (failed.length + changed.length === 0) return null;
  if (!latest) return `the suite hasn't run on revision ${revision}`;
  const why = [];
  if (failed.length > 0) why.push(`failed: ${failed.join(", ")}`);
  if (changed.length > 0) why.push(`changed since: ${changed.join(", ")}`);
  return why.join("; ");
}

const at = (h, m) => h * 60 + m;
const verdict = (why) => (why === null ? "publish" : `refused: ${why}`);
const run = (revision, whole, startedAt, ended, passed) => ({
  revision,
  whole,
  startedAt,
  ended,
  passed: new Map(Object.entries(passed)),
});

const tests = [
  { name: "gold customer", updatedAt: at(9, 0) },
  { name: "no loyalty record", updatedAt: at(9, 5) },
  { name: "unknown id", updatedAt: at(9, 10) },
];
const runs = [];
const say = (when, revision) =>
  console.log(`${when.padEnd(34)} ${verdict(gate(tests, runs, revision))}`);

console.log(
  `${"a workflow with no tests".padEnd(34)} ${verdict(gate([], [], 7))}`,
);
runs.push(
  run(7, true, at(9, 20), true, {
    "gold customer": true,
    "no loyalty record": false,
    "unknown id": true,
  }),
);
say("rev 7, after the 09:20 run", 7);
say("rev 8, saved with the fix", 8);
runs.push(run(8, false, at(9, 40), true, { "no loyalty record": true }));
say("rev 8, after one test alone", 8);
runs.push(
  run(8, true, at(9, 50), true, {
    "gold customer": true,
    "no loyalty record": true,
    "unknown id": true,
  }),
);
say("rev 8, after the 09:50 run", 8);
tests[2].updatedAt = at(10, 0);
say("rev 8, a test edited at 10:00", 8);
runs.push(run(8, true, at(10, 5), false, { "gold customer": true }));
say("rev 8, the 10:05 run going", 8);
const last = runs.at(-1);
last.ended = true;
last.passed.set("no loyalty record", true).set("unknown id", true);
say("rev 8, after the 10:05 run", 8);
tests.push({ name: "slow upstream", updatedAt: at(10, 30) });
say("rev 8, a test added at 10:30", 8);
```

`latest?.passed.get(...)` is `undefined` both when there's no run and when the test has no result
in it, which is the rule's two cases in one expression.

</details>

### In SQL, one query, inside the publish

In a database the same decision is one left join: every test in use, joined to its result in the
revision's latest whole run, with `changed` worked out per row. I ran this in SQLite 3.51.0:

```sql
CREATE TABLE tests (id INTEGER PRIMARY KEY, name TEXT, updated_at INTEGER, archived_at INTEGER);
CREATE TABLE suite_runs (id INTEGER PRIMARY KEY, revision INTEGER, whole BOOLEAN, started_at INTEGER, status TEXT);
CREATE TABLE test_results (suite_run_id INTEGER, test_id INTEGER, status TEXT);

INSERT INTO tests VALUES (1, 'gold customer', 540, NULL), (2, 'no loyalty record', 545, NULL),
  (3, 'unknown id', 600, NULL), (4, 'slow upstream', 630, NULL), (5, 'old one', 500, 520);
INSERT INTO suite_runs VALUES (1, 8, 1, 590, 'passed'), (2, 8, 0, 610, 'passed');
INSERT INTO test_results VALUES (1, 1, 'passed'), (1, 2, 'passed'), (1, 3, 'passed'), (2, 4, 'passed');

-- Each test in use, its status in the revision's latest whole run, and
-- whether it changed since that run started. No result counts as changed.
SELECT t.name, COALESCE(r.status, '') AS status,
       (t.updated_at > l.started_at OR r.test_id IS NULL) AS changed
FROM tests t
LEFT JOIN (SELECT id, started_at FROM suite_runs
           WHERE revision = 8 AND whole ORDER BY id DESC LIMIT 1) l ON true
LEFT JOIN test_results r ON r.suite_run_id = l.id AND r.test_id = t.id
WHERE t.archived_at IS NULL
ORDER BY t.id;
```

```
name               status  changed
-----------------  ------  -------
gold customer      passed  0
no loyalty record  passed  0
unknown id         passed  1
slow upstream              1
```

`unknown id` was edited at 600, after the run started at 590. `slow upstream` passed, but only in
run 2, a run of one test alone, so it has no result in run 1. The archived test isn't in use.
Asked about a revision with no whole run, every row says `changed` is 1, and the reason is worth
seeing: `l.started_at` is `NULL`, `t.updated_at > NULL` is `NULL`, and `NULL OR TRUE` is `TRUE`.
The `r.test_id IS NULL` term is what makes "never ran" come out as changed. The query leaves out
one thing the Go version has: the gate also reads the run's status, to refuse a run still going.

The publish runs this inside its own transaction, the one that writes the published revision, so
what it read and what it published are one decision, as
[12 §12.4](12-retiring-what-others-still-use.md#124-check-then-act)'s check is. And it calls
nothing: no upstream is contacted at Publish.

There's a second way to know a test changed, which the suite run's copies (§13.7) make possible:
compare the copy of each test as it ran with the test as it stands. That's exact, ignores an edit
that was undone, and needs no timestamp. It's also a comparison of two JSON documents, with all
the questions about key order that brings; the timestamp is cheaper.

## 13.7 Running a suite

A suite run is a list of real runs and a verdict. Four choices shape it.

**One test after another, in the suite's order.** Not in parallel, for two reasons that are
both about the outside world. Real APIs have rate limits, and a suite of fifty tests fired at
once is a burst QA's environment may refuse. And tests may share QA's data: one creates a loyalty
record, another reads customers. Postman's Collection Runner works in a chosen order too, sending
"some or all of the API requests in a Postman Collection using the Collection Runner, in the order
you choose" ([Postman: collection runs](https://learning.postman.com/docs/collections/running-collections/intro-to-collection-runs/)).
The cost is time: fifty tests at two seconds each is nearly two minutes. A suite run also lives
inside the workflow's share of the server's runs
([05 §5.12](05-calling-urls-you-dont-control.md#512-when-the-url-is-you-loops)), so a busy
workflow's tests wait their turn rather than crowding out its callers.

**Run them all.** Newman, Postman's command-line runner, has the other choice as a flag:
`--bail`, "Specify whether or not to stop a collection run on encountering the first test script
error" ([Newman](https://github.com/postmanlabs/newman)). Stopping early is quicker; running all
of them tells QA everything that's wrong in one go, which is what a sign-off needs.

**Each test is a run, kept.** A test's run is recorded like any other
([file 08](08-recording-a-run-and-following-it-live.md)), marked as started by a test, masked, and
opened like any run, so a failed check leads to the step that went wrong. A test that couldn't run
says why: the revision has problems, the workflow's share of runs is in use, or the server
stopped. That fails the suite run, because a test that didn't run didn't pass.

**Stopped cleanly, and marked on restart.** A server shutting down interrupts the suite run it's
working on and records it as interrupted. A server that died couldn't, so at start-up it marks
any suite run still marked running as interrupted, the same sweep as
[08 §8.4](08-recording-a-run-and-following-it-live.md#84-runs-a-crash-interrupts)'s, with the
same condition: it's safe only when no other server is still running it.

### Kept for good, with a copy of each test

A suite run is kept for good, and it keeps a **copy of each test as it ran**: its input and its
checks, beside the result and what each check found. Without the copy, a result says "passed" next
to a test that has since been edited, and the history shows the new checks passing on a day they
never ran. With it, what was shown passing stays what passed. This is the beside design's answer
to the last row of §13.3's table: the tests don't travel with the revision, so the run has to
carry them.

## 13.8 Testing the tests

The gate, the checks and the runner are code, with tests of their own, and those tests pass. That
says nothing about whether they'd fail if the code were wrong. Coverage doesn't answer it either.
PIT, a mutation testing system "for Java and the jvm", puts it in two sentences: "Traditional test
coverage (i.e line, statement, branch, etc.) measures only which code is executed by your tests. It
does not check that your tests are actually able to detect faults in the executed code"
([pitest.org](https://pitest.org/)).

**Mutation testing** answers it by breaking the code on purpose. Jia and Harman's survey describes
it: faults "are deliberately seeded into the original program, by simple syntactic changes, to
create a set of faulty programs called mutants, each containing a different syntactic change". Each
mutant is run against the tests. "If the result of running p′ is different from the result of
running p for any test case in T, then the mutant p′ is said to be 'killed', otherwise it is said
to have 'survived'"
([Jia and Harman, IEEE TSE 37(5), 2011](https://doi.org/10.1109/TSE.2010.62); quoted from a copy of
the paper in the journal's format). Flip a `>` to `>=`, delete a line, return early: if the tests
still pass, they weren't checking that line.

A survivor is one of two things.

- **A missing test.** The mutant behaves differently, and no test looked. Write the test.
- **An equivalent mutant.** The mutant can't behave differently: "there are some mutants that can
  never be killed, because they always produce the same output as the original program. These
  mutants are called Equivalent Mutants." And there's no general way to sort them out:
  "Automatically detecting all equivalent mutants is impossible [35], [187], because program
  equivalence is undecidable. The equivalent mutant problem has been a barrier that prevents
  Mutation Testing from being more widely used."

That's why the survey's **mutation score** leaves them out: it "is the ratio of the number of
killed mutants over the total number of non-equivalent mutants."

> **Teacher's aside.** People treat an equivalent mutant as noise to filter. In code you wrote
> yourself it's often a finding: if deleting a condition can't change anything observable, the
> condition is redundant, and the fix is to delete it. A survivor is a question, "which test is
> missing, or which line is?", and both answers improve the code.

```mermaid
flowchart TD
    MUT["<b>a mutant</b>: one small change<br/><i>flip a &gt; to &gt;=, delete a line,<br/>return early</i>"] --> PASS{"do the tests<br/>still pass?"}
    PASS -->|"no"| KILLED["<b>killed</b><br/>some test's result differs"]
    PASS -->|"yes"| SURV{"<b>survived</b><br/>can the mutant<br/>behave differently?"}
    SURV -->|"yes"| MISSING["<b>a missing test</b><br/>write it"]
    SURV -->|"no"| EQUIV["<b>an equivalent mutant</b><br/>left out of the mutation score<br/><i>in code you wrote, often<br/>a redundant line: delete it</i>"]
    SURV -.-> UNDEC["no general way to sort them:<br/>program equivalence is undecidable"]

    style SURV fill:#3a2410,stroke:#ffb703,color:#ffd6a5
    style EQUIV fill:#1b4332,stroke:#95d5b2,color:#fff
```

### Twenty-nine mutations

When I mutation-tested one implementation of this chapter's design, across the gate, the check
compiler, the API and the editor, I made 29 mutations, and 25 were killed at first.

- **One was equivalent.** The gate's pass condition began with "and there was a suite run",
  `ran && …`. Removing it changed nothing, because with no run every test has no result, and no
  result counts as changed, so the condition was a second check of the same thing. It was deleted,
  and §13.6's comment marks the place.
- **A header path in mixed case.** Removing the lower-casing of a header's name, the
  `strings.ToLower` in §13.4's `pathOf`, survived: every test typed `headers.content-type`. A user
  who types `headers.Content-Type`, as Go's `CanonicalHeaderKey` writes it, would get a check that
  finds nothing. The test added types it in mixed case.
- **A name limit ten times too loose.** A test's name is limited to 200 characters; no test sent
  more, so a limit made ten times looser survived. The test added sends 201.
- **"Run this test" not saving first.** The editor saves a changed test before running it alone.
  Skipping the save survived, because no test edited a test and then ran it; so QA would have seen
  the old checks run and taken it for the new ones.

The score went from 25 of 28 non-equivalent mutants, about 89%, to 28 of 28: the three tests killed
their mutants, and deleting the redundant condition took the equivalent one out of existence.
Counted over all 29, the score could never have reached 100% while the redundant line stayed,
which is the practical reason the survey's definition leaves equivalent mutants out of the
denominator.

What this doesn't say: 29 mutations are a sample, not a proof. A tool that applies every mutation
operator everywhere would make many more, and many more equivalent ones to sort out by hand, which
is the barrier the survey names.

## 13.9 A showcase that can't drift

A last, small idea from the same work. A product with many features wants a **showcase**: a script
that fills a fresh install with one of everything, so each feature can be tried at once, or shown.
Two rules keep one honest.

- **Through the public API.** A seed written as database inserts can make states the product can't
  reach: rows its validation would refuse, or history its own code records in the same transaction
  as the change ([12 §12.9](12-retiring-what-others-still-use.md#129-keeping-what-happened)). A
  seed that goes through the API is one more client, and gets exactly what any client would.
- **Run it in the browser test suite, and make it check itself.** The script asserts its own
  outcomes as it goes ("the served workflow answers 200", "this list now shows four items") and
  throws when one doesn't turn out, with what it expected. The browser tests run it against their
  fresh database and then open what it made. When the product changes and the showcase doesn't,
  the build fails, instead of someone discovering it in front of an audience.

## 13.10 What this doesn't settle

**A pass is about its moment.** The gate reads a past result. The CRM can change an hour after QA's
suite passed, and Publish will still say "tested". Re-running the suite when something a workflow
uses changes is the cure; doing it automatically, or asking for it in a list of what changed, is a
next step this design doesn't take.

**Moving between deployments.** With one deployment per environment, a workflow tested in QA has to
reach production somehow, and nothing here says whether QA's pass travels with it. Until it does, a
production deployment that has tests can only publish after its suite passes against production's
APIs, which may be exactly the writes QA wanted to keep out of production.

**Flaky upstreams.** A live suite fails when QA's environment is down, and that failure looks like
any other. Retrying a failed test once, or marking a test known-flaky, would each hide something.
This design does neither.

**Test data.** QA's tests assume customer 1001 exists. When someone cleans up QA's database, the
suite fails for a reason that has nothing to do with the revision. Postman's answer is to run a
collection over a data file: "When you configure a manual or scheduled collection run, you can
choose to use custom data for each iteration"
([Postman: data files](https://learning.postman.com/docs/collections/running-collections/working-with-data-files/)),
and Newman's `--iteration-data` takes "a data source file (JSON or CSV) to be used for iteration".
Data-driven tests, and fixtures that create what a test needs, are both later.

**CI.** A suite that's started through the API and read until it ends can run from a CI job, but
CI tools want a report in their own format. Newman lists its own: "Inbuilt reporters in newman are:
`cli`, `json`, `junit`, `progress` and `emojitrain`." A JUnit report is the obvious next one.

**Mocking one step.** §13.1's HybridPath: mock the SMS, call the rest for real. It needs its own
answers: where a mock lives (beside the tests, presumably), whether a run with a mocked step can
count for the gate, and how a run record says which of its steps were real.

**Who signs off.** Anyone who can edit tests can make the gate pass, if only by archiving every
test, since a workflow with no tests in use publishes as before. Separating "may write tests" from
"may publish" is a permissions question this design leaves alone.

## Check yourself

1. Pick up §13.6's example after the 10:05 run has ended and revision 8 may publish. (a) QA opens
   `unknown id`, changes nothing, and clicks Save. (b) QA archives `gold customer`. (c) QA restores
   it. What does the gate say after each, and why? (d) A teammate suggests comparing each test's
   `updated_at` with the time its own result was recorded, rather than with the run's start. When
   does that sign off a test that never ran in its current form?
2. Put `latest != nil &&` back into §13.6's pass condition. Which line of the output changes, and
   why? Then name a change elsewhere in `Gate` that would make that condition matter again.
3. QA's test reads `body.loyalty.tier`, and revision 7 renamed it to `body.tier`. Walk through what
   happens when the tests live beside the workflow and QA runs the suite on 7, then when the tests
   live inside each revision. In which design is the rename caught, by whom, and when?
4. A colleague wants Publish to run the suite itself instead of reading the latest run. What does
   that buy, and what does it cost, mechanically: how long Publish takes, what a flaky upstream
   does, where the writes land, and what happens on a production deployment?
5. Using §13.4's output: (a) why does `status equals "200"` fail against a 200? (b) `body.tier
   exists` passes when `tier` is `null`. Which row passes for `null` and fails for `"gold"`, and
   what does it do when `tier` is missing? (c) What does `body.count below 10` report when `count`
   is `"7"`, with and without the `$type` guard, and why is the first better? (d) Delete
   `strings.ToLower` from `pathOf`. Which row's result changes, and what would it report?
6. Of 29 mutations, 25 were killed at first, one was equivalent and three survived. Work out the
   mutation score before and after the three tests were added, by Jia and Harman's definition, and
   then as a share of all 29. Why can the second never reach 100% while the redundant condition
   stays, and what did deleting it do to the count?

(Answers in [15-exercises.md](15-exercises.md).)
