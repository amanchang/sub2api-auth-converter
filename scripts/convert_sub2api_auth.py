#!/usr/bin/env python3
"""Convert auth exports into sub2api-compatible JSON files."""

from __future__ import annotations

import argparse
import base64
import json
import re
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Iterable

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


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

TAIPEI = timezone(timedelta(hours=8))


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8-sig") as f:
        return json.load(f)


def parse_jsonish_file(path: Path) -> list[Any]:
    text = path.read_text(encoding="utf-8-sig")
    stripped = text.strip()
    if not stripped:
        return []

    try:
        parsed = json.loads(stripped)
        return expand_top_level(parsed)
    except json.JSONDecodeError:
        pass

    records: list[Any] = []
    for line in text.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            records.append(json.loads(line))
        except json.JSONDecodeError as exc:
            raise ValueError(f"Failed to parse JSON line in {path}: {exc}") from exc
    return records


def expand_top_level(parsed: Any) -> list[Any]:
    if isinstance(parsed, list):
        return parsed
    if isinstance(parsed, dict):
        accounts = parsed.get("accounts")
        if isinstance(accounts, list) and len(accounts) > 1:
            return [{"_export_context": {key: value for key, value in parsed.items() if key != "accounts"}, "_account": account} for account in accounts]
        for key in ("data", "items"):
            value = parsed.get(key)
            if isinstance(value, list):
                return value
    return [parsed]


def iter_source_records(input_path: Path) -> list[Any]:
    if input_path.is_dir():
        records: list[Any] = []
        for path in sorted(input_path.glob("*.json")):
            lower_name = path.name.lower()
            if "sub2api" in lower_name or lower_name.startswith("combined_"):
                continue
            text = path.read_text(encoding="utf-8-sig").lstrip()
            if text.startswith("["):
                continue
            records.extend(parse_jsonish_file(path))
        return records
    return parse_jsonish_file(input_path)


def jwt_payload(token: str | None) -> dict[str, Any]:
    if not token or token.count(".") < 2:
        return {}
    try:
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        raw = base64.urlsafe_b64decode(payload.encode("ascii"))
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return {}


def fmt_epoch(value: Any) -> str:
    return datetime.fromtimestamp(int(value), tz=timezone.utc).astimezone(TAIPEI).strftime("%Y-%m-%dT%H:%M:%S+08:00")


def first_present(*values: Any) -> Any:
    for value in values:
        if value is not None and value != "":
            return value
    return ""


def unwrap_record(record: Any) -> dict[str, Any]:
    if not isinstance(record, dict):
        raise ValueError("Each source record must be a JSON object.")

    if isinstance(record.get("_account"), dict):
        context = record.get("_export_context") if isinstance(record.get("_export_context"), dict) else {}
        account = record["_account"]
        credentials = account.get("credentials") if isinstance(account.get("credentials"), dict) else {}
        merged = dict(context)
        merged.update(account)
        merged.update(credentials)
        return merged

    accounts = record.get("accounts")
    if isinstance(accounts, list) and accounts:
        account = accounts[0] if isinstance(accounts[0], dict) else {}
        credentials = account.get("credentials") if isinstance(account.get("credentials"), dict) else {}
        merged = dict(record)
        merged.update(account)
        merged.update(credentials)
        return merged

    return record


def normalize_record(record: Any, fields: list[str]) -> dict[str, Any]:
    source = unwrap_record(record)
    payload = jwt_payload(source.get("access_token"))

    normalized = {
        "id_token": source.get("id_token", ""),
        "client_id": source.get("client_id", ""),
        "access_token": source.get("access_token", ""),
        "refresh_token": source.get("refresh_token", ""),
        "account_id": first_present(source.get("account_id"), source.get("chatgpt_account_id"), source.get("project_id"), source.get("workspace_id")),
        "last_refresh": first_present(source.get("last_refresh"), fmt_epoch(payload["iat"]) if "iat" in payload else ""),
        "email": first_present(source.get("email"), source.get("account_claims_email"), payload.get("https://api.openai.com/profile", {}).get("email") if isinstance(payload.get("https://api.openai.com/profile"), dict) else ""),
        "type": source.get("type") or "codex",
        "expired": first_present(source.get("expired"), source.get("expires_at"), fmt_epoch(payload["exp"]) if "exp" in payload else ""),
        "password": source.get("password", ""),
        "disabled": source.get("disabled", False),
    }

    required_keys = ["access_token", "id_token", "account_id", "email"]
    missing = [key for key in required_keys if not normalized.get(key)]
    if missing:
        label = source.get("email") or source.get("name") or "<unknown>"
        raise ValueError(f"Record {label} is missing required fields: {', '.join(missing)}")

    return {key: normalized.get(key, "") for key in fields}


def data_payload(items: list[dict[str, Any]]) -> dict[str, Any]:
    accounts = []
    for item in items:
        credentials = {
            "access_token": item.get("access_token", ""),
            "id_token": item.get("id_token", ""),
            "chatgpt_account_id": item.get("account_id", ""),
            "client_id": item.get("client_id", ""),
        }
        if item.get("refresh_token"):
            credentials["refresh_token"] = item["refresh_token"]
        if item.get("expired"):
            credentials["expires_at"] = item["expired"]

        accounts.append({
            "name": item.get("email", ""),
            "platform": "openai",
            "type": "oauth",
            "credentials": credentials,
            "extra": {"email": item.get("email", "")},
            "concurrency": 10,
            "priority": 1,
            "rate_multiplier": 1,
            "auto_pause_on_expired": True,
        })

    return {
        "type": "sub2api-data",
        "version": 1,
        "exported_at": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "proxies": [],
        "accounts": accounts,
    }


def safe_email_filename(email: str) -> str:
    if not email:
        raise ValueError("Cannot create split filename: missing email.")
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", email.strip())
    return f"{safe}.json"


def write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def reference_fields(path: Path | None) -> list[str]:
    if not path:
        return DEFAULT_FIELDS
    ref = load_json(path)
    if isinstance(ref, list):
        if not ref:
            raise ValueError("Reference JSON array is empty.")
        ref = ref[0]
    if not isinstance(ref, dict):
        raise ValueError("Reference JSON must be an object or a non-empty array of objects.")
    return list(ref.keys())


def main(argv: Iterable[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Convert auth exports into sub2api-compatible JSON.")
    parser.add_argument("--input", required=True, type=Path, help="Input file or folder.")
    parser.add_argument("--mode", required=True, choices=["merged", "split"], help="Output mode.")
    parser.add_argument("--output", type=Path, help="Merged output .json path.")
    parser.add_argument("--output-dir", type=Path, help="Split output directory.")
    parser.add_argument("--reference", type=Path, help="Reference JSON whose field order should be preserved.")
    args = parser.parse_args(argv)

    fields = reference_fields(args.reference)
    records = iter_source_records(args.input)
    if not records:
        raise ValueError("No JSON records found in input.")

    converted = [normalize_record(record, fields) for record in records]

    if args.mode == "merged":
        if not args.output:
            raise ValueError("--output is required for merged mode.")
        if args.output.resolve() == args.input.resolve():
            raise ValueError("Refusing to overwrite the input file.")
        write_json(args.output, data_payload(converted))
        print(f"Wrote {len(converted)} records to {args.output}")
    else:
        output_dir = args.output_dir or (args.input if args.input.is_dir() else args.input.parent)
        for item in converted:
            write_json(output_dir / safe_email_filename(str(item.get("email", ""))), item)
        print(f"Wrote {len(converted)} split JSON files to {output_dir}")

    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
