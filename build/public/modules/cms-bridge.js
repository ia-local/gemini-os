/**
 * Client Frontend Autonome : public/modules/cms-bridge.js
 * - Pilote le moteur mémoire hiérarchique /cms (L1_SESSION, L2_PROJECT, L3_PROFILE)
 * - Intercepte uniquement les commandes /cms dans le Terminal Zsh et la barre Spotlight
 * - Fournit un widget de santé CMS dans le tiroir gauche et une fenêtre inspecteur dédiée
 * - Expose window.GeminiCMS pour les autres modules (Workspace FS, Google Suite IA, Chatroom)
 */

class LocalCmsFallback {
  constructor() {
    this.l2Key = 'gemini_os_cms_l2_fallback';
    this.l3Key = 'gemini_os_cms_l3_fallback';
    this.l1 = [
      { id: 'L1-BOOT-01', key: 'session.mode', value: 'Offline Browser Fallback', tier: 'L1_SESSION', hits: 1, pinned: false, retention: 0.85 }
    ];
    if (!localStorage.getItem(this.l2Key)) {
      localStorage.setItem(this.l2Key, JSON.stringify([
        { id: 'L2-PRJ-01', key: 'project.workspace', value: 'gemini-os-v1.1', tier: 'L2_PROJECT', hits: 4, pinned: true, retention: 1.0 }
      ]));
    }
    if (!localStorage.getItem(this.l3Key)) {
      localStorage.setItem(this.l3Key, JSON.stringify([
        { id: 'L3-INV-01', key: 'profile.identity', value: 'ia-local@gemini-os', tier: 'L3_PROFILE', hits: 12, pinned: true, retention: 1.0 }
      ]));
    }
  }

  snapshot(msg = null) {
    const L2_PROJECT = JSON.parse(localStorage.getItem(this.l2Key) || '[]');
    const L3_PROFILE = JSON.parse(localStorage.getItem(this.l3Key) || '[]');
    return {
      sessionId: 'local-fallback',
      lastActionMessage: msg,
      metrics: {
        l1Count: this.l1.length,
        l2Count: L2_PROJECT.length,
        l3Count: L3_PROFILE.length,
        totalPinned: [...this.l1, ...L2_PROJECT, ...L3_PROFILE].filter((x) => x.pinned).length
      },
      L1_SESSION: this.l1,
      L2_PROJECT,
      L3_PROFILE
    };
  }
}

class GeminiCmsBridge {
  constructor() {
    this.sessionId = window.GeminiFS?.sessionId || `cms-${Date.now()}`;
    this.fallback = new LocalCmsFallback();
    this.latestSnapshot = null;
    this.topZ = 190;
  }

  async init() {
    this.injectStyles();
    this.injectDrawerWidget();
    this.injectCmsWindow();
    this.hookCommandInputs();
    await this.refreshStatus();
    if (window.lucide) window.lucide.createIcons();
  }

