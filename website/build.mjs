#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import hljs from "highlight.js";
import { Marked } from "marked";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const srcDir = path.join(__dirname, "src");
const distDir = path.join(__dirname, "dist");

const GITHUB_REPO = "https://github.com/Armenvardanyan95/semlint";
const GITHUB_BLOB_MAIN = `${GITHUB_REPO}/blob/main`;
const rawBase = process.env.BASE_PATH ?? "/semlint/";
const BASE_PATH = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;

function contentHash(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex").slice(0, 8);
}

const ASSETS = {
  css: `assets/styles.${contentHash(path.join(srcDir, "styles.css"))}.css`,
  js: `assets/client.${contentHash(path.join(srcDir, "client.js"))}.js`,
  logo: `assets/logo.${contentHash(path.join(srcDir, "logo.svg"))}.svg`,
};

const cliPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "packages/cli/package.json"), "utf8"));
const CLI_VERSION = cliPkg.version ?? "0.1.1";

function loadRuleMeta(relPath) {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, relPath), "utf8"));
}

const GUIDE_SECTIONS = [
  {
    title: "Getting started",
    items: [
      {
        title: "Installation and CLI",
        route: "guide/getting-started",
        source: "docs/getting-started.md",
      },
      {
        title: "Architecture",
        route: "guide/architecture",
        source: "docs/architecture.md",
      },
    ],
  },
  {
    title: "Angular rules",
    items: [
      {
        title: "All rules",
        route: "guide/rules",
        source: "docs/rules/README.md",
      },
      {
        title: "no-state-propagation-in-effect",
        route: "guide/rules/angular/no-state-propagation-in-effect",
        source: "docs/rules/angular/no-state-propagation-in-effect.md",
      },
      {
        title: "event-handler-names-action",
        route: "guide/rules/angular/event-handler-names-action",
        source: "docs/rules/angular/event-handler-names-action.md",
      },
      {
        title: "no-data-fetching-in-presentational-component",
        route: "guide/rules/angular/no-data-fetching-in-presentational-component",
        source: "docs/rules/angular/no-data-fetching-in-presentational-component.md",
      },
      {
        title: "prefer-rxjs-for-async-coordination",
        route: "guide/rules/angular/prefer-rxjs-for-async-coordination",
        source: "docs/rules/angular/prefer-rxjs-for-async-coordination.md",
      },
    ],
  },
  {
    title: "NgRx rules",
    items: [
      {
        title: "action-as-event",
        route: "guide/rules/ngrx/action-as-event",
        source: "docs/rules/ngrx/action-as-event.md",
      },
    ],
  },
  {
    title: "Contributing",
    items: [
      {
        title: "Contribution guide",
        route: "guide/contributing",
        source: "CONTRIBUTING.md",
      },
    ],
  },
];

const FLATTENED_PAGES = [];
const SOURCE_TO_ROUTE = new Map();

