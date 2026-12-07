import type { RuleMetadata, RulePack } from "@semlintjs/core";
import eventHandlerNamesActionMeta from "./rules/event-handler-names-action/rule.json" with { type: "json" };
import { eventHandlerNamesActionExtractor } from "./rules/event-handler-names-action/extractor.js";
import noDeferAboveTheFoldMeta from "./rules/no-defer-above-the-fold/rule.json" with { type: "json" };
import { noDeferAboveTheFoldExtractor } from "./rules/no-defer-above-the-fold/extractor.js";

export { eventHandlerNamesActionExtractor, noDeferAboveTheFoldExtractor };

export const angularRulePack: RulePack = {
  namespace: "angular",
  version: "0.1.0",
  rules: [
    {
      metadata: eventHandlerNamesActionMeta as RuleMetadata,
      extractor: eventHandlerNamesActionExtractor,
    },
    {
      metadata: noDeferAboveTheFoldMeta as RuleMetadata,
      extractor: noDeferAboveTheFoldExtractor,
    },
  ],
};

export default angularRulePack;
