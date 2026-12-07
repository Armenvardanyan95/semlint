import type { RuleMetadata, RulePack } from "@semlintjs/core";
import eventHandlerNamesActionMeta from "./rules/event-handler-names-action/rule.json" with { type: "json" };
import { eventHandlerNamesActionExtractor } from "./rules/event-handler-names-action/extractor.js";
import noStatePropagationInEffectMeta from "./rules/no-state-propagation-in-effect/rule.json" with { type: "json" };
import { noStatePropagationInEffectExtractor } from "./rules/no-state-propagation-in-effect/extractor.js";
import noDeferAboveTheFoldMeta from "./rules/no-defer-above-the-fold/rule.json" with { type: "json" };
import { noDeferAboveTheFoldExtractor } from "./rules/no-defer-above-the-fold/extractor.js";
import noDataFetchingInPresentationalComponentMeta from "./rules/no-data-fetching-in-presentational-component/rule.json" with { type: "json" };
import { noDataFetchingInPresentationalComponentExtractor } from "./rules/no-data-fetching-in-presentational-component/extractor.js";

export {
  eventHandlerNamesActionExtractor,
  noStatePropagationInEffectExtractor,
  noDeferAboveTheFoldExtractor,
  noDataFetchingInPresentationalComponentExtractor,
};

export const angularRulePack: RulePack = {
  namespace: "angular",
  version: "0.2.4",
  rules: [
    {
      metadata: eventHandlerNamesActionMeta as RuleMetadata,
      extractor: eventHandlerNamesActionExtractor,
    },
    {
      metadata: noStatePropagationInEffectMeta as RuleMetadata,
      extractor: noStatePropagationInEffectExtractor,
    },
    {
      metadata: noDeferAboveTheFoldMeta as RuleMetadata,
      extractor: noDeferAboveTheFoldExtractor,
    },
    {
      metadata: noDataFetchingInPresentationalComponentMeta as RuleMetadata,
      extractor: noDataFetchingInPresentationalComponentExtractor,
    },
  ],
};

export default angularRulePack;
