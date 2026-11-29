# Eval sets

The eval sets in the Models view come from the files here, one set per file (`01-numbers.json`, `02-format.json` and so on). The app asks each chosen model every question in turn and grades the answers with the rules written in the set. The rules are simple on purpose: the same answer always gets the same grade, and the app can say why it passed or failed. They can also fail a correct answer worded differently, so the app lets a person change a grade.

After editing, run `node tools/bench.mjs` to check the files and regenerate `console/js/bench-data.js`. `npm test` fails if it is out of date or a set breaks a rule (T-BEN-001, T-BEN-002), and it grades every sample answer to prove the rules can be met (T-CON-027).

## A set

| Field | Meaning |
| --- | --- |
| `id` | The file name without its number, such as `numbers` for `01-numbers.json` |
| `title`, `summary` | Korean and English. Say what the set shows about a model |
| `terms`, `project` | One to four glossary ids, and optionally a project id, shown as links |
| `maxTokens` | Answer length limit, 16 to 512 |
| `system`, `context` | Optional, Korean and English. `context` is put before every question (a sensor log, say) |
| `tools` | `true` to offer the model `set_led` and `read_room`. The test only looks at which tool the model asked for and never runs it |
| `items` | Three to twelve questions |

## A question

| Field | Meaning |
| --- | --- |
| `id`, `ask` | `ask` in Korean and English. The run uses the app's language |
| `example` | A passing answer in each language. Required unless the set uses tools |
| `checks` | One to four rules, all of which must pass |

## Rules

| `t` | Passes when |
| --- | --- |
| `has` | The answer contains one of `any.ko` (or `any.en`). Case and spacing are ignored |
| `not` | The answer contains none of `words` |
| `number` | The first number in the answer is `value`, within `tol`. `1,200` reads as 1200 |
| `json` | The answer holds one JSON object (a code fence around it is fine) with all of `keys` |
| `max` | The answer is at most `chars` characters, or `chars.ko` and `chars.en` |
| `lines` | The answer has exactly `n` non-empty lines |
| `no_number` | The answer contains no digit (for questions where any number would be made up) |
| `tool` | The first tool call is `name`, and each of `args` matches (case ignored; a colour may also be the app's own `#rrggbb`) |
| `no_tool` | The model calls no tool |

Write questions with one clear answer, ask for a short form ("answer with the number only") when a rule reads a number or a word, and add a question whose answer is in the text when you test for "I don't know", so a model that always refuses does not score well.
