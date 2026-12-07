import type { RuleMetadata, RulePack } from "@semlintjs/core";
import eventHandlerNamesActionMeta from "./rules/event-handler-names-action/rule.json" with { type: "json" };
import { eventHandlerNamesActionExtractor } from "./rules/event-handler-names-action/extractor.js";

export { eventHandlerNamesActionExtractor };

export const angularRulePack: RulePack = {
  namespace: "angular",
  version: "0.1.0",
  rules: [
    {
      metadata: eventHandlerNamesActionMeta as RuleMetadata,
      extractor: eventHandlerNamesActionExtractor,
    },
  ],
};

export default angularRulePack;
