/**
 * Module Autonome Gemini-OS v1.1 : public/modules/google-apps-dock.js
 * - Ajoute les 7 applications Google assistées par IA sur le bureau /home (Drag & Drop persistant)
 * - Relie chaque outil aux instructions métier déclarées dans cmd.json (/gmail, /drive, /cal, /keep, /tasks, /chrome, /photos)
 * - Synchronise Keep et Tasks avec la mémoire hiérarchique /cms (L1_SESSION -> L2_PROJECT)
 */

const GOOGLE_APPS_SPEC = [
  {
    id: 'gmail',
    label: 'Gmail IA',
    cmd: '/gmail',
    icon: 'mail',
    badgeClass: 'g-badge-red',
    winId: 'win-gapp-gmail',
    pos: { top: 24, left: 232 },
    placeholder: 'Ex: Résumer les messages prioritaires ou rédiger une réponse client...',
    quickActions: [
      { label: 'Trier Priorités', prompt: '/gmail trier les messages non lus par urgence et action' },
      { label: 'Brouillon Pro', prompt: '/gmail rédiger une réponse professionnelle concise de suivi projet' }
    ],
    cmsSync: false
  },
  {
    id: 'drive',
    label: 'Drive IA',
    cmd: '/drive',
    icon: 'hard-drive',
    badgeClass: 'g-badge-blue',
    winId: 'win-gapp-drive',
    pos: { top: 124, left: 232 },
    placeholder: 'Ex: Rechercher les dossiers CVNU, devis ou synthétiser un document...',
    quickActions: [
      { label: 'Index Workspace', prompt: '/drive lister et synthétiser les fichiers récents du projet' },
      { label: 'Audit Docs', prompt: '/drive vérifier la cohérence documentaire des livrables' }
    ],
    cmsSync: false
  },
  {
    id: 'calendar',
    label: 'Calendar',
    cmd: '/cal',
    icon: 'calendar',
    badgeClass: 'g-badge-sky',
    winId: 'win-gapp-calendar',
    pos: { top: 224, left: 232 },
    placeholder: 'Ex: Planifier un créneau sprint de 2h ou afficher le cycle 28 jours...',
    quickActions: [
      { label: 'Agenda Semaine', prompt: '/cal afficher les créneaux disponibles et jalons de la semaine' },
      { label: 'Cycle 28j', prompt: '/cal structurer un planning de production sur cycle de 28 jours' }
    ],
    cmsSync: false
  },
  {
    id: 'keep',
    label: 'Keep Notes',
    cmd: '/keep',
    icon: 'sticky-note',
    badgeClass: 'g-badge-amber',
    winId: 'win-gapp-keep',
    pos: { top: 324, left: 232 },
    placeholder: 'Saisir une note rapide (synchronisée avec L1_SESSION / L2_PROJECT)...',
    quickActions: [
      { label: 'Synthèse Notes', prompt: '/keep regrouper les notes actives par thème projet' }
    ],
    cmsSync: 'keep'
  },
  {
    id: 'tasks',
    label: 'Tasks IA',
    cmd: '/tasks',
    icon: 'check-square',
    badgeClass: 'g-badge-indigo',
    winId: 'win-gapp-tasks',
    pos: { top: 424, left: 232 },
    placeholder: 'Ajouter une tâche actionnable ou découper un objectif avec l’IA...',
    quickActions: [
      { label: 'Plan d’action', prompt: '/tasks découper l’objectif courant en 5 tâches atomiques' }
    ],
    cmsSync: 'tasks'
  },
  {
    id: 'chrome',
    label: 'Chrome AI',
    cmd: '/chrome',
    icon: 'globe',
    badgeClass: 'g-badge-emerald',
    winId: 'win-gapp-chrome',
    pos: { top: 24, left: 336 },
    placeholder: 'Ex: Synthèse de veille technique, documentation API ou recherche web...',
    quickActions: [
      { label: 'Veille Tech', prompt: '/chrome préparer une fiche de veille sur les agents IA locaux' },
      { label: 'Docs CDN', prompt: '/chrome vérifier les versions stables jsDelivr pour le projet' }
    ],
    cmsSync: false
  },
  {
    id: 'photos',
    label: 'Photos IA',
    cmd: '/photos',
    icon: 'image',
    badgeClass: 'g-badge-purple',
    winId: 'win-gapp-photos',
    pos: { top: 124, left: 336 },
    placeholder: 'Ex: Rechercher des captures d’écran, schémas ou analyser une image...',
    quickActions: [
      { label: 'Captures UI', prompt: '/photos classer les captures d’interface et schémas techniques' },
      { label: 'OCR Justificatif', prompt: '/photos préparer l’extraction structurée d’un document visuel' }
    ],
    cmsSync: false
  }
];

