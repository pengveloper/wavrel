# Learn: model atlas and glossary

The Learn view in the app and [wavrel.com/learn](https://wavrel.com/learn/) are built from two files here.

- `models.json`: open models, one entry each.
- `terms.json`: the glossary, grouped by category.

After editing, run `node tools/learn.mjs` to check the files and regenerate `console/js/learn-data.js` and the two web pages. `npm test` fails if they are out of date or if the data breaks a rule below (T-LRN-001 to 004).

## A model

| Field | Meaning |
| --- | --- |
| `id`, `name`, `maker`, `released` | `released` is `YYYY-MM`; `maker` is a key of `makers` |
| `params` | Billions of parameters: `total`, and `active` for a mixture of experts or `effective` for models such as Gemma E4B |
| `arch` | `dense`, `moe` or `hybrid` |
| `context` | Optional, in tokens |
| `kinds` | Some of `text`, `image`, `audio`, `video`, `speech`, `embed`, `tools`, `thinking` |
| `license` | `name`, `class` (`open` for Apache 2.0 and MIT only, `conditions`, `limited`) and an optional `url` |
| `ollama` or `how` | An Ollama tag (and the download size in GB if you know it), or one line on how to run it |
| `summary`, `goodFor`, `note` | Korean and English. `note` is what makes the model different or worth noticing |
| `terms`, `projects` | Glossary ids and project ids |
| `sources` | One to three https links on the hosts listed in `tools/learn.mjs` (the desktop app opens the same list) |

Write facts you can point to, set `checked` at the top of the file to the day you checked them, and do not copy text from the sources.

## Whether a model fits

`console/js/fit.js` estimates memory as total parameters × size per parameter (4-bit 0.6 GB, 8-bit 1.07 GB, 16-bit 2 GB) plus 15% and 0.5 GB. At 4 bits, if the Ollama file is smaller than that (a model that ships in 4 bits), the file size is used. A model fits when the estimate is within graphics memory, runs split when it is within graphics memory plus three quarters of system memory, and is too big otherwise. Long chats need more memory than this.

## A term

`id`, `cat` (a key of `categories`), `level` (`basic` or `deeper`), `ko` and `en` names, `short` and `long` explanations, and optionally `example`, `compare` (another term and how they differ), `related` (up to six terms), `try` (one of `view`, `project` or `model`) and `more` (a link on a listed host).