  injectStyles() {
    if (document.getElementById('gemini-cms-styles')) return;
    const style = document.createElement('style');
    style.id = 'gemini-cms-styles';
    style.textContent = `
      .cms-drawer-card {
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(129, 140, 248, 0.35);
        border-radius: 9px;
        padding: 9px 10px;
        display: flex;
        flex-direction: column;
        gap: 7px;
        font-size: 11px;
      }
      .cms-drawer-card__top {
        display: flex; align-items: center; justify-content: space-between;
        color: #818cf8; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
      }
      .cms-tiers-pills {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; text-align: center;
      }
      .cms-tier-pill {
        background: rgba(30, 41, 59, 0.8); border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 6px; padding: 4px 2px; font-family: var(--font-mono);
      }
      .cms-tier-pill strong { display: block; color: #38bdf8; font-size: 12px; }
      .cms-tier-pill span { font-size: 9.5px; color: #94a3b8; }
      .cms-drawer-actions { display: flex; gap: 5px; }
      .cms-btn {
        flex: 1; background: rgba(129, 140, 248, 0.16);
        border: 1px solid rgba(129, 140, 248, 0.4); color: #c7d2fe;
        padding: 4px 6px; border-radius: 6px; font-size: 10.5px; cursor: pointer; font-weight: 600;
      }
      .cms-btn:hover { background: rgba(129, 140, 248, 0.3); color: #fff; }

      .cms-win-grid {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; flex: 1; overflow-y: auto;
      }
      .cms-col {
        background: rgba(15, 23, 42, 0.72); border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 9px; padding: 8px; display: flex; flex-direction: column; gap: 6px; min-height: 0;
      }
      .cms-col__head {
        display: flex; justify-content: space-between; align-items: center;
        font-size: 11px; font-weight: 700; padding-bottom: 5px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.15);
      }
      .cms-col__list { display: flex; flex-direction: column; gap: 5px; overflow-y: auto; flex: 1; }
      .cms-entry-card {
        background: rgba(30, 41, 59, 0.65); border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 6px; padding: 6px; font-size: 11px;
      }
      .cms-entry-card.is-pinned { border-color: rgba(251, 191, 36, 0.55); }
      .cms-entry-top {
        display: flex; justify-content: space-between; align-items: center;
        font-family: var(--font-mono); font-size: 10px; color: #38bdf8; margin-bottom: 2px;
      }
      .cms-entry-val { color: #e2e8f0; word-break: break-word; line-height: 1.3; }
      .cms-pin-btn {
        background: transparent; border: none; cursor: pointer; font-size: 11px; color: #fbbf24;
      }
    `;
    document.head.appendChild(style);
  }

  injectDrawerWidget() {
    const drawer = document.getElementById('left-drawer');
    if (!drawer || document.getElementById('cms-drawer-widget')) return;

    const widget = document.createElement('div');
    widget.className = 'cms-drawer-card';
    widget.id = 'cms-drawer-widget';
    widget.innerHTML = `
      <div class="cms-drawer-card__top">
        <span><i data-lucide="brain-circuit" class="icon-xs"></i> Mémoire /cms</span>
        <button class="btn-mini" id="cms-open-inspector" title="Ouvrir l'inspecteur CMS">Inspecter</button>
      </div>
      <div class="cms-tiers-pills">
        <div class="cms-tier-pill"><strong id="cms-count-l1">1</strong><span>L1 Session</span></div>
        <div class="cms-tier-pill"><strong id="cms-count-l2">2</strong><span>L2 Project</span></div>
        <div class="cms-tier-pill"><strong id="cms-count-l3">3</strong><span>L3 Profile</span></div>
      </div>
      <div class="cms-drawer-actions">
        <button class="cms-btn" id="cms-btn-consolidate" title="Promouvoir L1 -> L2 -> L3">Consolider</button>
        <button class="cms-btn" id="cms-btn-purge" title="Purger L1 non épinglé">Purger L1</button>
      </div>
    `;

    // Insertion juste avant la section Registre cmd.json dans le tiroir gauche
    const registrySection = drawer.querySelector('.drawer-registry-section');
    if (registrySection) {
      drawer.insertBefore(widget, registrySection);
    } else {
      drawer.appendChild(widget);
    }

    document.getElementById('cms-open-inspector').addEventListener('click', () => this.openInspectorWindow());
    document.getElementById('cms-btn-consolidate').addEventListener('click', () => this.executeCmsCli('/cms consolidate'));
    document.getElementById('cms-btn-purge').addEventListener('click', () => this.executeCmsCli('/cms purge --session'));
  }

