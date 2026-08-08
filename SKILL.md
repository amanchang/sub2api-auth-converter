---
name: sub2api-auth-converter
description: Convert exported auth text, JSON, JSON Lines, folders of JSON files, or nested account exports into sub2api-compatible .json files. Use when the user asks to remove unnecessary auth fields, split auth records by email, merge many auth JSON files into one file, create sub2api.json, or convert account/token exports for sub2api or CLIProxy-style import.
---

# Sub2API Auth Converter

## Workflow

Use the bundled script for deterministic conversion. Merged mode writes the sub2api admin import payload object, not a bare JSON array, so the backend can import it directly.

```powershell
node "<skill>/scripts/cli.mjs" --input "<file-or-folder>" --mode merged --output "<output.json>"
```

Use `--mode split` to write one `.json` per account, with filenames derived from each email address.

```powershell
node "<skill>/scripts/cli.mjs" --input "<file-or-folder>" --mode split --output-dir "<folder>"
```

When a reference JSON is provided by the user, pass it with `--reference`; the script will preserve that field order and only output those fields.

```powershell
node "<skill>/scripts/cli.mjs" --input "<file-or-folder>" --mode merged --output "<output.json>" --reference "<reference.json>"
```

The default for unusable records is `--on-invalid abort`: conversion stops at the first record that is missing a required field. Pass `--on-invalid skip` to convert the remaining records and report what was dropped.

```powershell
node "<skill>/scripts/cli.mjs" --input "<file-or-folder>" --mode merged --output "<output.json>" --on-invalid skip
```

## Defaults

Default normalized fields are:

`id_token`, `client_id`, `access_token`, `refresh_token`, `account_id`, `last_refresh`, `email`, `type`, `expired`, `password`

The script accepts these source shapes:

- A folder of per-account `.json` files.
- A JSON array of account objects.
- JSON Lines where each line is one account object.
- A text export containing one JSON object per line after a heading.
- A nested export with `accounts[0].credentials`.

## Guardrails

- Never overwrite the user's source file.
- Prefer writing a new output such as `sub2api.json` for merged mode.
- Merged output must be a DataPayload object with `accounts`, not a top-level array.
- In split mode, write filenames as `<email>.json`.
- Verify the output count, JSON validity, and field set after conversion.
- Do not print token values in status messages; report counts, file paths, and field names only.

## Script Notes

Conversion rules live in `docs/core.mjs`; `scripts/cli.mjs` is a thin shell around it and the online page imports the same module, so CLI and page behaviour cannot diverge. Requires Node 18+ and has no dependencies.

The script can infer `last_refresh` from access token `iat` and `expired` from access token `exp` when those fields are absent. It defaults `type` to `codex` and `password` to an empty string when unavailable. Empty `refresh_token` values are allowed, but omitted from merged account credentials so imports do not fail on blank refresh tokens.
