/**
 * 1. TIROIR LATÉRAL GAUCHE GLISSANT (Left -> Right)
 */
class SlidingDrawerManager {
  constructor() {
    this.drawer = document.getElementById('left-drawer');
    this.overlay = document.getElementById('drawer-overlay');
    this.toggleBtn = document.getElementById('btn-toggle-drawer');
    this.isOpen = false;
  }

  init() {
    this.toggleBtn.addEventListener('click', () => this.toggle());
    document.getElementById('dock-btn-drawer').addEventListener('click', () => this.toggle());
    document.getElementById('btn-close-drawer').addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', () => this.close());

    // Raccourci clavier Alt+M pour ouvrir/fermer le tiroir gauche
    window.addEventListener('keydown', (e) => {
      if (e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        this.toggle();
      } else if (e.key === 'Escape' && this.isOpen) {
        this.close();
      }
    });
  }

  open() {
    this.isOpen = true;
    this.drawer.classList.add('is-open');
    this.overlay.hidden = false;
    requestAnimationFrame(() => this.overlay.classList.add('is-visible'));
    this.toggleBtn.setAttribute('aria-expanded', 'true');
  }

  close() {
    this.isOpen = false;
    this.drawer.classList.remove('is-open');
    this.overlay.classList.remove('is-visible');
    this.toggleBtn.setAttribute('aria-expanded', 'false');
    setTimeout(() => {
      if (!this.isOpen) this.overlay.hidden = true;
    }, 260);
  }

  toggle() {
    this.isOpen ? this.close() : this.open();
  }
}

/**
 * 2. GESTIONNAIRE D'ICÔNES DU BUREAU DRAG & DROP (/home)
 */
class DesktopIconManager {
  constructor(windowManager, modalManager) {
    this.wm = windowManager;
    this.modal = modalManager;
    this.storageKey = 'gemini_os_home_icons_v1';
    this.icons = Array.from(document.querySelectorAll('.desktop-icon'));
  }

  init() {
    this.restorePositions();

    this.icons.forEach((icon) => {
      let moved = false;

      if (window.interact) {
        window.interact(icon).draggable({
          inertia: false,
          modifiers: [
            window.interact.modifiers.restrictRect({
              restriction: '#desktop-canvas',
              endOnly: true
            })
          ],
          listeners: {
            start: () => {
              moved = false;
              icon.classList.add('is-dragging');
            },
            move: (event) => {
              if (Math.abs(event.dx) > 1 || Math.abs(event.dy) > 1) moved = true;
              const x = (parseFloat(icon.getAttribute('data-x')) || 0) + event.dx;
              const y = (parseFloat(icon.getAttribute('data-y')) || 0) + event.dy;
              icon.style.transform = `translate(${x}px, ${y}px)`;
              icon.setAttribute('data-x', x);
              icon.setAttribute('data-y', y);
            },
            end: () => {
              icon.classList.remove('is-dragging');
              this.savePositions();
            }
          }
        });
      }

      // Ouverture au clic/double-clic uniquement s'il n'y a pas eu de glisser-déposer
      icon.addEventListener('click', () => {
        if (moved) {
          moved = false;
          return;
        }
        if (icon.dataset.openWin) {
          this.wm.openWindow(icon.dataset.openWin);
        } else if (icon.dataset.action === 'modal-architecture') {
          this.openWindowModelModal();
        }
      });
    });

    document.getElementById('btn-reset-icons').addEventListener('click', () => {
      localStorage.removeItem(this.storageKey);
      this.icons.forEach((icon, idx) => {
        icon.style.transform = 'translate(0px, 0px)';
        icon.setAttribute('data-x', 0);
        icon.setAttribute('data-y', 0);
        icon.style.top = `${24 + idx * 100}px`;
        icon.style.left = '24px';
      });
    });
  }

  savePositions() {
    const map = {};
    this.icons.forEach((icon) => {
      map[icon.dataset.iconId] = {
        x: parseFloat(icon.getAttribute('data-x')) || 0,
        y: parseFloat(icon.getAttribute('data-y')) || 0
      };
    });
    localStorage.setItem(this.storageKey, JSON.stringify(map));
  }

