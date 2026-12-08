#!/usr/bin/env node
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

// Read CLI version dynamically from packages/cli/package.json
const cliPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "packages/cli/package.json"), "utf8"));
const CLI_VERSION = cliPkg.version ?? "0.1.1";

/**
 * Canonical NgRx-style Guide Menu structure.
 * Every route maps directly to a single-source-of-truth Markdown file in the repo.
 */
const GUIDE_SECTIONS = [
  {
    title: "Getting Started",
    items: [
      {
        title: "Overview & CLI",
        route: "guide/getting-started",
        source: "docs/getting-started.md",
      },
      {
        title: "Architecture & Approach",
        route: "guide/architecture",
        source: "docs/architecture.md",
      },
    ],
  },
  {
    title: "Angular Rules",
    items: [
      {
        title: "Rules Reference",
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
    title: "NgRx Rules",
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
        title: "Contribution Guide",
        route: "guide/contributing",
        source: "CONTRIBUTING.md",
      },
    ],
  },
];

// Flatten menu for Previous / Next pagination and lookup by source path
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

/**
 * Converts clean LaTeX math expressions used in docs/architecture.md into
 * readable styled mathematical typography without heavy client-side JS.
 */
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

  // Display math: $$...$$
  let out = markdown.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) => {
    return `\n<div class="math-block">${formatTex(expr)}</div>\n`;
  });

  // Inline math: $...$ (avoid matching inside code spans)
  out = out.replace(/(`[^`]*`)|\$([^$\n]+?)\$/g, (match, codeSpan, expr) => {
    if (codeSpan) return codeSpan;
    return `<span class="math-inline">${formatTex(expr)}</span>`;
  });

  return out;
}

/**
 * Rewrites relative markdown links so doc-to-doc links navigate cleanly inside
 * the website and source links point to GitHub blob URLs.
 */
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

  // Fallback to GitHub file view for source code / legal docs
  const relFromRepo = path.relative(repoRoot, absTarget).replace(/\\/g, "/");
  if (!relFromRepo.startsWith("..")) {
    return `${GITHUB_BLOB_MAIN}/${relFromRepo}${hashSuffix}`;
  }

  return href;
}

function renderMarkdown(markdown, currentAbsSource) {
  const headings = [];
  const usedSlugs = new Map();

  const marked = new Marked({
    gfm: true,
    breaks: false,
  });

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
      let highlighted;
      if (language && hljs.getLanguage(language)) {
        highlighted = hljs.highlight(text, { language }).value;
      } else {
        highlighted = escapeHtml(text);
      }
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

// Inline SVG icons (zero external icon font dependency!)
const ICONS = {
  menu: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`,
  close: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
  theme: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  search: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`,
  home: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>`,
  rules: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
  layers: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  heart: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  code: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  chevron: `<svg class="chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  cpu: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>`,
  shield: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>`,
  spark: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
};

function renderSidebar(activeRoute) {
  const topLinks = [
    { label: "Home", href: BASE_PATH, active: activeRoute === "", icon: ICONS.home },
    { label: "Rules Reference", href: `${BASE_PATH}guide/rules/`, active: activeRoute === "guide/rules", icon: ICONS.rules },
    { label: "Architecture", href: `${BASE_PATH}guide/architecture/`, active: activeRoute === "guide/architecture", icon: ICONS.layers },
    { label: "Contributing", href: `${BASE_PATH}guide/contributing/`, active: activeRoute === "guide/contributing", icon: ICONS.heart },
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
        <img src="${BASE_PATH}assets/logo.svg" alt="" />
        <span>SemLint</span>
      </a>
      <div class="sidebar-controls">
        <button type="button" class="icon-btn" data-open-search aria-label="Search docs">
          ${ICONS.search}
        </button>
        <button type="button" class="icon-btn" data-theme-toggle aria-label="Toggle theme">
          ${ICONS.theme}
        </button>
      </div>
    </div>

    <div class="sidebar-backdrop"></div>

    <nav class="sidebar" aria-label="Main navigation">
      <div class="sidebar-header">
        <a href="${BASE_PATH}" class="logo-link">
          <img src="${BASE_PATH}assets/logo.svg" alt="SemLint logo" />
          <span>SemLint</span>
        </a>
        <div class="sidebar-controls">
          <button type="button" class="icon-btn" data-theme-toggle aria-label="Toggle theme">
            ${ICONS.theme}
          </button>
          <button type="button" class="icon-btn close-menu-btn" data-close-menu aria-label="Close menu">
            ${ICONS.close}
          </button>
        </div>
      </div>

      <div class="version-pill">
        <span>@semlintjs/cli</span>
        <span class="badge">v${escapeHtml(CLI_VERSION)}</span>
      </div>

      <button type="button" class="search-trigger" data-open-search>
        <span class="search-trigger-left">${ICONS.search}<span>Search docs...</span></span>
        <span class="kbd">⌘K</span>
      </button>

      <hr />
      ${topNavHtml}
      <hr />
      <h2 class="guide-header">Guide</h2>
      ${sectionsHtml}
    </nav>
  `;
}

