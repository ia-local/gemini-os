/**
 * Module Autonome Gemini-OS v1.1 :
 * - Explorateur Graphique de Fichiers (./workspace) synchronisé avec le terminal Zsh
 * - Éditeur Vim Web modal/flottant (:w, :wq, :q, :q!, modes NORMAL / INSERT / COMMAND)
 * - Intercepteur non-intrusif des commandes shell persistantes (ls -la, cd, mkdir, touch, rm, cat, vim)
 * - Fallback automatique en mémoire locale (localStorage) si le serveur Express est hors ligne
 */

const SHELL_COMMANDS = new Set(['pwd', 'cd', 'ls', 'mkdir', 'touch', 'rm', 'cat', 'vim', 'vi']);

class LocalWorkspaceFallback {
  constructor() {
    this.storageKey = 'gemini_os_virtual_workspace_v1';
    this.cwd = '';
    this.initStore();
  }

  initStore() {
    if (!localStorage.getItem(this.storageKey)) {
      const initial = {
        'README.md': {
          type: 'file',
          content: '# Gemini-OS Workspace (Mode Autonome Local)\n\nUtilisez ls -la, cd, mkdir, touch, rm et vim <fichier>.\n',
          mtime: new Date().toISOString()
        },
        projets: { type: 'dir', mtime: new Date().toISOString() },
        'projets/note.txt': {
          type: 'file',
          content: 'Architecture modulaire Gemini-OS v1.1\n',
          mtime: new Date().toISOString()
        }
      };
      localStorage.setItem(this.storageKey, JSON.stringify(initial));
    }
  }

  readStore() {
    return JSON.parse(localStorage.getItem(this.storageKey) || '{}');
  }

  writeStore(data) {
    localStorage.setItem(this.storageKey, JSON.stringify(data));
  }

  resolveRel(target = '.') {
    let clean = (target || '.').trim();
    if (clean === '~' || clean === '/') return '';
    if (clean.startsWith('~/')) clean = clean.slice(2);
    const parts = (this.cwd ? `${this.cwd}/${clean}` : clean).split('/').filter(Boolean);
    const stack = [];
    for (const p of parts) {
      if (p === '.') continue;
      if (p === '..') stack.pop();
      else stack.push(p);
    }
    return stack.join('/');
  }

  list(relDir = this.cwd) {
    const store = this.readStore();
    const prefix = relDir ? `${relDir}/` : '';
    const entries = [];

    for (const [key, meta] of Object.entries(store)) {
      if (!key.startsWith(prefix) || key === relDir) continue;
      const rest = key.slice(prefix.length);
      if (!rest.includes('/')) {
        entries.push({
          name: rest,
          relPath: key,
          isDirectory: meta.type === 'dir',
          size: meta.content ? meta.content.length : 64,
          mode: meta.type === 'dir' ? 'drwxr-xr-x' : '-rw-r--r--',
          mtime: meta.mtime || new Date().toISOString(),
          ext: meta.type === 'dir' ? 'dir' : (rest.split('.').pop() || 'txt')
        });
      }
    }

    entries.sort((a, b) => (a.isDirectory !== b.isDirectory ? (a.isDirectory ? -1 : 1) : a.name.localeCompare(b.name)));
    return {
      ok: true,
      cwd: this.cwd,
      displayCwd: this.cwd ? `~/workspace/${this.cwd}` : '~/workspace',
      viewedPath: relDir,
      viewedDisplayPath: relDir ? `~/workspace/${relDir}` : '~/workspace',
      entries
    };
  }

  readFile(targetPath) {
    const rel = this.resolveRel(targetPath);
    const store = this.readStore();
    const item = store[rel];
    return {
      ok: true,
      relPath: rel,
      displayPath: `~/workspace/${rel}`,
      fileName: rel.split('/').pop(),
      content: item?.content || '',
      isNewFile: !item
    };
  }

  writeFile(targetPath, content) {
    const rel = this.resolveRel(targetPath);
    const store = this.readStore();
    store[rel] = { type: 'file', content, mtime: new Date().toISOString() };
    this.writeStore(store);
    return { ok: true, relPath: rel, message: `"${rel}" ${content.split('\n').length}L, ${content.length}B écrit (local)` };
  }