  restorePositions() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || '{}');
      this.icons.forEach((icon) => {
        const pos = saved[icon.dataset.iconId];
        if (pos) {
          icon.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
          icon.setAttribute('data-x', pos.x);
          icon.setAttribute('data-y', pos.y);
        }
      });
    } catch {
      // Ignorer si stockage indisponible
    }
  }

  openWindowModelModal() {
    this.modal.showModal({
      title: 'Modèle d’Architecture : Fenêtres, Icônes & Modales',
      html: `
        <p><strong>1. Bureau /home épuré :</strong> Les icônes sont manipulables par glisser-déposer (<em>Interact.js</em>) avec mémorisation automatique des coordonnées.</p>
        <p style="margin-top:8px;"><strong>2. Gestionnaire de Fenêtres (z-index 30 → 450) :</strong> Chaque fenêtre s'ouvre à la demande, passe au premier plan au clic, peut être réduite dans le dock inférieur ou maximisée.</p>
        <p style="margin-top:8px;"><strong>3. Tiroir Gauche Glissant (z-index 1200) :</strong> Coulisse de la gauche vers la droite (<code>Alt+M</code>) et intègre le composant de pagination des 97 commandes <code>cmd.json</code>.</p>
        <p style="margin-top:8px;"><strong>4. Modale Système (z-index 2000) :</strong> Superposée à toutes les couches pour inspecter et lancer une commande dans le terminal Zsh.</p>
      `,
      commandToRun: '/help'
    });
  }
}

/**
 * 3. GESTIONNAIRE DE FENÊTRES OS (z-index dynamique)
 */
class WindowManager {
  constructor() {
    this.topZIndex = 50;
    this.windows = Array.from(document.querySelectorAll('.os-window'));
  }

  init() {
    this.windows.forEach((win) => {
      win.addEventListener('mousedown', () => this.bringToFront(win));
      win.querySelectorAll('[data-win-action]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const action = btn.dataset.winAction;
          if (action === 'close' || action === 'minimize') this.hideWindow(win.id);
          else if (action === 'maximize') this.toggleMaximize(win.id);
        });
      });
    });

    if (window.interact) {
      window.interact('.os-window')
        .draggable({
          allowFrom: '.win-header',
          ignoreFrom: '.win-controls, .win-expand',
          listeners: {
            start: (event) => this.bringToFront(event.target),
            move: (event) => {
              const target = event.target;
              if (target.classList.contains('is-maximized')) return;
              const x = (parseFloat(target.getAttribute('data-x')) || 0) + event.dx;
              const y = (parseFloat(target.getAttribute('data-y')) || 0) + event.dy;
              target.style.transform = `translate(${x}px, ${y}px)`;
              target.setAttribute('data-x', x);
              target.setAttribute('data-y', y);
            }
          }
        })
        .resizable({
          edges: { right: true, bottom: true },
          listeners: {
            start: (event) => this.bringToFront(event.target),
            move: (event) => {
              const target = event.target;
              if (target.classList.contains('is-maximized')) return;
              target.style.width = `${Math.max(340, event.rect.width)}px`;
              target.style.height = `${Math.max(220, event.rect.height)}px`;
            }
          }
        });
    }

    document.querySelectorAll('[data-open-win]').forEach((btn) => {
      if (!btn.classList.contains('desktop-icon')) {
        btn.addEventListener('click', () => this.openWindow(btn.dataset.openWin));
      }
    });
  }

  bringToFront(win) {
    this.windows.forEach((w) => w.classList.remove('is-focused'));
    win.classList.add('is-focused');
    this.topZIndex = this.topZIndex >= 420 ? 60 : this.topZIndex + 1;
    win.style.zIndex = this.topZIndex;
  }

  openWindow(winId) {
    const win = document.getElementById(winId);
    if (!win) return;
    win.classList.remove('is-hidden');
    this.bringToFront(win);
    this.syncDockIndicators();
  }

  hideWindow(winId) {
    const win = document.getElementById(winId);
    if (!win) return;
    win.classList.add('is-hidden');
    this.syncDockIndicators();
  }

  toggleMaximize(winId) {
    const win = document.getElementById(winId);
    if (!win) return;
    win.classList.remove('is-hidden');
    win.classList.toggle('is-maximized');
    if (!win.classList.contains('is-maximized')) this.bringToFront(win);
  }

  syncDockIndicators() {
    document.querySelectorAll('.app-launcher[data-open-win]').forEach((btn) => {
      const target = document.getElementById(btn.dataset.openWin);
      btn.classList.toggle('is-open', Boolean(target && !target.classList.contains('is-hidden')));
    });
  }
}

/**
 * 4. COMPOSANT MODALE SYSTÈME (/component_modal)
 */
class ModalManager {
  constructor(terminal, drawer) {
    this.terminal = terminal;
    this.drawer = drawer;
    this.backdrop = document.getElementById('os-modal-backdrop');
    this.titleEl = document.getElementById('os-modal-title');
    this.bodyEl = document.getElementById('os-modal-body');
    this.execBtn = document.getElementById('os-modal-exec');
    this.pendingCommand = null;
  }

