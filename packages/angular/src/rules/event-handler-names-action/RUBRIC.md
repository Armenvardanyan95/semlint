# Rubric: `angular/event-handler-names-action`

Enforces the official Angular Style Guide rule (`angular.dev/style-guide`):
**"Name event handlers for what they do, rather than for the triggering event."**

Normalized snippet format: `(<eventName>) -> <handlerName>`

## Label `0` (PASS — Names What the Handler Does)
- Domain or UI intent verbs (with or without an `on` prefix):
  - `(click) -> saveProfile`
  - `(click) -> onSave`
  - `(click) -> openCheckoutModal`
  - `(click) -> deleteOrder`
  - `(click) -> toggleSidebar`
  - `(change) -> filterByCategory`
  - `(input) -> searchProducts`
  - `(blur) -> validateEmail`
  - `(keydown.enter) -> submitSearch`
  - `(keydown.escape) -> closeDialog`
  - `(scroll) -> loadNextPage`
  - `(ngSubmit) -> createAccount`
  - `(selectionChange) -> applyDateRange`
- Action names that happen to mention a DOM noun as the **object** of a real action:
  - `(click) -> trackClickMetric`
  - `(click) -> copyClickUrl`
  - `(click) -> logClickEvent`
  - `(change) -> recordChangeHistory`
  - `(focus) -> highlightActiveField`
- Borderline mixed action+event names where a clear domain verb is present (e.g. `onSaveClick`, `handleDeleteClick`) default to **PASS** (`0`) to maintain high precision.

## Label `1` (FAIL — Named After the Triggering DOM/UI Event)
- Generic DOM event echo names:
  - `(click) -> onClick`, `(click) -> handleClick`, `(click) -> clicked`
  - `(change) -> onChange`, `(change) -> handleChange`, `(change) -> valueChanged`
  - `(input) -> onInput`, `(input) -> handleInput`
  - `(blur) -> onBlur`, `(blur) -> handleBlur`
  - `(focus) -> onFocus`, `(focus) -> handleFocus`
  - `(scroll) -> onScroll`, `(scroll) -> handleScroll`
  - `(mouseenter) -> onMouseEnter`, `(mouseleave) -> handleMouseLeave`, `(mouseover) -> handleHover`
  - `(keydown.enter) -> onEnterPressed`, `(keydown) -> handleKeyDown`, `(keyup.escape) -> onEscapeKey`
  - `(dblclick) -> onDoubleClick`
  - `(submit) -> onSubmit`, `(ngSubmit) -> onFormSubmit`, `(ngSubmit) -> handleSubmit`
- Element + DOM event names (still only describe the UI gesture, not what it does):
  - `(click) -> handleButtonClick`, `(click) -> onBtnClick`, `(click) -> onRowClick`, `(click) -> onTabClicked`, `(click) -> onIconClick`, `(click) -> onCardClicked`, `(click) -> onLinkClick`
  - `(change) -> onSelectChange`, `(change) -> handleDropdownChange`, `(change) -> onCheckboxChange`, `(change) -> onFileInputChange`
  - `(blur) -> handleInputBlur`, `(focus) -> onFieldFocus`
  - `(selectionChange) -> onSelectionChange`, `(page) -> onPageEvent`
