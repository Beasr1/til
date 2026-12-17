# Runnable check for file 04 §4.4

The carried-line case from [file 04 §4.4](../../04-conflicts-git-cannot-see.md#a-line-carried-into-a-function-that-cant-see-its-variable):
one branch moves a struct literal into a helper, the other adds a field inside it, and git merges
them cleanly into code that doesn't build.

## Run it

```sh
sh run.sh                          # needs git and Go; works in a fresh temporary repo
DIFF_ALGORITHM=myers sh run.sh     # or patience, minimal; the default is histogram
```

The script prints the path of the repo it made, so you can `cd` there and look around:
`git log --graph --oneline --all`, `git diff HEAD^1 HEAD`.

## What you should see

Measured with git 2.50.1 and Go 1.26.5, in December 2026. All four algorithms gave the same result.

```
== each branch builds on its own
refactor  ok
feature   ok
== merge feature into refactor (diff-algorithm=histogram)
Auto-merging main.go
git: merged clean, no conflict
== where git put the new line
18-func newConfig(quiet bool) *config {
19-	return &config{
20-		verbose: !quiet,
21-		// Same as every other handler.
22-		retries: 3,
23:		user:    r.user,
24-	}
25-}
== go build on the merge result
# demo
./main.go:23:12: undefined: r
(exit 1)
```