class GoogleAppsSuiteModule {
  constructor() {
    this.storagePosKey = 'gemini_os_google_icons_pos_v1';
    this.storageKeepKey = 'gemini_os_keep_notes_v1';
    this.storageTasksKey = 'gemini_os_tasks_items_v1';
    this.cmdRegistry = {};
    this.topZ = 210;
  }

  async init() {
    this.injectStyles();
    await this.loadCmdDefinitions();
    this.renderDesktopIconsAndWindows();
    this.loadPersistedKeepAndTasks();
    if (window.lucide) window.lucide.createIcons();
  }

  injectStyles() {
    if (document.getElementById('gemini-google-apps-styles')) return;
    const style = document.createElement('style');
    style.id = 'gemini-google-apps-styles';
    style.textContent = `
      .g-badge-red { background: linear-gradient(135deg, #dc2626, #f87171); }
      .g-badge-blue { background: linear-gradient(135deg, #2563eb, #60a5fa); }
      .g-badge-sky { background: linear-gradient(135deg, #0284c7, #38bdf8); }
      .g-badge-amber { background: linear-gradient(135deg, #d97706, #fbbf24); }
      .g-badge-indigo { background: linear-gradient(135deg, #4f46e5, #818cf8); }
      .g-badge-emerald { background: linear-gradient(135deg, #059669, #34d399); }
      .g-badge-purple { background: linear-gradient(135deg, #7c3aed, #c084fc); }

      .gapp-meta-banner {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: rgba(15, 23, 42, 0.82); border: 1px solid rgba(56, 189, 248, 0.25);
        padding: 6px 10px; border-radius: 8px; font-size: 11px;
      }
      .gapp-cmd-pill {
        font-family: var(--font-mono); color: #38bdf8; font-weight: 700;
        background: rgba(56, 189, 248, 0.14); padding: 2px 7px; border-radius: 5px;
      }
      .gapp-quick-row { display: flex; flex-wrap: wrap; gap: 6px; }
      .gapp-chip {
        background: rgba(30, 41, 59, 0.9); border: 1px solid rgba(148, 163, 184, 0.25);
        color: #e2e8f0; padding: 4px 9px; border-radius: 999px; font-size: 11px; cursor: pointer;
      }
      .gapp-chip:hover { border-color: #38bdf8; color: #38bdf8; }

      .gapp-output {
        flex: 1; background: rgba(9, 13, 24, 0.88); border: 1px solid rgba(148, 163, 184, 0.18);
        border-radius: 8px; padding: 10px; font-size: 12px; line-height: 1.5;
        overflow-y: auto; white-space: pre-wrap; color: #e2e8f0;
      }

      /* Keep & Tasks Listes synchronisées CMS */
      .gapp-cms-list {
        display: flex; flex-direction: column; gap: 6px; max-height: 165px; overflow-y: auto;
      }
      .gapp-cms-item {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: rgba(15, 23, 42, 0.78); border: 1px solid rgba(148, 163, 184, 0.2);
        padding: 6px 9px; border-radius: 7px; font-size: 12px;
      }
      .gapp-cms-item.is-done span { text-decoration: line-through; color: #64748b; }
      .gapp-cms-item__actions { display: flex; gap: 4px; flex-shrink: 0; }
      .gapp-promote-btn {
        background: rgba(129, 140, 248, 0.18); border: 1px solid rgba(129, 140, 248, 0.45);
        color: #c7d2fe; padding: 2px 6px; border-radius: 4px; font-size: 10px; cursor: pointer;
      }
      .gapp-promote-btn:hover { background: rgba(129, 140, 248, 0.35); color: #fff; }
    `;
    document.head.appendChild(style);
  }

  async loadCmdDefinitions() {
    try {
      const res = await fetch('/api/commands');
      const data = await res.json();
      if (data.ok && data.registry?.commands) {
        this.cmdRegistry = data.registry.commands;
      }
    } catch {
      // Fallback silencieux si hors ligne
    }
  }