  exec(rawInput) {
    const tokens = rawInput.trim().split(/\s+/);
    const cmd = tokens[0];
    const args = tokens.slice(1);
    const store = this.readStore();

    if (cmd === 'pwd') {
      return { ok: true, handled: true, type: 'shell', cwd: this.cwd, output: `/Users/ia-local/workspace${this.cwd ? '/' + this.cwd : ''}` };
    }
    if (cmd === 'cd') {
      const dest = this.resolveRel(args[0] || '~');
      if (dest && store[dest]?.type !== 'dir') {
        return { ok: true, handled: true, type: 'error', cwd: this.cwd, output: `cd: répertoire introuvable: ${args[0]}` };
      }
      this.cwd = dest;
      return { ok: true, handled: true, type: 'shell', cwd: this.cwd, fsChanged: true, output: `Répertoire actif : ~/workspace${this.cwd ? '/' + this.cwd : ''}` };
    }
    if (cmd === 'ls') {
      const longFmt = args.some((a) => a.includes('l'));
      const pathArg = args.find((a) => !a.startsWith('-')) || this.cwd;
      const targetRel = pathArg === this.cwd ? this.cwd : this.resolveRel(pathArg);
      const { entries } = this.list(targetRel);
      if (longFmt) {
        const lines = [`total ${entries.length * 8}`, ...entries.map((e) => `${e.mode}  1 ia-local  staff  ${String(e.size).padStart(6)}  ${e.name}${e.isDirectory ? '/' : ''}`)];
        return { ok: true, handled: true, type: 'zsh_config', cwd: this.cwd, output: lines.join('\n') };
      }
      return { ok: true, handled: true, type: 'shell', cwd: this.cwd, output: entries.map((e) => (e.isDirectory ? `${e.name}/` : e.name)).join('   ') || '(vide)' };
    }
    if (cmd === 'mkdir' && args[0]) {
      const rel = this.resolveRel(args[0]);
      store[rel] = { type: 'dir', mtime: new Date().toISOString() };
      this.writeStore(store);
      return { ok: true, handled: true, type: 'shell', cwd: this.cwd, fsChanged: true, output: `Dossier créé : ~/workspace/${rel}` };
    }
    if (cmd === 'touch' && args[0]) {
      const rel = this.resolveRel(args[0]);
      if (!store[rel]) store[rel] = { type: 'file', content: '', mtime: new Date().toISOString() };
      this.writeStore(store);
      return { ok: true, handled: true, type: 'shell', cwd: this.cwd, fsChanged: true, output: `Fichier créé : ~/workspace/${rel}` };
    }
    if (cmd === 'rm') {
      const target = args.find((a) => !a.startsWith('-'));
      if (target) {
        const rel = this.resolveRel(target);
        delete store[rel];
        this.writeStore(store);
        return { ok: true, handled: true, type: 'shell', cwd: this.cwd, fsChanged: true, output: `Supprimé : ~/workspace/${rel}` };
      }
    }
    if (cmd === 'cat' && args[0]) {
      const f = this.readFile(args[0]);
      return { ok: true, handled: true, type: 'zsh_config', cwd: this.cwd, output: f.content };
    }
    if ((cmd === 'vim' || cmd === 'vi') && args[0]) {
      const f = this.readFile(args[0]);
      return { ok: true, handled: true, type: 'vim_open', cwd: this.cwd, vimPayload: f, output: `[vim] Ouverture de ${f.displayPath}` };
    }
    return { ok: true, handled: false };
  }
}

class GeminiFileExplorerModule {
  constructor() {
    this.sessionId = `session-${Date.now()}`;
    this.currentBrowsePath = '';
    this.terminalCwd = '';
    this.vimState = {
      isOpen: false,
      mode: 'NORMAL', // NORMAL | INSERT | COMMAND
      relPath: '',
      displayPath: '',
      dirty: false
    };
    this.fallback = new LocalWorkspaceFallback();
    this.topZ = 180;
  }

  init() {
    this.injectStyles();
    this.injectDOM();
    this.bindWindowControls();
    this.bindExplorerEvents();
    this.bindVimEvents();
    this.hookZshTerminal();
    this.refreshDirectory('');
    if (window.lucide) window.lucide.createIcons();
  }

