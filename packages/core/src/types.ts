export const BASE_MODEL_CONFIG = {
  id: "google/gemma-3-270m-it",
  ggufRepo: "ggml-org/gemma-3-270m-it-GGUF",
  ggufFilename: "gemma-3-270m-it-Q8_0.gguf",
  downloadUrl:
    "https://huggingface.co/ggml-org/gemma-3-270m-it-GGUF/resolve/main/gemma-3-270m-it-Q8_0.gguf",
  sha256: "0ef57d2c838458a1952664260dcba38e5bdda37494f3af732f06e4add24068e3",
  decisionTokens: {
    pass: { text: "0", id: 236771 },
    fail: { text: "1", id: 236770 },
  },
} as const;

export type RuleLanguage = "typescript" | "angular-template";

export interface SourcePosition {
  /** 1-based line number */
  line: number;
  /** 0-based column number */
  column: number;
}

export interface SourceRange {
  start: SourcePosition;
  end: SourcePosition;
}

export interface RuleAdapterRef {
  url: string | null;
  sha256: string | null;
}

export interface RuleBaseModelRef {
  id: string;
  sha256: string;
}

export interface RuleMetadata {
  id: string;
  version: string;
  languages: RuleLanguage[];
  description: string;
  message: string;
  promptTemplate: string;
  defaultThreshold: number;
  temperature: number;
  baseModel: RuleBaseModelRef;
  adapter: RuleAdapterRef;
}

export interface ExtractedSnippet {
  ruleId: string;
  filePath: string;
  snippet: string;
  loc: SourceRange;
  language: RuleLanguage;
  meta?: Record<string, string | number | boolean>;
}

export interface ExtractorInput {
  filePath: string;
  source: string;
  language: RuleLanguage;
  ast: unknown;
}

export interface RuleExtractor {
  readonly id: string;
  readonly languages: readonly RuleLanguage[];
  extract(input: ExtractorInput): ExtractedSnippet[];
}

export interface BundledRule {
  readonly metadata: RuleMetadata;
  readonly extractor: RuleExtractor;
}

export interface RulePack {
  readonly namespace: string;
  readonly version: string;
  readonly rules: readonly BundledRule[];
}

export interface DatasetExample {
  snippet: string;
  label: 0 | 1;
  note?: string;
  category?: string;
}

export interface ScoreResult {
  /** Raw logit margin: log P("1") - log P("0") */
  delta: number;
  /** Calibrated fail probability: sigmoid(delta / temperature) */
  failProbability: number;
  cached: boolean;
}
