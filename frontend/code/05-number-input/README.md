# Runnable checks for file 05 §5.3

The measurements behind [file 05 §5.3](../../05-forms-and-no-value.md#53-numeric-inputs-hold-text-until-you-commit),
as scripts you can run and change. Each one drives a real browser with
[Playwright](https://playwright.dev/docs/api/class-browsertype), except the Zod one, which runs in Node.

## Run it

```sh
cd frontend/code/05-number-input
npm install
npx playwright install chromium   # once; or set CHROMIUM_PATH to a Chromium you already have
npm run all
```

| Script | Shows | Section |
|---|---|---|
| `npm run bad-input` | What a number input reports for typed and pasted text: `value`, `validity.badInput`, `validity.rangeOverflow`, and where the arrow keys stop | §5.3, the table of what Chromium reported |
| `npm run react-sync` | Three ways to control the same number input in React ([field.jsx](field.jsx)), with `12-44` typed into each | §5.3, Keeping `type="number"` |
| `npm run zod-nan` | What Zod 3 and Zod 4 say about `NaN`, with and without a custom message | §5.3, the Zod 4 warning |

Knobs:

| Variable | Does | Example |
|---|---|---|
| `BROWSER` | `chromium` (default), `firefox` or `webkit`. Install the engine first with `npx playwright install firefox` | `BROWSER=firefox npm run bad-input` |
| `CHROMIUM_PATH` | Use a Chromium already on disk instead of Playwright's download | `CHROMIUM_PATH=/path/to/chrome npm run all` |
| `TEXT` | What `react-sync` types into each input (default `12-44`) | `TEXT=5-1 npm run react-sync` |

To see React 18, `npm install react@18 react-dom@18` and run `react-sync` again. The result was the same
with 18.3.1.

The dependencies are pinned to the versions the chapter quotes. `zod3` is Zod 3, installed under an
alias only to show its message option next to Zod 4's. `npm audit` flags it for a memory-exhaustion
advisory about validating very large collections, which these scripts never do.

## What you should see

Measured with Chromium 156.0.8078.4, React 19.3.1, Zod 3.25.76 and 4.6.7, Node 26, in December 2026.
A different browser or version may differ; that difference is worth knowing.

`npm run bad-input` (typed and pasted give the same row, so one of each is shown):

```
text       value    badInput  rangeUnderflow  rangeOverflow
""         ""       false     false           false
"   "      ""       false     false           false     ← spaces dropped as typed
"abc"      ""       false     false           false     ← letters dropped as typed
"abc5"     "5"      false     false           false
" 85 "     "85"     false     false           false
"1e3"      "1e3"    false     false           true      ← 1000, over max="100"
"-5"       "-5"     false     true            false     ← under min="1", and still the value
"150"      "150"    false     false           true      ← over max="100", and still the value
"12-44"    ""       true      false           false     ← in the box, not a number
ArrowUp at 100 with max="100" leaves "100"
```

`npm run react-sync`:

```
input           bad text still in box   value now   form value
empty-as-null   true                    ""          null
nan-raw         false                   "44"        44
nan-masked      true                    ""          NaN
Console errors and warnings:
  Received NaN for the `%s` attribute. If this is expected, cast the value to a string. value
  The specified value "NaN" cannot be parsed, or is out of range.
```

`npm run zod-nan`:

```
zod  schema                                               message for NaN
3    z.number()                                           Expected number, received nan
3    z.number({ invalid_type_error: 'Whole number, please' })   Whole number, please
4    z.number()                                           Invalid input: expected number, received NaN
4    z.number({ invalid_type_error: 'Whole number, please' })   Invalid input: expected number, received NaN
4    z.number({ error: 'Whole number, please' })          Whole number, please
```
