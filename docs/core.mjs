/**
 * sub2api-auth-converter :: shared conversion core
 *
 * This is the single implementation of the conversion. Both the CLI
 * (scripts/cli.mjs) and the browser page (docs/ui.js) import this file, so the
 * two cannot drift apart.
 *
 * Hard rules for this file:
 *   - Pure logic only. No fs, no DOM, no network, no process.
 *   - Never throws for a single bad record; the caller decides via options.onInvalid.
 */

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

export const REQUIRED_FIELDS = ["access_token", "id_token", "account_id", "email"];

export const DEFAULTS = {
  mode: "merged",          // merged | split
  fields: DEFAULT_FIELDS,
  onInvalid: "abort",      // abort | skip
};

const TAIPEI_OFFSET_SECONDS = 8 * 60 * 60;

/* ------------------------------------------------------------------ helpers */

function stripBom(text) {
  return typeof text === "string" ? text.replace(/^\uFEFF/, "") : "";
}

/** base64url -> utf8 string. Padding is restored first, matching the legacy Python. */
function base64urlToUtf8(segment) {
  let s = String(segment).replace(/-/g, "+").replace(/_/g, "/");
  s += "=".repeat((4 - (s.length % 4)) % 4);
  if (typeof atob === "function") {
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }
  // Node without atob (should not happen on 18+), kept as a defensive path.
  return globalThis.Buffer.from(s, "base64").toString("utf8");
}

/** Decode a JWT payload. Returns {} for anything unusable. */
export function jwtPayload(token) {
  if (typeof token !== "string") return {};
  const parts = token.split(".");
  if (parts.length < 3) return {};
  try {
    const value = JSON.parse(base64urlToUtf8(parts[1]));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/**
 * Format an epoch as a fixed Asia/Taipei RFC3339 string.
 * The +08:00 suffix is a literal: output must not depend on the host timezone.
 */
export function fmtEpoch(value) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return "";
  const d = new Date((n + TAIPEI_OFFSET_SECONDS) * 1000);
  if (Number.isNaN(d.getTime())) return "";
  const p = (x, w = 2) => String(x).padStart(w, "0");
  return (
    p(d.getUTCFullYear(), 4) + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) +
    "T" + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) +
    "+08:00"
  );
}

function firstPresent(...values) {
  for (const v of values) {
    if (v !== null && v !== undefined && v !== "") return v;
  }
  return "";
}

/** Mask an email for reporting: keep the first character and the full domain. */
export function maskEmail(email) {
  const s = String(email || "").trim();
  if (!s) return "";
  const at = s.indexOf("@");
  if (at <= 0) return s[0] + "****";
  return s[0] + "****" + s.slice(at);
}

export function safeEmailFilename(email) {
  const s = String(email || "").trim();
  if (!s) return "";
  return s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") + ".json";
}

/* ------------------------------------------------------------------ parsing */

/**
 * Expand a parsed top-level value into a list of record candidates.
 * Mirrors the legacy expand_top_level(), including the accounts.length > 1
 * branch that keeps the surrounding export context.
 */
export function expandTopLevel(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    const accounts = parsed.accounts;
    if (Array.isArray(accounts) && accounts.length > 1) {
      const context = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (k !== "accounts") context[k] = v;
      }
      return accounts.map((account) => ({ _export_context: context, _account: account }));
    }
    for (const key of ["data", "items"]) {
      if (Array.isArray(parsed[key])) return parsed[key];
    }
  }
  return [parsed];
}

/**
 * Parse one source document.
 *
 * Returns { records, parseError }:
 *   records    -> [{ source, position, value }]
 *   parseError -> null, or { message, line } when a JSON-lines row is broken
 */
