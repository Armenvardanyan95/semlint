import path from "node:path";
import type { RuleMetadata, SourceRange } from "@semlintjs/core";

export type OutputFormat = "stylish" | "json" | "sarif";

export interface LintWarning {
  ruleId: string;
  filePath: string;
  loc: SourceRange;
  message: string;
  confidence: number;
  delta: number;
  threshold: number;
  snippet: string;
}

export interface RunStats {
  filesScanned: number;
  snippetsExtracted: number;
  cacheHits: number;
  inferencesRun: number;
  warnings: number;
  elapsedMs: number;
}

export interface FormatInput {
  cwd: string;
  cliVersion: string;
  warnings: readonly LintWarning[];
  rules: readonly RuleMetadata[];
  stats: RunStats;
}

export function formatStylish(input: FormatInput): string {
  const lines: string[] = [];
  const byFile = new Map<string, LintWarning[]>();

  for (const w of input.warnings) {
    const rel = path.relative(input.cwd, w.filePath) || w.filePath;
    const list = byFile.get(rel) ?? [];
    list.push(w);
    byFile.set(rel, list);
  }

  for (const [relFile, list] of [...byFile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push("");
    lines.push(relFile);
    const sorted = [...list].sort(
      (a, b) => a.loc.start.line - b.loc.start.line || a.loc.start.column - b.loc.start.column,
    );
    for (const w of sorted) {
      const pos = `${w.loc.start.line}:${w.loc.start.column + 1}`.padEnd(8);
      const pct = `${(w.confidence * 100).toFixed(1)}%`;
      lines.push(`  ${pos} warn  ${w.message}  [${w.ruleId} @ ${pct}]`);
    }
  }

  if (lines.length > 0) lines.push("");
  const s = input.stats;
  lines.push(
    `SemLint: ${s.warnings} warning(s) across ${s.filesScanned} file(s) ` +
      `(${s.snippetsExtracted} snippet(s), ${s.cacheHits} cached, ${s.inferencesRun} evaluated in ${s.elapsedMs}ms)`,
  );
  return lines.join("\n");
}

export function formatJson(input: FormatInput): string {
  return JSON.stringify(
    {
      version: input.cliVersion,
      warnings: input.warnings.map((w) => ({
        ...w,
        filePath: path.relative(input.cwd, w.filePath) || w.filePath,
      })),
      stats: input.stats,
    },
    null,
    2,
  );
}

export function formatSarif(input: FormatInput): string {
  const sarif = {
    $schema:
      "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1/schema/sarif-schema-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "SemLint",
            version: input.cliVersion,
            informationUri: "https://github.com/Armenvardanyan95/semlint",
            rules: input.rules.map((r) => ({
              id: r.id,
              shortDescription: { text: r.description },
              defaultConfiguration: { level: "warning" },
            })),
          },
        },
        results: input.warnings.map((w) => {
          const uri = (path.relative(input.cwd, w.filePath) || w.filePath).replace(/\\/g, "/");
          return {
            ruleId: w.ruleId,
            level: "warning",
            message: {
              text: `${w.message} (confidence ${(w.confidence * 100).toFixed(1)}%)`,
            },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri },
                  region: {
                    startLine: w.loc.start.line,
                    startColumn: w.loc.start.column + 1,
                    endLine: w.loc.end.line,
                    endColumn: w.loc.end.column + 1,
                  },
                },
              },
            ],
            properties: {
              confidence: Number(w.confidence.toFixed(4)),
              delta: Number(w.delta.toFixed(4)),
              threshold: w.threshold,
            },
          };
        }),
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}

export function formatOutput(format: OutputFormat, input: FormatInput): string {
  if (format === "json") return formatJson(input);
  if (format === "sarif") return formatSarif(input);
  return formatStylish(input);
}
