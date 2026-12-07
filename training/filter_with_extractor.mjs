#!/usr/bin/env node
/**
 * Runs a rule's own compiled AST extractor inside the sandbox over raw synthetic code snippets
 * (JSONL on stdin or --input file: { code, filePath?, label, seed_id? }) and emits normalized
 * extracted snippets (JSONL: { snippet, label, seed_id }).
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const ruleIdIdx = args.indexOf("--rule");
const inputIdx = args.indexOf("--input");
const outputIdx = args.indexOf("--output");

if (ruleIdIdx === -1 || inputIdx === -1 || outputIdx === -1) {
  console.error("Usage: filter_with_extractor.mjs --rule <ns/name> --input <in.jsonl> --output <out.jsonl>");
  process.exit(1);
}

const ruleId = args[ruleIdIdx + 1];
const inputPath = args[inputIdx + 1];
const outputPath = args[outputIdx + 1];
const [namespace] = ruleId.split("/");

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const cliEntry = path.join(repoRoot, "packages", "cli", "dist", "index.js");
const packEntry = path.join(repoRoot, "packages", namespace, "dist", "index.js");

const { extractSnippetsFromFile } = await import(pathToFileURL(cliEntry).href);
const packMod = await import(pathToFileURL(packEntry).href);
const pack = packMod.default;
const rule = pack.rules.find((r) => r.metadata.id === ruleId);

if (!rule) {
  console.error(`Rule "${ruleId}" not found in @semlintjs/${namespace}`);
  process.exit(1);
}

const defaultExt = rule.metadata.languages.includes("angular-template") ? "synthetic.html" : "synthetic.ts";
const lines = fs.readFileSync(inputPath, "utf8").split(/\r?\n/).filter((l) => l.trim().length > 0);
const outLines = [];
let kept = 0;
let dropped = 0;

for (const line of lines) {
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    dropped++;
    continue;
  }

  // If the row already carries a normalized `snippet` and no raw `code`, keep it as-is
  if (typeof row.code !== "string") {
    if (typeof row.snippet === "string" && row.snippet.trim().length > 0 && (row.label === 0 || row.label === 1)) {
      outLines.push(JSON.stringify({
        snippet: row.snippet.trim(),
        label: row.label,
        seed_id: row.seed_id ?? null,
        source: row.source ?? "seed",
      }));
      kept++;
    } else {
      dropped++;
    }
    continue;
  }

  try {
    const filePath = row.filePath ?? defaultExt;
    const extracted = extractSnippetsFromFile(filePath, row.code, [rule]);
    if (extracted.length === 0) {
      dropped++;
      continue;
    }
    for (const ex of extracted) {
      outLines.push(JSON.stringify({
        snippet: ex.snippet,
        label: row.label,
        seed_id: row.seed_id ?? null,
        source: row.source ?? "synthetic-ast",
      }));
      kept++;
    }
  } catch {
    dropped++;
  }
}

fs.writeFileSync(outputPath, outLines.join("\n") + (outLines.length ? "\n" : ""), "utf8");
console.log(`[filter_with_extractor] ${ruleId}: kept=${kept}, dropped=${dropped}`);
