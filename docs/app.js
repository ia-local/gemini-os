document.addEventListener("DOMContentLoaded", () => {
  const gridEl = document.getElementById("commands-grid");
  const filtersEl = document.getElementById("category-filters");
  const searchInput = document.getElementById("search-input");
  const langSelect = document.getElementById("lang-select");
  const counterEl = document.getElementById("cmd-counter");
  const sysNameEl = document.getElementById("sys-name");
  const versionEl = document.getElementById("sys-version");
  const nodeEl = document.getElementById("sys-node");
  const operatorEl = document.getElementById("sys-operator");

  const CATEGORY_LABELS = {
    google_workspace: "Google Workspace",
    economie_cvnu_rup_fiscalite: "Économie, CVNU & Fiscalité",
    gouvernance_qualite_audit: "Gouvernance, Qualité & Audit",
    rendu_tui_moteurs_ascii: "Rendu TUI & Moteurs ASCII",
    noyau_systeme_zsh: "Noyau Système & Zsh",
    developpement_web_ui_data: "Développement Web, UI & Data",
    media_creation_social_ia: "Média, Création & Réseaux IA"
  };

  let allCommands = [];
  let activeCategory = "ALL";
  let invocationPrefix = "@gemini-os";

  async function initRegistry() {
    try {
      const response = await fetch("cmd.json", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Erreur HTTP ${response.status}`);
      }
      const data = await response.json();

      if (data.system) sysNameEl.textContent = data.system;
      if (data.version) versionEl.textContent = `v${data.version}`;
      if (data.node) nodeEl.textContent = data.node;
      if (data.operator) operatorEl.textContent = data.operator;
      if (data.invocation_prefix) invocationPrefix = data.invocation_prefix;

      // Supporte le format dictionnaire de cmd_3.json ainsi que le format tableau
      const rawList = Array.isArray(data.commands)
        ? data.commands
        : Object.values(data.commands || {});

      // Sécurité : n'affiche jamais les commandes marquées "private"
      allCommands = rawList.filter((cmd) => cmd && cmd.visibility !== "private");

      buildCategoryButtons(allCommands);
      renderCommands();
    } catch (error) {
      gridEl.innerHTML = `<p class="loading-msg">Impossible de charger <code>cmd.json</code> : ${escapeHtml(error.message)}</p>`;
    }
  }

  function formatCategoryLabel(slug) {
    return CATEGORY_LABELS[slug] || slug.replace(/_/g, " ");
  }

  function buildCategoryButtons(commands) {
    const counts = {};
    commands.forEach((cmd) => {
      counts[cmd.category] = (counts[cmd.category] || 0) + 1;
    });

    const allBtn = filtersEl.querySelector('[data-category="ALL"]');
    if (allBtn) {
      allBtn.textContent = `Toutes (${commands.length})`;
      allBtn.addEventListener("click", () => {
        setActiveCategory("ALL", allBtn);
      });
    }

    Object.keys(counts).forEach((catSlug) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-btn";
      btn.dataset.category = catSlug;
      btn.textContent = `${formatCategoryLabel(catSlug)} (${counts[catSlug]})`;
      btn.addEventListener("click", () => {
        setActiveCategory(catSlug, btn);
      });
      filtersEl.appendChild(btn);
    });
  }

  function setActiveCategory(catSlug, activeBtn) {
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    activeBtn.classList.add("active");
    activeCategory = catSlug;
    renderCommands();
  }

  function buildInvocationSyntax(cmd) {
    const name = cmd.command || cmd.name || "";
    const flags = Array.isArray(cmd.flags) ? cmd.flags : [];
    if (flags.length === 0) {
      return `${invocationPrefix} ${name}`;
    }
    const flagNames = flags.map((f) => (typeof f === "string" ? f : f.flag));
    return `${invocationPrefix} ${name} [${flagNames.join(" | ")}]`;
  }

  function renderCommands() {
    const query = searchInput.value.trim().toLowerCase();
    const selectedLang = langSelect.value;

    const filtered = allCommands.filter((cmd) => {
      const matchCat = activeCategory === "ALL" || cmd.category === activeCategory;
      const matchLang = selectedLang === "ALL" || (cmd.language || "fr") === selectedLang;
      if (!matchCat || !matchLang) return false;
      if (!query) return true;

      const name = (cmd.command || cmd.name || "").toLowerCase();
      const aliases = (cmd.aliases || []).join(" ").toLowerCase();
      const role = (cmd.role || "").toLowerCase();
      const context = (cmd.context || cmd.summary || "").toLowerCase();
      const flags = (cmd.flags || [])
        .map((f) => (typeof f === "string" ? f : `${f.flag} ${f.description}`))
        .join(" ")
        .toLowerCase();
      const tasks = (cmd.tasks || []).join(" ").toLowerCase();

      return (
        name.includes(query) ||
        aliases.includes(query) ||
        role.includes(query) ||
        context.includes(query) ||
        flags.includes(query) ||
        tasks.includes(query)
      );
    });

    counterEl.textContent = `${filtered.length} commande${filtered.length > 1 ? "s" : ""}`;

    if (filtered.length === 0) {
      gridEl.innerHTML = `<p class="loading-msg">Aucune commande ne correspond à « ${escapeHtml(query)} ».</p>`;
      return;
    }

    gridEl.innerHTML = filtered
      .map((cmd) => {
        const name = cmd.command || cmd.name || "";
        const aliasesHtml =
          Array.isArray(cmd.aliases) && cmd.aliases.length > 0
            ? cmd.aliases
                .map((a) => `<span class="alias-badge" title="Alias">${escapeHtml(a)}</span>`)
                .join("")
            : "";

        const flags = Array.isArray(cmd.flags) ? cmd.flags : [];
        const flagsHtml =
          flags.length > 0
            ? `<div class="flags-row" aria-label="Drapeaux disponibles">
                ${flags
                  .map((f) => {
                    const label = typeof f === "string" ? f : f.flag;
                    return `<span class="flag-chip">${escapeHtml(label)}</span>`;
                  })
                  .join("")}
               </div>`
            : "";

        const tasks = Array.isArray(cmd.tasks) ? cmd.tasks : [];
        const tasksHtml =
          tasks.length > 0
            ? `<details class="tasks-details">
                <summary>Protocole d'exécution (${tasks.length} étape${tasks.length > 1 ? "s" : ""})</summary>
                <ol>
                  ${tasks.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}
                </ol>
               </details>`
            : "";

        const syntax = buildInvocationSyntax(cmd);
        const contextText = cmd.context || cmd.summary || "";

        return `
          <article class="cmd-card">
            <div>
              <div class="cmd-header">
                <div class="cmd-title-group">
                  <h2 class="cmd-name">${escapeHtml(name)}</h2>
                  ${aliasesHtml}
                </div>
                <div class="badges-right">
                  <span class="lang-badge">${escapeHtml(cmd.language || "fr")}</span>
                  <span class="cmd-category">${escapeHtml(formatCategoryLabel(cmd.category))}</span>
                </div>
              </div>
              <p class="cmd-role">${escapeHtml(cmd.role || "")}</p>
            </div>

            <p class="cmd-context">${escapeHtml(contextText)}</p>

            <div class="syntax-box">
              <code>${escapeHtml(syntax)}</code>
              <button type="button" class="copy-btn" data-copy="${escapeHtml(syntax)}">Copier</button>
            </div>

            ${flagsHtml}
            ${tasksHtml}

            <div class="cmd-footer">
              <span>Format : <strong>${escapeHtml(cmd.output_format || "standard")}</strong></span>
              ${cmd.source_line ? `<span>Ligne #${escapeHtml(cmd.source_line)}</span>` : ""}
            </div>
          </article>
        `;
      })
      .join("");

    gridEl.querySelectorAll(".copy-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const text = btn.getAttribute("data-copy");
        try {
          await navigator.clipboard.writeText(text);
          btn.textContent = "Copié !";
          setTimeout(() => {
            btn.textContent = "Copier";
          }, 1500);
        } catch {
          btn.textContent = "Erreur";
        }
      });
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  searchInput.addEventListener("input", renderCommands);
  langSelect.addEventListener("change", renderCommands);
  initRegistry();
});