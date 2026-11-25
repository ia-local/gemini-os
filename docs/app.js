document.addEventListener("DOMContentLoaded", () => {
  const gridEl = document.getElementById("commands-grid");
  const filtersEl = document.getElementById("category-filters");
  const searchInput = document.getElementById("search-input");
  const counterEl = document.getElementById("cmd-counter");
  const versionEl = document.getElementById("sys-version");
  const maintainerEl = document.getElementById("sys-maintainer");

  let allCommands = [];
  let activeCategory = "ALL";

  async function initRegistry() {
    try {
      const response = await fetch("cmd.json", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Erreur HTTP ${response.status}`);
      }
      const data = await response.json();

      if (data.version) versionEl.textContent = `v${data.version}`;
      if (data.maintainer) maintainerEl.textContent = data.maintainer;

      allCommands = Array.isArray(data.commands) ? data.commands : [];
      buildCategoryButtons(allCommands);
      renderCommands();
    } catch (error) {
      gridEl.innerHTML = `<p class="loading-msg">Impossible de charger <code>cmd.json</code> : ${error.message}</p>`;
    }
  }

  function buildCategoryButtons(commands) {
    const categories = [...new Set(commands.map((c) => c.category))];
    categories.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-btn";
      btn.dataset.category = cat;
      btn.textContent = cat;
      btn.addEventListener("click", () => {
        document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        activeCategory = cat;
        renderCommands();
      });
      filtersEl.appendChild(btn);
    });

    const allBtn = filtersEl.querySelector('[data-category="ALL"]');
    if (allBtn) {
      allBtn.addEventListener("click", () => {
        document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
        allBtn.classList.add("active");
        activeCategory = "ALL";
        renderCommands();
      });
    }
  }

  function renderCommands() {
    const query = searchInput.value.trim().toLowerCase();

    const filtered = allCommands.filter((cmd) => {
      const matchCat = activeCategory === "ALL" || cmd.category === activeCategory;
      if (!matchCat) return false;
      if (!query) return true;

      const flagsText = (cmd.flags || [])
        .map((f) => `${f.flag} ${f.description}`)
        .join(" ")
        .toLowerCase();

      return (
        cmd.name.toLowerCase().includes(query) ||
        cmd.role.toLowerCase().includes(query) ||
        cmd.summary.toLowerCase().includes(query) ||
        flagsText.includes(query)
      );
    });

    counterEl.textContent = `${filtered.length} commande${filtered.length > 1 ? "s" : ""}`;

    if (filtered.length === 0) {
      gridEl.innerHTML = `<p class="loading-msg">Aucune commande ne correspond à « ${escapeHtml(query)} ».</p>`;
      return;
    }

    gridEl.innerHTML = filtered
      .map((cmd) => {
        const flagsHtml =
          cmd.flags && cmd.flags.length > 0
            ? `<ul class="flags-list">
                ${cmd.flags
                  .map(
                    (f) =>
                      `<li><span class="flag-code">${escapeHtml(f.flag)}</span> : ${escapeHtml(f.description)}</li>`
                  )
                  .join("")}
               </ul>`
            : "";

        return `
          <article class="cmd-card">
            <div>
              <div class="cmd-header">
                <h2 class="cmd-name">${escapeHtml(cmd.name)}</h2>
                <span class="cmd-category">${escapeHtml(cmd.category)}</span>
              </div>
              <p class="cmd-role">${escapeHtml(cmd.role)}</p>
            </div>
            <p class="cmd-summary">${escapeHtml(cmd.summary)}</p>
            <div class="syntax-box">
              <code>${escapeHtml(cmd.syntax)}</code>
              <button type="button" class="copy-btn" data-copy="${escapeHtml(cmd.syntax)}">Copier</button>
            </div>
            ${flagsHtml}
            <div class="cmd-footer">Sortie : <strong>${escapeHtml(cmd.output_format)}</strong></div>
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
  initRegistry();
});