  injectStyles() {
    if (document.getElementById('gemini-fs-module-styles')) return;
    const style = document.createElement('style');
    style.id = 'gemini-fs-module-styles';
    style.textContent = `
      .badge-teal { background: linear-gradient(135deg, #0d9488, #2dd4bf); }
      .fs-toolbar {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: rgba(15, 23, 42, 0.78); border: 1px solid rgba(148, 163, 184, 0.2);
        padding: 6px 10px; border-radius: 8px; font-size: 12px;
      }
      .fs-breadcrumb {
        display: flex; align-items: center; gap: 4px; font-family: var(--font-mono);
        color: #38bdf8; overflow-x: auto; white-space: nowrap;
      }
      .fs-crumb-btn {
        background: transparent; border: none; color: #38bdf8; cursor: pointer;
        font-family: var(--font-mono); font-size: 11.5px; padding: 2px 4px; border-radius: 4px;
      }
      .fs-crumb-btn:hover { background: rgba(56, 189, 248, 0.18); }
      .fs-actions { display: flex; gap: 6px; flex-shrink: 0; }
      .fs-btn {
        display: inline-flex; align-items: center; gap: 4px;
        background: rgba(30, 41, 59, 0.9); border: 1px solid rgba(148, 163, 184, 0.25);
        color: #f1f5f9; padding: 4px 8px; border-radius: 6px; font-size: 11px; cursor: pointer;
      }
      .fs-btn:hover { border-color: #38bdf8; color: #38bdf8; }
      .fs-sync-bar {
        display: flex; justify-content: space-between; font-size: 11px;
        color: #94a3b8; font-family: var(--font-mono); padding: 0 2px;
      }
      .fs-grid {
        display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
        gap: 8px; overflow-y: auto; flex: 1; align-content: start;
      }
      .fs-entry {
        position: relative; background: rgba(15, 23, 42, 0.7);
        border: 1px solid rgba(148, 163, 184, 0.18); border-radius: 9px;
        padding: 10px 8px; display: flex; flex-direction: column; align-items: center;
        gap: 6px; cursor: pointer; text-align: center; transition: all 0.15s ease;
      }
      .fs-entry:hover { border-color: #38bdf8; background: rgba(56, 189, 248, 0.12); }
      .fs-entry__icon { color: #38bdf8; }
      .fs-entry.is-dir .fs-entry__icon { color: #fbbf24; }
      .fs-entry__name {
        font-size: 11.5px; font-weight: 500; word-break: break-word; line-height: 1.25;
      }
      .fs-entry__meta { font-size: 10px; color: #94a3b8; font-family: var(--font-mono); }
      .fs-entry__del {
        position: absolute; top: 4px; right: 4px; opacity: 0;
        background: rgba(239, 68, 68, 0.2); border: 1px solid rgba(239, 68, 68, 0.4);
        color: #fca5a5; border-radius: 4px; padding: 1px 5px; font-size: 10px; cursor: pointer;
      }
      .fs-entry:hover .fs-entry__del { opacity: 1; }

      /* FENÊTRE ÉDITEUR VIM WEB */
      .win-vim {
        z-index: 1500 !important;
        border-color: rgba(52, 211, 153, 0.55) !important;
        background: rgba(8, 12, 22, 0.97) !important;
      }
      .vim-body { padding: 0 !important; gap: 0 !important; font-family: var(--font-mono); }
      .vim-editor-wrap {
        display: flex; flex: 1; min-height: 0; background: #070b14; position: relative;
      }
      .vim-gutter {
        width: 42px; padding: 10px 6px; background: rgba(15, 23, 42, 0.85);
        border-right: 1px solid rgba(148, 163, 184, 0.15); color: #64748b;
        text-align: right; font-size: 12px; line-height: 1.5; user-select: none; overflow: hidden;
      }
      .vim-textarea {
        flex: 1; background: transparent; border: none; color: #e2e8f0;
        font-family: var(--font-mono); font-size: 12.5px; line-height: 1.5;
        padding: 10px 12px; resize: none; outline: none; white-space: pre; overflow: auto;
      }
      .vim-statusbar {
        display: flex; justify-content: space-between; align-items: center;
        padding: 4px 10px; background: #1e293b; font-size: 11px;
        border-top: 1px solid rgba(148, 163, 184, 0.2);
      }
      .vim-mode-pill {
        padding: 1px 8px; border-radius: 4px; font-weight: 700; text-transform: uppercase;
      }
      .vim-mode-NORMAL { background: #38bdf8; color: #090d16; }
      .vim-mode-INSERT { background: #34d399; color: #090d16; }
      .vim-mode-COMMAND { background: #fbbf24; color: #090d16; }
      .vim-ex-bar {
        display: flex; align-items: center; gap: 6px; padding: 5px 10px;
        background: #090d16; border-top: 1px solid rgba(148, 163, 184, 0.15);
      }
      .vim-ex-input {
        flex: 1; background: transparent; border: none; color: #f8fafc;
        font-family: var(--font-mono); font-size: 12px; outline: none;
      }
    `;
    document.head.appendChild(style);
  }

