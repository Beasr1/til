#!/bin/sh
# A merge git calls clean that no longer builds: one side moves a block into a new
# function, the other adds a line inside that block. Needs git and Go.
# DIFF_ALGORITHM=myers|patience|minimal|histogram picks the diff the merge uses (ort: histogram).
set -eu
dir=$(mktemp -d)
cd "$dir"
git init -q -b main
git config user.name demo
git config user.email demo@example.invalid

cat > go.mod <<'MOD'
module demo

go 1.21
MOD

# Base: the config is built inline, where the request is in scope.
cat > main.go <<'GO'
package main

import "fmt"

type request struct{ user string }

type config struct {
	verbose bool
	retries int
	user    string
}

func handle(r *request, quiet bool) {
	cfg := &config{
		verbose: !quiet,
		// Same as every other handler.
		retries: 3,
	}
	fmt.Println(cfg)
}

func main() { handle(&request{user: "ana"}, false) }
GO
git add . && git commit -q -m base

# Branch "refactor": move the literal into a helper. The helper never sees r.
git switch -q -c refactor
cat > main.go <<'GO'
package main

import "fmt"

type request struct{ user string }

type config struct {
	verbose bool
	retries int
	user    string
}

func handle(r *request, quiet bool) {
	cfg := newConfig(quiet)
	fmt.Println(cfg)
}

func newConfig(quiet bool) *config {
	return &config{
		verbose: !quiet,
		// Same as every other handler.
		retries: 3,
	}
}

func main() { handle(&request{user: "ana"}, false) }
GO
git commit -q -am "move the config into newConfig"

# Branch "feature", from base: set one more field, from the request.
git switch -q main
git switch -q -c feature
sed -i.bak 's/^\t\tretries: 3,$/&\n\t\tuser:    r.user,/' main.go && rm main.go.bak
git commit -q -am "copy the user onto the config"

echo "== each branch builds on its own"
for b in refactor feature; do git switch -q "$b"; printf '%-9s ' "$b"; go build -o /dev/null . && echo ok; done

echo "== merge feature into refactor (diff-algorithm=${DIFF_ALGORITHM:-histogram})"
git switch -q refactor
git merge -q --no-edit -X diff-algorithm="${DIFF_ALGORITHM:-histogram}" feature && echo "git: merged clean, no conflict"

echo "== where git put the new line"
grep -n -B5 -A2 'r.user' main.go

echo "== go build on the merge result"
go build -o /dev/null . || echo "(exit $?)"
echo "(repo left in $dir)"