export function parseSource(text, sourceName = "input") {
  const raw = stripBom(text);
  const trimmed = raw.trim();
  if (!trimmed) return { records: [], parseError: null };

  try {
    const parsed = JSON.parse(trimmed);
    const expanded = expandTopLevel(parsed);
    return {
      records: expanded.map((value, i) => ({
        source: sourceName,
        position: expanded.length === 1 ? "record 1" : "record " + (i + 1),
        value,
      })),
      parseError: null,
    };
  } catch {
    // fall through to JSON-lines handling
  }

  const records = [];
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("{")) continue;
    try {
      records.push({ source: sourceName, position: "line " + (i + 1), value: JSON.parse(line) });
    } catch (err) {
      return {
        records: [],
        parseError: { message: String(err && err.message ? err.message : err), line: i + 1 },
      };
    }
  }
  return { records, parseError: null };
}

/**
 * Files the CLI skips in folder mode. The web UI shows these as an overridable
 * hint instead of silently dropping them.
 */
export function detectSkipHint(fileName, text) {
  const name = String(fileName || "").toLowerCase();
  const base = name.split(/[\\/]/).pop() || name;

  if (base === "manifest.json" || base === "sha256sums") {
    return { reason: "manifest_file", overridable: true };
  }
  if (base.includes("sub2api")) return { reason: "looks_like_output", overridable: true };
  if (base.startsWith("combined_")) return { reason: "looks_like_combined", overridable: true };
  if (!/\.(json|jsonl|txt)$/i.test(base)) return { reason: "unsupported_extension", overridable: true };
  if (stripBom(text).trimStart().startsWith("[")) {
    return { reason: "top_level_array", overridable: true };
  }
  return null;
}

/* ------------------------------------------------------------- normalization */

/** Flatten nested export shapes into one plain source object. */
export function unwrapRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;

  if (record._account && typeof record._account === "object" && !Array.isArray(record._account)) {
    const context =
      record._export_context && typeof record._export_context === "object" ? record._export_context : {};
    const account = record._account;
    const credentials =
      account.credentials && typeof account.credentials === "object" ? account.credentials : {};
    return Object.assign({}, context, account, credentials);
  }

  const accounts = record.accounts;
  if (Array.isArray(accounts) && accounts.length) {
    const account = accounts[0] && typeof accounts[0] === "object" ? accounts[0] : {};
    const credentials =
      account.credentials && typeof account.credentials === "object" ? account.credentials : {};
    return Object.assign({}, record, account, credentials);
  }

  return record;
}

/**
 * Normalize one record.
 * Returns { ok: true, value, meta } or { ok: false, reasons, label, emailMasked }.
 */
export function normalizeRecord(record, fields = DEFAULT_FIELDS) {
  const source = unwrapRecord(record);
  if (!source) {
    return { ok: false, reasons: ["not_an_object"], label: "<unknown>", emailMasked: "" };
  }

  const payload = jwtPayload(source.access_token);
  const profile =
    payload["https://api.openai.com/profile"] &&
    typeof payload["https://api.openai.com/profile"] === "object"
      ? payload["https://api.openai.com/profile"]
      : {};

  const normalized = {
    id_token: source.id_token || "",
    client_id: source.client_id || "",
    access_token: source.access_token || "",
    refresh_token: source.refresh_token || "",
    account_id: firstPresent(
      source.account_id,
      source.chatgpt_account_id,
      source.project_id,
      source.workspace_id
    ),
    last_refresh: firstPresent(
      source.last_refresh,
      "iat" in payload ? fmtEpoch(payload.iat) : ""
    ),
    email: firstPresent(source.email, source.account_claims_email, profile.email),
    type: source.type || "codex",
    expired: firstPresent(
      source.expired,
      source.expires_at,
      "exp" in payload ? fmtEpoch(payload.exp) : ""
    ),
    password: source.password || "",
    disabled: source.disabled === undefined ? false : source.disabled,
  };

  const missing = REQUIRED_FIELDS.filter((key) => !normalized[key]);
  if (missing.length) {
    return {
      ok: false,
      reasons: missing.map((key) => "missing_" + key),
      label: source.email || source.name || "<unknown>",
      emailMasked: maskEmail(source.email || ""),
    };
  }

  const value = {};
  for (const key of fields) value[key] = normalized[key] === undefined ? "" : normalized[key];

  return {
    ok: true,
    value,
    meta: {
      email: normalized.email,
      emailMasked: maskEmail(normalized.email),
      expEpoch: Number.isFinite(Number(payload.exp)) ? Math.trunc(Number(payload.exp)) : 0,
      hasRefreshToken: Boolean(normalized.refresh_token),
    },
  };
}

