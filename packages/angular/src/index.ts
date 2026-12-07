import type { RuleMetadata, RulePack } from "@semlintjs/core";
import eventHandlerNamesActionMeta from "./rules/event-handler-names-action/rule.json" with { type: "json" };
import { eventHandlerNamesActionExtractor } from "./rules/event-handler-names-action/extractor.js";
import noStatePropagationInEffectMeta from "./rules/no-state-propagation-in-effect/rule.json" with { type: "json" };
import { noStatePropagationInEffectExtractor } from "./rules/no-state-propagation-in-effect/extractor.js";

export { eventHandlerNamesActionExtractor, noStatePropagationInEffectExtractor };

export const angularRulePack: RulePack = {
  namespace: "angular",
  version: "0.2.1",
  rules: [
    {
      metadata: eventHandlerNamesActionMeta as RuleMetadata,
      extractor: eventHandlerNamesActionExtractor,
    },
    {
      metadata: noStatePropagationInEffectMeta as RuleMetadata,
      extractor: noStatePropagationInEffectExtractor,
    },
  ],
};

export default angularRulePack;
