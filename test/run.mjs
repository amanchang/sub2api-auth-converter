#!/usr/bin/env node
/**
 * Zero-dependency test runner.
 *
 * Golden files in test/golden/ were produced by the original Python
 * implementation before it was removed. Any behaviour drift in docs/core.mjs
 * shows up here as a field-level diff.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

import {
  DEFAULT_FIELDS,
  convert,
  detectSkipHint,
  fmtEpoch,
  maskEmail,
  parseSource,
  referenceFields,
  serialize,
} from "../docs/core.mjs";
import { LANGS, STRINGS, resolveLang, t } from "../docs/i18n.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const FIX = path.join(HERE, "fixtures");
const GOLD = path.join(HERE, "golden");

let pass = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass++;
  } catch (err) {
    failures.push(name + ": " + (err && err.message ? err.message : String(err)));
  }
}

function eq(actual, expected, what) {
  const a = JSON.stringify(actual, null, 2);
  const b = JSON.stringify(expected, null, 2);
  if (a !== b) {
    throw new Error((what || "value") + " mismatch\n--- actual\n" + a + "\n--- expected\n" + b);
  }
}

function readText(p) {
  return fs.readFileSync(p, "utf8");
}

function readGold(rel) {
  return JSON.parse(readText(path.join(GOLD, rel)));
}

/** Same folder walk the CLI performs, so golden folder cases stay comparable. */
function loadRecords(inputPath) {
  const stat = fs.statSync(inputPath);
  if (stat.isDirectory()) {
    const items = [];
    for (const name of fs.readdirSync(inputPath).filter((n) => n.toLowerCase().endsWith(".json")).sort()) {
      const text = readText(path.join(inputPath, name));
      if (detectSkipHint(name, text)) continue;
      const { records, parseError } = parseSource(text, name);
      if (parseError) throw new Error("unexpected parse error in " + name);
      items.push(...records);
    }
    return items;
  }
  const { records, parseError } = parseSource(readText(inputPath), path.basename(inputPath));
  if (parseError) throw new Error("unexpected parse error in " + inputPath);
  return records;
}

function runMerged(input, fields) {
  const report = convert(loadRecords(input), { mode: "merged", fields, onInvalid: "abort" });
  if (report.aborted) throw new Error("unexpected abort: " + JSON.stringify(report.aborted));
  const json = JSON.parse(JSON.stringify(report.outputs[0].json));
  delete json.exported_at;
  return { report, json };
}

function runSplit(input, fields) {
  const report = convert(loadRecords(input), { mode: "split", fields, onInvalid: "abort" });
  if (report.aborted) throw new Error("unexpected abort: " + JSON.stringify(report.aborted));
  const map = {};
  for (const out of report.outputs) map[out.path] = out.json;
  return { report, map };
}

/* ------------------------------------------------------- golden: merged mode */

const mergedCases = [
  ["single-object-merged", path.join(FIX, "single-object.json")],
  ["array-merged", path.join(FIX, "array.json")],
  ["lines-merged", path.join(FIX, "lines.jsonl")],
  ["text-export-merged", path.join(FIX, "text-export.txt")],
  ["nested-accounts-merged", path.join(FIX, "nested-accounts.json")],
  ["nested-single-merged", path.join(FIX, "nested-single.json")],
  ["folder-merged", path.join(FIX, "folder")],
];

for (const [name, input] of mergedCases) {
  check("golden merged " + name, () => {
    const { json } = runMerged(input, DEFAULT_FIELDS);
    eq(json, readGold(name + ".json"), name);
  });
}

check("golden merged reference-merged", () => {
  const fields = referenceFields(JSON.parse(readText(path.join(FIX, "reference-fields.json"))));
  const { json } = runMerged(path.join(FIX, "array.json"), fields);
  eq(json, readGold("reference-merged.json"), "reference-merged");
});

/* -------------------------------------------------------- golden: split mode */

const splitCases = [
  ["array-split", path.join(FIX, "array.json"), DEFAULT_FIELDS],
  ["folder-split", path.join(FIX, "folder"), DEFAULT_FIELDS],
];

for (const [name, input, fields] of splitCases) {
  check("golden split " + name, () => {
    const { map } = runSplit(input, fields);
    const goldDir = path.join(GOLD, name);
    const goldNames = fs.readdirSync(goldDir).sort();
    eq(Object.keys(map).sort(), goldNames, name + " filenames");
    for (const file of goldNames) {
      eq(map[file], JSON.parse(readText(path.join(goldDir, file))), name + "/" + file);
    }
  });
}

check("golden split reference-split", () => {
  const fields = referenceFields(JSON.parse(readText(path.join(FIX, "reference-fields.json"))));
  const { map } = runSplit(path.join(FIX, "array.json"), fields);
  const goldDir = path.join(GOLD, "reference-split");
  const goldNames = fs.readdirSync(goldDir).sort();
  eq(Object.keys(map).sort(), goldNames, "reference-split filenames");
  for (const file of goldNames) {
    eq(map[file], JSON.parse(readText(path.join(goldDir, file))), "reference-split/" + file);
  }
});