  injectCmsWindow() {
    const canvas = document.getElementById('desktop-canvas');
    if (!canvas || document.getElementById('win-cms')) return;

    const win = document.createElement('section');
    win.className = 'os-window win-cms is-hidden';
    win.id = 'win-cms';
    win.style.cssText = 'top: 64px; left: 140px; width: 760px; height: 440px; z-index: 48;';
    win.innerHTML = `
      <header class="win-header">
        <div class="win-controls">
          <button class="ctrl ctrl-close" data-cms-win="close"></button>
          <button class="ctrl ctrl-min" data-cms-win="minimize"></button>
          <button class="ctrl ctrl-max" data-cms-win="maximize"></button>
        </div>
        <h2 class="win-title"><i data-lucide="brain-circuit" class="icon-xs"></i> Continuum Memory System (/cms) — Fréquences L1 / L2 / L3</h2>
        <div style="display:flex;gap:6px;">
          <button class="btn-mini" id="cms-win-add">+ Signal L1</button>
          <button class="btn-mini" id="cms-win-consolidate">Consolider L1→L2→L3</button>
        </div>
      </header>
      <div class="win-body">
        <div class="cms-win-grid">
          <div class="cms-col">
            <div class="cms-col__head" style="color:#38bdf8;"><span>L1_SESSION (Rapide)</span><span id="cms-col-l1-badge">0</span></div>
            <div class="cms-col__list" id="cms-list-l1"></div>
          </div>
          <div class="cms-col">
            <div class="cms-col__head" style="color:#818cf8;"><span>L2_PROJECT (cms_l2.json)</span><span id="cms-col-l2-badge">0</span></div>
            <div class="cms-col__list" id="cms-list-l2"></div>
          </div>
          <div class="cms-col">
            <div class="cms-col__head" style="color:#34d399;"><span>L3_PROFILE (cms_l3.json)</span><span id="cms-col-l3-badge">0</span></div>
            <div class="cms-col__list" id="cms-list-l3"></div>
          </div>
        </div>
      </div>
    `;

    canvas.appendChild(win);

    win.addEventListener('mousedown', () => {
      this.topZ += 1;
      win.style.zIndex = Math.min(445, this.topZ);
    });

    win.querySelectorAll('[data-cms-win]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = b.dataset.cmsWin;
        if (act === 'close' || act === 'minimize') win.classList.add('is-hidden');
        if (act === 'maximize') win.classList.toggle('is-maximized');
      });
    });

    if (window.interact) {
      window.interact('#win-cms').draggable({
        allowFrom: '.win-header',
        ignoreFrom: '.win-controls, .btn-mini',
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

    document.getElementById('cms-win-consolidate').addEventListener('click', () => this.executeCmsCli('/cms consolidate'));
    document.getElementById('cms-win-add').addEventListener('click', async () => {
      const key = prompt('Clé du signal mémoire (ex: task.focus) :');
      if (!key) return;
      const value = prompt(`Valeur pour "${key}" :`);
      if (!value) return;
      await this.recordSignal({ key, value, tier: 'L1_SESSION', source: 'ui_inspector' });
    });
  }

  openInspectorWindow() {
    const win = document.getElementById('win-cms');
    if (!win) return;
    win.classList.remove('is-hidden');
    this.topZ += 1;
    win.style.zIndex = Math.min(445, this.topZ);
    this.refreshStatus();
  }

  async apiCall(endpoint, options = {}) {
    try {
      const res = await fetch(`/api/v2/cms${endpoint}`, {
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
      const snap = this.fallback.snapshot('Mode local navigateur (serveur Express non joint)');
      return { ok: true, snapshot: snap, output: JSON.stringify(snap, null, 2) };
    }
  }

  /**
   * API Publique exposée aux autres modules (window.GeminiCMS.recordSignal)
   */
  async recordSignal({ key, value, tier = 'L1_SESSION', source = 'module', pin = false }) {
    const res = await this.apiCall('/ingest', {
      method: 'POST',
      body: JSON.stringify({ key, value, tier, source, pin })
    });
    if (res.snapshot) this.updateUI(res.snapshot);
    return res;
  }

  async refreshStatus() {
    const res = await this.apiCall('/status');
    if (res.snapshot) this.updateUI(res.snapshot);
    return res.snapshot;
  }

  updateUI(snapshot) {
    this.latestSnapshot = snapshot;
    const m = snapshot.metrics || { l1Count: 0, l2Count: 0, l3Count: 0 };

    const c1 = document.getElementById('cms-count-l1');
    const c2 = document.getElementById('cms-count-l2');
    const c3 = document.getElementById('cms-count-l3');
    if (c1) c1.textContent = m.l1Count;
    if (c2) c2.textContent = m.l2Count;
    if (c3) c3.textContent = m.l3Count;

    const b1 = document.getElementById('cms-col-l1-badge');
    const b2 = document.getElementById('cms-col-l2-badge');
    const b3 = document.getElementById('cms-col-l3-badge');
    if (b1) b1.textContent = m.l1Count;
    if (b2) b2.textContent = m.l2Count;
    if (b3) b3.textContent = m.l3Count;

    this.renderTierColumn('cms-list-l1', snapshot.L1_SESSION || []);
    this.renderTierColumn('cms-list-l2', snapshot.L2_PROJECT || []);
    this.renderTierColumn('cms-list-l3', snapshot.L3_PROFILE || []);
  }

  renderTierColumn(containerId, items) {
    const el = document.getElementById(containerId);
    if (!el) return;

    if (items.length === 0) {
      el.innerHTML = `<div style="color:#64748b;font-size:11px;padding:8px;">Aucune entrée</div>`;
      return;
    }

    el.innerHTML = items.map((item) => `
      <div class="cms-entry-card ${item.pinned ? 'is-pinned' : ''}">
        <div class="cms-entry-top">
          <span>${item.id} • R:${Number(item.retention || 1).toFixed(2)}</span>
          <button class="cms-pin-btn" data-toggle-pin="${item.id}" data-is-pinned="${item.pinned}" title="${item.pinned ? 'Désépingler' : 'Épingler'}">
            ${item.pinned ? '📌' : '📍'}
          </button>
        </div>
        <div style="font-weight:600;color:#cbd5e1;font-size:10.5px;">${item.key}</div>
        <div class="cms-entry-val">${item.value}</div>
      </div>
    `).join('');

    el.querySelectorAll('[data-toggle-pin]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.togglePin;
        const currentlyPinned = btn.dataset.isPinned === 'true';
        await this.executeCmsCli(`/cms ${currentlyPinned ? 'unpin' : 'pin'} ${id}`, false);
      });
    });
  }

  async executeCmsCli(rawCmd, printInTerminal = true) {
    const res = await this.apiCall('/exec', {
      method: 'POST',
      body: JSON.stringify({ input: rawCmd })
    });

    if (res.snapshot) {
      this.updateUI(res.snapshot);
    }

    if (printInTerminal) {
      const termWin = document.getElementById('win-terminal');
      if (termWin) termWin.classList.remove('is-hidden');
      this.appendTerminalLine(`ia-local@gemini-os:~$ ${rawCmd}`, 'term-cmd');
      this.appendTerminalLine(res.output || '[OK]', 'term-tui');
    }
    return res;
  }

  hookCommandInputs() {
    // 1. Interception dans le terminal Zsh (#zsh-terminal-form) uniquement pour /cms
    const form = document.getElementById('zsh-terminal-form');
    const input = document.getElementById('zsh-terminal-input');
    if (form && input) {
      form.addEventListener(
        'submit',
        async (e) => {
          const raw = input.value.trim();
          if (!raw.startsWith('/cms')) return; // Laisse passer les autres commandes intactes
          e.preventDefault();
          e.stopImmediatePropagation();
          input.value = '';
          await this.executeCmsCli(raw, true);
        },
        true
      );
    }

    // 2. Interception dans la barre globale Spotlight (#global-command-input)
    const globalInput = document.getElementById('global-command-input');
    if (globalInput) {
      globalInput.addEventListener(
        'keydown',
        async (e) => {
          if (e.key === 'Enter' && globalInput.value.trim().startsWith('/cms')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            const raw = globalInput.value.trim();
            globalInput.value = '';
            await this.executeCmsCli(raw, true);
          }
        },
        true
      );
    }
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

document.addEventListener('DOMContentLoaded', async () => {
  const cmsBridge = new GeminiCmsBridge();
  await cmsBridge.init();
  window.GeminiCMS = cmsBridge;
});