for (const sec of GUIDE_SECTIONS) {
  for (const item of sec.items) {
    const absSource = path.resolve(repoRoot, item.source);
    const entry = {
      ...item,
      section: sec.title,
      absSource,
      url: `${BASE_PATH}${item.route}/`,
    };
    FLATTENED_PAGES.push(entry);
    SOURCE_TO_ROUTE.set(absSource, entry.url);
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripTags(html) {
  return html.replace(/<[^>]+>/g, "").trim();
}

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[`'"()[\]{}]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function highlightCode(code, lang) {
  if (lang && hljs.getLanguage(lang)) {
    return hljs.highlight(code, { language: lang }).value;
  }
  return escapeHtml(code);
}

function preprocessMath(markdown) {
  const formatTex = (tex) =>
    tex
      .trim()
      .replace(/\\Delta/g, "Δ")
      .replace(/\\sigma\\!\\left\(/g, "σ(")
      .replace(/\\right\)/g, ")")
      .replace(/\\sigma/g, "σ")
      .replace(/\\log/g, "log")
      .replace(/\\text\{([^}]+)\}/g, "$1")
      .replace(/e\^\{-([^}]+)\}/g, "e<sup>−$1</sup>")
      .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_m, num, den) => {
        const cleanNum = num.trim();
        const cleanDen = den.trim();
        const wrappedDen = /\s/.test(cleanDen) ? `(${cleanDen})` : cleanDen;
        return `${cleanNum} / ${wrappedDen}`;
      })
      .replace(/ - /g, " − ");

  let out = markdown.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) => {
    return `\n<div class="math-block">${formatTex(expr)}</div>\n`;
  });

  out = out.replace(/(`[^`]*`)|\$([^$\n]+?)\$/g, (match, codeSpan, expr) => {
    if (codeSpan) return codeSpan;
    return `<span class="math-inline">${formatTex(expr)}</span>`;
  });

  return out;
}

function resolveHref(href, currentAbsSource) {
  if (!href || href.startsWith("#") || /^(https?:|mailto:)/i.test(href)) {
    return href;
  }

  const [rawPath, hash] = href.split("#");
  const absTarget = path.resolve(path.dirname(currentAbsSource), rawPath);
  const hashSuffix = hash ? `#${hash}` : "";

  if (SOURCE_TO_ROUTE.has(absTarget)) {
    return `${SOURCE_TO_ROUTE.get(absTarget)}${hashSuffix}`;
  }

  const relFromRepo = path.relative(repoRoot, absTarget).replace(/\\/g, "/");
  if (!relFromRepo.startsWith("..")) {
    return `${GITHUB_BLOB_MAIN}/${relFromRepo}${hashSuffix}`;
  }

  return href;
}

function renderMarkdown(markdown, currentAbsSource) {
  const headings = [];
  const usedSlugs = new Map();

  const marked = new Marked({ gfm: true, breaks: false });

  const renderer = {
    heading({ tokens, depth }) {
      const innerHtml = this.parser.parseInline(tokens);
      const plain = stripTags(innerHtml);
      let slug = slugify(plain) || `section-${headings.length + 1}`;
      const count = usedSlugs.get(slug) ?? 0;
      usedSlugs.set(slug, count + 1);
      if (count > 0) slug = `${slug}-${count + 1}`;

      if (depth === 2 || depth === 3) {
        headings.push({ level: depth, text: plain, id: slug });
      }

      const anchor =
        depth >= 2 && depth <= 3
          ? `<a class="heading-anchor" href="#${slug}" aria-label="Link to ${escapeHtml(plain)}">#</a>`
          : "";

      return `<h${depth} id="${slug}">${innerHtml}${anchor}</h${depth}>\n`;
    },

    code({ text, lang }) {
      const language = (lang || "").trim().toLowerCase();
      const highlighted = highlightCode(text, language);
      const displayLang = language || "text";
      return `
        <div class="code-block">
          <div class="code-block-header">
            <span>${escapeHtml(displayLang)}</span>
            <button type="button" class="code-copy-btn" data-copy-text="${escapeHtml(text)}">Copy</button>
          </div>
          <pre><code class="hljs language-${escapeHtml(displayLang)}">${highlighted}</code></pre>
        </div>
      `;
    },

    link({ href, title, tokens }) {
      const resolved = resolveHref(href, currentAbsSource);
      const inner = this.parser.parseInline(tokens);
      const isExternal = /^https?:\/\//i.test(resolved);
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
      const extAttrs = isExternal ? ` target="_blank" rel="noopener noreferrer"` : "";
      return `<a href="${escapeHtml(resolved)}"${titleAttr}${extAttrs}>${inner}</a>`;
    },

    table(token) {
      const headerCells = token.header
        .map((cell) => `<th>${this.parser.parseInline(cell.tokens)}</th>`)
        .join("");
      const bodyRows = token.rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${this.parser.parseInline(cell.tokens)}</td>`).join("")}</tr>`,
        )
        .join("");
      return `<div class="table-wrap"><table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>\n`;
    },
  };

  marked.use({ renderer });

  const processed = preprocessMath(markdown);
  const html = marked.parse(processed);

  const firstH1 = markdown.match(/^#\s+(.+)$/m)?.[1]?.replace(/`/g, "").trim() ?? "SemLint";
  const plainText = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#>*_|~-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return { html, headings, firstH1, plainText };
}

const ICONS = {
  menu: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`,
  close: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
  theme: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  search: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`,
  home: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>`,
  rules: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
  layers: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  contrib: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><line x1="6" y1="9" x2="6" y2="21"/></svg>`,
  code: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  chevron: `<svg class="chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg>`,
};

function renderSidebar(activeRoute) {
  const topLinks = [
    { label: "Overview", href: BASE_PATH, active: activeRoute === "", icon: ICONS.home },
    { label: "Rules", href: `${BASE_PATH}guide/rules/`, active: activeRoute === "guide/rules", icon: ICONS.rules },
    { label: "Architecture", href: `${BASE_PATH}guide/architecture/`, active: activeRoute === "guide/architecture", icon: ICONS.layers },
    { label: "Contributing", href: `${BASE_PATH}guide/contributing/`, active: activeRoute === "guide/contributing", icon: ICONS.contrib },
    { label: "GitHub", href: GITHUB_REPO, active: false, icon: ICONS.code, external: true },
  ];

  const topNavHtml = topLinks
    .map((l) => {
      const ext = l.external ? ` target="_blank" rel="noopener noreferrer"` : "";
      return `<a href="${escapeHtml(l.href)}" class="top-nav-link${l.active ? " active" : ""}"${ext}>${l.icon}<span>${escapeHtml(l.label)}</span></a>`;
    })
    .join("\n");

  const sectionsHtml = GUIDE_SECTIONS.map((sec) => {
    const itemsHtml = sec.items
      .map((item) => {
        const isActive = activeRoute === item.route;
        return `<a href="${BASE_PATH}${item.route}/" class="guide-link${isActive ? " active" : ""}">${escapeHtml(item.title)}</a>`;
      })
      .join("\n");

    return `
      <div class="guide-section" data-collapsed="false">
        <button type="button" class="guide-section-toggle" aria-expanded="true">
          <span>${escapeHtml(sec.title)}</span>
          ${ICONS.chevron}
        </button>
        <div class="guide-section-items">
          ${itemsHtml}
        </div>
      </div>
    `;
  }).join("\n");

  return `
    <div class="mobile-nav-bar">
      <button type="button" class="icon-btn" data-open-menu aria-label="Open navigation menu" aria-expanded="false">
        ${ICONS.menu}
      </button>
      <a href="${BASE_PATH}" class="mobile-brand">
        <img src="${BASE_PATH}${ASSETS.logo}" alt="" />
        <span>SemLint</span>
      </a>
      <div class="sidebar-controls">
        <button type="button" class="icon-btn" data-open-search aria-label="Search documentation">
          ${ICONS.search}
        </button>
        <button type="button" class="icon-btn" data-theme-toggle aria-label="Toggle color theme">
          ${ICONS.theme}
        </button>
      </div>
    </div>

    <div class="sidebar-backdrop"></div>

    <nav class="sidebar" aria-label="Main navigation">
      <div class="sidebar-header">
        <a href="${BASE_PATH}" class="logo-link">
          <img src="${BASE_PATH}${ASSETS.logo}" alt="" />
          <span>SemLint</span>
        </a>
        <div class="sidebar-controls">
          <button type="button" class="icon-btn" data-theme-toggle aria-label="Toggle color theme">
            ${ICONS.theme}
          </button>
          <button type="button" class="icon-btn close-menu-btn" data-close-menu aria-label="Close navigation menu">
            ${ICONS.close}
          </button>
        </div>
      </div>

      <div class="sidebar-meta">CLI v${escapeHtml(CLI_VERSION)}</div>

      <button type="button" class="search-trigger" data-open-search>
        <span class="search-trigger-left">${ICONS.search}<span>Search docs</span></span>
        <span class="search-shortcut">/</span>
      </button>

      <hr />
      ${topNavHtml}
      <hr />
      <div class="guide-header">Guide</div>
      ${sectionsHtml}
    </nav>
  `;
}

function renderSiteFooter() {
  return `
    <footer class="site-footer">
      <div>MIT License. Base model and LoRA adapters are subject to the <a href="${GITHUB_BLOB_MAIN}/GEMMA_TERMS.md" target="_blank" rel="noopener noreferrer">Gemma Terms of Use</a>.</div>
      <div class="site-footer-links">
        <a href="${BASE_PATH}guide/getting-started/">Installation</a>
        <a href="${BASE_PATH}guide/rules/">Rules</a>
        <a href="${BASE_PATH}guide/architecture/">Architecture</a>
        <a href="${BASE_PATH}guide/contributing/">Contributing</a>
        <a href="${GITHUB_REPO}" target="_blank" rel="noopener noreferrer">GitHub</a>
      </div>
    </footer>
  `;
}

function renderShell({ title, description, activeRoute, bodyHtml }) {
  const fullTitle = title === "SemLint" ? "SemLint Documentation" : `${title} | SemLint`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(fullTitle)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="icon" type="image/svg+xml" href="${BASE_PATH}${ASSETS.logo}" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Space+Grotesk:wght@400;500;600;700&display=swap"
      rel="stylesheet"
    />
    <script>
      (function () {
        var t = localStorage.getItem('semlint-docs-theme');
        if (t === 'light' || (!t && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches)) {
          document.documentElement.classList.add('light-theme');
        }
      })();
    </script>
    <link rel="stylesheet" href="${BASE_PATH}${ASSETS.css}" />
  </head>
  <body data-search-index="${BASE_PATH}search-index.json">
    <div class="app-shell">
      ${renderSidebar(activeRoute)}
      <div class="main-content">
        ${bodyHtml}
        ${renderSiteFooter()}
      </div>
    </div>

    <div class="search-modal" role="dialog" aria-modal="true" aria-label="Search documentation">
      <div class="search-dialog">
        <div class="search-input-wrap">
          ${ICONS.search}
          <input type="search" class="search-input" placeholder="Search rules, CLI flags, architecture..." autocomplete="off" />
          <span class="search-shortcut">Esc</span>
        </div>
        <div class="search-results"></div>
      </div>
    </div>

    <script src="${BASE_PATH}${ASSETS.js}" defer></script>
  </body>
</html>
`;
}

function buildWorkbenchRules() {
  const mEffect = loadRuleMeta("packages/angular/src/rules/no-state-propagation-in-effect/rule.json");
  const mHandler = loadRuleMeta("packages/angular/src/rules/event-handler-names-action/rule.json");
  const mPresentational = loadRuleMeta("packages/angular/src/rules/no-data-fetching-in-presentational-component/rule.json");
  const mRxjs = loadRuleMeta("packages/angular/src/rules/prefer-rxjs-for-async-coordination/rule.json");
  const mNgrx = loadRuleMeta("packages/ngrx/src/rules/action-as-event/rule.json");

  const specs = [
    {
      shortLabel: "effect state",
      id: mEffect.id,
      temperature: mEffect.temperature,
      message: mEffect.message,
      file: "src/app/cart/cart-summary.component.ts",
      line: 24,
      href: `${BASE_PATH}guide/rules/angular/no-state-propagation-in-effect/`,
      lang: "typescript",
      failDelta: 3.12,
      passDelta: -3.45,
      failSource: `effect(() => {\n  this.totalPrice.set(this.subtotal() + this.tax());\n});`,
      passSource: `effect(() => {\n  this.responseCache.set(this.requestKey(), this.payload());\n});`,
      failSnippet: `effect(() => {\n  this.totalPrice.set(this.subtotal() + this.tax());\n})`,
      passSnippet: `effect(() => {\n  this.responseCache.set(this.requestKey(), this.payload());\n})`,
    },
    {
      shortLabel: "event handlers",
      id: mHandler.id,
      temperature: mHandler.temperature,
      message: mHandler.message,
      file: "src/app/checkout/checkout-bar.component.html",
      line: 12,
      href: `${BASE_PATH}guide/rules/angular/event-handler-names-action/`,
      lang: "xml",
      failDelta: 2.84,
      passDelta: -3.18,
      failSource: `<button (click)="handleButtonClick()">\n  Save order\n</button>`,
      passSource: `<button (click)="trackClickConversion()">\n  Save order\n</button>`,
      failSnippet: `(click) -> handleButtonClick`,
      passSnippet: `(click) -> trackClickConversion`,
    },
    {
      shortLabel: "presentational DI",
      id: mPresentational.id,
      temperature: mPresentational.temperature,
      message: mPresentational.message,
      file: "src/app/shared/ui/price-badge.component.ts",
      line: 8,
      href: `${BASE_PATH}guide/rules/angular/no-data-fetching-in-presentational-component/`,
      lang: "typescript",
      failDelta: 2.68,
      passDelta: -2.92,
      failSource: `@Component({ selector: 'ui-price-badge', template: '...' })\nexport class PriceBadgeComponent {\n  productId = input.required<string>();\n  private api = inject(PricingApiService);\n}`,
      passSource: `@Component({ selector: 'ui-price-badge', template: '...' })\nexport class PriceBadgeComponent {\n  amount = input.required<number>();\n  private translate = inject(TranslateService);\n}`,
      failSnippet: `Folder: shared/ui\nClass: PriceBadgeComponent\nSelector: ui-price-badge\nInputs: productId\nInjected: PricingApiService`,
      passSnippet: `Folder: shared/ui\nClass: PriceBadgeComponent\nSelector: ui-price-badge\nInputs: amount\nInjected: TranslateService`,
    },
    {
      shortLabel: "async RxJS",
      id: mRxjs.id,
      temperature: mRxjs.temperature,
      message: mRxjs.message,
      file: "src/app/catalog/catalog-search.component.ts",
      line: 31,
      href: `${BASE_PATH}guide/rules/angular/prefer-rxjs-for-async-coordination/`,
      lang: "typescript",
      failDelta: 2.08,
      passDelta: -2.41,
      failSource: `effect((onCleanup) => {\n  const q = this.query();\n  const t = setTimeout(() => this.api.search(q).subscribe(), 300);\n  onCleanup(() => clearTimeout(t));\n});`,
      passSource: `copyShareUrl(url: string): void {\n  navigator.clipboard.writeText(url);\n  this.copied.set(true);\n  setTimeout(() => this.copied.set(false), 2000);\n}`,
      failSnippet: `effect((onCleanup) => {\n  const q = this.query();\n  const t = setTimeout(() => this.api.search(q).subscribe(), 300);\n  onCleanup(() => clearTimeout(t));\n})`,
      passSnippet: `copyShareUrl(url: string): void {\n  navigator.clipboard.writeText(url);\n  this.copied.set(true);\n  setTimeout(() => this.copied.set(false), 2000);\n}`,
    },
    {
      shortLabel: "NgRx actions",
      id: mNgrx.id,
      temperature: mNgrx.temperature,
      message: mNgrx.message,
      file: "src/app/orders/orders.actions.ts",
      line: 5,
      href: `${BASE_PATH}guide/rules/ngrx/action-as-event/`,
      lang: "typescript",
      failDelta: 2.52,
      passDelta: -2.86,
      failSource: `export const loadOrders = createAction(\n  '[Orders Page] Load Orders'\n);`,
      passSource: `export const loadOrdersSuccess = createAction(\n  '[Orders/API] Load Orders Success'\n);`,
      failSnippet: `[Orders Page] Load Orders`,
      passSnippet: `[Orders/API] Load Orders Success`,
    },
  ];

  return specs.map((s) => ({
    ...s,
    failSourceHtml: highlightCode(s.failSource, s.lang),
    passSourceHtml: highlightCode(s.passSource, s.lang),
    failSnippetHtml: escapeHtml(s.failSnippet),
    passSnippetHtml: escapeHtml(s.passSnippet),
  }));
}

function renderHomePage() {
  const installCmd = "npm install -D @semlintjs/cli @semlintjs/angular @semlintjs/ngrx";
  const wbRules = buildWorkbenchRules();
  const initialRule = wbRules[0];

  const wbTabsHtml = wbRules
    .map(
      (r, idx) =>
        `<button type="button" class="wb-tab" role="tab" data-wb-tab="${idx}" aria-selected="${idx === 0 ? "true" : "false"}">${escapeHtml(r.shortLabel)}</button>`,
    )
    .join("");

  const rulesTable = [
    {
      id: "angular/no-state-propagation-in-effect",
      pkg: "@semlintjs/angular",
      target: ".ts",
      holdout: "100% P / 100% R",
      summary: "Flags effect() callbacks deriving or syncing state instead of computed(), linkedSignal(), or resource().",
      href: `${BASE_PATH}guide/rules/angular/no-state-propagation-in-effect/`,
    },
    {
      id: "angular/event-handler-names-action",
      pkg: "@semlintjs/angular",
      target: ".html, inline",
      holdout: "100% P / 100% R",
      summary: "Flags template handlers named after DOM events (handleClick) rather than what they do (saveProfile).",
      href: `${BASE_PATH}guide/rules/angular/event-handler-names-action/`,
    },
    {
      id: "angular/no-data-fetching-in-presentational-component",
      pkg: "@semlintjs/angular",
      target: ".ts",
      holdout: "100% P / 87.5% R",
      summary: "Flags presentational UI components injecting HttpClient, API services, or global stores.",
      href: `${BASE_PATH}guide/rules/angular/no-data-fetching-in-presentational-component/`,
    },
    {
      id: "angular/prefer-rxjs-for-async-coordination",
      pkg: "@semlintjs/angular",
      target: ".ts",
      holdout: "100% P / 95.0% R",
      summary: "Flags hand-rolled debounce, throttle, cancellation guards, polling, retry loops, or queues.",
      href: `${BASE_PATH}guide/rules/angular/prefer-rxjs-for-async-coordination/`,
    },
    {
      id: "ngrx/action-as-event",
      pkg: "@semlintjs/ngrx",
      target: ".ts",
      holdout: "100% P / 100% R",
      summary: "Flags NgRx actions written as imperative commands instead of past-tense events.",
      href: `${BASE_PATH}guide/rules/ngrx/action-as-event/`,
    },
  ];

  const ruleRowsHtml = rulesTable
    .map(
      (r) => `
        <tr>
          <td><a href="${r.href}"><code>${escapeHtml(r.id)}</code></a></td>
          <td><code>${escapeHtml(r.pkg)}</code></td>
          <td>${escapeHtml(r.target)}</td>
          <td class="metric-cell">${escapeHtml(r.holdout)}</td>
          <td>${escapeHtml(r.summary)}</td>
        </tr>
      `,
    )
    .join("\n");

  const safeWbJson = JSON.stringify(wbRules).replace(/</g, "\\u003c");

  const bodyHtml = `
    <main>
      <header class="front-masthead">
        <div class="front-masthead-inner">
          <h1>Semantic lint rules that run on your CPU<span class="accent-mark">.</span></h1>
          <p class="front-summary">
            SemLint pairs TypeScript and Angular AST extractors with 1.83 MB LoRA adapters over a local <code>gemma-3-270m-it</code> base model. No API keys, no GPU, and no free-form text generation.
          </p>
          <div class="front-actions">
            <a href="${BASE_PATH}guide/getting-started/" class="btn-primary">Get started</a>
            <div class="install-cmd">
              <span class="prompt">$</span>
              <code>${escapeHtml(installCmd)}</code>
              <button type="button" class="copy-btn" data-copy-text="${escapeHtml(installCmd)}">Copy</button>
            </div>
          </div>
        </div>
      </header>

      <div class="doc-front-body">
        <section class="front-section">
          <div class="section-row-head">
            <h2>Inspect how rules score code</h2>
            <a href="${initialRule.href}" data-wb-doc-link>Open rule reference →</a>
          </div>
          <p>
            Switch between all five shipped rules, toggle between original source and the AST-normalized snippet sent to the classifier, or drag the confidence threshold to see how calibrated scoring decides when to emit a warning.
          </p>

          <div class="workbench" data-workbench>
            <div class="wb-topbar">
              <div class="wb-tabs" role="tablist" aria-label="Rule examples">
                ${wbTabsHtml}
              </div>
              <div class="wb-view-switch">
                <div class="seg-group" role="group" aria-label="Code representation">
                  <button type="button" class="seg-opt" data-wb-mode="source" aria-pressed="true">Source</button>
                  <button type="button" class="seg-opt" data-wb-mode="snippet" aria-pressed="false">AST snippet</button>
                </div>
              </div>
            </div>

            <div class="wb-split">
              <div class="wb-pane">
                <div class="wb-pane-head">
                  <span class="wb-verdict fail" data-wb-fail-verdict>Warning</span>
                  <span class="wb-prob" data-wb-fail-prob>P(FAIL) = 0.953</span>
                </div>
                <pre><code class="hljs" data-wb-fail-code>${initialRule.failSourceHtml}</code></pre>
                <div class="wb-meter-row">
                  <div class="wb-meter-track">
                    <div class="wb-meter-fill fail" data-wb-fail-fill style="width: 95.3%"></div>
                    <div class="wb-threshold-pin" data-wb-pin style="left: 85%"></div>
                  </div>
                  <div class="wb-meter-meta">
                    <span data-wb-fail-delta>Δ = +3.12</span>
                    <span>sigmoid(Δ / T)</span>
                  </div>
                </div>
              </div>

              <div class="wb-pane">
                <div class="wb-pane-head">
                  <span class="wb-verdict pass" data-wb-pass-verdict>Pass</span>
                  <span class="wb-prob" data-wb-pass-prob>P(FAIL) = 0.035</span>
                </div>
                <pre><code class="hljs" data-wb-pass-code>${initialRule.passSourceHtml}</code></pre>
                <div class="wb-meter-row">
                  <div class="wb-meter-track">
                    <div class="wb-meter-fill pass" data-wb-pass-fill style="width: 3.5%"></div>
                    <div class="wb-threshold-pin" data-wb-pin style="left: 85%"></div>
                  </div>
                  <div class="wb-meter-meta">
                    <span data-wb-pass-delta>Δ = -3.45</span>
                    <span>sigmoid(Δ / T)</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="wb-controls">
              <div class="wb-slider-wrap">
                <label for="wb-threshold">Threshold (--threshold <span data-wb-threshold-val>0.85</span>)</label>
                <input id="wb-threshold" class="wb-slider" type="range" min="0.50" max="0.98" step="0.01" value="0.85" data-wb-threshold />
              </div>
              <div class="wb-prob" data-wb-temp>T = ${initialRule.temperature}</div>
            </div>

            <div class="wb-diag" data-wb-diag>
              <span class="diag-loc">${escapeHtml(initialRule.file)}:${initialRule.line}:1</span>  <span class="diag-sev">warning</span>  ${escapeHtml(initialRule.message)}  <span class="diag-rule">(${escapeHtml(initialRule.id)}, 95.3%)</span>
            </div>
          </div>
          <script id="wb-data" type="application/json">${safeWbJson}</script>
        </section>

        <section class="front-section">
          <div class="section-row-head">
            <h2>Shipped rules</h2>
            <a href="${BASE_PATH}guide/rules/">Full benchmark table →</a>
          </div>
          <p>
            Every rule exits with code <code>0</code> by default unless <code>--max-warnings</code> is exceeded. Holdout numbers come from independent domain-disjoint evaluation suites.
          </p>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Package</th>
                  <th>Target</th>
                  <th>Holdout</th>
                  <th>Description</th>
                </tr>
              </thead>
              <tbody>
                ${ruleRowsHtml}
              </tbody>
            </table>
          </div>
        </section>

        <section class="front-section">
          <div class="section-row-head">
            <h2>Execution pipeline</h2>
            <a href="${BASE_PATH}guide/architecture/">Architecture details →</a>
          </div>
          <p>
            Each lint run separates deterministic AST analysis from local binary classification. Snippets are cached by content hash so repeat runs and <code>--diff</code> checks skip unchanged code.
          </p>
          <div class="pipeline-strip">
            <div class="pipeline-step">
              <div class="pipeline-step-index">Step 1</div>
              <h3>Parse AST</h3>
              <p>Parses TypeScript files, HTML templates, and inline <code>@Component</code> templates while resolving inline disable comments.</p>
              <div class="pipeline-step-spec">.ts · .html · --diff</div>
            </div>
            <div class="pipeline-step">
              <div class="pipeline-step-index">Step 2</div>
              <h3>Extract snippet</h3>
              <p>Pure per-rule extractors skip clearly safe code deterministically and normalize the remaining candidates.</p>
              <div class="pipeline-step-spec">zero I/O · fast-skip</div>
            </div>
            <div class="pipeline-step">
              <div class="pipeline-step-index">Step 3</div>
              <h3>Single-pass logit</h3>
              <p>Hot-swaps one LoRA per rule batch on CPU <code>llama-server</code> and constrains 1-token output to <code>"0"</code> and <code>"1"</code>.</p>
              <div class="pipeline-step-spec">279 MiB + 1.83 MB</div>
            </div>
            <div class="pipeline-step">
              <div class="pipeline-step-index">Step 4</div>
              <h3>Calibrate &amp; emit</h3>
              <p>Applies post-quantization temperature scaling <code>σ(Δ / T)</code>, compares to threshold, and writes stylish, JSON, or SARIF output.</p>
              <div class="pipeline-step-spec">~20–50 ms uncached</div>
            </div>
          </div>
        </section>
      </div>
    </main>
  `;

  return renderShell({
    title: "SemLint",
    description:
      "Local CPU semantic linter for TypeScript, Angular, and NgRx combining AST extractors with calibrated LoRA classifiers.",
    activeRoute: "",
    bodyHtml,
  });
}

function renderArticlePage(page, index) {
  const rawMd = fs.readFileSync(page.absSource, "utf8");
  const { html, headings, firstH1, plainText } = renderMarkdown(rawMd, page.absSource);

  const prev = index > 0 ? FLATTENED_PAGES[index - 1] : null;
  const next = index < FLATTENED_PAGES.length - 1 ? FLATTENED_PAGES[index + 1] : null;

  const tocHtml =
    headings.length > 0
      ? `
        <aside class="page-toc" aria-label="On this page">
          <div class="page-toc-title">On this page</div>
          <button type="button" class="page-toc-toggle" aria-expanded="false">
            <span>On this page</span>
            ${ICONS.chevron}
          </button>
          <div class="page-toc-list">
            ${headings
              .map(
                (h) =>
                  `<a href="#${escapeHtml(h.id)}" class="${h.level === 3 ? "toc-h3" : "toc-h2"}">${escapeHtml(h.text)}</a>`,
              )
              .join("\n")}
          </div>
        </aside>
      `
      : "";

  const footerNavHtml = `
    <nav class="guide-footer" aria-label="Previous and next pages">
      <div>
        ${
          prev
            ? `<a href="${prev.url}" class="guide-footer-card prev">
                <span class="arrow" aria-hidden="true">←</span>
                <div class="guide-footer-meta">
                  <span class="guide-footer-parent">${escapeHtml(prev.section)}</span>
                  <span class="guide-footer-label">${escapeHtml(prev.title)}</span>
                </div>
              </a>`
            : ""
        }
      </div>
      <div>
        ${
          next
            ? `<a href="${next.url}" class="guide-footer-card next">
                <div class="guide-footer-meta">
                  <span class="guide-footer-parent">${escapeHtml(next.section)}</span>
                  <span class="guide-footer-label">${escapeHtml(next.title)}</span>
                </div>
                <span class="arrow" aria-hidden="true">→</span>
              </a>`
            : ""
        }
      </div>
    </nav>
  `;

  const bodyHtml = `
    <div class="article-layout">
      ${tocHtml}
      <div class="article-container">
        <div class="breadcrumb">
          <span>Guide</span>
          <span>/</span>
          <span>${escapeHtml(page.section)}</span>
        </div>
        <article class="markdown-body">
          ${html}
        </article>
        ${footerNavHtml}
      </div>
    </div>
  `;

  const excerpt = plainText.slice(0, 160).trim();
  const fullHtml = renderShell({
    title: firstH1,
    description: excerpt,
    activeRoute: page.route,
    bodyHtml,
  });

  return {
    fullHtml,
    searchEntry: {
      title: firstH1,
      section: page.section,
      url: page.url,
      excerpt: excerpt + (plainText.length > 160 ? "..." : ""),
      text: plainText.slice(0, 4000),
    },
  };
}

function renderNotFoundPage() {
  const bodyHtml = `
    <div class="article-layout">
      <div class="article-container">
        <article class="markdown-body">
          <h1>Page not found</h1>
          <p>The documentation page you requested does not exist.</p>
          <p><a href="${BASE_PATH}">Return to overview</a> or <a href="${BASE_PATH}guide/rules/">view all rules</a>.</p>
        </article>
      </div>
    </div>
  `;
  return renderShell({
    title: "Page Not Found",
    description: "SemLint documentation page not found.",
    activeRoute: "__404__",
    bodyHtml,
  });
}

function writePage(relFilePath, content) {
  const outPath = path.join(distDir, relFilePath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, content, "utf8");
}

function build() {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(distDir, "assets"), { recursive: true });

  fs.copyFileSync(path.join(srcDir, "styles.css"), path.join(distDir, ASSETS.css));
  fs.copyFileSync(path.join(srcDir, "client.js"), path.join(distDir, ASSETS.js));
  fs.copyFileSync(path.join(srcDir, "logo.svg"), path.join(distDir, ASSETS.logo));

  writePage("index.html", renderHomePage());

  const searchIndex = [
    {
      title: "SemLint Overview",
      section: "Overview",
      url: BASE_PATH,
      excerpt: "Local CPU semantic linter for TypeScript, Angular, and NgRx.",
      text: "SemLint local CPU semantic linter TypeScript Angular NgRx LoRA gemma",
    },
  ];

  FLATTENED_PAGES.forEach((page, idx) => {
    const { fullHtml, searchEntry } = renderArticlePage(page, idx);
    writePage(path.join(page.route, "index.html"), fullHtml);
    searchIndex.push(searchEntry);
  });

  writePage("search-index.json", JSON.stringify(searchIndex, null, 2));
  writePage("404.html", renderNotFoundPage());
  writePage(".nojekyll", "");

  console.log(
    `[semlint-docs] Built ${FLATTENED_PAGES.length + 1} pages into ${path.relative(repoRoot, distDir)} (BASE_PATH="${BASE_PATH}")`,
  );
}

build();