/* ----------------------------------------------------- shape of split output */

check("split output is a flat field object, not sub2api-data", () => {
  const { map } = runSplit(path.join(FIX, "array.json"), DEFAULT_FIELDS);
  const one = map["alpha@example.com.json"];
  eq(Object.keys(one), DEFAULT_FIELDS, "split keys");
  if ("accounts" in one || one.type === "sub2api-data") {
    throw new Error("split output must not be wrapped in sub2api-data");
  }
});

check("merged output is sub2api-data with accounts", () => {
  const { json } = runMerged(path.join(FIX, "array.json"), DEFAULT_FIELDS);
  eq(json.type, "sub2api-data", "merged type");
  eq(json.version, 1, "merged version");
  eq(Array.isArray(json.accounts), true, "merged accounts");
  eq(json.accounts[0].platform, "openai", "merged platform");
  eq(json.accounts[0].concurrency, 10, "merged concurrency");
});

/* ----------------------------------------------------------- fixed +08:00 tz */

check("fmtEpoch pins +08:00 regardless of host timezone", () => {
  eq(fmtEpoch(0), "1970-01-01T08:00:00+08:00", "epoch 0");
  eq(fmtEpoch(1767225600), "2026-01-01T08:00:00+08:00", "iat");
  eq(fmtEpoch(1767312000), "2026-01-02T08:00:00+08:00", "exp");
  eq(fmtEpoch("1767225600"), "2026-01-01T08:00:00+08:00", "string epoch");
});

check("golden timestamps carry +08:00", () => {
  const one = readGold("array-split/bravo@example.com.json");
  if (!String(one.last_refresh).endsWith("+08:00")) throw new Error("last_refresh lost +08:00");
  if (!String(one.expired).endsWith("+08:00")) throw new Error("expired lost +08:00");
});

/* -------------------------------------------------------------- error paths */

check("abort mode stops on the first unusable record", () => {
  const items = loadRecords(path.join(FIX, "missing-id-token.json"));
  const report = convert(items, { mode: "merged", onInvalid: "abort" });
  if (!report.aborted) throw new Error("expected abort");
  eq(report.outputs.length, 0, "outputs");
  eq(report.aborted.reasons, ["missing_id_token"], "reasons");
  eq(report.aborted.position, "record 2", "position");
  eq(report.aborted.emailMasked, "b****@example.com", "masked email");
});

check("skip mode converts the rest and reports the drop", () => {
  const items = loadRecords(path.join(FIX, "missing-id-token.json"));
  const report = convert(items, { mode: "merged", onInvalid: "skip" });
  eq(report.aborted, null, "aborted");
  eq(report.counts.seen, 3, "seen");
  eq(report.counts.converted, 2, "converted");
  eq(report.counts.incomplete, 1, "incomplete");
  eq(report.skipped.length, 1, "skipped length");
  eq(report.skipped[0].reasons, ["missing_id_token"], "reason");
  eq(report.outputs[0].json.accounts.length, 2, "accounts");
});

check("empty input yields zero records", () => {
  const { records, parseError } = parseSource(readText(path.join(FIX, "empty.json")), "empty.json");
  eq(records.length, 0, "records");
  eq(parseError, null, "parseError");
});

check("broken JSON reports a line number", () => {
  const { records, parseError } = parseSource(readText(path.join(FIX, "bad-syntax.json")), "bad-syntax.json");
  eq(records.length, 0, "records");
  if (!parseError) throw new Error("expected a parse error");
  eq(parseError.line, 1, "line");
});

check("all records unusable produces no outputs", () => {
  const report = convert(
    [{ source: "x.json", position: "record 1", value: { email: "z@example.com" } }],
    { mode: "merged", onInvalid: "skip" }
  );
  eq(report.outputs.length, 0, "outputs");
  eq(report.counts.converted, 0, "converted");
  eq(report.skipped[0].reasons.length > 0, true, "reasons");
});

/* ------------------------------------------------------------- skip hints */

check("skip hints match the CLI folder rules", () => {
  eq(detectSkipHint("sub2api-backup.json", "{}").reason, "looks_like_output", "sub2api");
  eq(detectSkipHint("combined_x.json", "{}").reason, "looks_like_combined", "combined_");
  eq(detectSkipHint("manifest.json", "{}").reason, "manifest_file", "manifest");
  eq(detectSkipHint("accounts.json", "[{}]").reason, "top_level_array", "array");
  eq(detectSkipHint("notes.md", "{}").reason, "unsupported_extension", "extension");
  eq(detectSkipHint("auth-export.json", "{}"), null, "clean file");
  eq(detectSkipHint("accounts.jsonl", '{"a":1}'), null, "jsonl");
});

/* ------------------------------------------------------------------ privacy */