/* --------------------------------------------------------------- rendering */

/** Build the sub2api-data DataPayload used by merged mode. */
export function dataPayload(items, exportedAt) {
  const accounts = items.map((item) => {
    const credentials = {
      access_token: item.access_token || "",
      id_token: item.id_token || "",
      chatgpt_account_id: item.account_id || "",
      client_id: item.client_id || "",
    };
    if (item.refresh_token) credentials.refresh_token = item.refresh_token;
    if (item.expired) credentials.expires_at = item.expired;

    return {
      name: item.email || "",
      platform: "openai",
      type: "oauth",
      credentials,
      extra: { email: item.email || "" },
      concurrency: 10,
      priority: 1,
      rate_multiplier: 1,
      auto_pause_on_expired: true,
    };
  });

  return {
    type: "sub2api-data",
    version: 1,
    exported_at: exportedAt,
    proxies: [],
    accounts,
  };
}

/** Field set and order taken from a user-supplied reference JSON. */
export function referenceFields(parsed) {
  let ref = parsed;
  if (Array.isArray(ref)) {
    if (!ref.length) throw new Error("Reference JSON array is empty.");
    ref = ref[0];
  }
  if (!ref || typeof ref !== "object") {
    throw new Error("Reference JSON must be an object or a non-empty array of objects.");
  }
  return Object.keys(ref);
}

/* ----------------------------------------------------------------- convert */

/**
 * Convert parsed records into output documents.
 *
 * items   -> [{ source, position, value }] from parseSource()
 * options -> { mode, fields, onInvalid, now }
 *
 * Always returns a report. With onInvalid === "abort" the report carries
 * aborted:true and no outputs; the caller turns that into an error if it wants.
 */
export function convert(items, options = {}) {
  const opts = Object.assign({}, DEFAULTS, options);
  const fields = Array.isArray(opts.fields) && opts.fields.length ? opts.fields : DEFAULT_FIELDS;
  const now = opts.now instanceof Date ? opts.now : new Date();
  const exportedAt = now.toISOString();
  const nowEpoch = Math.floor(now.getTime() / 1000);

  const converted = [];
  const metas = [];
  const skipped = [];
  const counts = {
    seen: items.length,
    converted: 0,
    incomplete: 0,
    duplicate: 0,
    excluded: 0,
    expired: 0,
    unrecognized: 0,
  };

  let aborted = null;

  for (const item of items) {
    const result = normalizeRecord(item.value, fields);
    if (!result.ok) {
      counts.incomplete++;
      const entry = {
        source: item.source,
        position: item.position,
        emailMasked: result.emailMasked,
        reasons: result.reasons,
      };
      skipped.push(entry);
      if (opts.onInvalid === "abort") {
        aborted = Object.assign({ label: result.label }, entry);
        break;
      }
      continue;
    }
    converted.push(result.value);
    metas.push(result.meta);
  }

  counts.converted = converted.length;

  const warnings = {
    access_token_already_expired: metas.filter((m) => m.expEpoch && m.expEpoch <= nowEpoch).length,
    missing_refresh_token: metas.filter((m) => !m.hasRefreshToken).length,
  };

  if (aborted) {
    return { converted: [], skipped, counts, warnings, outputs: [], aborted, exported_at: exportedAt };
  }

  const outputs = [];
  if (converted.length) {
    if (opts.mode === "split") {
      converted.forEach((item, i) => {
        const name = safeEmailFilename(item.email) || "account-" + (i + 1) + ".json";
        outputs.push({ path: name, json: item });
      });
    } else {
      outputs.push({
        path: "sub2api-" + converted.length + ".json",
        json: dataPayload(converted, exportedAt),
      });
    }
  }

  return { converted, skipped, counts, warnings, outputs, aborted: null, exported_at: exportedAt };
}

/** Stable serialization used by both the CLI and the browser download. */
export function serialize(value) {
  return JSON.stringify(value, null, 2) + "\n";
}
