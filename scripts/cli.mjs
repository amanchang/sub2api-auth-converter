#!/usr/bin/env node
/**
 * sub2api-auth-converter :: CLI
 *
 * Thin shell around docs/core.mjs: read input, call the shared core, write
 * output, print a JSON report. All conversion rules live in the core so the CLI
 * and the browser page cannot disagree.
 *
 * Node 18+, no dependencies.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_FIELDS,
  convert,
  detectSkipHint,
  parseSource,
  referenceFields,
  serialize,
} from "../docs/core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function usage() {
  return [
    "Usage:",
    "  node cli.mjs --input <file|folder> --mode merged --output <output.json>",
    "  node cli.mjs --input <file|folder> --mode split  --output-dir <folder>",
    "",
    "Options:",
    "  --input <path>        Source file or folder (required).",
    "  --mode merged|split   Output shape (required).",
    "  --output <file>       Merged output path.",
    "  --output-dir <dir>    Split output directory.",
    "  --reference <file>    Reference JSON whose field set and order to reuse.",
    "  --on-invalid abort|skip",
    "                        abort (default) stops on the first unusable record;",
    "                        skip converts the rest and reports what was dropped.",
  ].join("\n");
}

function parseArgs(argv) {
  const a = {
    input: null,
    mode: null,
    output: null,
    outputDir: null,
    reference: null,
    onInvalid: "abort",
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    switch (k) {
      case "--input": a.input = v; i++; break;
      case "--mode": a.mode = String(v || "").toLowerCase(); i++; break;
      case "--output": a.output = v; i++; break;
      case "--output-dir": a.outputDir = v; i++; break;
      case "--reference": a.reference = v; i++; break;
      case "--on-invalid": a.onInvalid = String(v || "").toLowerCase(); i++; break;
      case "-h":
      case "--help": a.help = true; break;
      default: throw new Error("unknown argument: " + k);
    }
  }
  if (a.help) return a;
  if (!a.input) throw new Error("--input is required");
  if (!a.mode) throw new Error("--mode is required");
  if (!["merged", "split"].includes(a.mode)) throw new Error("--mode must be merged|split");
  if (!["abort", "skip"].includes(a.onInvalid)) throw new Error("--on-invalid must be abort|skip");
  return a;
}

function readText(file) {
  return fs.readFileSync(file, "utf8");
}

/** Collect records from a file or a folder, matching the documented CLI behaviour. */
function loadRecords(inputPath) {
  const stat = fs.statSync(inputPath);
  const items = [];

  if (stat.isDirectory()) {
    const names = fs
      .readdirSync(inputPath)
      .filter((n) => n.toLowerCase().endsWith(".json"))
      .sort();
    for (const name of names) {
      const full = path.join(inputPath, name);
      const text = readText(full);
      if (detectSkipHint(name, text)) continue;
      const { records, parseError } = parseSource(text, name);
      if (parseError) {
        throw new Error(
          "Failed to parse JSON line in " + full + " (line " + parseError.line + "): " + parseError.message
        );
      }
      items.push(...records);
    }
    return items;
  }

  const name = path.basename(inputPath);
  const { records, parseError } = parseSource(readText(inputPath), name);
  if (parseError) {
    throw new Error(
      "Failed to parse JSON line in " + inputPath + " (line " + parseError.line + "): " + parseError.message
    );
  }
  return records;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, serialize(value), "utf8");
}

function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(usage());
    return 0;
  }

  const fields = args.reference
    ? referenceFields(JSON.parse(readText(args.reference).replace(/^\uFEFF/, "")))
    : DEFAULT_FIELDS;

  const items = loadRecords(args.input);
  if (!items.length) throw new Error("No JSON records found in input.");

  const report = convert(items, { mode: args.mode, fields, onInvalid: args.onInvalid });

  if (report.aborted) {
    const a = report.aborted;
    throw new Error(
      "Record " + a.label + " (" + a.source + ", " + a.position + ") is missing required fields: " +
      a.reasons.map((r) => r.replace(/^missing_/, "")).join(", ")
    );
  }

  const written = [];
  if (args.mode === "merged") {
    if (!args.output) throw new Error("--output is required for merged mode.");
    if (path.resolve(args.output) === path.resolve(args.input)) {
      throw new Error("Refusing to overwrite the input file.");
    }
    writeJson(args.output, report.outputs[0].json);
    written.push(args.output);
  } else {
    const stat = fs.statSync(args.input);
    const outDir =
      args.outputDir || (stat.isDirectory() ? args.input : path.dirname(args.input));
    for (const out of report.outputs) {
      const file = path.join(outDir, out.path);
      writeJson(file, out.json);
      written.push(file);
    }
  }

  console.log(
    JSON.stringify(
      {
        input: args.input,
        mode: args.mode,
        on_invalid: args.onInvalid,
        fields,
        counts: report.counts,
        warnings: report.warnings,
        skipped: report.skipped,
        files_written: written.length,
        output: args.mode === "merged" ? written[0] : path.dirname(written[0] || ""),
        core: path.relative(path.join(HERE, ".."), path.join(HERE, "../docs/core.mjs")).replace(/\\/g, "/"),
      },
      null,
      2
    )
  );
  return 0;
}

try {
  process.exitCode = main();
} catch (err) {
  console.error("ERROR: " + (err && err.message ? err.message : String(err)));
  process.exitCode = 1;
}
