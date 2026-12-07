import type { RuleMetadata, RulePack } from "@semlintjs/core";
import noBusinessLogicInTapMeta from "./rules/no-business-logic-in-tap/rule.json" with { type: "json" };
import { noBusinessLogicInTapExtractor } from "./rules/no-business-logic-in-tap/extractor.js";

export { noBusinessLogicInTapExtractor };

export const rxjsRulePack: RulePack = {
  namespace: "rxjs",
  version: "0.1.0",
  rules: [
    {
      metadata: noBusinessLogicInTapMeta as RuleMetadata,
      extractor: noBusinessLogicInTapExtractor,
    },
  ],
};

export default rxjsRulePack;