function renderSiteFooter() {
  return `
    <footer class="site-footer">
      <div>SemLint — MIT License · Base model &amp; LoRAs subject to <a href="${GITHUB_BLOB_MAIN}/GEMMA_TERMS.md" target="_blank" rel="noopener noreferrer">Gemma Terms of Use</a></div>
      <div class="site-footer-links">
        <a href="${BASE_PATH}guide/getting-started/">Getting Started</a>
        <a href="${BASE_PATH}guide/rules/">Rules</a>
        <a href="${BASE_PATH}guide/architecture/">Architecture</a>
        <a href="${BASE_PATH}guide/contributing/">Contributing</a>
        <a href="${GITHUB_REPO}" target="_blank" rel="noopener noreferrer">GitHub</a>
      </div>
    </footer>
  `;
}

function renderShell({ title, description, activeRoute, bodyHtml }) {
  const fullTitle = title === "SemLint" ? "SemLint — Local CPU-First Semantic Linter" : `${title} · SemLint`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(fullTitle)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="icon" type="image/svg+xml" href="${BASE_PATH}assets/logo.svg" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Oxanium:wght@300;400;500;600&family=Space+Mono:wght@400;700&display=swap"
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
    <link rel="stylesheet" href="${BASE_PATH}assets/styles.css" />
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
          <span class="kbd">ESC</span>
        </div>
        <div class="search-results"></div>
      </div>
    </div>

    <script src="${BASE_PATH}assets/client.js" defer></script>
  </body>
</html>
`;
}

function renderHomePage() {
  const installCmd = "npm install -D @semlintjs/cli @semlintjs/angular @semlintjs/ngrx";

  const shippedRules = [
    {
      id: "angular/no-state-propagation-in-effect",
      pkg: "@semlintjs/angular",
      metric: "100% P · 100% R",
      summary: "Flags effect() deriving or propagating state instead of computed(), linkedSignal(), or resource().",
      href: `${BASE_PATH}guide/rules/angular/no-state-propagation-in-effect/`,
    },
    {
      id: "angular/event-handler-names-action",
      pkg: "@semlintjs/angular",
      metric: "100% P · 100% R",
      summary: "Flags template event handlers named after DOM events (handleClick) instead of intent (saveProfile).",
      href: `${BASE_PATH}guide/rules/angular/event-handler-names-action/`,
    },
    {
      id: "angular/no-data-fetching-in-presentational-component",
      pkg: "@semlintjs/angular",
      metric: "100% P · 87.5% R",
      summary: "Flags reusable presentational UI components fetching data or coupling directly to global stores.",
      href: `${BASE_PATH}guide/rules/angular/no-data-fetching-in-presentational-component/`,
    },
    {
      id: "angular/prefer-rxjs-for-async-coordination",
      pkg: "@semlintjs/angular",
      metric: "100% P · 95.0% R",
      summary: "Flags hand-rolled debounce, throttle, cancellation/race guards, polling, retries, or queues.",
      href: `${BASE_PATH}guide/rules/angular/prefer-rxjs-for-async-coordination/`,
    },
    {
      id: "ngrx/action-as-event",
      pkg: "@semlintjs/ngrx",
      metric: "100% P · 100% R",
      summary: "Flags NgRx actions phrased as imperative commands instead of past-tense events (Good Action Hygiene).",
      href: `${BASE_PATH}guide/rules/ngrx/action-as-event/`,
    },
  ];

  const ruleCardsHtml = shippedRules
    .map(
      (r) => `
        <a href="${r.href}" class="rule-card">
          <div class="rule-card-top">
            <span class="rule-pkg">${escapeHtml(r.pkg)}</span>
            <span class="rule-metric">${escapeHtml(r.metric)}</span>
          </div>
          <div class="rule-card-title">${escapeHtml(r.id)}</div>
          <p>${escapeHtml(r.summary)}</p>
        </a>
      `,
    )
    .join("\n");

  const bodyHtml = `
    <main class="home-page">
      <section class="hero-banner">
        <div class="hero-glow" aria-hidden="true"></div>
        <div class="hero-inner">
          <img src="${BASE_PATH}assets/logo.svg" alt="SemLint" class="hero-logo" />
          <div class="hero-eyebrow">100% Local CPU · Zero API Keys · Zero Hallucinations</div>
          <h1>Semantic Linting for TypeScript, Angular &amp; NgRx</h1>
          <p class="hero-subtitle">
            Catch architectural and naming anti-patterns that AST-only ESLint rules miss — powered by deterministic AST extractors and 1.83&nbsp;MB per-rule LoRA adapters on a shared local <code>gemma-3-270m-it</code> model.
          </p>
          <div class="cta-row">
            <a href="${BASE_PATH}guide/getting-started/" class="btn btn-primary">Get Started</a>
            <a href="${BASE_PATH}guide/rules/" class="btn btn-secondary">Browse Rules</a>
            <a href="${GITHUB_REPO}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">GitHub</a>
          </div>
          <div class="install-pill">
            <span class="prompt">$</span>
            <code>${escapeHtml(installCmd)}</code>
            <button type="button" class="copy-inline-btn" data-copy-text="${escapeHtml(installCmd)}">Copy</button>
          </div>
        </div>
      </section>

      <section class="home-section">
        <div class="styled-box-grid">
          <div class="styled-box">
            <div class="styled-box-icon">${ICONS.cpu}</div>
            <h2>100% Offline on CPU</h2>
            <p>Runs locally across macOS, Linux, and Windows with zero cloud calls, zero API keys, and SHA256-verified weights. Warm runs and <code>--diff</code> PR checks finish in milliseconds.</p>
            <a href="${BASE_PATH}guide/getting-started/" class="box-link">Install &amp; CLI guide →</a>
          </div>

          <div class="styled-box">
            <div class="styled-box-icon">${ICONS.spark}</div>
            <h2>Single-Pass Calibrated Logits</h2>
            <p>Never generates free-form text and cannot hallucinate warnings. Every snippet runs a single constrained <code>"0"</code>/<code>"1"</code> forward pass with post-quantization temperature scaling.</p>
            <a href="${BASE_PATH}guide/architecture/" class="box-link">Read the architecture →</a>
          </div>

          <div class="styled-box">
            <div class="styled-box-icon">${ICONS.shield}</div>
            <h2>Zero-FP Blind Holdouts</h2>
            <p>Every shipped rule passes a 120-case blind gate (&ge;95% precision), real-world OSS benchmarks on Angular &amp; NgRx repos, and an independent domain-disjoint holdout at 100% precision.</p>
            <a href="${BASE_PATH}guide/rules/" class="box-link">Explore shipped rules →</a>
          </div>

          <div class="styled-box">
            <div class="styled-box-icon">${ICONS.heart}</div>
            <h2>Contribute Without a GPU</h2>
            <p>Contributors write a pure TypeScript AST extractor, a clear rubric, and human-written examples targeting <code>staging</code>. Maintainers handle sandboxed LoRA training and verification.</p>
            <a href="${BASE_PATH}guide/contributing/" class="box-link">Contribution guide →</a>
          </div>
        </div>
      </section>

      <section class="home-section" style="padding-top: 8px;">
        <div class="section-heading">
          <h2>Shipped Rules</h2>
          <a href="${BASE_PATH}guide/rules/">View full benchmark table →</a>
        </div>
        <div class="rule-cards">
          ${ruleCardsHtml}
        </div>
      </section>
    </main>
  `;

  return renderShell({
    title: "SemLint",
    description:
      "A local, CPU-first semantic linter for TypeScript, Angular, and NgRx powered by deterministic AST extractors and tiny per-rule LoRA adapters.",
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
          <span class="sep">/</span>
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
      excerpt: excerpt + (plainText.length > 160 ? "…" : ""),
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
          <p>The documentation page you requested doesn't exist or has moved.</p>
          <p><a href="${BASE_PATH}">Return to SemLint Home →</a> or <a href="${BASE_PATH}guide/rules/">browse all rules →</a>.</p>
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

  // Copy static assets
  for (const file of ["styles.css", "client.js", "logo.svg"]) {
    fs.copyFileSync(path.join(srcDir, file), path.join(distDir, "assets", file));
  }

  // Home page
  writePage("index.html", renderHomePage());

  // Guide & rule pages
  const searchIndex = [
    {
      title: "SemLint Home",
      section: "Overview",
      url: BASE_PATH,
      excerpt: "Local, CPU-first semantic linter for TypeScript, Angular, and NgRx.",
      text: "SemLint local CPU semantic linter TypeScript Angular NgRx LoRA gemma",
    },
  ];

  FLATTENED_PAGES.forEach((page, idx) => {
    const { fullHtml, searchEntry } = renderArticlePage(page, idx);
    writePage(path.join(page.route, "index.html"), fullHtml);
    searchIndex.push(searchEntry);
  });

  // Search index, 404, and .nojekyll
  writePage("search-index.json", JSON.stringify(searchIndex, null, 2));
  writePage("404.html", renderNotFoundPage());
  writePage(".nojekyll", "");

  console.log(
    `[semlint-docs] Built ${FLATTENED_PAGES.length + 1} pages into ${path.relative(repoRoot, distDir)} (BASE_PATH="${BASE_PATH}")`,
  );
}

build();