  init() {
    document.getElementById('os-modal-close').addEventListener('click', () => this.hideModal());
    document.getElementById('os-modal-cancel').addEventListener('click', () => this.hideModal());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.hideModal();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.backdrop.hidden) this.hideModal();
    });

    this.execBtn.addEventListener('click', () => {
      const cmd = this.pendingCommand;
      this.hideModal();
      this.drawer.close();
      if (cmd) this.terminal.runCommand(cmd);
    });
  }

  showModal({ title, html, commandToRun = null }) {
    this.titleEl.textContent = title;
    this.bodyEl.innerHTML = html;
    this.pendingCommand = commandToRun;
    this.execBtn.style.display = commandToRun ? 'inline-block' : 'none';
    this.backdrop.hidden = false;
  }

  hideModal() {
    this.backdrop.hidden = true;
    this.pendingCommand = null;
  }
}

/**
 * 5. COMPOSANT PAGINATION OPTIMISÉ DANS LE TIROIR GAUCHE
 */
class PaginationComponent {
  constructor({ itemsPerPage = 7, onSelectCommand, onInspectCommand }) {
    this.itemsPerPage = itemsPerPage;
    this.currentPage = 1;
    this.allCommands = [];
    this.filteredCommands = [];
    this.onSelectCommand = onSelectCommand;
    this.onInspectCommand = onInspectCommand;
  }