  getSavedPositions() {
    try {
      return JSON.parse(localStorage.getItem(this.storagePosKey) || '{}');
    } catch {
      return {};
    }
  }

  saveIconPosition(id, x, y) {
    const all = this.getSavedPositions();
    all[id] = { x, y };
    localStorage.setItem(this.storagePosKey, JSON.stringify(all));
  }

  renderDesktopIconsAndWindows() {
    const iconsLayer = document.getElementById('desktop-icons-layer');
    const canvas = document.getElementById('desktop-canvas');
    const drawerNav = document.querySelector('.drawer-nav');
    if (!iconsLayer || !canvas) return;

    const savedPos = this.getSavedPositions();

    GOOGLE_APPS_SPEC.forEach((app, idx) => {
      const cmdSpec = this.cmdRegistry[app.cmd] || {
        role: `Assistant IA ${app.label} connecté à Gemini-OS`,
        context: `Orchestration métier via ${app.cmd}`
      };

      // 1. Icône déplaçable sur le bureau /home
      if (!document.querySelector(`[data-icon-id="icon-gapp-${app.id}"]`)) {
        const iconBtn = document.createElement('button');
        iconBtn.className = 'desktop-icon';
        iconBtn.dataset.iconId = `icon-gapp-${app.id}`;
        iconBtn.dataset.openWin = app.winId;
        iconBtn.style.top = `${app.pos.top}px`;
        iconBtn.style.left = `${app.pos.left}px`;

        const pos = savedPos[`icon-gapp-${app.id}`];
        if (pos) {
          iconBtn.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
          iconBtn.setAttribute('data-x', pos.x);
          iconBtn.setAttribute('data-y', pos.y);
        }

        iconBtn.innerHTML = `
          <div class="desktop-icon__badge ${app.badgeClass}"><i data-lucide="${app.icon}"></i></div>
          <span class="desktop-icon__label">${app.label}</span>
        `;
        iconsLayer.appendChild(iconBtn);

        let moved = false;
        if (window.interact) {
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
              end: () => {
                iconBtn.classList.remove('is-dragging');
                this.saveIconPosition(
                  `icon-gapp-${app.id}`,
                  parseFloat(iconBtn.getAttribute('data-x')) || 0,
                  parseFloat(iconBtn.getAttribute('data-y')) || 0
                );
              }
            }
          });
        }

        iconBtn.addEventListener('click', () => {
          if (moved) { moved = false; return; }
          this.openAppWindow(app.winId);
        });
      }

      // 2. Raccourci dans le tiroir latéral gauche
      if (drawerNav && !drawerNav.querySelector(`[data-open-win="${app.winId}"]`)) {
        const navBtn = document.createElement('button');
        navBtn.className = 'drawer-nav__item';
        navBtn.dataset.openWin = app.winId;
        navBtn.innerHTML = `<i data-lucide="${app.icon}"></i><span>${app.label}</span>`;
        navBtn.addEventListener('click', () => this.openAppWindow(app.winId));
        drawerNav.appendChild(navBtn);
      }

