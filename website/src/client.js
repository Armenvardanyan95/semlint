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

  // Copy buttons (code blocks + hero install command)
  document.querySelectorAll("[data-copy-text]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const text = btn.getAttribute("data-copy-text") || "";
      try {
        await navigator.clipboard.writeText(text);
        const orig = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => {
          btn.textContent = orig;
        }, 1600);
      } catch {
        // ignore clipboard permission errors
      }
    });
  });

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