  injectDOM() {
    // 1. Icône sur le bureau /home (déplaçable en Drag & Drop)
    const iconsLayer = document.getElementById('desktop-icons-layer');
    if (iconsLayer && !document.querySelector('[data-icon-id="icon-explorer"]')) {
      const iconBtn = document.createElement('button');
      iconBtn.className = 'desktop-icon';
      iconBtn.dataset.iconId = 'icon-explorer';
      iconBtn.dataset.openWin = 'win-explorer';
      iconBtn.style.top = '24px';
      iconBtn.style.left = '128px';
      iconBtn.innerHTML = `
        <div class="desktop-icon__badge badge-teal"><i data-lucide="folder-tree"></i></div>
        <span class="desktop-icon__label">Workspace</span>
      `;
      iconsLayer.appendChild(iconBtn);

      if (window.interact) {
        let moved = false;
        window.interact(iconBtn).draggable({
          modifiers: [window.interact.modifiers.restrictRect({ restriction: '#desktop-canvas', endOnly: true })],
          listeners: {
            start: () => { moved = false; iconBtn.classList.add('is-dragging'); },
            move: (ev) => {
              if (Math.abs(ev.dx) > 1 || Math.abs(ev.dy) > 1) moved = true;
              const x = (parseFloat(iconBtn.getAttribute('data-x')) || 0) + ev.dx;
              const y = (parseFloat(iconBtn.getAttribute('data-y')) || 0) + ev.dy;
              iconBtn.style.transform = `translate(${x}px, ${y}px)`;
              iconBtn.setAttribute('data-x', x);
              iconBtn.setAttribute('data-y', y);
            },
            end: () => { iconBtn.classList.remove('is-dragging'); }
          }
        });
        iconBtn.addEventListener('click', () => {
          if (moved) { moved = false; return; }
          this.openWindow('win-explorer');
        });
      } else {
        iconBtn.addEventListener('click', () => this.openWindow('win-explorer'));
      }
    }

    // 2. Bouton dans le tiroir gauche glissant
    const drawerNav = document.querySelector('.drawer-nav');
    if (drawerNav && !drawerNav.querySelector('[data-open-win="win-explorer"]')) {
      const navBtn = document.createElement('button');
      navBtn.className = 'drawer-nav__item';
      navBtn.dataset.openWin = 'win-explorer';
      navBtn.innerHTML = `<i data-lucide="folder-tree"></i><span>Workspace FS</span>`;
      navBtn.addEventListener('click', () => this.openWindow('win-explorer'));
      drawerNav.appendChild(navBtn);
    }

    // 3. Injection de la Fenêtre Explorateur de Fichiers & de la Fenêtre Éditeur Vim
    const canvas = document.getElementById('desktop-canvas');
    if (!canvas) return;

    const explorerWin = document.createElement('section');
    explorerWin.className = 'os-window win-explorer is-hidden';
    explorerWin.id = 'win-explorer';
    explorerWin.style.cssText = 'top: 56px; left: 180px; width: 650px; height: 430px; z-index: 45;';
    explorerWin.innerHTML = `
      <header class="win-header">
        <div class="win-controls">
          <button class="ctrl ctrl-close" data-fs-win-action="close" title="Fermer"></button>
          <button class="ctrl ctrl-min" data-fs-win-action="minimize" title="Réduire"></button>
          <button class="ctrl ctrl-max" data-fs-win-action="maximize" title="Agrandir"></button>
        </div>
        <h2 class="win-title"><i data-lucide="folder-tree" class="icon-xs"></i> Explorateur de Fichiers — ./workspace (Sync Zsh)</h2>
        <button class="win-expand" data-fs-win-action="maximize"><i data-lucide="maximize-2" class="icon-xs"></i></button>
      </header>
      <div class="win-body">
        <div class="fs-toolbar">
          <div class="fs-breadcrumb" id="fs-breadcrumb"></div>
          <div class="fs-actions">
            <button class="fs-btn" id="fs-btn-new-folder"><i data-lucide="folder-plus" class="icon-xs"></i> Dossier</button>
            <button class="fs-btn" id="fs-btn-new-file"><i data-lucide="file-plus" class="icon-xs"></i> Fichier (Vim)</button>
            <button class="fs-btn" id="fs-btn-sync-cd" title="Synchroniser le cd du terminal avec ce dossier"><i data-lucide="terminal" class="icon-xs"></i> cd ici</button>
            <button class="fs-btn" id="fs-btn-refresh" title="Actualiser"><i data-lucide="refresh-cw" class="icon-xs"></i></button>
          </div>
        </div>
        <div class="fs-sync-bar">
          <span id="fs-terminal-cwd-label">Terminal cwd : ~/workspace</span>
          <span id="fs-items-count">0 élément(s)</span>
        </div>
        <div class="fs-grid" id="fs-entries-grid"></div>
      </div>
    `;

    const vimWin = document.createElement('section');
    vimWin.className = 'os-window win-vim is-hidden';
    vimWin.id = 'win-vim-editor';
    vimWin.style.cssText = 'top: 76px; left: 220px; width: 680px; height: 460px; z-index: 1500;';
    vimWin.innerHTML = `
      <header class="win-header">
        <div class="win-controls">
          <button class="ctrl ctrl-close" id="vim-btn-close" title="Fermer (:q!)"></button>
          <button class="ctrl ctrl-max" id="vim-btn-max" title="Agrandir"></button>
        </div>
        <h2 class="win-title"><i data-lucide="file-code" class="icon-xs"></i> VIM — <span id="vim-title-path">~/workspace/README.md</span></h2>
        <div style="display:flex;gap:6px;">
          <button class="fs-btn" id="vim-quick-save" title="Exécuter :w">💾 :w</button>
          <button class="fs-btn" id="vim-quick-wq" title="Exécuter :wq">✅ :wq</button>
        </div>
      </header>
      <div class="win-body vim-body">
        <div class="vim-editor-wrap">
          <div class="vim-gutter" id="vim-line-numbers">1</div>
          <textarea class="vim-textarea" id="vim-textarea" spellcheck="false"></textarea>
        </div>
        <div class="vim-statusbar">
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="vim-mode-pill vim-mode-NORMAL" id="vim-mode-badge">NORMAL</span>
            <span id="vim-file-status">~/workspace/README.md</span>
          </div>
          <span id="vim-cursor-pos">Ln 1, Col 1</span>
        </div>
        <div class="vim-ex-bar">
          <span style="color:#34d399;font-size:12px;">Ex:</span>
          <input type="text" class="vim-ex-input" id="vim-ex-input" placeholder="Tapez :w, :wq, :q ou :q! puis Entrée (ou 'i' dans l'éditeur pour éditer)" />
        </div>
      </div>
    `;

    canvas.appendChild(explorerWin);
    canvas.appendChild(vimWin);
  }