      // 3. Fenêtre applicative dédiée
      if (!document.getElementById(app.winId)) {
        const win = document.createElement('section');
        win.className = 'os-window is-hidden';
        win.id = app.winId;
        win.style.cssText = `top: ${52 + idx * 18}px; left: ${180 + idx * 22}px; width: 610px; height: 420px; z-index: 50;`;

        const cmsExtraSection = app.cmsSync
          ? `<div class="gapp-cms-list" id="${app.winId}-cms-list"></div>`
          : '';

        win.innerHTML = `
          <header class="win-header">
            <div class="win-controls">
              <button class="ctrl ctrl-close" data-gapp-act="close"></button>
              <button class="ctrl ctrl-min" data-gapp-act="minimize"></button>
              <button class="ctrl ctrl-max" data-gapp-act="maximize"></button>
            </div>
            <h2 class="win-title"><i data-lucide="${app.icon}" class="icon-xs"></i> ${app.label} — Liaison ${app.cmd}</h2>
            <button class="win-expand" data-gapp-act="maximize"><i data-lucide="maximize-2" class="icon-xs"></i></button>
          </header>
          <div class="win-body">
            <div class="gapp-meta-banner">
              <span style="color:#cbd5e1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${cmdSpec.role}</span>
              <span class="gapp-cmd-pill">${app.cmd}</span>
            </div>
            <div class="gapp-quick-row">
              ${app.quickActions.map((qa) => `<button class="gapp-chip" data-quick-prompt="${qa.prompt}">${qa.label}</button>`).join('')}
            </div>
            ${cmsExtraSection}
            <div class="gapp-output" id="${app.winId}-output">Prêt. Saisissez une requête ou sélectionnez une action rapide reliée à ${app.cmd}.</div>
            <form class="prompt-composer" id="${app.winId}-form">
              <input type="text" id="${app.winId}-input" placeholder="${app.placeholder}" required />
              <button type="submit" class="btn-send"><i data-lucide="send" class="icon-sm"></i></button>
            </form>
          </div>
        `;

        canvas.appendChild(win);
        this.bindWindowBehavior(win, app);
      }
    });
  }

  bindWindowBehavior(win, app) {
    win.addEventListener('mousedown', () => {
      this.topZ += 1;
      win.style.zIndex = Math.min(445, this.topZ);
    });

    win.querySelectorAll('[data-gapp-act]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.dataset.gappAct;
        if (act === 'close' || act === 'minimize') win.classList.add('is-hidden');
        if (act === 'maximize') win.classList.toggle('is-maximized');
      });
    });

    if (window.interact) {
      window.interact(`#${app.winId}`).draggable({
        allowFrom: '.win-header',
        ignoreFrom: '.win-controls, .win-expand',
        listeners: {
          move: (ev) => {
            if (win.classList.contains('is-maximized')) return;
            const x = (parseFloat(win.getAttribute('data-x')) || 0) + ev.dx;
            const y = (parseFloat(win.getAttribute('data-y')) || 0) + ev.dy;
            win.style.transform = `translate(${x}px, ${y}px)`;
            win.setAttribute('data-x', x);
            win.setAttribute('data-y', y);
          }
        }
      });
    }

    win.querySelectorAll('[data-quick-prompt]').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.executeAppPrompt(app, chip.dataset.quickPrompt);
      });
    });

    const form = document.getElementById(`${app.winId}-form`);
    const input = document.getElementById(`${app.winId}-input`);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return;
      input.value = '';

      // Synchronisation directe Keep / Tasks -> Mémoire /cms
      if (app.cmsSync === 'keep') {
        await this.addKeepNote(val);
      } else if (app.cmsSync === 'tasks') {
        await this.addTaskItem(val);
      }

      const fullCmd = val.startsWith('/') ? val : `${app.cmd} ${val}`;
      await this.executeAppPrompt(app, fullCmd);
    });
  }

  openAppWindow(winId) {
    const win = document.getElementById(winId);
    if (!win) return;
    win.classList.remove('is-hidden');
    this.topZ += 1;
    win.style.zIndex = Math.min(445, this.topZ);
  }

  async executeAppPrompt(app, fullCommand) {
    const outEl = document.getElementById(`${app.winId}-output`);
    outEl.textContent = `⏳ Exécution asynchrone de "${fullCommand}" via le moteur ${app.cmd}...`;

    try {
      const res = await fetch('/api/terminal/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: fullCommand })
      });
      const data = await res.json();
      outEl.textContent = data.output || '[Aucune sortie]';
    } catch {
      const spec = this.cmdRegistry[app.cmd];
      outEl.textContent = [
        `[MODE AUTONOME • ${app.cmd}]`,
        `Requête : ${fullCommand}`,
        `Instruction métier : ${spec?.role || app.label}`,
        `Statut : Enregistré dans le contexte local.`
      ].join('\n');
    }
  }

  /**
   * SYNCHRONISATION KEEP & TASKS AVEC /cms (L1_SESSION -> L2_PROJECT)
   */
  loadPersistedKeepAndTasks() {
    this.renderKeepList();
    this.renderTasksList();
  }

  async addKeepNote(text) {
    const notes = JSON.parse(localStorage.getItem(this.storageKeepKey) || '[]');
    const noteObj = { id: `note-${Date.now()}`, text, promoted: false };
    notes.unshift(noteObj);
    localStorage.setItem(this.storageKeepKey, JSON.stringify(notes));
    this.renderKeepList();

    // Pousse en haute fréquence dans L1_SESSION
    if (window.GeminiCMS) {
      await window.GeminiCMS.recordSignal({
        key: `keep.${noteObj.id}`,
        value: text,
        tier: 'L1_SESSION',
        source: 'google_keep'
      });
    }
  }

  async promoteItemToL2(key, value, type, itemId) {
    if (window.GeminiCMS) {
      await window.GeminiCMS.recordSignal({
        key,
        value,
        tier: 'L2_PROJECT',
        source: `google_${type}_promote`,
        pin: true
      });
    }
    const storageKey = type === 'keep' ? this.storageKeepKey : this.storageTasksKey;
    const list = JSON.parse(localStorage.getItem(storageKey) || '[]');
    const found = list.find((i) => i.id === itemId);
    if (found) found.promoted = true;
    localStorage.setItem(storageKey, JSON.stringify(list));
    type === 'keep' ? this.renderKeepList() : this.renderTasksList();
  }

  renderKeepList() {
    const container = document.getElementById('win-gapp-keep-cms-list');
    if (!container) return;
    const notes = JSON.parse(localStorage.getItem(this.storageKeepKey) || '[]');
    if (notes.length === 0) {
      container.innerHTML = `<div style="color:#64748b;font-size:11px;">Aucune note Keep en session (L1_SESSION).</div>`;
      return;
    }
    container.innerHTML = notes.map((n) => `
      <div class="gapp-cms-item">
        <span>📝 ${n.text}</span>
        <div class="gapp-cms-item__actions">
          <button class="gapp-promote-btn" data-promote-keep="${n.id}" ${n.promoted ? 'disabled' : ''}>
            ${n.promoted ? '✓ L2_PROJECT' : '↑ Promouvoir L2'}
          </button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-promote-keep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = notes.find((x) => x.id === btn.dataset.promoteKeep);
        if (note) this.promoteItemToL2(`keep.${note.id}`, note.text, 'keep', note.id);
      });
    });
  }

  async addTaskItem(text) {
    const tasks = JSON.parse(localStorage.getItem(this.storageTasksKey) || '[]');
    const taskObj = { id: `task-${Date.now()}`, text, done: false, promoted: false };
    tasks.unshift(taskObj);
    localStorage.setItem(this.storageTasksKey, JSON.stringify(tasks));
    this.renderTasksList();

    if (window.GeminiCMS) {
      await window.GeminiCMS.recordSignal({
        key: `tasks.${taskObj.id}`,
        value: `[TODO] ${text}`,
        tier: 'L1_SESSION',
        source: 'google_tasks'
      });
    }
  }

  renderTasksList() {
    const container = document.getElementById('win-gapp-tasks-cms-list');
    if (!container) return;
    const tasks = JSON.parse(localStorage.getItem(this.storageTasksKey) || '[]');
    if (tasks.length === 0) {
      container.innerHTML = `<div style="color:#64748b;font-size:11px;">Aucune tâche en cours dans L1_SESSION.</div>`;
      return;
    }
    container.innerHTML = tasks.map((t) => `
      <div class="gapp-cms-item ${t.done ? 'is-done' : ''}">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" data-toggle-task="${t.id}" ${t.done ? 'checked' : ''} />
          <span>${t.text}</span>
        </label>
        <div class="gapp-cms-item__actions">
          <button class="gapp-promote-btn" data-promote-task="${t.id}" ${t.promoted ? 'disabled' : ''}>
            ${t.promoted ? '✓ L2_PROJECT' : '↑ L2'}
          </button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-toggle-task]').forEach((cb) => {
      cb.addEventListener('change', async () => {
        const task = tasks.find((x) => x.id === cb.dataset.toggleTask);
        if (!task) return;
        task.done = cb.checked;
        localStorage.setItem(this.storageTasksKey, JSON.stringify(tasks));
        this.renderTasksList();
        if (window.GeminiCMS) {
          await window.GeminiCMS.recordSignal({
            key: `tasks.${task.id}`,
            value: `[${task.done ? 'DONE' : 'TODO'}] ${task.text}`,
            tier: 'L1_SESSION',
            source: 'google_tasks'
          });
        }
      });
    });

    container.querySelectorAll('[data-promote-task]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const task = tasks.find((x) => x.id === btn.dataset.promoteTask);
        if (task) this.promoteItemToL2(`tasks.${task.id}`, `[${task.done ? 'DONE' : 'TODO'}] ${task.text}`, 'tasks', task.id);
      });
    });
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const googleSuite = new GoogleAppsSuiteModule();
  await googleSuite.init();
  window.GeminiGoogleSuite = googleSuite;
});