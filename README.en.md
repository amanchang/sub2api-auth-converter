# Sub2API Auth Converter

[繁體中文](README.md) ｜ [简体中文](README.zh-CN.md) ｜ **English**

![version](https://img.shields.io/badge/version-1.0.0-blue)
![python](https://img.shields.io/badge/python-3.9%2B-3776AB)
![deps](https://img.shields.io/badge/dependencies-0-brightgreen)
![license](https://img.shields.io/badge/license-MIT-green)

Convert account authorization ("auth") exports of many different shapes into **JSON that the Sub2API dashboard can import directly**.

This is a **Codex / Claude skill package**, and also a standalone Python script. **Zero third-party dependencies** — Python 3.9+ is all you need.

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
python scripts/convert_sub2api_auth.py \\
  --input  ./my-auth-exports \\
  --mode   merged \\
  --output ./sub2api.json
```

You will see:

```text
Wrote 200 records to sub2api.json
```

Import `sub2api.json` into the Sub2API dashboard.

### Case 2: I want to test one at a time and confirm the format first

```bash
python scripts/convert_sub2api_auth.py \\
  --input      ./my-auth-exports \\
  --mode       split \\
  --output-dir ./split-out
```

This produces one file per account, e.g. `./split-out/user@example.com.json`. Test one, then switch to merged for the batch.

### Case 3: I have a known-good older file and want to match its field order

```bash
python scripts/convert_sub2api_auth.py \\
  --input     ./my-auth-exports \\
  --mode      merged \\
  --output    ./sub2api.json \\
  --reference ./known-good.json
```

The script reads the first record of `known-good.json` and mirrors its field set and order.

> **Two notes for Windows PowerShell users**
>
> 1. If `python` is not on PATH, use `py -3`
> 2. If you see `UnicodeEncodeError: cp950`, run `$env:PYTHONIOENCODING='utf-8'` first
> 3. PowerShell's line-continuation character is a backtick, not `\\`. The simplest fix is to put the whole command on one line

---

## Installation

Requirement: **Python 3.9+**. **No** `pip install` needed.

### Step 1: check your Python version

```bash
python --version
# On Windows, if that fails:
py -3 --version
```

You want `Python 3.9.x` or newer.

### Step 2: clone

```bash
git clone https://github.com/amanchang/sub2api-auth-converter.git
cd sub2api-auth-converter
```

### Step 3: confirm it runs

```bash
python scripts/convert_sub2api_auth.py --help
```

If the options print, you are set.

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
                 |   iter_source_records()       |   <-- reading layer
                 |   - folder scan + skip rules  |
                 |   - json / jsonl / text sniff |
                 +---------------+---------------+
                                 |
                                 v
                 +-------------------------------+
                 |   unwrap_record()             |   <-- flattening layer
                 |   flatten nested export:      |
                 |   context < account < creds   |
                 +---------------+---------------+
                                 |
                                 v
                 +-------------------------------+
                 |   normalize_record()          |   <-- normalization layer
                 |                               |
                 |   access_token --> jwt decode |
                 |        iat  --> last_refresh  |
                 |        exp  --> expired       |
                 |   (formatted as +08:00)       |
                 |                               |
                 |   required: access_token,     |
                 |   id_token, account_id, email |
                 |   missing -> raise ValueError |
                 +------+-----------------+------+
                        |                 |
        --mode merged   |                 |   --mode split
                        v                 v
      +---------------------------+   +--------------------------+
      |  data_payload()           |   |  one file per account    |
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

There is only one file: `scripts/convert_sub2api_auth.py`, about 250 lines, in four layers.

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
→ field rules live in exactly one place (normalize_record)
```

**The canonical model is those ten fixed fields** (`DEFAULT_FIELDS` in the code):

```python
DEFAULT_FIELDS = [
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
]
```

**Three benefits:**

1. **Adding an input format only touches the reading layer** — normalization and rendering stay untouched
2. **Field rules are centralized** — "where do I look for email" is written exactly once
3. **Output targets are cheap to add** — they all consume the same canonical record

This is a well-known pattern, sometimes called **Hub-and-Spoke**, sometimes **Canonical Data Model**. It applies to any many-to-many conversion problem.

---

### Step 1: find every account record (reading layer)

**Functions**: `iter_source_records()` → `parse_jsonish_file()` → `expand_top_level()`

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
  │        └─ otherwise → hand to parse_jsonish_file()
  │
  └─ no → hand straight to parse_jsonish_file()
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

#### `parse_jsonish_file()`: how the format is detected

```text
read the whole file as text (utf-8-sig, so BOM is handled)
  │
  ├─ empty file? → return an empty list
  │
  ├─ try json.loads() on the whole file
  │    │
  │    ├─ success → hand to expand_top_level() to decide how to expand
  │    │
  │    └─ failure (JSONDecodeError) → probably JSONL or a text export
  │         │
  │         └─ scan line by line
  │              ├─ line does not start with "{" → skip (heading, blank, separator)
  │              └─ it does → json.loads(line); on failure, error out naming the file
```

**Design principle: try the strictest interpretation first, fall back only on failure.** This is called **sniffing**.

It means the user never has to tell the script "this one is JSONL" — the script works it out.

> 💡 What is `utf-8-sig`?
> Some Windows programs prepend three invisible bytes (a BOM) when saving UTF-8.
> Reading with plain `utf-8` leaves a stray character that breaks parsing; `utf-8-sig` strips it automatically.

#### `expand_top_level()`: what to do when the top level is an object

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

**Function**: `unwrap_record()`

#### In plain language

At this point a record may still be "a box inside a box". This layer **opens every box and lays the contents out flat**.

#### Three cases

**Case A: a split record carrying `_export_context`**

```python
merged = dict(context)      # 1. start with the outermost shared fields
merged.update(account)      # 2. overlay the account's own fields
merged.update(credentials)  # 3. overlay the credentials fields last
```

**`update()` means "overwrite on name collision"**, so precedence is:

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

> ⚠️ This path takes **only `accounts[0]`**. If your file holds several accounts, Step 1's `expand_top_level()` splits them first (its condition is length > 1). Length exactly 1 is what reaches here.

**Case C: already flat**

Returned unchanged.

#### Guard

```python
if not isinstance(record, dict):
    raise ValueError("Each source record must be a JSON object.")
```

If a record is not an object (a string, a number), **stop immediately** rather than silently skipping.

**That is this project's consistent stance: be loud, never quietly emit half-broken data.** Half-broken data fails at import time, where debugging is far more expensive.

---

### Step 3: assemble the ten fields (normalization layer)

**Function**: `normalize_record()`, with helpers `jwt_payload()`, `first_present()`, `fmt_epoch()`

This is the **core** of the program.

#### The key helper: `first_present()`

```python
def first_present(*values):
    for value in values:
        if value is not None and value != "":
            return value
    return ""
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

```python
def jwt_payload(token):
    if not token or token.count(".") < 2:
        return {}                    # not a JWT, give up
    try:
        payload = token.split(".")[1]           # take the middle segment
        payload += "=" * (-len(payload) % 4)    # restore Base64 padding
        raw = base64.urlsafe_b64decode(payload.encode("ascii"))
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return {}                    # undecodable → empty dict, keep going
```

Three details worth learning:

1. **`token.count(".") < 2`** — check it looks like a JWT first; do not waste effort parsing something that is not
2. **`"=" * (-len(payload) % 4)`** — Base64 length must be a multiple of 4. JWTs strip trailing `=` to stay short, so it has to be restored. That arithmetic reads as "how many more to reach a multiple of 4"
3. **`except Exception: return {}`** — a failed JWT decode **must not crash the program**. Returning an empty dict lets `first_present()` fall through to other sources

> 💡 Why `urlsafe_b64decode` rather than `b64decode`?
> Standard Base64 uses `+` and `/`, both of which have special meaning in URLs.
> JWT uses the URL-safe variant with `-` and `_`, so the matching decoder is required.

#### Time formatting: `fmt_epoch()`

```python
TAIPEI = timezone(timedelta(hours=8))

def fmt_epoch(value):
    return (datetime
            .fromtimestamp(int(value), tz=timezone.utc)   # interpret as UTC
            .astimezone(TAIPEI)                            # convert to Taipei
            .strftime("%Y-%m-%dT%H:%M:%S+08:00"))          # format
```

**Why hard-code Taipei?**

Because using "local time" would make the same input produce different output on different machines. **Output must be reproducible**, otherwise you cannot tell whether a difference between two runs came from the data or from the environment.

Example output: `2026-08-08T20:00:00+08:00`

(Side note: `exported_at` uses UTC `...Z` instead, because that is what Sub2API specifies.)

#### Required-field check

```python
required_keys = ["access_token", "id_token", "account_id", "email"]
missing = [key for key in required_keys if not normalized.get(key)]
if missing:
    label = source.get("email") or source.get("name") or "<unknown>"
    raise ValueError(f"Record {label} is missing required fields: {', '.join(missing)}")
```

Miss any one of the four → **the program stops with an error**.

| Field | Consequence if missing |
|---|---|
| `access_token` | No ticket; API calls are impossible |
| `id_token` | Sub2API rejects the import outright |
| `account_id` | Cannot bind to the dashboard's account entity |
| `email` | Cannot identify the account; split mode also has no filename |

**The trade-off**: the alternative is "skip bad records, keep the good ones". This project deliberately **aborts the whole batch**, because:

> If 3 of 200 accounts are broken, you want to know now and fix the source — not receive 197 and discover the gap three days later.

The error message names **which email is missing which fields**, so you can fix the source directly.

---

### Step 4: render into Sub2API's shape (rendering layer)

By now every record is a clean set of ten fields. What happens next depends on the mode.

#### merged mode: `data_payload()`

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

```python
if item.get("refresh_token"):
    credentials["refresh_token"] = item["refresh_token"]
```

Not `credentials["refresh_token"] = item.get("refresh_token", "")`.

Because some backends that see `"refresh_token": ""` will try to redeem the empty string and fail, whereas an **absent field** is correctly interpreted as "this account has no refresh token".

**Writing nothing beats writing an empty value.** A genuinely useful integration lesson.

**Second: wrap the outer envelope**

```python
{
    "type": "sub2api-data",     # fixed marker the backend keys off
    "version": 1,               # format version
    "exported_at": "...Z",      # UTC timestamp
    "proxies": [],              # proxy list; unused here, always empty
    "accounts": [ ... ]         # the account objects above
}
```

> ⚠️ **The most common beginner mistake**: handing the backend the `accounts` array.
> Sub2API wants **the whole envelope object**, not the array inside it. Without the envelope, the import always fails.

#### split mode

No envelope. Ten flat fields written to one file per account, named after the email.

Filenames need sanitizing:

```python
def safe_email_filename(email):
    if not email:
        raise ValueError("Cannot create split filename: missing email.")
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", email.strip())
    return f"{safe}.json"
```

That pattern covers the Windows-forbidden characters `< > : " / \ | ? *` plus every control character (`\x00`–`\x1f`), replacing each with an underscore.

Emails rarely contain those, but **if source data is tainted, this is the last line of defence** against bizarre filenames or path-traversal behaviour.

#### Overwrite protection

```python
if args.output.resolve() == args.input.resolve():
    raise ValueError("Refusing to overwrite the input file.")
```

`.resolve()` normalizes both sides to absolute paths first, so `./a.json` and `a.json` are recognized as the same file.

**What this check saves you from: a slip of the hand pointing output at input, destroying the original data irrecoverably.**

#### Top-level error handling

```python
if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
```

- Errors go to **stderr**, not stdout — so you can redirect normal output to a file and still see failures on screen
- **Exit code 1** signals failure, making the script usable inside shell automation
- **No traceback** is printed. For a user, `ERROR: Record a@example.com is missing required fields: id_token` is the useful message, not twenty lines of `File "...", line 123`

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

> If these defaults do not suit you, edit the dictionary in `data_payload()` — one edit, applied everywhere.

---

## Command-line options

| Option | Required | Description |
|---|---|---|
| `--input` | ✅ | Source file or folder |
| `--mode` | ✅ | `merged` or `split` |
| `--output` | required for merged | Path of the merged `.json` |
| `--output-dir` | recommended for split | Output directory; defaults to the input's directory |
| `--reference` | ❌ | Reference JSON whose field set and order should be preserved |

### What `--reference` is actually for

Suppose you have an older file that **is known to import successfully**. You want the new output to have exactly the same fields in exactly the same order, so a diff is meaningful.

```python
def reference_fields(path):
    if not path:
        return DEFAULT_FIELDS       # not supplied → use the built-in ten
    ref = load_json(path)
    if isinstance(ref, list):
        if not ref:
            raise ValueError("Reference JSON array is empty.")
        ref = ref[0]                # an array → take the first record as template
    if not isinstance(ref, dict):
        raise ValueError("Reference JSON must be an object or a non-empty array of objects.")
    return list(ref.keys())         # return its key order
```

Since Python 3.7 dictionaries **preserve insertion order**, so `list(ref.keys())` yields the original file's field order.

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
| Never overwrite input | Raises when `--output` equals `--input` | `main()` |
| Never leak tokens | Status messages print counts, paths, field names — never token values | throughout |
| Never emit half-broken data | Aborts on missing required fields | `normalize_record()` |
| Empty refresh token | Allowed, but **omitted** from merged credentials | `data_payload()` |
| Filename sanitizing | Illegal characters become underscores | `safe_email_filename()` |
| Never eat its own output | Skips `sub2api*` / `combined_*` / files starting with `[` | `iter_source_records()` |
| Version-control isolation | `.gitignore` excludes `sub2api.json`, `out/`, `*.jsonl`, `__pycache__/` | `.gitignore` |
| No network | The script makes no network calls at all | — |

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
| `Record <x> is missing required fields: ...` | Missing `access_token` / `id_token` / `account_id` / `email` | Complete the source, or drop that record |
| `No JSON records found in input.` | Empty input, everything skipped, or wrong path | Check the path; check filenames do not contain `sub2api` |
| `Refusing to overwrite the input file.` | `--output` points at `--input` | Choose a different output path |
| `--output is required for merged mode.` | merged without `--output` | Add the option |
| `Cannot create split filename: missing email.` | A record has no email in split mode | Add the email, or use merged |
| `Reference JSON array is empty.` | `--reference` given an empty array | Use a non-empty reference |
| `Each source record must be a JSON object.` | A record is a string or number | Inspect the source file |
| `Failed to parse JSON line in ...` | A JSONL line is not valid JSON | Use the filename in the message to find and fix that line |
| `UnicodeEncodeError: cp950` | Windows terminal encoding | Set `$env:PYTHONIOENCODING='utf-8'` first |
| `python: command not found` | python not on PATH | On Windows use `py -3` |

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
   python -c "import json,sys;json.load(open(sys.argv[1],encoding='utf-8'))" sub2api.json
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
| **BOM** | Invisible marker bytes at a file's start; handled by `utf-8-sig` |
| **canonical model** | The intermediate format every input becomes before rendering |
| **DataPayload** | The outer envelope object Sub2API's importer expects |
| **stdout / stderr** | Standard output / standard error, two separate channels |
| **exit code** | The number a program returns; `0` means success |

---

## Installing as a Codex skill

Drop the whole repo into your skills directory and Codex / Claude will load it:

```text
<your skills root>/sub2api-auth-converter/
├── SKILL.md                        ← the AI reads this to decide when to use the skill
├── agents/openai.yaml              ← skill metadata
└── scripts/convert_sub2api_auth.py ← the script that actually runs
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

Current version: **1.0.0**

---

## License

[MIT](LICENSE)