check("email masking keeps only the first character and the domain", () => {
  eq(maskEmail("bravo@example.com"), "b****@example.com", "normal");
  eq(maskEmail(""), "", "empty");
  eq(maskEmail("noatsign"), "n****", "no @");
});

check("no token values appear in the report", () => {
  const items = loadRecords(path.join(FIX, "missing-id-token.json"));
  const report = convert(items, { mode: "merged", onInvalid: "skip" });
  const text = JSON.stringify({ counts: report.counts, skipped: report.skipped, warnings: report.warnings });
  if (text.includes("eyJ")) throw new Error("report leaked a JWT");
  if (text.includes("rt_")) throw new Error("report leaked a refresh token");
});

/* ------------------------------------------------------------ serialization */

check("serialize ends with a trailing newline", () => {
  const s = serialize({ a: 1 });
  if (!s.endsWith("\n")) throw new Error("missing trailing newline");
});

/* ------------------------------------------------- source-level privacy scan */

check("shipped source makes no network calls", () => {
  const files = [
    "docs/core.mjs",
    "docs/ui.js",
    "docs/i18n.js",
    "docs/index.html",
    "docs/app.css",
    "scripts/cli.mjs",
  ];
  // Allowed URL strings are documentation links, the SVG XML namespace and the
  // OpenAI JWT claim namespace. None of them is ever requested at runtime.
  const allowedHosts = [
    "github.com",
    "amanchang.github.io",
    "semver.org",
    "developer.mozilla.org",
    "opensource.org",
    "unpkg.com",
    "www.w3.org",
    "api.openai.com",
  ];
  const banned = [/\bfetch\s*\(/, /new\s+XMLHttpRequest/, /navigator\.sendBeacon/, /new\s+WebSocket/, /import\s*\(\s*["'`]https?:/];
  for (const rel of files) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) throw new Error("missing file: " + rel);
    const text = readText(full);
    for (const re of banned) {
      if (re.test(text)) throw new Error(rel + " matches banned pattern " + re);
    }
    for (const m of text.matchAll(/https?:\/\/([^\s"'`)<>]+)/g)) {
      const host = m[1].split("/")[0];
      if (!allowedHosts.includes(host)) throw new Error(rel + " references an unexpected host: " + host);
    }
  }
});

check("vendor checksums match", () => {
  const sums = path.join(ROOT, "docs", "vendor", "CHECKSUMS");
  for (const line of readText(sums).split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#")) continue;
    const [hash, name] = s.split(/\s+/);
    const full = path.join(ROOT, "docs", "vendor", name);
    const actual = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
    if (actual !== hash) throw new Error(name + " sha256 mismatch: " + actual + " != " + hash);
  }
});

check("i18n keys are identical across all three languages", () => {
  const base = Object.keys(STRINGS["zh-TW"]).sort();
  eq(LANGS, ["zh-TW", "zh-CN", "en"], "language list");
  for (const lang of LANGS) {
    const keys = Object.keys(STRINGS[lang]).sort();
    const missing = base.filter((k) => !keys.includes(k));
    const extra = keys.filter((k) => !base.includes(k));
    if (missing.length || extra.length) {
      throw new Error(lang + " missing=" + JSON.stringify(missing) + " extra=" + JSON.stringify(extra));
    }
    for (const k of keys) {
      if (typeof STRINGS[lang][k] !== "string" || STRINGS[lang][k] === "") {
        throw new Error(lang + " has an empty value for " + k);
      }
    }
  }
});

check("every data-i18n key used by the page exists", () => {
  const html = readText(path.join(ROOT, "docs", "index.html"));
  const keys = new Set();
  for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) keys.add(m[1]);
  for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
    for (const pair of m[1].split(";")) {
      const key = pair.split(":")[1];
      if (key) keys.add(key.trim());
    }
  }
  if (keys.size === 0) throw new Error("index.html has no data-i18n keys");
  const missing = [...keys].filter((k) => STRINGS["zh-TW"][k] === undefined);
  eq(missing, [], "keys missing from i18n.js");
});

check("language resolution falls back sensibly", () => {
  eq(resolveLang("zh-TW"), "zh-TW", "exact");
  eq(resolveLang("zh-Hant-TW"), "zh-TW", "traditional");
  eq(resolveLang("zh-CN"), "zh-CN", "simplified");
  eq(resolveLang("zh-Hans"), "zh-CN", "hans");
  eq(resolveLang("fr-FR"), "en", "unknown");
  eq(resolveLang(""), "en", "empty");
  eq(t("zh-TW", "card1.records", { n: 5 }), "讀到 5 筆", "interpolation");
});

/* --------------------------------------------------------------------- done */

const total = pass + failures.length;
if (failures.length) {
  console.error("FAIL " + failures.length + "/" + total);
  for (const f of failures) console.error("\n- " + f);
  process.exitCode = 1;
} else {
  console.log("ok " + pass + "/" + total);
}
