# SemLint Rules

All shipped rules run **100% locally on CPU** and default to **warnings** (exit code `0`) unless `--max-warnings` is exceeded.

## `@semlintjs/angular`

| Rule | Version | Target | Blind 120-Case Gate (`Q8_0`) | Independent Holdout | Summary |
| --- | --- | --- | --- | --- | --- |
| [`angular/no-state-propagation-in-effect`](./angular/no-state-propagation-in-effect.md) | `0.2.0` | `.ts` | 98.2% P / 98.2% R (`F1 0.982`) | 100.0% P / 100.0% R | Flags `effect()` deriving or propagating state instead of `computed()`, `linkedSignal()`, or `resource()`. |
| [`angular/event-handler-names-action`](./angular/event-handler-names-action.md) | `0.2.0` | `.html`, inline templates | 100.0% P / 100.0% R (`F1 1.000`) | 100.0% P / 100.0% R | Flags template event handlers named after the DOM/UI event (`handleClick`) instead of what they do (`saveProfile`). |
| [`angular/no-data-fetching-in-presentational-component`](./angular/no-data-fetching-in-presentational-component.md) | `0.2.1` | `.ts` | 100.0% P / 100.0% R (`F1 1.000`) | 100.0% P / 87.5% R | Flags reusable presentational UI components fetching data or coupling to global stores. |
| [`angular/prefer-rxjs-for-async-coordination`](./angular/prefer-rxjs-for-async-coordination.md) | `0.1.0` | `.ts` | 100.0% P / 92.7% R (`F0.5 0.985`) | 100.0% P / 95.0% R | Flags hand-rolled debounce, throttle, cancellation/race guards, polling, retry/backoff, batching, or queues where RxJS / `rxResource` belongs. |

## `@semlintjs/ngrx`

| Rule | Version | Target | Blind 120-Case Gate (`Q8_0`) | Independent Holdout | Summary |
| --- | --- | --- | --- | --- | --- |
| [`ngrx/action-as-event`](./ngrx/action-as-event.md) | `0.3.0` | `.ts` | 98.2% P / 100.0% R (`F1 0.991`) | 100.0% P / 100.0% R | Flags `createAction` and `createActionGroup` definitions phrased as imperative commands instead of past-tense events. |

---

## In Development (`staging`)

The following rules are scaffolded on the [`staging`](https://github.com/Armenvardanyan95/semlint/tree/staging) branch and are not yet trained or shipped on `main`:
- `rxjs/no-business-logic-in-tap` (`@semlintjs/rxjs`)
- `angular/no-defer-above-the-fold` (`@semlintjs/angular`)

Want to propose or contribute a new rule? See [CONTRIBUTING.md](../../CONTRIBUTING.md).