  setData(registry) {
    this.allCommands = Object.values(registry.commands || {});
    this.filteredCommands = [...this.allCommands];

    const select = document.getElementById('registry-category-filter');
    Object.keys(registry.categories || {}).forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = `${cat} (${registry.categories[cat].length})`;
      select.appendChild(opt);
    });

    select.addEventListener('change', () => this.applyFilters());
    document.getElementById('registry-search-input').addEventListener('input', () => this.applyFilters());
    this.render();
  }

  applyFilters() {
    const cat = document.getElementById('registry-category-filter').value;
    const query = document.getElementById('registry-search-input').value.trim().toLowerCase();

    this.filteredCommands = this.allCommands.filter((cmd) => {
      const matchCat = cat === 'all' || cmd.category === cat;
      const matchText = !query || cmd.command.toLowerCase().includes(query) || (cmd.role && cmd.role.toLowerCase().includes(query));
      return matchCat && matchText;
    });

    this.currentPage = 1;
    this.render();
  }

  render() {
    const listEl = document.getElementById('registry-list');
    const pagEl = document.getElementById('cmd-pagination');
    const totalItems = this.filteredCommands.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / this.itemsPerPage));
    if (this.currentPage > totalPages) this.currentPage = totalPages;

    const start = (this.currentPage - 1) * this.itemsPerPage;
    const slice = this.filteredCommands.slice(start, start + this.itemsPerPage);

    listEl.innerHTML = slice.map((cmd) => `
      <div class="cmd-item">
        <div class="cmd-item__left">
          <span class="cmd-trigger">${cmd.command}</span>
          <span class="cmd-desc">${cmd.role}</span>
        </div>
        <div class="cmd-actions">
          <button class="btn-mini" data-inspect="${cmd.command}">Info</button>
          <button class="btn-mini" data-run="${cmd.command}">Run</button>
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-inspect]').forEach((b) => {
      b.addEventListener('click', () => {
        const found = this.allCommands.find((c) => c.command === b.dataset.inspect);
        if (found) this.onInspectCommand(found);
      });
    });

    listEl.querySelectorAll('[data-run]').forEach((b) => {
      b.addEventListener('click', () => this.onSelectCommand(b.dataset.run));
    });

    let pagesHtml = '';
    for (let p = 1; p <= totalPages; p++) {
      if (p === 1 || p === totalPages || Math.abs(p - this.currentPage) <= 1) {
        pagesHtml += `<button class="c-page-link ${p === this.currentPage ? 'c-page-link--active' : ''}" data-page="${p}">${p}</button>`;
      }
    }

    pagEl.innerHTML = `
      <span>P.${this.currentPage}/${totalPages} (${totalItems})</span>
      <div class="c-pagination__pages">
        <button class="c-page-link" id="pag-prev" ${this.currentPage <= 1 ? 'disabled' : ''}>◀</button>
        ${pagesHtml}
        <button class="c-page-link" id="pag-next" ${this.currentPage >= totalPages ? 'disabled' : ''}>▶</button>
      </div>
    `;

    pagEl.querySelectorAll('[data-page]').forEach((b) => {
      b.addEventListener('click', () => { this.currentPage = Number(b.dataset.page); this.render(); });
    });
    const prev = document.getElementById('pag-prev');
    const next = document.getElementById('pag-next');
    if (prev) prev.addEventListener('click', () => { this.currentPage--; this.render(); });
    if (next) next.addEventListener('click', () => { this.currentPage++; this.render(); });
  }
}

/**
 * 6. TERMINAL ZSH ASYNCHRONE
 */
class ZshAsyncTerminal {
  constructor(windowManager, drawerManager) {
    this.wm = windowManager;
    this.drawer = drawerManager;
    this.outputEl = document.getElementById('terminal-output');
    this.inputEl = document.getElementById('zsh-terminal-input');
    this.commandNames = [];
  }

  init() {
    document.getElementById('zsh-terminal-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = this.inputEl.value.trim();
      if (!raw) return;
      this.inputEl.value = '';
      await this.runCommand(raw);
    });
  }

  appendLine(text, cls = 'term-line') {
    const div = document.createElement('div');
    div.className = `term-line ${cls}`;
    div.textContent = text;
    this.outputEl.appendChild(div);
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
  }

  async runCommand(rawInput) {
    this.drawer.close();
    this.wm.openWindow('win-terminal');
    this.appendLine(`ia-local@gemini-os:~$ ${rawInput}`, 'term-cmd');

    if (rawInput === 'clear') {
      this.outputEl.innerHTML = '';
      return;
    }

    try {
      const res = await fetch('/api/terminal/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: rawInput })
      });
      const data = await res.json();
      if (data.type === 'ai_command' || data.type === 'zsh_config') {
        this.appendLine(`[${data.mode || 'ZSH'} • ${data.latency || '0.02s'}]`, 'term-sys');
        this.appendLine(data.output, 'term-tui');
      } else {
        this.appendLine(data.output, data.type === 'error' ? 'term-err' : 'term-ok');
      }
    } catch {
      this.appendLine(`[LOCAL] Exécution simulée pour : ${rawInput}`, 'term-ok');
    }
  }
}

/**
 * BOOTSTRAP GLOBAL
 */
document.addEventListener('DOMContentLoaded', async () => {
  const drawer = new SlidingDrawerManager();
  drawer.init();

  const wm = new WindowManager();
  wm.init();

  const terminal = new ZshAsyncTerminal(wm, drawer);
  terminal.init();

  const modal = new ModalManager(terminal, drawer);
  modal.init();

  const desktopIcons = new DesktopIconManager(wm, modal);
  desktopIcons.init();

  document.getElementById('btn-open-modal-sys').addEventListener('click', () => {
    desktopIcons.openWindowModelModal();
  });

  const pagination = new PaginationComponent({
    itemsPerPage: 7,
    onSelectCommand: (cmd) => terminal.runCommand(cmd),
    onInspectCommand: (cmdObj) => {
      modal.showModal({
        title: `Commande ${cmdObj.command} — [${cmdObj.category}]`,
        html: `
          <p><strong>Rôle :</strong> ${cmdObj.role}</p>
          <p style="margin-top:6px;"><strong>Contexte :</strong> ${cmdObj.context}</p>
          <p style="margin-top:6px;"><strong>Flags :</strong> <code>${(cmdObj.flags || []).join(', ') || 'Aucun'}</code></p>
        `,
        commandToRun: cmdObj.command
      });
    }
  });

  // Chargement cmd.json
  try {
    const res = await fetch('/api/commands');
    const payload = await res.json();
    if (payload.ok) {
      terminal.commandNames = Object.keys(payload.registry.commands || {});
      document.getElementById('cmd-total-count').textContent = terminal.commandNames.length;
      pagination.setData(payload.registry);
    }
  } catch {
    document.getElementById('api-connection-pill').textContent = 'OFFLINE';
  }

  // Chargement graphiques Dashboard
  try {
    const res = await fetch('/api/context');
    const { config } = await res.json();
    document.getElementById('code-block').textContent = config.initialCode.source;
    if (window.Prism) window.Prism.highlightAll();

    new Chart(document.getElementById('growthChart'), {
      type: 'line',
      data: { labels: config.initialDashboard.growthLabels, datasets: [{ data: config.initialDashboard.growthTrend, borderColor: '#38bdf8', tension: 0.35 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });
    new Chart(document.getElementById('sentimentChart'), {
      type: 'bar',
      data: { labels: config.initialDashboard.sentimentLabels, datasets: [{ data: config.initialDashboard.sentimentReach, backgroundColor: ['#818cf8', '#38bdf8', '#34d399'] }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });
  } catch {
    // Fallback silencieux
  }

  // Raccourci Ctrl+K
  const globalInput = document.getElementById('global-command-input');
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      globalInput.focus();
    }
  });
  globalInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && globalInput.value.trim()) {
      const cmd = globalInput.value.trim();
      globalInput.value = '';
      terminal.runCommand(cmd);
    }
  });

  if (window.lucide) window.lucide.createIcons();
});