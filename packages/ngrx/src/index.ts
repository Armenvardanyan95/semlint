import type { RuleMetadata, RulePack } from "@semlintjs/core";
import actionAsEventMeta from "./rules/action-as-event/rule.json" with { type: "json" };
import { actionAsEventExtractor } from "./rules/action-as-event/extractor.js";

export { actionAsEventExtractor };

export const ngrxRulePack: RulePack = {
  namespace: "ngrx",
  version: "0.1.0",
  rules: [
    {
      metadata: actionAsEventMeta as RuleMetadata,
      extractor: actionAsEventExtractor,
    },
  ],
};

export default ngrxRulePack;
