# `angular/event-handler-names-action`

Flags Angular template event handlers named after the triggering DOM or UI event (e.g., `handleClick`, `onSelectChange`) instead of what the handler actually does (e.g., `saveProfile`, `filterByCategory`).

| Property | Value |
| --- | --- |
| **Package** | `@semlintjs/angular` |
| **Rule Version** | `0.2.0` |
| **Languages** | `angular-template` (`.html` files and inline `@Component({ template })` in `.ts`) |
| **Default Threshold** | `0.85` (calibrated temperature `T = 0.8823`) |
| **Blind 120-Case Gate (CPU `Q8_0`)** | **100.0%** Precision / **100.0%** Recall (`F1 1.000`) |
| **Independent Blind Holdout** | **100.0%** Precision / **100.0%** Recall (`44/44`) |

---

## Why This Rule Exists

The official [Angular Style Guide](https://angular.dev/style-guide) advises naming event handlers after **what they do**, not **which event triggered them**. Action-oriented names make templates self-documenting and stay accurate even when the triggering UI interaction changes (for example, from a click to a keyboard shortcut).

**Why AST-only linting isn't enough:** Regex rules that ban words like `click`, `change`, `focus`, or `input` break on legitimate domain actions whose object happens to be a DOM term — such as `trackClickConversion()`, `recordChangeHistory()`, or `highlightActiveField()`.

---

## Rule Details

### Incorrect (Flagged)

- **Generic DOM/UI event echoes:**

```html
<button (click)="onClick()">Save</button>
<button (click)="handleClick()">Save</button>
<input (input)="onInput($event)" />
<input (blur)="handleBlur()" />
<form (ngSubmit)="onSubmit()"></form>
<input (keydown.enter)="onEnterPressed()" />
```

- **Element + event echoes** (still only describe the gesture, not the intent):

```html
<button (click)="handleButtonClick()">Save</button>
<select (change)="onSelectChange($event)"></select>
<input (blur)="handleInputBlur()" />
<mat-select (selectionChange)="onSelectionChange($event)"></mat-select>
<div (click)="onRowClick(item)"></div>
```

### Correct (Passes)

- **Domain or UI intent verbs** (with or without an `on` prefix):

```html
<button (click)="saveProfile()">Save</button>
<button (click)="onSave()">Save</button>
<button (click)="toggleSidebar()">Menu</button>
<input (input)="searchProducts($event)" />
<input (blur)="validateEmail()" />
<input (keydown.enter)="submitSearch()" />
<form (ngSubmit)="createAccount()"></form>
```

- **Action names containing a DOM noun as the object of a real action:**

```html
<button (click)="trackClickConversion()">Buy</button>
<button (click)="copyClickUrl()">Copy</button>
<select (change)="recordChangeHistory($event)"></select>
<input (focus)="highlightActiveField()" />
```

- **Borderline mixed action + event names** with a clear domain verb (e.g. `onSaveClick`, `handleDeleteClick`) default to **PASS** to keep precision high.

---

## How Extraction Works

- Parses both standalone `.html` templates and inline `@Component({ template })` strings inside any `.ts` file, mapping warnings back to exact `.ts` line/column numbers.
- Extracts every `BoundEvent` method call into the normalized pair `(<eventName>) -> <handlerName>` (including chained expressions like `(click)="$event.stopPropagation(); saveProfile()"`).
- Deterministically ignores calls on `$event` and standard plumbing methods (`stopPropagation`, `stopImmediatePropagation`, `preventDefault`, `emit`, `next`, `set`, `update`).

---

## Usage & Suppression

Run only this rule:

```bash
npx semlint src/ --rule angular/event-handler-names-action
```

Suppress an intentional case inline in HTML or inline templates:

```html
<!-- semlint-disable-next-line angular/event-handler-names-action -- public wrapper API -->
<button (click)="handleClick()">Legacy</button>
```

---

## Source & References

- [Rules Index](../README.md)
- [rule.json](../../../packages/angular/src/rules/event-handler-names-action/rule.json) · [extractor.ts](../../../packages/angular/src/rules/event-handler-names-action/extractor.ts) · [RUBRIC.md](../../../packages/angular/src/rules/event-handler-names-action/RUBRIC.md)