  bindWindowControls() {
    const explorer = document.getElementById('win-explorer');
    if (!explorer) return;

    explorer.addEventListener('mousedown', () => {
      this.topZ += 1;
      explorer.style.zIndex = Math.min(440, this.topZ);
    });

    explorer.querySelectorAll('[data-fs-win-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.dataset.fsWinAction;
        if (act === 'close' || act === 'minimize') explorer.classList.add('is-hidden');
        if (act === 'maximize') explorer.classList.toggle('is-maximized');
      });
    });

    if (window.interact) {
      window.interact('#win-explorer, #win-vim-editor').draggable({
        allowFrom: '.win-header',
        ignoreFrom: '.win-controls, .win-expand, .fs-btn',
        listeners: {
          move: (ev) => {
            const t = ev.target;
            if (t.classList.contains('is-maximized')) return;
            const x = (parseFloat(t.getAttribute('data-x')) || 0) + ev.dx;
            const y = (parseFloat(t.getAttribute('data-y')) || 0) + ev.dy;
            t.style.transform = `translate(${x}px, ${y}px)`;
            t.setAttribute('data-x', x);
            t.setAttribute('data-y', y);
          }
        }
      });
    }
  }

  openWindow(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('is-hidden');
    this.topZ += 1;
    el.style.zIndex = id === 'win-vim-editor' ? 1500 : Math.min(440, this.topZ);
    if (id === 'win-explorer') this.refreshDirectory(this.currentBrowsePath);
  }

  async apiRequest(endpoint, options = {}) {
    try {
      const res = await fetch(`/api/v2/fs${endpoint}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          'x-session-id': this.sessionId,
          ...(options.headers || {})
        }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch {
      // Bascule transparente sur le système de fichiers local si le serveur Node est absent
      if (endpoint.startsWith('/list')) {
        const urlParams = new URLSearchParams(endpoint.split('?')[1] || '');
        return this.fallback.list(urlParams.get('path') || '');
      }
      if (endpoint.startsWith('/read')) {
        const urlParams = new URLSearchParams(endpoint.split('?')[1] || '');
        return this.fallback.readFile(urlParams.get('path') || '');
      }
      if (endpoint === '/write') {
        const body = JSON.parse(options.body || '{}');
        return this.fallback.writeFile(body.filePath, body.content);
      }
      if (endpoint === '/exec') {
        const body = JSON.parse(options.body || '{}');
        return this.fallback.exec(body.input);
      }
      return { ok: false, error: 'Mode hors-ligne' };
    }
  }

  async refreshDirectory(relPath = this.currentBrowsePath) {
    const data = await this.apiRequest(`/list?path=${encodeURIComponent(relPath)}`);
    if (!data.ok) return;

    this.currentBrowsePath = data.viewedPath || '';
    this.terminalCwd = data.cwd || '';

    document.getElementById('fs-terminal-cwd-label').textContent = `Terminal cwd : ${data.displayCwd}`;
    document.getElementById('fs-items-count').textContent = `${data.entries.length} élément(s)`;

    // Fil d'Ariane cliquable
    const crumbEl = document.getElementById('fs-breadcrumb');
    const segments = this.currentBrowsePath ? this.currentBrowsePath.split('/') : [];
    let acc = '';
    let crumbHtml = `<button class="fs-crumb-btn" data-nav-path="">~/workspace</button>`;
    for (const seg of segments) {
      acc = acc ? `${acc}/${seg}` : seg;
      crumbHtml += `<span>/</span><button class="fs-crumb-btn" data-nav-path="${acc}">${seg}</button>`;
    }
    crumbEl.innerHTML = crumbHtml;
    crumbEl.querySelectorAll('[data-nav-path]').forEach((b) => {
      b.addEventListener('click', () => this.refreshDirectory(b.dataset.navPath));
    });

    // Rendu des dossiers et fichiers
    const gridEl = document.getElementById('fs-entries-grid');
    if (data.entries.length === 0) {
      gridEl.innerHTML = `<div style="grid-column:1/-1;color:#64748b;font-size:12px;padding:16px;">Répertoire vide. Utilisez <code>mkdir</code>, <code>touch</code> ou les boutons ci-dessus.</div>`;
      return;
    }

    gridEl.innerHTML = data.entries.map((item) => `
      <div class="fs-entry ${item.isDirectory ? 'is-dir' : ''}" data-rel="${item.relPath}" data-is-dir="${item.isDirectory}">
        <button class="fs-entry__del" data-del-rel="${item.relPath}" title="Supprimer">✕</button>
        <div class="fs-entry__icon">
          <i data-lucide="${item.isDirectory ? 'folder' : 'file-text'}"></i>
        </div>
        <div class="fs-entry__name">${item.name}</div>
        <div class="fs-entry__meta">${item.isDirectory ? 'DIR' : `${item.size} B`}</div>
      </div>
    `).join('');

    gridEl.querySelectorAll('.fs-entry').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-del-rel]')) return;
        const rel = card.dataset.rel;
        if (card.dataset.isDir === 'true') {
          this.refreshDirectory(rel);
        } else {
          this.openVimEditor(rel);
        }
      });
    });

    gridEl.querySelectorAll('[data-del-rel]').forEach((delBtn) => {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const target = delBtn.dataset.delRel;
        await this.apiRequest('/exec', {
          method: 'POST',
          body: JSON.stringify({ input: `rm -rf "${target}"` })
        });
        this.refreshDirectory(this.currentBrowsePath);
      });
    });

    if (window.lucide) window.lucide.createIcons();
  }

  bindExplorerEvents() {
    document.getElementById('fs-btn-refresh').addEventListener('click', () => {
      this.refreshDirectory(this.currentBrowsePath);
    });

    document.getElementById('fs-btn-new-folder').addEventListener('click', async () => {
      const name = prompt('Nom du nouveau dossier (mkdir) :');
      if (!name) return;
      const target = this.currentBrowsePath ? `${this.currentBrowsePath}/${name.trim()}` : name.trim();
      await this.apiRequest('/exec', {
        method: 'POST',
        body: JSON.stringify({ input: `mkdir "${target}"` })
      });
      this.refreshDirectory(this.currentBrowsePath);
    });

    document.getElementById('fs-btn-new-file').addEventListener('click', () => {
      const name = prompt('Nom du fichier à éditer avec Vim (ex: script.js) :');
      if (!name) return;
      const target = this.currentBrowsePath ? `${this.currentBrowsePath}/${name.trim()}` : name.trim();
      this.openVimEditor(target);
    });

    document.getElementById('fs-btn-sync-cd').addEventListener('click', async () => {
      const target = this.currentBrowsePath ? `~/${this.currentBrowsePath}` : '~';
      const res = await this.apiRequest('/exec', {
        method: 'POST',
        body: JSON.stringify({ input: `cd "${target}"` })
      });
      if (res.ok) {
        this.appendTerminalLine(`ia-local@gemini-os:~$ cd ${target}`, 'term-cmd');
        this.appendTerminalLine(res.output, 'term-ok');
        this.refreshDirectory(this.currentBrowsePath);
      }
    });
  }

  /**
   * ÉDITEUR VIM WEB (:w, :wq, :q, :q!)
   */
  async openVimEditor(relPath) {
    const data = await this.apiRequest(`/read?path=${encodeURIComponent(relPath)}`);
    if (!data.ok) return;

    this.vimState = {
      isOpen: true,
      mode: 'NORMAL',
      relPath: data.relPath,
      displayPath: data.displayPath,
      dirty: false
    };

    const textarea = document.getElementById('vim-textarea');
    textarea.value = data.content;
    document.getElementById('vim-title-path').textContent = data.displayPath;
    document.getElementById('vim-file-status').textContent = `${data.displayPath} ${data.isNewFile ? '[Nouveau]' : ''}`;
    document.getElementById('vim-ex-input').value = '';

    this.setVimMode('NORMAL');
    this.updateVimGutter();
    this.openWindow('win-vim-editor');
    textarea.focus();
  }

  setVimMode(mode) {
    this.vimState.mode = mode;
    const badge = document.getElementById('vim-mode-badge');
    const textarea = document.getElementById('vim-textarea');
    badge.textContent = mode;
    badge.className = `vim-mode-pill vim-mode-${mode}`;
    textarea.readOnly = mode !== 'INSERT';
  }

  updateVimGutter() {
    const textarea = document.getElementById('vim-textarea');
    const gutter = document.getElementById('vim-line-numbers');
    const linesCount = textarea.value.split('\n').length;
    gutter.innerHTML = Array.from({ length: linesCount }, (_, i) => i + 1).join('<br>');

    const textBefore = textarea.value.slice(0, textarea.selectionStart);
    const lineNum = textBefore.split('\n').length;
    const colNum = textBefore.split('\n').pop().length + 1;
    document.getElementById('vim-cursor-pos').textContent = `Ln ${lineNum}, Col ${colNum}${this.vimState.dirty ? ' [+]' : ''}`;
  }

  async executeVimExCommand(rawEx) {
    const cmd = rawEx.trim();
    const textarea = document.getElementById('vim-textarea');
    const statusEl = document.getElementById('vim-file-status');

    if (cmd === ':w' || cmd === 'w') {
      const res = await this.apiRequest('/write', {
        method: 'POST',
        body: JSON.stringify({ filePath: this.vimState.relPath, content: textarea.value })
      });
      this.vimState.dirty = false;
      statusEl.textContent = res.message || `"${this.vimState.relPath}" sauvegardé`;
      this.updateVimGutter();
      this.refreshDirectory(this.currentBrowsePath);
      this.setVimMode('NORMAL');
      return;
    }

    if (cmd === ':wq' || cmd === ':x' || cmd === 'wq') {
      await this.executeVimExCommand(':w');
      this.closeVimEditor(true);
      return;
    }

    if (cmd === ':q' || cmd === 'q') {
      if (this.vimState.dirty) {
        statusEl.textContent = 'E37: Modifications non enregistrées (ajoutez ! pour forcer :q!)';
        this.setVimMode('NORMAL');
        return;
      }
      this.closeVimEditor(true);
      return;
    }

    if (cmd === ':q!' || cmd === 'q!') {
      this.closeVimEditor(true);
      return;
    }

    statusEl.textContent = `E492: Commande éditeur inconnue: ${cmd}`;
    this.setVimMode('NORMAL');
  }

  closeVimEditor(force = false) {
    if (!force && this.vimState.dirty) {
      document.getElementById('vim-file-status').textContent = 'Modifications non sauvegardées ! Tapez :wq ou :q!';
      return;
    }
    this.vimState.isOpen = false;
    document.getElementById('win-vim-editor').classList.add('is-hidden');
  }

  bindVimEvents() {
    const textarea = document.getElementById('vim-textarea');
    const exInput = document.getElementById('vim-ex-input');

    textarea.addEventListener('input', () => {
      this.vimState.dirty = true;
      this.updateVimGutter();
    });
    textarea.addEventListener('click', () => this.updateVimGutter());
    textarea.addEventListener('keyup', () => this.updateVimGutter());
    textarea.addEventListener('scroll', () => {
      document.getElementById('vim-line-numbers').scrollTop = textarea.scrollTop;
    });

    // Raccourcis clavier Vim authentiques
    textarea.addEventListener('keydown', (e) => {
      if (this.vimState.mode === 'NORMAL') {
        if (e.key === 'i' || e.key === 'a') {
          e.preventDefault();
          this.setVimMode('INSERT');
        } else if (e.key === ':') {
          e.preventDefault();
          this.setVimMode('COMMAND');
          exInput.value = ':';
          exInput.focus();
        } else if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
        }
      } else if (this.vimState.mode === 'INSERT' && e.key === 'Escape') {
        e.preventDefault();
        this.setVimMode('NORMAL');
      }
    });

    exInput.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const val = exInput.value;
        exInput.value = '';
        await this.executeVimExCommand(val);
        if (this.vimState.isOpen) textarea.focus();
      } else if (e.key === 'Escape') {
        exInput.value = '';
        this.setVimMode('NORMAL');
        textarea.focus();
      }
    });

    document.getElementById('vim-quick-save').addEventListener('click', () => this.executeVimExCommand(':w'));
    document.getElementById('vim-quick-wq').addEventListener('click', () => this.executeVimExCommand(':wq'));
    document.getElementById('vim-btn-close').addEventListener('click', () => this.closeVimEditor(true));
    document.getElementById('vim-btn-max').addEventListener('click', () => {
      document.getElementById('win-vim-editor').classList.toggle('is-maximized');
    });
  }

  /**
   * INTERCEPTION NON-INTRUSIVE DU TERMINAL ZSH EXISTANT
   * Route les commandes système vers /api/v2/fs/exec sans altérer app.js ni server.js
   */
  hookZshTerminal() {
    const form = document.getElementById('zsh-terminal-form');
    const input = document.getElementById('zsh-terminal-input');
    if (!form || !input) return;

    // Écouteur en phase de capture (true) pour intercepter uniquement les commandes FS
    form.addEventListener(
      'submit',
      async (e) => {
        const raw = input.value.trim();
        if (!raw) return;
        const firstToken = raw.split(/\s+/)[0];

        if (!SHELL_COMMANDS.has(firstToken)) {
          // Laisse passer intact vers ZshAsyncTerminal de app.js (/cmd, cat ~/.zshrc, etc.)
          return;
        }

        e.preventDefault();
        e.stopImmediatePropagation();
        input.value = '';

        this.appendTerminalLine(`ia-local@gemini-os:${this.terminalCwd ? '~/' + this.terminalCwd : '~'}$ ${raw}`, 'term-cmd');
        const res = await this.apiRequest('/exec', {
          method: 'POST',
          body: JSON.stringify({ input: raw })
        });

        if (res.cwd !== undefined) {
          this.terminalCwd = res.cwd;
        }

        if (res.type === 'vim_open' && res.vimPayload) {
          this.appendTerminalLine(res.output, 'term-sys');
          this.openVimEditor(res.vimPayload.relPath);
          return;
        }

        if (res.type === 'zsh_config') {
          this.appendTerminalLine(res.output, 'term-tui');
        } else {
          this.appendTerminalLine(res.output, res.type === 'error' ? 'term-err' : 'term-ok');
        }

        // Si une modification FS ou un cd a eu lieu, rafraîchir l'explorateur graphique
        if (res.fsChanged) {
          this.refreshDirectory(res.cwd ?? this.currentBrowsePath);
        }
      },
      true
    );
  }

  appendTerminalLine(text, cls = 'term-line') {
    const outputEl = document.getElementById('terminal-output');
    if (!outputEl) return;
    const div = document.createElement('div');
    div.className = `term-line ${cls}`;
    div.textContent = text;
    outputEl.appendChild(div);
    outputEl.scrollTop = outputEl.scrollHeight;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const explorerModule = new GeminiFileExplorerModule();
  explorerModule.init();
  window.GeminiFS = explorerModule;
});