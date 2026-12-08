(() => {
  const THEME_KEY = "semlint-docs-theme";
  const html = document.documentElement;

  function applyTheme(theme) {
    html.classList.toggle("light-theme", theme === "light");
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.setAttribute("aria-label", theme === "light" ? "Switch to dark theme" : "Switch to light theme");
      btn.setAttribute("title", theme === "light" ? "Switch to dark theme" : "Switch to light theme");
    });
  }

  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "light" || saved === "dark") {
    applyTheme(saved);
  } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
    applyTheme("light");
  } else {
    applyTheme("dark");
  }

  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = html.classList.contains("light-theme") ? "dark" : "light";
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  });

  // Mobile sidebar drawer
  const sidebar = document.querySelector(".sidebar");
  const backdrop = document.querySelector(".sidebar-backdrop");
  const openBtn = document.querySelector("[data-open-menu]");
  const closeBtn = document.querySelector("[data-close-menu]");

  function setMenuOpen(open) {
    if (!sidebar || !backdrop) return;
    sidebar.classList.toggle("open", open);
    backdrop.classList.toggle("open", open);
    if (openBtn) openBtn.setAttribute("aria-expanded", String(open));
  }

  openBtn?.addEventListener("click", () => setMenuOpen(true));
  closeBtn?.addEventListener("click", () => setMenuOpen(false));
  backdrop?.addEventListener("click", () => setMenuOpen(false));

  // Collapsible guide sections
  document.querySelectorAll(".guide-section-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sec = btn.closest(".guide-section");
      if (!sec) return;
      const collapsed = sec.getAttribute("data-collapsed") === "true";
      sec.setAttribute("data-collapsed", String(!collapsed));
      btn.setAttribute("aria-expanded", String(collapsed));
    });
  });

  // Mobile TOC toggle
  const tocToggle = document.querySelector(".page-toc-toggle");
  const tocList = document.querySelector(".page-toc-list");
  tocToggle?.addEventListener("click", () => {
    if (!tocList) return;
    const isOpen = tocList.classList.toggle("open");
    tocToggle.setAttribute("aria-expanded", String(isOpen));
  });

  // Scroll-spy for right-hand TOC
  const tocLinks = [...document.querySelectorAll(".page-toc a[href^='#']")];
  if (tocLinks.length > 0 && "IntersectionObserver" in window) {
    const headings = tocLinks
      .map((a) => document.getElementById(a.getAttribute("href").slice(1)))
      .filter(Boolean);

    const setActive = (id) => {
      tocLinks.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${id}`));
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length > 0) {
          setActive(visible[0].target.id);
        }
      },
      { rootMargin: "0px 0px -72% 0px", threshold: 0.1 },
    );

    headings.forEach((h) => observer.observe(h));
    if (headings[0]) setActive(headings[0].id);
  }

  // Copy buttons
  document.querySelectorAll("[data-copy-text]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const text = btn.getAttribute("data-copy-text") || "";
      try {
        await navigator.clipboard.writeText(text);
        const orig = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(() => {
          btn.textContent = orig;
        }, 1500);
      } catch {
        // ignore clipboard permission errors
      }
    });
  });

  // Interactive Rule & Calibration Workbench on the front page
  const wbRoot = document.querySelector("[data-workbench]");
  const wbDataEl = document.getElementById("wb-data");
  if (wbRoot && wbDataEl) {
    const rules = JSON.parse(wbDataEl.textContent || "[]");
    let activeIdx = 0;
    let viewMode = "source"; // "source" | "snippet"
    let threshold = 0.85;

    const tabs = [...wbRoot.querySelectorAll("[data-wb-tab]")];
    const modeBtns = [...wbRoot.querySelectorAll("[data-wb-mode]")];
    const slider = wbRoot.querySelector("[data-wb-threshold]");
    const thresholdOut = wbRoot.querySelector("[data-wb-threshold-val]");
    const tempOut = wbRoot.querySelector("[data-wb-temp]");
    const docLink = document.querySelector("[data-wb-doc-link]");

    const failCodeEl = wbRoot.querySelector("[data-wb-fail-code]");
    const passCodeEl = wbRoot.querySelector("[data-wb-pass-code]");
    const failVerdictEl = wbRoot.querySelector("[data-wb-fail-verdict]");
    const passVerdictEl = wbRoot.querySelector("[data-wb-pass-verdict]");
    const failProbEl = wbRoot.querySelector("[data-wb-fail-prob]");
    const passProbEl = wbRoot.querySelector("[data-wb-pass-prob]");
    const failFillEl = wbRoot.querySelector("[data-wb-fail-fill]");
    const passFillEl = wbRoot.querySelector("[data-wb-pass-fill]");
    const failDeltaEl = wbRoot.querySelector("[data-wb-fail-delta]");
    const passDeltaEl = wbRoot.querySelector("[data-wb-pass-delta]");
    const pins = [...wbRoot.querySelectorAll("[data-wb-pin]")];
    const diagEl = wbRoot.querySelector("[data-wb-diag]");

    const sigmoid = (x) => 1 / (1 + Math.exp(-Math.max(-50, Math.min(50, x))));

    function renderWorkbench() {
      const rule = rules[activeIdx];
      if (!rule) return;

      tabs.forEach((t, i) => t.setAttribute("aria-selected", String(i === activeIdx)));
      modeBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-wb-mode") === viewMode)));

      const failProb = sigmoid(rule.failDelta / rule.temperature);
      const passProb = sigmoid(rule.passDelta / rule.temperature);
      const failFlagged = failProb >= threshold;
      const passFlagged = passProb >= threshold;

      if (failCodeEl) failCodeEl.innerHTML = viewMode === "source" ? rule.failSourceHtml : rule.failSnippetHtml;
      if (passCodeEl) passCodeEl.innerHTML = viewMode === "source" ? rule.passSourceHtml : rule.passSnippetHtml;

      if (failVerdictEl) {
        failVerdictEl.textContent = failFlagged ? "Warning" : "Below threshold";
        failVerdictEl.className = `wb-verdict ${failFlagged ? "fail" : "pass"}`;
      }
      if (passVerdictEl) {
        passVerdictEl.textContent = passFlagged ? "Warning" : "Pass";
        passVerdictEl.className = `wb-verdict ${passFlagged ? "fail" : "pass"}`;
      }

      if (failProbEl) failProbEl.textContent = `P(FAIL) = ${failProb.toFixed(3)}`;
      if (passProbEl) passProbEl.textContent = `P(FAIL) = ${passProb.toFixed(3)}`;

      if (failFillEl) {
        failFillEl.style.width = `${Math.max(2, failProb * 100)}%`;
        failFillEl.className = `wb-meter-fill ${failFlagged ? "fail" : "pass"}`;
      }
      if (passFillEl) {
        passFillEl.style.width = `${Math.max(2, passProb * 100)}%`;
        passFillEl.className = `wb-meter-fill ${passFlagged ? "fail" : "pass"}`;
      }

      pins.forEach((pin) => {
        pin.style.left = `${threshold * 100}%`;
      });

      if (failDeltaEl) failDeltaEl.textContent = `Δ = ${rule.failDelta >= 0 ? "+" : ""}${rule.failDelta.toFixed(2)}`;
      if (passDeltaEl) passDeltaEl.textContent = `Δ = ${rule.passDelta >= 0 ? "+" : ""}${rule.passDelta.toFixed(2)}`;
      if (thresholdOut) thresholdOut.textContent = threshold.toFixed(2);
      if (tempOut) tempOut.textContent = `T = ${rule.temperature}`;
      if (docLink) docLink.setAttribute("href", rule.href);

      if (diagEl) {
        if (failFlagged) {
          diagEl.innerHTML = `<span class="diag-loc">${rule.file}:${rule.line}:1</span>  <span class="diag-sev">warning</span>  ${rule.message}  <span class="diag-rule">(${rule.id}, ${(failProb * 100).toFixed(1)}%)</span>`;
        } else {
          diagEl.innerHTML = `<span class="diag-loc">${rule.file}</span>  0 warnings at --threshold ${threshold.toFixed(2)} <span class="diag-rule">(score ${(failProb * 100).toFixed(1)}% &lt; ${(threshold * 100).toFixed(0)}%)</span>`;
        }
      }
    }

    tabs.forEach((t, i) => {
      t.addEventListener("click", () => {
        activeIdx = i;
        renderWorkbench();
      });
    });

    modeBtns.forEach((b) => {
      b.addEventListener("click", () => {
        viewMode = b.getAttribute("data-wb-mode") || "source";
        renderWorkbench();
      });
    });

    slider?.addEventListener("input", () => {
      threshold = Number(slider.value);
      renderWorkbench();
    });

    renderWorkbench();
  }

  // Instant search modal (Cmd+K / Ctrl+K / "/")
  const searchModal = document.querySelector(".search-modal");
  const searchInput = document.querySelector(".search-input");
  const searchResults = document.querySelector(".search-results");
  let searchIndex = null;

  async function loadSearchIndex() {
    if (searchIndex) return searchIndex;
    const indexUrl = document.body.getAttribute("data-search-index") || "search-index.json";
    try {
      const resp = await fetch(indexUrl);
      searchIndex = await resp.json();
    } catch {
      searchIndex = [];
    }
    return searchIndex;
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function renderSearchResults(query) {
    if (!searchResults || !searchIndex) return;
    const q = query.trim().toLowerCase();
    const matches = !q
      ? searchIndex.slice(0, 8)
      : searchIndex
          .map((item) => {
            const titleHit = item.title.toLowerCase().includes(q) ? 3 : 0;
            const sectionHit = item.section.toLowerCase().includes(q) ? 1 : 0;
            const bodyHit = item.text.toLowerCase().includes(q) ? 1 : 0;
            return { item, score: titleHit + sectionHit + bodyHit };
          })
          .filter((r) => r.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 10)
          .map((r) => r.item);

    if (matches.length === 0) {
      searchResults.innerHTML = `<div class="search-empty">No matching documentation pages for "${escapeHtml(query)}".</div>`;
      return;
    }

    searchResults.innerHTML = matches
      .map(
        (m) => `
          <a class="search-item" href="${escapeHtml(m.url)}">
            <span class="search-item-section">${escapeHtml(m.section)}</span>
            <span class="search-item-title">${escapeHtml(m.title)}</span>
            <span class="search-item-excerpt">${escapeHtml(m.excerpt)}</span>
          </a>
        `,
      )
      .join("");
  }

  async function openSearch() {
    if (!searchModal || !searchInput) return;
    setMenuOpen(false);
    searchModal.classList.add("open");
    searchInput.value = "";
    await loadSearchIndex();
    renderSearchResults("");
    searchInput.focus();
  }

  function closeSearch() {
    searchModal?.classList.remove("open");
  }

  document.querySelectorAll("[data-open-search]").forEach((btn) => {
    btn.addEventListener("click", openSearch);
  });

  searchModal?.addEventListener("click", (e) => {
    if (e.target === searchModal) closeSearch();
  });

  searchInput?.addEventListener("input", () => {
    renderSearchResults(searchInput.value);
  });

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (searchModal?.classList.contains("open")) closeSearch();
      else openSearch();
    } else if (
      e.key === "/" &&
      !searchModal?.classList.contains("open") &&
      document.activeElement?.tagName !== "INPUT" &&
      document.activeElement?.tagName !== "TEXTAREA"
    ) {
      e.preventDefault();
      openSearch();
    } else if (e.key === "Escape") {
      closeSearch();
      setMenuOpen(false);
    }
  });
})();
