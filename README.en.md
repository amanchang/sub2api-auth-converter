# Sub2API Auth Converter

[繁體中文](README.md) ｜ [简体中文](README.zh-CN.md) ｜ **English**

🌐 **Online converter (no install, data never leaves your browser)**: <https://amanchang.github.io/sub2api-auth-converter/>

![version](https://img.shields.io/badge/version-2.0.0-blue)
![node](https://img.shields.io/badge/node-18%2B-339933)
![deps](https://img.shields.io/badge/dependencies-0-brightgreen)
![license](https://img.shields.io/badge/license-MIT-green)

Convert account authorization ("auth") exports of many different shapes into **JSON that the Sub2API dashboard can import directly**.

This is a **Codex / Claude skill package**, a standalone Node script, and a client-side online converter page. **Zero third-party dependencies** — Node 18+ is all you need.

> 📖 **This README is written for complete beginners.**
> It does not assume you know OAuth, JWT, or JSON Lines. Every term is explained first, and every part of the program's logic is walked through in plain language.
> If you just want to run it, jump to [30-second start](#30-second-start).

---

## Table of contents

- [Read this first: what does this tool actually do](#read-this-first-what-does-this-tool-actually-do)
- [Terminology, explained (read this if you're new)](#terminology-explained-read-this-if-youre-new)
- [Why this tool exists](#why-this-tool-exists)
- [30-second start](#30-second-start)
- [Installation](#installation)
- [Online page and the shared core](#online-page-and-the-shared-core)
- [Full pipeline diagram](#full-pipeline-diagram)
- [Program logic, walked through](#program-logic-walked-through)
  - [Design rationale: why an intermediate format](#design-rationale-why-an-intermediate-format)
  - [Step 1: find every account record (reading layer)](#step-1-find-every-account-record-reading-layer)
  - [Step 2: flatten nested structures (flattening layer)](#step-2-flatten-nested-structures-flattening-layer)
  - [Step 3: assemble the ten fields (normalization layer)](#step-3-assemble-the-ten-fields-normalization-layer)
  - [Step 4: render into Sub2API's shape (rendering layer)](#step-4-render-into-sub2apis-shape-rendering-layer)
- [Supported input formats (5 shapes)](#supported-input-formats-5-shapes)
- [Two output modes: merged or split](#two-output-modes-merged-or-split)
- [Field mapping](#field-mapping)
- [Command-line options](#command-line-options)
- [Output examples](#output-examples)
- [Safety guardrails](#safety-guardrails)
- [Troubleshooting](#troubleshooting)
- [Verification checklist](#verification-checklist)
- [Doing it by hand vs using this script](#doing-it-by-hand-vs-using-this-script)
- [Glossary](#glossary)
- [Installing as a Codex skill](#installing-as-a-codex-skill)
- [Versioning](#versioning)
- [License](#license)

---

## Read this first: what does this tool actually do

An everyday analogy:

> You have a stack of business cards from different companies. Some are landscape, some portrait, some put the phone number bottom-left, some on the back.
> Now you need to enter all of them into a system that only accepts **one fixed table format**.
>
> This script is the clerk who **copies every card onto the same standard form**.

In technical terms:

```text
messy auth exports  ──►  this script  ──►  standard JSON Sub2API accepts
    (5 shapes)          (one format)              (1 shape)
```

It does **not** touch the network, does **not** modify your source files, and does **not** print tokens to your screen. It does exactly one thing: **format conversion**.

---

## Terminology, explained (read this if you're new)

Skip this if you already know it.

### What is JSON

A text format for describing data:

```json
{
  "email": "user@example.com",
  "type": "codex"
}
```

Curly braces `{}` make an **object**. Square brackets `[]` make an **array** (a list).

### What is a token

A **token** is a temporary pass. You log in once, the system hands you a pass, and afterwards you present the pass instead of your password.

Three kinds appear in this project:

| Name | Plain meaning | Expires? |
|---|---|---|
| `access_token` | The **ticket**. Presented on every API call | Yes, usually hours |
| `refresh_token` | The **exchange voucher**. Trades an expired ticket for a fresh one | Much later, or never |
| `id_token` | The **ID card**. Says who you are (email, name) | Yes |

> ⚠️ All three are as sensitive as your password. **Never paste them anywhere public** (GitHub issues, chat groups, forums).

### What is a JWT (and why the script can "recover" times and emails)

An `access_token` is usually a **JWT**: three strings joined by dots `.`

```text
eyJhbGciOi....  .  eyJzdWIiOiIxMjM0.... .  SflKxwRJSMeKKF2QT4...
   ↑ header            ↑ payload (the point)     ↑ signature
   which algorithm      the actual data          tamper protection
```

**The middle payload segment is Base64-encoded JSON** — meaning **anyone can read it without a password**.

Common claims inside:

| Claim | Meaning |
|---|---|
| `iat` | issued at — when the ticket was created (Unix timestamp) |
| `exp` | expires — when the ticket dies (Unix timestamp) |
| `sub` | subject — the user's unique ID |

**So even when the source file omits "issued at" and "expires at", the script can dig them out of the `access_token` itself.** This is a key design decision, covered in detail in [Step 3](#step-3-assemble-the-ten-fields-normalization-layer).

> 💡 Base64 encoding is **not** encryption. It is just a different way of writing the same bytes, and **anyone can reverse it**.

### What is a Unix timestamp

A large integer: seconds elapsed since 1970-01-01 00:00 UTC.

For example `1786291200` is some moment on 2026-08-08. The script converts it into human-readable `2026-08-08T20:00:00+08:00`.

The `+08:00` suffix means **Taipei time** (UTC+8).

### What is JSONL

**JSON Lines** — one JSON object per line, no commas between lines, no surrounding brackets:

```text
{"email":"a@example.com","type":"codex"}
{"email":"b@example.com","type":"codex"}
{"email":"c@example.com","type":"codex"}
```

The benefit is streaming: you can read line by line without loading the whole file. Many exporters use it.

### What is Sub2API

An account-pool dashboard. You import multiple account authorizations and it rotates through them (load balancing).

**Its importer accepts exactly one shape**, which is why this project exists.

---

## Why this tool exists

Auth exports come in wildly inconsistent shapes. You might receive:

| Situation | What you get |
|---|---|
| A colleague | A folder with 200 `.json` files, one account each |
| A tool | One big JSON array `[ {...}, {...} ]` |
| A script | A `.jsonl`, one object per line |
| A dashboard | A `.txt` with a heading line, then one JSON per line |
| An exporter | Nested `{ "accounts": [ { "credentials": {...} } ] }` |

But Sub2API's importer wants **one specific object shape** (internally called the `sub2api-data` DataPayload) — **not** a bare JSON array.

### Four traps when editing by hand

1. **Wrong shape** — hand it an array and the import fails, usually with an unhelpful error
2. **Missing fields** — omit `id_token` or `chatgpt_account_id` and the import "succeeds" but the account is unusable
3. **Wrong time format** — no `+08:00` offset, or wrong precision, and the account is treated as already expired
4. **Token leakage** — `cat`-ing a file while debugging writes tokens into your terminal history or screenshots

This script handles all four: **it collapses five input shapes into one intermediate format, then renders that into the shape Sub2API wants.**

---

## 30-second start

### Case 1: I have a pile of accounts and want to import them all at once

```bash
node scripts/cli.mjs --input ./my-auth-exports --mode merged --output ./sub2api.json
```

You get a JSON report; these are the numbers that matter:

```json
{
  "counts": { "seen": 200, "converted": 200, "incomplete": 0 },
  "files_written": 1,
  "output": "./sub2api.json"
}
```

Import `sub2api.json` into the Sub2API dashboard.

### Case 2: I want to test one at a time and confirm the format first

```bash
node scripts/cli.mjs --input ./my-auth-exports --mode split --output-dir ./split-out
```

This produces one file per account, e.g. `./split-out/user@example.com.json`. Test one, then switch to merged for the batch.

### Case 3: I have a known-good older file and want to match its field order

```bash
node scripts/cli.mjs --input ./my-auth-exports --mode merged --output ./sub2api.json --reference ./known-good.json
```

The script reads the first record of `known-good.json` and mirrors its field set and order.

### Case 4: some source records are broken, but I want the good ones now

```bash
node scripts/cli.mjs --input ./my-auth-exports --mode merged --output ./sub2api.json --on-invalid skip
```

The default is `--on-invalid abort` (stop the whole batch on the first unusable record). With `skip`, the broken records are listed in the report's `skipped` array and the good ones are still written.

> **Notes for Windows PowerShell users**
>
> 1. The commands above are single-line, so PowerShell can run them as-is
> 2. If you want to split them, PowerShell's continuation character is a backtick `` ` ``, not `\`
> 3. Make sure `node` is on PATH: `node --version` should print `v18` or newer

---

## Installation

Requirement: **Node 18+**. **No** `npm install` needed (zero third-party dependencies).

### Step 1: check your Node version

```bash
node --version
```

You want `v18.x` or newer. If you do not have Node, grab the LTS build from <https://nodejs.org/>.

### Step 2: clone

```bash
git clone https://github.com/amanchang/sub2api-auth-converter.git
cd sub2api-auth-converter
```

### Step 3: confirm it runs

```bash
node scripts/cli.mjs --help
```

If the options print, you are set.

### Step 4 (optional): run the bundled tests

```bash
node test/run.mjs
```

This compares conversions of `test/fixtures/` (all synthetic fake JWTs, no real credentials) against the expected output in `test/golden/`. All green means your machine behaves exactly like CI.

---

## Online page and the shared core

If you would rather not install anything, open this page:

<https://amanchang.github.io/sub2api-auth-converter/>

### It is literally the same code as the CLI

That is a deliberate design choice. The conversion rules live in **exactly one file**, `docs/core.mjs`, which both the CLI and the page import:

```text
                  docs/core.mjs
        (the only conversion logic: pure functions,
         no fs, no DOM, no network, no process)
                        │
            ┌───────────┴───────────┐
            ▼                       ▼
     scripts/cli.mjs          docs/ui.js
     read・write・report      drag-drop・form・ZIP
            │                       │
            ▼                       ▼
      the CLI contract           GitHub Pages
      described in SKILL.md      for humans
```

So the docs cannot say one thing while the page does another. Change `core.mjs` and both sides change together; the golden-file comparison in CI blocks any unintended behavioural drift.

> 💡 **Why is `core.mjs` under `docs/` instead of `scripts/`?**
> GitHub Pages only serves files under `docs/`. For the page to load the core, the core has to live there.
> The CLI reaches back for it with `import "../docs/core.mjs"`. The path looks slightly odd, but it buys **zero build steps and zero duplicated files** — no webpack/rollup, and no second copy that could drift. It is an intentional trade-off.

### The only two differences between the page and the CLI

| Aspect | CLI | Page |
|---|---|---|
| Unusable record | defaults to `abort` (stop the batch) | defaults to lenient (skip and list the reason) |
| Skip rules (filename contains `sub2api`, etc.) | silently skipped | shown as a hint with an "include anyway" button |

Both are switchable: `--on-invalid skip` on the CLI, the "strict" radio in card ② on the page. **The rules themselves are identical**; only the default differs.

### Privacy

- **Zero outbound requests** once the page has loaded. Verify it yourself in the DevTools Network tab, or simply **go offline before using it**
- No tracking, no cookies, nothing is uploaded anywhere
- **No token value or fragment is ever displayed**; emails of failed records are masked as `b****@example.com`
- `localStorage` holds only your language preference, never file contents

---

## Full pipeline diagram

```text
+---------------------------------------------------------------+
|                        INPUT (--input)                        |
|                                                               |
|  1) folder/            *.json  (one account per file)         |
|  2) accounts.json      JSON array  [ {...}, {...} ]           |
|  3) accounts.jsonl     one JSON object per line               |
|  4) export.txt         heading + one JSON object per line     |
|  5) nested.json        { accounts: [ { credentials: {...} } ]}|
+------------------------------+--------------------------------+
                               |
                               v
                 +-------------------------------+
                 |   parseSource()               |   <-- reading layer
                 |   - folder scan + skip rules  |
                 |   - json / jsonl / text sniff |
                 +---------------+---------------+
                                 |
                                 v
                 +-------------------------------+
                 |   unwrapRecord()              |   <-- flattening layer
                 |   flatten nested export:      |
                 |   context < account < creds   |
                 +---------------+---------------+
                                 |
                                 v
                 +-------------------------------+
                 |   normalizeRecord()           |   <-- normalization layer
                 |                               |
                 |   access_token --> jwt decode |
                 |        iat  --> last_refresh  |
                 |        exp  --> expired       |
                 |   (formatted as +08:00)       |
                 |                               |
                 |   required: access_token,     |
                 |   id_token, account_id, email |
                 |   missing -> invalid report   |
                 +------+-----------------+------+
                        |                 |
        --mode merged   |                 |   --mode split
                        v                 v
      +---------------------------+   +--------------------------+
      |  dataPayload()            |   |  one file per account    |
      |                           |   |                          |
      |  { type: "sub2api-data",  |   |  <email>.json            |
      |    version: 1,            |   |  flat normalized fields  |
      |    exported_at: "...Z",   |   |                          |
      |    proxies: [],           |   +------------+-------------+
      |    accounts: [ ... ] }    |                |
      +-------------+-------------+                |
                    |                              |
                    v                              v
      +---------------------------+   +--------------------------+
      |  sub2api.json             |   |  <output-dir>/*.json     |
      |  for bulk import          |   |  for one-by-one testing  |
      +---------------------------+   +--------------------------+
```

If that looks dense, the next section explains every layer in plain language.

---

## Program logic, walked through

This section is the heart of the README. After reading it you should be able to **modify the script yourself**.

The program is two files: the core `docs/core.mjs` (every conversion rule) plus the thin shell `scripts/cli.mjs` (read, write, report). The core itself has four layers.

### Design rationale: why an intermediate format

The obvious approach is: **for each input format, write code that converts it straight into Sub2API's format**.

```text
❌ Direct conversion (N × M paths)

format A ──────► Sub2API
format B ──────► Sub2API
format C ──────► Sub2API
format D ──────► Sub2API
format E ──────► Sub2API

→ 5 inputs × 2 outputs = 10 conversion routines
→ change one field rule, edit 10 places
```

Written that way, every new input format or output target multiplies the code.

This project uses a **canonical model** instead:

```text
✅ Via an intermediate format (N + M paths)

format A ─┐
format B ─┤
format C ─┼──► [ 10 standard fields ] ─┬──► merged (Sub2API payload)
format D ─┤       canonical model      └──► split  (one file per account)
format E ─┘

→ 5 readers + 2 renderers = 7 routines
→ field rules live in exactly one place (normalizeRecord)
```

**The canonical model is those ten fixed fields** (`DEFAULT_FIELDS` in the code):

```js
export const DEFAULT_FIELDS = [
  "id_token",
  "client_id",
  "access_token",
  "refresh_token",
  "account_id",
  "last_refresh",
  "email",
  "type",
  "expired",
  "password",
];
```

**Three benefits:**

1. **Adding an input format only touches the reading layer** — normalization and rendering stay untouched
2. **Field rules are centralized** — "where do I look for email" is written exactly once
3. **Output targets are cheap to add** — they all consume the same canonical record

This is a well-known pattern, sometimes called **Hub-and-Spoke**, sometimes **Canonical Data Model**. It applies to any many-to-many conversion problem.

---

### Step 1: find every account record (reading layer)

**Functions involved**: `loadRecords()` (in `cli.mjs`) → `detectSkipHint()` → `parseSource()` → `expandTopLevel()`

#### In plain language

You pass `--input` a path. It might be:

- **a folder** → scan every `.json` inside it
- **a file** → decide whether it is JSON, JSONL, or a text export with a heading

#### The logic

```text
Is --input a folder?
  │
  ├─ yes → scan *.json (sorted, so results are stable)
  │        │
  │        ├─ filename contains "sub2api"?    → skip (that's an output file)
  │        ├─ filename starts with "combined_"? → skip (that's an aggregate)
  │        ├─ file starts with "["?            → skip (array aggregate, avoids double counting)
  │        └─ otherwise → hand to parseSource()
  │
  └─ no → hand straight to parseSource()
```

#### Why those three skip rules matter (the most common beginner trap)

Suppose your folder looks like this:

```text
my-auth-exports/
├── a@example.com.json      ← single account
├── b@example.com.json      ← single account
├── c@example.com.json      ← single account
├── combined_all.json       ← aggregate of the three above (array)
└── sub2api.json            ← output from the last run
```

**Without** the skip rules the script would:

- read a, b, c (3 records)
- read a, b, c again from `combined_all.json` (3 more)
- read a, b, c again from `sub2api.json` (3 more)

3 accounts become **9 duplicates**.

So these rules are not fussiness — they stop the tool **from eating its own output**. Every folder-scanning tool has to solve this.

#### `parseSource()`: how the format is detected

```text
read the whole file as text (then strip a leading \uFEFF, i.e. the BOM)
  │
  ├─ empty file? → return an empty list
  │
  ├─ try JSON.parse() on the whole file
  │    │
  │    ├─ success → hand to expandTopLevel() to decide how to expand
  │    │
  │    └─ failure (SyntaxError) → probably JSONL or a text export
  │         │
  │         └─ scan line by line
  │              ├─ line does not start with "{" → skip (heading, blank, separator)
  │              └─ it does → JSON.parse(line); on failure, error out naming the file
```

**Design principle: try the strictest interpretation first, fall back only on failure.** This is called **sniffing**.

It means the user never has to tell the script "this one is JSONL" — the script works it out.

> 💡 What is a BOM?
> Some Windows programs prepend three invisible bytes (a BOM) when saving UTF-8.
> Once read, that becomes a `\uFEFF` character and `JSON.parse()` fails outright. The core's `stripBom()` removes it with `text.replace(/^\uFEFF/, "")` — the JavaScript equivalent of Python's `utf-8-sig`.

#### `expandTopLevel()`: what to do when the top level is an object

Once the file parses, the top level could be:

| Top-level shape | Handling |
|---|---|
| Array `[...]` | Treated as multiple records |
| Object with `accounts` of length > 1 | **Multi-account export** — split into records, wrapping outer fields as `_export_context` that travels along |
| Object with `data` or `items` as an array | Treated as multiple records |
| Any other object | Treated as a single record |

**Why keep `_export_context`?**

Because multi-account exports often hoist shared fields to the outer level:

```json
{
  "client_id": "shared-client-id",      ← shared, written once
  "type": "codex",                       ← shared
  "accounts": [
    { "email": "a@example.com", "access_token": "..." },
    { "email": "b@example.com", "access_token": "..." }
  ]
}
```

If you only pull out `accounts`, every record loses `client_id` and `type`. So the outer fields are stashed as `_export_context` and merged back in the next layer.

---

### Step 2: flatten nested structures (flattening layer)

**Function**: `unwrapRecord()`

#### In plain language

At this point a record may still be "a box inside a box". This layer **opens every box and lays the contents out flat**.

#### Three cases

**Case A: a split record carrying `_export_context`**

```js
const merged = Object.assign({}, context);  // 1. start with the outermost shared fields
Object.assign(merged, account);             // 2. overlay the account's own fields
Object.assign(merged, credentials);         // 3. overlay the credentials fields last
```

**`Object.assign()` means "same key wins by overwriting"**. So the precedence is:

```text
credentials  >  account  >  context
(innermost wins)          (outermost loses)
```

**Why that order?** Because the deeper the data sits, the more specific it is to this account. Outer levels are just defaults.

Example:

```text
context:     { "type": "codex",   "client_id": "AAA" }
account:     { "email": "a@x.com", "client_id": "BBB" }
credentials: { "access_token": "eyJ...", "client_id": "CCC" }
                                              ↓
result:      { "type": "codex", "email": "a@x.com",
               "access_token": "eyJ...", "client_id": "CCC" }
                                                       ↑ innermost wins
```

**Case B: an object containing an `accounts` array (first entry only)**

A single-account nested export, e.g. `{ "accounts": [ { "credentials": {...} } ] }`. Same three-level merge.

> ⚠️ This path takes **only `accounts[0]`**. If your file holds several accounts, Step 1's `expandTopLevel()` splits them first (its condition is length > 1). Length exactly 1 is what reaches here.

**Case C: already flat**

Returned unchanged.

#### Guard

```js
if (!record || typeof record !== "object" || Array.isArray(record)) {
  return { ok: false, reasons: ["not_an_object"] };
}
```

If a record is not an object (a string, a number), the core **does not throw**. It marks that one record as invalid with reason `not_an_object` and lets the caller decide.

**Why the change?** Because one core now serves both the CLI and the page:

| Caller | Default | Rationale |
|---|---|---|
| CLI | `abort`: stop the whole batch on the first invalid record and report it | A batch job is either fully correct or the source gets fixed now |
| Page | Skip that record, convert the rest, list the reasons on screen | 3 bad rows out of 500 should not force a full redo |

**The project's stance is unchanged: be loud, never quietly emit half-broken data.** Only the *way* it is loud differs — the CLI aborts with a non-zero exit code, the page lays every failure reason out in a table. Neither silently drops data.

---

### Step 3: assemble the ten fields (normalization layer)

**Function**: `normalizeRecord()`, with helpers `jwtPayload()`, `firstPresent()`, `fmtEpoch()`

This is the **core** of the program.

#### The key helper: `firstPresent()`

```js
function firstPresent(...values) {
  for (const v of values) {
    if (v !== null && v !== undefined && v !== "") return v;
  }
  return "";
}
```

Plain language: **try each source in order, return the first one that has content**. Return an empty string if none do.

Note it treats the empty string `""` as "absent". That matters — many exporters write unfilled fields as `""` rather than omitting them.

#### How each field is resolved

```text
account_id
  ├─ 1. source["account_id"]
  ├─ 2. source["chatgpt_account_id"]
  ├─ 3. source["project_id"]
  └─ 4. source["workspace_id"]
       (different tools, different names, same thing)

email
  ├─ 1. source["email"]
  ├─ 2. source["account_claims_email"]
  └─ 3. from the JWT payload:
        payload["https://api.openai.com/profile"]["email"]
       (yes, a JWT claim key can be a full URL)

last_refresh
  ├─ 1. source["last_refresh"]
  └─ 2. decode iat from the access_token JWT, then format it

expired
  ├─ 1. source["expired"]
  ├─ 2. source["expires_at"]
  └─ 3. decode exp from the access_token JWT, then format it

type
  └─ source["type"], defaulting to "codex"

password
  └─ source["password"], defaulting to "" (OAuth accounts don't need it)
```

#### Why dig times out of the JWT? (an important design choice)

This is the most practically useful trick in the project.

Many exports **simply omit** expiry, giving you only `access_token`. Without this trick those accounts would need manual lookup, or be discarded.

But `access_token` *is* a JWT, and its payload always carries `exp` and `iat` — **the answer is already in the data, it just has to be decoded**.

```js
export function jwtPayload(token) {
  if (typeof token !== "string") return {};
  const parts = token.split(".");
  if (parts.length < 3) return {};              // not a JWT, give up
  try {
    // base64urlToUtf8(): swap - / _ back to + / /, restore padding, then atob()
    const value = JSON.parse(base64urlToUtf8(parts[1]));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};                                  // undecodable -> empty object, keep going
  }
}
```

Three details worth learning:

1. **`parts.length < 3`** — check it looks like a JWT first; do not waste effort parsing something that is not
2. **`"=".repeat((4 - (s.length % 4)) % 4)`** — Base64 length must be a multiple of 4. JWTs strip trailing `=` to stay short, so it has to be restored. That arithmetic reads as "how many more to reach a multiple of 4"
3. **`catch { return {} }`** — a failed JWT decode **must not crash the program**. Returning an empty object lets `firstPresent()` fall through to other sources

> 💡 Why not call `atob()` directly?
> Standard Base64 uses `+` and `/`, both of which have special meaning in URLs.
> JWT uses the URL-safe variant with `-` and `_`, so those must be swapped back to `+`/`/` and the padding restored before `atob()` will accept the string.

#### Time formatting: `fmtEpoch()`

```js
const TAIPEI_OFFSET_SECONDS = 8 * 60 * 60;

export function fmtEpoch(value) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return "";
  const d = new Date((n + TAIPEI_OFFSET_SECONDS) * 1000);   // shift by 8h ourselves
  if (Number.isNaN(d.getTime())) return "";
  const p = (x, w = 2) => String(x).padStart(w, "0");
  return (
    p(d.getUTCFullYear(), 4) + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) +
    "T" + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) +
    "+08:00"                                               // a literal, not computed
  );
}
```

**This is the easiest trap to fall into when porting to the browser.** JavaScript has no equivalent of Python's `astimezone()`; reaching for `getHours()` or `toLocaleString()` makes the output depend on **whatever timezone the visitor happens to be in**. Hence the manual 8-hour shift, the `getUTC*` accessors, and `+08:00` hard-coded as a string.

**Why hard-code Taipei?**

Because using "local time" would make the same input produce different output on different machines. **Output must be reproducible**, otherwise you cannot tell whether a difference between two runs came from the data or from the environment.

Example output: `2026-08-08T20:00:00+08:00`

(Side note: `exported_at` uses UTC `...Z` instead, because that is what Sub2API specifies.)

#### Required-field check

```js
export const REQUIRED_FIELDS = ["access_token", "id_token", "account_id", "email"];

const missing = REQUIRED_FIELDS.filter((key) => !normalized[key]);
if (missing.length) {
  return {
    ok: false,
    reasons: missing.map((key) => "missing_" + key),
    label: source.email || source.name || "<unknown>",
    emailMasked: maskEmail(source.email || ""),
  };
}
```

Note that this **does not throw**. It returns a result object saying "this record is unusable, and here is why". The core's iron rule is: **never abort for a single record**. Whether that should stop the whole batch is the caller's decision — the CLI stops by default, the web page skips and lists.

A record missing any one of these four is unusable:

| Field | Consequence if missing |
|---|---|
| `access_token` | No ticket; API calls are impossible |
| `id_token` | Sub2API rejects the import outright |
| `account_id` | Cannot bind to the dashboard's account entity |
| `email` | Cannot identify the account; split mode also has no filename |

**The trade-off**: there are two reasonable responses to a bad batch — "stop now and force the source to be fixed", or "skip the bad ones, finish the good ones, and hand over a list afterwards". Which is right depends on what you are doing.

> The CLI **aborts the batch** by default: in batch automation, if 3 of 200 accounts are broken you want to know now and fix the source — not receive 197 and discover the gap three days later.
> The web page **skips and reports** by default: hand-converting a 500-record file should not restart from scratch because 3 records are bad.

Both sides run **the same core**; only the default of `options.onInvalid` differs. The CLI can switch to the lenient behaviour with `--on-invalid skip`.

When it does abort, the message names **which email, which file, which record number, and which fields are missing**, so the source can be fixed directly.

---

### Step 4: render into Sub2API's shape (rendering layer)

By now every record is a clean set of ten fields. What happens next depends on the mode.

#### merged mode: `dataPayload()`

It does two things.

**First: wrap the ten flat fields into a Sub2API account object**

```text
canonical (flat)             Sub2API account object (structured)
──────────────────           ─────────────────────────────
email          ─────────────► name
                             platform: "openai"     ← fixed
                             type: "oauth"          ← fixed
access_token   ─────────────► credentials.access_token
id_token       ─────────────► credentials.id_token
account_id     ─────────────► credentials.chatgpt_account_id   ← renamed!
client_id      ─────────────► credentials.client_id
refresh_token  ─────────────► credentials.refresh_token  (omitted if empty)
expired        ─────────────► credentials.expires_at    (omitted if empty)
email          ─────────────► extra.email
                             concurrency: 10        ← fixed
                             priority: 1            ← fixed
                             rate_multiplier: 1     ← fixed
                             auto_pause_on_expired: true  ← fixed
```

Note that `account_id` is **renamed to `chatgpt_account_id`** inside credentials. "Same thing, two names" is the single most common source of noise in cross-system integration, and the reason a mapping table is needed at all.

**Why "omit if empty" matters**

```js
if (item.refresh_token) credentials.refresh_token = item.refresh_token;
if (item.expired) credentials.expires_at = item.expired;
```

Not `credentials.refresh_token = item.refresh_token || ""`.

Because some backends that see `"refresh_token": ""` will try to redeem the empty string and fail, whereas an **absent field** is correctly interpreted as "this account has no refresh token".

**Writing nothing beats writing an empty value.** A genuinely useful integration lesson.

**Second: wrap the outer envelope**

```js
{
  type: "sub2api-data",     // fixed marker the backend keys off
  version: 1,               // format version
  exported_at: "...Z",      // UTC timestamp
  proxies: [],              // proxy list; unused here, always empty
  accounts: [ ... ]         // the account objects above
}
```

> ⚠️ **The most common beginner mistake**: handing the backend the `accounts` array.
> Sub2API wants **the whole envelope object**, not the array inside it. Without the envelope, the import always fails.

#### split mode

No envelope. Ten flat fields written to one file per account, named after the email.

Filenames need sanitizing:

```js
export function safeEmailFilename(email) {
  const s = String(email || "").trim();
  if (!s) return "";                                       // no email -> empty string
  return s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") + ".json";
}
```

That pattern covers the Windows-forbidden characters `< > : " / \ | ? *` plus every control character (`\u0000`–`\u001f`), replacing each with an underscore.

Emails rarely contain those, but **if source data is tainted, this is the last line of defence** against bizarre filenames or path-traversal behaviour.

Returning an empty string instead of throwing upholds the core's iron rule: **never abort for a single record**. If it ever happens, `convert()` falls back to sequential names such as `account-1.json` and `account-2.json` — though in practice this path is hard to reach, because `email` is itself a required field, so a record without one is rejected one step earlier.

#### Overwrite protection

```js
if (path.resolve(args.output) === path.resolve(args.input)) {
  throw new Error("Refusing to overwrite the input file.");
}
```

`path.resolve()` normalizes both sides to absolute paths first, so `./a.json` and `a.json` are recognized as the same file.

**What this check saves you from: a slip of the hand pointing output at input, destroying the original data irrecoverably.**

#### Top-level error handling

```js
try {
  process.exitCode = main();
} catch (err) {
  console.error("ERROR: " + (err && err.message ? err.message : String(err)));
  process.exitCode = 1;
}
```

- Errors go to **stderr**, not stdout — so you can redirect normal output to a file and still see failures on screen
- **Exit code 1** signals failure, making the script usable inside shell automation
- **No stack trace** is printed. For a user, `ERROR: Record a@example.com ... is missing required fields: id_token` is the useful message, not twenty lines of `at ... (file:line:col)`
- This block lives in `scripts/cli.mjs`, **not in the core**. The core is pure functions and does not even touch `process`

---

## Supported input formats (5 shapes)

| # | Shape | Looks like | Detected by |
|---|---|---|---|
| 1 | **Folder** | Many `*.json`, one account each | `--input` is a directory |
| 2 | **JSON array** | `[ {...}, {...} ]` | Whole file parses, top level is a list |
| 3 | **JSONL** | One JSON object per line | Whole-file parse fails → per-line parse |
| 4 | **Text export** | Heading line + one JSON per line | Same as above; lines not starting with `{` are skipped |
| 5 | **Nested export** | `{ accounts: [ { credentials: {...} } ] }` | Top level has `accounts` |

Three skip rules (folder mode only):

| Rule | Reason |
|---|---|
| Filename contains `sub2api` | That is this tool's own output |
| Filename starts with `combined_` | That is an aggregate; duplicates the per-account files |
| File starts with `[` | Array aggregate; same reason |

---

## Two output modes: merged or split

| | `--mode merged` | `--mode split` |
|---|---|---|
| **Output** | One `.json` | One `.json` per account |
| **Top-level shape** | `sub2api-data` object (with envelope) | Flat ten fields (no envelope) |
| **Filename** | You choose via `--output` | `<email>.json`, automatic |
| **Use for** | **Bulk import** | **One-by-one testing / per-host deployment** |
| **Required option** | `--output` | `--output-dir` recommended |

### Recommended workflow

```text
first time handling a new source
      │
      ▼
  generate with split
      │
      ▼
  import ONE file into Sub2API by hand
      │
      ├─ fails   → read the error, go back and check source fields
      │
      └─ succeeds → switch to merged and import the rest in bulk
```

**Do not start by throwing 200 accounts at it.** Confirm the shape, then scale.

---

## Field mapping

| Canonical field | Source resolution order | Destination in merged |
|---|---|---|
| `access_token` | `access_token` | `credentials.access_token` |
| `id_token` | `id_token` | `credentials.id_token` |
| `client_id` | `client_id` | `credentials.client_id` |
| `refresh_token` | `refresh_token` (may be empty) | `credentials.refresh_token` (omitted when empty) |
| `account_id` | `account_id` → `chatgpt_account_id` → `project_id` → `workspace_id` | `credentials.chatgpt_account_id` |
| `last_refresh` | `last_refresh` → access token JWT `iat` | not in credentials |
| `email` | `email` → `account_claims_email` → JWT profile claim | `name`, `extra.email` |
| `type` | `type`, default `codex` | not in credentials |
| `expired` | `expired` → `expires_at` → JWT `exp` | `credentials.expires_at` (only when present) |
| `password` | `password`, default empty string | not in credentials |

### Time handling

- If the source omits `last_refresh` or `expired`, they are decoded from the `access_token` JWT payload (`iat` / `exp`)
- Both are emitted in **Taipei time**: `YYYY-MM-DDTHH:MM:SS+08:00`
- `exported_at` uses UTC `...Z` instead (Sub2API's requirement)

### Required fields

If any of the four below is missing, that record **raises and aborts** (no silent half-broken output):

`access_token`, `id_token`, `account_id`, `email`

### Fixed values

In merged mode these are hard-coded; the source does not influence them:

| Field | Value | Meaning |
|---|---|---|
| `type` (top level) | `"sub2api-data"` | Format marker |
| `version` | `1` | Format version |
| `proxies` | `[]` | This tool does not handle proxies |
| `platform` | `"openai"` | Account platform |
| `type` (account level) | `"oauth"` | Authorization kind |
| `concurrency` | `10` | Concurrency cap |
| `priority` | `1` | Scheduling priority |
| `rate_multiplier` | `1` | Rate multiplier |
| `auto_pause_on_expired` | `true` | Auto-pause when expired |

> If these defaults do not suit you, edit the object literal in `dataPayload()` inside `docs/core.mjs` — one edit applies everywhere, CLI and page alike.

---

## Command-line options

| Option | Required | Description |
|---|---|---|
| `--input` | ✅ | Source file or folder |
| `--mode` | ✅ | `merged` or `split` |
| `--output` | required for merged | Path of the merged `.json` |
| `--output-dir` | recommended for split | Output directory; defaults to the input's directory |
| `--reference` | ❌ | Reference JSON whose field set and order should be preserved |
| `--on-invalid` | ❌ | `abort` (default) stops at the first unusable record; `skip` drops it and lists it in the report |

### What `--reference` is actually for

Suppose you have an older file that **is known to import successfully**. You want the new output to have exactly the same fields in exactly the same order, so a diff is meaningful.

```js
export function referenceFields(parsed) {
  let ref = parsed;
  if (Array.isArray(ref)) {
    if (!ref.length) throw new Error("Reference JSON array is empty.");
    ref = ref[0];                 // an array -> take the first record as template
  }
  if (!ref || typeof ref !== "object") {
    throw new Error("Reference JSON must be an object or a non-empty array of objects.");
  }
  return Object.keys(ref);        // return its key order
}
```

Note that it takes an **already-parsed value**, not a file path — reading files is `scripts/cli.mjs`'s job; the core never touches the filesystem. Without `--reference`, the CLI simply uses the built-in ten `DEFAULT_FIELDS`.

String keys on a JavaScript object **preserve insertion order**, so `Object.keys(ref)` yields the original file's field order.

**Note**: this only affects the field set and order of `--mode split`. The merged structure is fixed, because Sub2API dictates it.

---

## Output examples

### merged skeleton

```json
{
  "type": "sub2api-data",
  "version": 1,
  "exported_at": "2026-08-08T12:00:00.000Z",
  "proxies": [],
  "accounts": [
    {
      "name": "user@example.com",
      "platform": "openai",
      "type": "oauth",
      "credentials": {
        "access_token": "<REDACTED>",
        "id_token": "<REDACTED>",
        "chatgpt_account_id": "<uuid>",
        "client_id": "<client-id>",
        "refresh_token": "<REDACTED>",
        "expires_at": "2026-08-08T20:00:00+08:00"
      },
      "extra": { "email": "user@example.com" },
      "concurrency": 10,
      "priority": 1,
      "rate_multiplier": 1,
      "auto_pause_on_expired": true
    }
  ]
}
```

### split skeleton

```json
{
  "id_token": "<REDACTED>",
  "client_id": "<client-id>",
  "access_token": "<REDACTED>",
  "refresh_token": "<REDACTED>",
  "account_id": "<uuid>",
  "last_refresh": "2026-08-08T12:00:00+08:00",
  "email": "user@example.com",
  "type": "codex",
  "expired": "2026-08-08T20:00:00+08:00",
  "password": ""
}
```

> Tokens in the examples are shown as `<REDACTED>`. **Never paste real tokens into an issue or PR.**

---

## Safety guardrails

| Guardrail | Behaviour | Where |
|---|---|---|
| Never overwrite input | Raises when `--output` equals `--input` | `main()` (`cli.mjs`) |
| Never leak tokens | Status messages print counts, paths, field names — never token values | throughout |
| Never emit half-broken data | A missing required field marks the record unusable | `normalizeRecord()` |
| Empty refresh token | Allowed, but **omitted** from merged credentials | `dataPayload()` |
| Filename sanitizing | Illegal characters become underscores | `safeEmailFilename()` |
| Never eat its own output | Skips `sub2api*` / `combined_*` / files starting with `[` | `detectSkipHint()` |
| Version-control isolation | `.gitignore` excludes `sub2api.json`, `out/`, `output/`, `*.jsonl`, `samples-private/`, while keeping `test/fixtures/` and `test/golden/` | `.gitignore` |
| No network | Neither the core nor the CLI makes any network call; the online page issues zero requests after load | — |

### ⚠️ A refresh token has exactly one legitimate holder

This trips up a lot of people, so it is worth understanding:

```text
one refresh token
        │
        ├──► environment A (e.g. Sub2API)   redeems it → the old one dies
        │
        └──► environment B (another host)   redeems the dead one → invalid_grant ❌
```

**Refresh tokens are typically single-use**: redeeming one issues a replacement and invalidates the original.

So if the same credential runs in two environments, one of them will eventually see:

```text
invalid_grant / Refresh token has been revoked
```

**Keep deployments mutually exclusive**: one account, one place.

---

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `Record <x> (<file>, record N) is missing required fields: ...` | That record lacks `access_token` / `id_token` / `account_id` / `email` while `--on-invalid abort` is in effect | Complete the source, drop that record, or switch to `--on-invalid skip` |
| `No JSON records found in input.` | Empty input, everything skipped, or wrong path | Check the path; check filenames do not contain `sub2api` |
| `Refusing to overwrite the input file.` | `--output` points at `--input` | Choose a different output path |
| `--output is required for merged mode.` | merged without `--output` | Add the option |
| `--mode must be merged|split` | `--mode` misspelled or given another value | Only `merged` or `split` are accepted |
| `--on-invalid must be abort|skip` | `--on-invalid` given another value | Only `abort` or `skip` are accepted |
| `unknown argument: --xxx` | Misspelled option | Check against `node scripts/cli.mjs --help` |
| `Reference JSON array is empty.` | `--reference` given an empty array | Use a non-empty reference |
| `Failed to parse JSON line in ... (line N)` | Line N of a JSONL file is not valid JSON | Use the filename and line number in the message to fix it |
| `node: command not found` | Node is not on PATH | Install Node.js LTS (18 or newer) |

### "It ran fine but the import still fails"

```text
1. Is the output's top level { } or [ ] ?
     └─ [ ] → you used split; switch to merged

2. Does the top level have "type": "sub2api-data" ?
     └─ no → the file was not produced by this tool, or was altered

3. Is the accounts array empty?
     └─ yes → everything was filtered by the skip rules; check filenames

4. Pick a record at random: does credentials contain access_token,
   id_token, chatgpt_account_id and client_id ?
     └─ missing → the source lacked it; fix the source

5. Is expires_at already in the past?
     └─ yes → the account itself expired and needs re-authorization.
              That is not a conversion problem.
```

---

## Verification checklist

After converting, confirm each item:

1. **Count**: output account count == source account count (minus deliberate exclusions)
2. **Valid JSON**:
   ```bash
   node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" sub2api.json
   ```
   No output means valid.
3. **Top-level shape**: merged must be an **object** containing `accounts`, not an array
4. **Field set**: matches a known-good reference (enforce with `--reference`)
5. **Email set**: identical to the source — nothing missing, nothing extra
6. **Test one first**: import a single split file; scale up only after it works

---

## Doing it by hand vs using this script

| Aspect | By hand | This script |
|---|---|---|
| Time for 200 accounts | Hours | Seconds |
| Timezone consistency | Easy to get wrong | Always `+08:00` |
| Recovering times from JWT | Paste into a Base64 decoder site yourself | Automatic |
| Field rename (`account_id` → `chatgpt_account_id`) | Easy to miss | Automatic |
| Empty refresh token | Usually written as `""`, causing failures | Automatically omitted |
| When missing fields surface | Only after the import fails | Immediately, naming the record |
| Token leak risk | High (open files, copy, paste) | Low (tokens never printed) |
| Reproducible results | No | Yes |

---

## Glossary

| Term | One-line meaning |
|---|---|
| **auth** | Short for authorization / authentication; loosely, "login credentials" |
| **token** | A temporary pass |
| **access_token** | The ticket, presented on API calls |
| **refresh_token** | The voucher that exchanges an expired ticket for a new one |
| **id_token** | The ID card describing who you are |
| **JWT** | JSON Web Token; a token format whose middle segment can be decoded directly |
| **claim** | A single field inside a JWT payload |
| **Base64** | An encoding, **not** encryption; anyone can reverse it |
| **Unix timestamp** | Seconds since 1970-01-01 |
| **JSON** | A text format for describing data |
| **JSONL** | A file with one JSON object per line |
| **BOM** | Invisible marker bytes at a file's start; handled by stripping a leading `\uFEFF` after reading |
| **canonical model** | The intermediate format every input becomes before rendering |
| **DataPayload** | The outer envelope object Sub2API's importer expects |
| **stdout / stderr** | Standard output / standard error, two separate channels |
| **exit code** | The number a program returns; `0` means success |

---

## Installing as a Codex skill

Drop the whole repo into your skills directory and Codex / Claude will load it:

```text
<your skills root>/sub2api-auth-converter/
├── SKILL.md            ← the AI reads this to decide when to use the skill
├── agents/openai.yaml  ← skill metadata
├── docs/core.mjs       ← the single conversion implementation (the web page lives here too)
└── scripts/cli.mjs     ← the thin shell that actually runs
```

After that you can just ask in natural language. Example prompts:

- "Convert this auth export into sub2api.json"
- "Split these by email, one file per account"
- "Merge these 200 auth JSON files into one importable file"

The assistant decides merged vs split and which options to pass.

---

## Versioning

- Version number lives in [`VERSION`](VERSION)
- Change history lives in [`CHANGELOG.md`](CHANGELOG.md)
- Follows [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`

| Bump | When | Impact on you |
|---|---|---|
| **MAJOR** | Output shape or required fields change | ⚠️ Breaks existing import flows; read the CHANGELOG before upgrading |
| **MINOR** | New input shape, new option | Backwards compatible; old commands still work |
| **PATCH** | Typos, edge-case fixes | Upgrade freely |

Current version: **2.0.0**

---

## License

[MIT](LICENSE)
