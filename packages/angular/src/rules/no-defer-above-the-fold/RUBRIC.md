# Rubric: `angular/no-defer-above-the-fold`

Flags `@defer` blocks that delay rendering of likely **above-the-fold Largest Contentful Paint (LCP)** or critical first-paint UI.

## Label `0` (PASS — Safe / Good Use of `@defer`)
- Secondary, interactive, or lazily opened UI even when mounted near the top of the page:
  - Modals, dialogs, drawers, dropdowns, popovers, tooltips, mega-menus, cookie consent banners
  - User-initiated triggers (`on interaction`, `on hover`) on menus, search overlays, or popups
- Below-the-fold sections:
  - Comments, reviews, related products, analytics charts, maps, rich-text editors, footers, recommendations, secondary tabs
- Ambiguous generic component tags (`<app-section>`, `<app-widget>`) with no clear above-the-fold signal default to **PASS** (`0`).

## Label `1` (FAIL — Likely Above-the-Fold LCP Regression)
- Eager/automatic `@defer` (`default (on idle)`, `on idle`, `on viewport`, `on timer`, `on immediate`, `when ...`) wrapping primary above-the-fold UI:
  - Top navigation bars, headers, mastheads (`<app-navbar>`, `<app-top-bar>`, `<header>`, `<nav>`)
  - Hero sections, hero banners, above-the-fold promotional banners (`<app-hero>`, `<app-hero-banner>`, `class="hero"`)
  - Primary page headline or priority hero image (`<h1>`, `<img ngSrc priority>`) at top of page
  - Main page shell or primary search bar at top of page
