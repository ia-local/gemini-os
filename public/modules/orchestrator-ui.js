/**
 * Client Frontend Autonome : public/modules/orchestrator-ui.js
 * - Fenêtre "Orchestrateur Multi-Agents" dans Gemini-OS
 * - Permet de configurer la topologie (Pipeline Séquentiel, Débat Contradictoire, Duo Express)
 * - Permet d'activer/réordonner la chaîne d'agents (Architecte -> Analyste RUP -> Auditeur -> Rédacteur)
 * - Affiche chaque passe (hand-off) avec temps d'exécution et consolide le livrable final dans /cms (L2_PROJECT)
 */

const FALLBACK_AGENTS = [
  { id: 'architecte', name: 'Architecte Système', handle: '@architecte', badge: 'ARCH', accent: '#38bdf8', roleDesc: 'Structure le plan et l’architecture.' },
  { id: 'analyste_rup', name: 'Analyste RUP & CVNU', handle: '@analyste_rup', badge: 'CVNU', accent: '#10b981', roleDesc: 'Chiffre et évalue les métriques.' },
  { id: 'auditeur', name: 'Auditeur Qualité', handle: '@auditeur', badge: 'AUDIT', accent: '#f59e0b', roleDesc: 'Contrôle les risques et la conformité.' },
  { id: 'redacteur', name: 'Rédacteur & Synthèse', handle: '@redacteur', badge: 'EDIT', accent: '#a78bfa', roleDesc: 'Rédige le livrable final.' }
];

const FALLBACK_MODES = [
  { id: 'pipeline', label: 'Pipeline Séquentiel (Hand-off)', defaultOrder: ['architecte', 'analyste_rup', 'auditeur', 'redacteur'] },
  { id: 'debate', label: 'Débat Contradictoire + Arbitrage', defaultOrder: ['architecte', 'analyste_rup', 'auditeur', 'redacteur'] },
  { id: 'express', label: 'Duo Express (2 passes)', defaultOrder: ['architecte', 'redacteur'] }
];

class MultiAgentOrchestratorUI {
  constructor() {
    this.storagePosKey = 'gemini_os_orchestrator_icon_pos_v1';
    this.agents = [...FALLBACK_AGENTS];
    this.modes = [...FALLBACK_MODES];
    this.selectedMode = 'pipeline';
    this.sequence = ['architecte', 'analyste_rup', 'auditeur', 'redacteur'];
    this.autoSaveL2 = true;
    this.recentRuns = [];
    this.isRunning = false;
    this.topZ = 240;
  }

  async init() {
    this.injectStyles();
    this.injectIconAndWindow();
    await this.loadConfig();
    this.bindEvents();
    if (window.lucide) window.lucide.createIcons();
  }

  injectStyles() {
    if (document.getElementById('gemini-orchestrator-styles')) return;
    const style = document.createElement('style');
    style.id = 'gemini-orchestrator-styles';
    style.textContent = `
      .badge-orchestrator { background: linear-gradient(135deg, #2563eb, #9333ea); }

      .orch-grid {
        display: grid; grid-template-columns: 250px 1fr; gap: 10px; flex: 1; min-height: 0;
      }
      .orch-config {
        background: rgba(15, 23, 42, 0.86); border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 9px; padding: 10px; display: flex; flex-direction: column; gap: 9px; overflow-y: auto;
      }
      .orch-label {
        font-size: 10px; font-weight: 700; text-transform: uppercase; color: #94a3b8; letter-spacing: 0.05em;
      }
      .orch-select {
        width: 100%; background: #090d16; border: 1px solid rgba(56, 189, 248, 0.35);
        color: #f1f5f9; padding: 6px 8px; border-radius: 7px; font-size: 11.5px;
      }
      .orch-chain {
        display: flex; flex-direction: column; gap: 6px;
      }
      .orch-node {
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        background: rgba(30, 41, 59, 0.78); border: 1px solid rgba(148, 163, 184, 0.22);
        border-radius: 7px; padding: 6px 8px; font-size: 11px;
      }
      .orch-node__step {
        width: 18px; height: 18px; border-radius: 50%; background: rgba(56, 189, 248, 0.2);
        color: #38bdf8; font-family: var(--font-mono); font-size: 10px; font-weight: 700;
        display: flex; align-items: center; justify-content: center; flex-shrink: 0;
      }
      .orch-node__actions { display: flex; gap: 3px; }
      .orch-mini-btn {
        background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(148, 163, 184, 0.25);
        color: #cbd5e1; padding: 1px 5px; border-radius: 4px; font-size: 10px; cursor: pointer;
      }
      .orch-mini-btn:hover { border-color: #38bdf8; color: #38bdf8; }

      .orch-workspace {
        display: flex; flex-direction: column; gap: 8px; min-height: 0;
      }
      .orch-goal-box {
        display: flex; gap: 8px;
      }
      .orch-goal-box input {
        flex: 1; background: rgba(9, 13, 24, 0.92); border: 1px solid rgba(148, 163, 184, 0.28);
        color: #f8fafc; padding: 8px 11px; border-radius: 8px; font-size: 12.5px;
      }
      .orch-run-btn {
        background: linear-gradient(135deg, #0284c7, #6366f1); border: none; color: #fff;
        padding: 0 14px; border-radius: 8px; font-weight: 700; font-size: 12px; cursor: pointer;
        display: flex; align-items: center; gap: 6px; white-space: nowrap;
      }
      .orch-run-btn:disabled { opacity: 0.55; cursor: wait; }

      .orch-stages-feed {
        flex: 1; background: rgba(7, 11, 20, 0.92); border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 9px; padding: 10px; overflow-y: auto; display: flex; flex-direction: column; gap: 9px;
      }
      .orch-stage-card {
        background: rgba(30, 41, 59, 0.65); border-left: 3px solid #38bdf8;
        border-radius: 7px; padding: 9px 11px; font-size: 12px; line-height: 1.48;
      }
      .orch-stage-card.is-final {
        background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.4); border-left-width: 4px;
      }
      .orch-stage-head {
        display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px; font-size: 11px;
      }
      .orch-stage-body { white-space: pre-wrap; color: #e2e8f0; }
    `;
    document.head.appendChild(style);
  }

  injectIconAndWindow() {
    const iconsLayer = document.getElementById('desktop-icons-layer');
    const canvas = document.getElementById('desktop-canvas');
    const drawerNav = document.querySelector('.drawer-nav');
    if (!iconsLayer || !canvas) return;

    // 1. Icône bureau /home
    if (!document.querySelector('[data-icon-id="icon-orchestrator"]')) {
      const iconBtn = document.createElement('button');
      iconBtn.className = 'desktop-icon';
      iconBtn.dataset.iconId = 'icon-orchestrator';
      iconBtn.dataset.openWin = 'win-orchestrator';
      iconBtn.style.top = '424px';
      iconBtn.style.left = '336px';

      try {
        const saved = JSON.parse(localStorage.getItem(this.storagePosKey) || 'null');
        if (saved) {
          iconBtn.style.transform = `translate(${saved.x}px, ${saved.y}px)`;
          iconBtn.setAttribute('data-x', saved.x);
          iconBtn.setAttribute('data-y', saved.y);
        }
      } catch {
        // Ignore
      }

      iconBtn.innerHTML = `
        <div class="desktop-icon__badge badge-orchestrator"><i data-lucide="git-merge"></i></div>
        <span class="desktop-icon__label">Orchestrateur</span>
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
              localStorage.setItem(
                this.storagePosKey,
                JSON.stringify({
                  x: parseFloat(iconBtn.getAttribute('data-x')) || 0,
                  y: parseFloat(iconBtn.getAttribute('data-y')) || 0
                })
              );
            }
          }
        });
      }

      iconBtn.addEventListener('click', () => {
        if (moved) { moved = false; return; }
        this.openWindow();
      });
    }

    // 2. Entrée dans le tiroir latéral
    if (drawerNav && !drawerNav.querySelector('[data-open-win="win-orchestrator"]')) {
      const navBtn = document.createElement('button');
      navBtn.className = 'drawer-nav__item';
      navBtn.dataset.openWin = 'win-orchestrator';
      navBtn.innerHTML = `<i data-lucide="git-merge"></i><span>Orchestrateur IA</span>`;
      navBtn.addEventListener('click', () => this.openWindow());
      drawerNav.appendChild(navBtn);
    }

    // 3. Fenêtre Orchestrateur Multi-Agents
    if (!document.getElementById('win-orchestrator')) {
      const win = document.createElement('section');
      win.className = 'os-window is-hidden';
      win.id = 'win-orchestrator';
      win.style.cssText = 'top: 48px; left: 135px; width: 860px; height: 540px; z-index: 65;';
      win.innerHTML = `
        <header class="win-header">
          <div class="win-controls">
            <button class="ctrl ctrl-close" data-orch-win="close"></button>
            <button class="ctrl ctrl-min" data-orch-win="minimize"></button>
            <button class="ctrl ctrl-max" data-orch-win="maximize"></button>
          </div>
          <h2 class="win-title"><i data-lucide="git-merge" class="icon-xs"></i> Orchestrateur Multi-Agents — Chaînage &amp; Synthèse L2_PROJECT</h2>
          <span id="orch-groq-pill" style="font-family:var(--font-mono);font-size:10px;color:#38bdf8;">Groq LPU</span>
        </header>
        <div class="win-body">
          <div class="orch-grid">
            <aside class="orch-config">
              <div class="orch-label">1. Topologie du Workflow</div>
              <select class="orch-select" id="orch-mode-select"></select>

              <div class="orch-label" style="margin-top:4px;">2. Chaîne d’exécution (Hand-off)</div>
              <div class="orch-chain" id="orch-chain-list"></div>

              <div style="display:flex;gap:4px;flex-wrap:wrap;" id="orch-add-agent-row"></div>

              <label style="margin-top:auto;display:flex;align-items:center;gap:6px;font-size:11px;color:#6ee7b7;cursor:pointer;">
                <input type="checkbox" id="orch-auto-l2" checked />
                <span>Consolider le livrable dans /cms (L2)</span>
              </label>
            </aside>

            <div class="orch-workspace">
              <form class="orch-goal-box" id="orch-form">
                <input type="text" id="orch-goal-input" placeholder="Décrivez l'objectif complexe (ex: Concevoir un plan de déploiement CVNU sur 28 jours)..." required />
                <button type="submit" class="orch-run-btn" id="orch-run-btn">
                  <i data-lucide="play" class="icon-xs"></i> Lancer la chaîne
                </button>
              </form>

              <div class="orch-stages-feed" id="orch-stages-feed">
                <div style="color:#94a3b8;font-size:12px;padding:12px;">
                  Configurez l’ordre des agents à gauche puis lancez un objectif. Chaque agent recevra automatiquement le résultat de l’agent précédent jusqu’à la synthèse finale.
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      canvas.appendChild(win);
    }
  }

  openWindow() {
    const win = document.getElementById('win-orchestrator');
    if (!win) return;
    win.classList.remove('is-hidden');
    this.topZ += 1;
    win.style.zIndex = Math.min(445, this.topZ);
    this.renderChainBuilder();
  }

  async loadConfig() {
    try {
      const res = await fetch('/api/v2/orchestrator/config');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok) {
        if (Array.isArray(data.agents)) this.agents = data.agents;
        if (Array.isArray(data.modes)) this.modes = data.modes;
        if (Array.isArray(data.recentRuns)) this.recentRuns = data.recentRuns;
        const pill = document.getElementById('orch-groq-pill');
        if (pill) {
          pill.textContent = data.groqConnected ? '● Groq LPU Actif' : '○ Clé Groq manquante';
          pill.style.color = data.groqConnected ? '#34d399' : '#f87171';
        }
      }
    } catch {
      // Conserve les paramètres par défaut
    }

    const modeSelect = document.getElementById('orch-mode-select');
    if (modeSelect) {
      modeSelect.innerHTML = this.modes
        .map((m) => `<option value="${m.id}" ${m.id === this.selectedMode ? 'selected' : ''}>${m.label}</option>`)
        .join('');
    }

    this.renderChainBuilder();
    if (this.recentRuns.length > 0) {
      this.renderRunResult(this.recentRuns[0]);
    }
  }

  renderChainBuilder() {
    const chainEl = document.getElementById('orch-chain-list');
    const addRow = document.getElementById('orch-add-agent-row');
    if (!chainEl) return;

    chainEl.innerHTML = this.sequence
      .map((agentId, idx) => {
        const ag = this.agents.find((a) => a.id === agentId) || this.agents[0];
        return `
          <div class="orch-node" style="border-left: 3px solid ${ag.accent};">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
              <span class="orch-node__step">${idx + 1}</span>
              <span style="font-weight:600;color:#f1f5f9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ag.name}</span>
            </div>
            <div class="orch-node__actions">
              <button type="button" class="orch-mini-btn" data-move-up="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="orch-mini-btn" data-move-down="${idx}" ${idx === this.sequence.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="orch-mini-btn" data-remove-step="${idx}" ${this.sequence.length <= 1 ? 'disabled' : ''}>✕</button>
            </div>
          </div>
        `;
      })
      .join('');

    chainEl.querySelectorAll('[data-move-up]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.moveUp);
        if (i > 0) {
          [this.sequence[i - 1], this.sequence[i]] = [this.sequence[i], this.sequence[i - 1]];
          this.renderChainBuilder();
        }
      });
    });

    chainEl.querySelectorAll('[data-move-down]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.moveDown);
        if (i < this.sequence.length - 1) {
          [this.sequence[i + 1], this.sequence[i]] = [this.sequence[i], this.sequence[i + 1]];
          this.renderChainBuilder();
        }
      });
    });

    chainEl.querySelectorAll('[data-remove-step]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.removeStep);
        if (this.sequence.length > 1) {
          this.sequence.splice(i, 1);
          this.renderChainBuilder();
        }
      });
    });

    if (addRow) {
      addRow.innerHTML = this.agents
        .map(
          (ag) =>
            `<button type="button" class="orch-mini-btn" data-add-agent="${ag.id}">+ ${ag.badge}</button>`
        )
        .join('');
      addRow.querySelectorAll('[data-add-agent]').forEach((b) => {
        b.addEventListener('click', () => {
          if (this.sequence.length < 6) {
            this.sequence.push(b.dataset.addAgent);
            this.renderChainBuilder();
          }
        });
      });
    }
  }

  renderRunResult(runObj) {
    const feedEl = document.getElementById('orch-stages-feed');
    if (!feedEl || !runObj) return;

    const total = runObj.steps.length;
    feedEl.innerHTML = runObj.steps
      .map((st, idx) => {
        const isFinal = idx === total - 1;
        return `
          <div class="orch-stage-card ${isFinal ? 'is-final' : ''}" style="border-left-color:${st.accent};">
            <div class="orch-stage-head">
              <strong style="color:${st.accent};">
                Étape ${st.step}/${total} — ${st.agentName} ${isFinal ? '★ (Livrable Final)' : ''}
              </strong>
              <span style="font-family:var(--font-mono);font-size:10px;color:#94a3b8;">
                ${st.durationMs} ms • ${st.engine}
              </span>
            </div>
            <div class="orch-stage-body">${this.escapeHtml(st.output)}</div>
          </div>
        `;
      })
      .join('');
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  async runWorkflow(goalText) {
    if (this.isRunning) return;
    this.isRunning = true;

    const btn = document.getElementById('orch-run-btn');
    const feedEl = document.getElementById('orch-stages-feed');
    if (btn) btn.disabled = true;

    if (feedEl) {
      feedEl.innerHTML = `
        <div style="color:#38bdf8;font-size:12px;padding:12px;">
          ⏳ Orchestration en cours (${this.sequence.length} étapes : ${this.sequence.join(' → ')})...
        </div>
      `;
    }

    try {
      const res = await fetch('/api/v2/orchestrator/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: goalText,
          mode: this.selectedMode,
          agentSequence: this.sequence,
          autoSaveL2: this.autoSaveL2
        })
      });
      const data = await res.json();

      if (data.ok && data.run) {
        this.renderRunResult(data.run);
        if (this.autoSaveL2 && data.l2Entry && window.GeminiCMS) {
          await window.GeminiCMS.refreshStatus();
        }
      } else if (feedEl) {
        feedEl.innerHTML = `<div style="color:#f87171;padding:12px;">Erreur : ${data.error || 'Échec du workflow'}</div>`;
      }
    } catch (err) {
      if (feedEl) {
        feedEl.innerHTML = `<div style="color:#f87171;padding:12px;">Erreur réseau : ${err.message}</div>`;
      }
    } finally {
      this.isRunning = false;
      if (btn) btn.disabled = false;
    }
  }

  bindEvents() {
    const win = document.getElementById('win-orchestrator');
    if (!win) return;

    win.addEventListener('mousedown', () => {
      this.topZ += 1;
      win.style.zIndex = Math.min(445, this.topZ);
    });

    win.querySelectorAll('[data-orch-win]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = b.dataset.orchWin;
        if (act === 'close' || act === 'minimize') win.classList.add('is-hidden');
        if (act === 'maximize') win.classList.toggle('is-maximized');
      });
    });

    if (window.interact) {
      window.interact('#win-orchestrator').draggable({
        allowFrom: '.win-header',
        ignoreFrom: '.win-controls',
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

    document.getElementById('orch-mode-select')?.addEventListener('change', (e) => {
      this.selectedMode = e.target.value;
      const found = this.modes.find((m) => m.id === this.selectedMode);
      if (found && Array.isArray(found.defaultOrder)) {
        this.sequence = [...found.defaultOrder];
        this.renderChainBuilder();
      }
    });

    document.getElementById('orch-auto-l2')?.addEventListener('change', (e) => {
      this.autoSaveL2 = e.target.checked;
    });

    const form = document.getElementById('orch-form');
    const input = document.getElementById('orch-goal-input');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return;
      await this.runWorkflow(val);
    });
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const orchestrator = new MultiAgentOrchestratorUI();
  await orchestrator.init();
  window.GeminiOrchestrator = orchestrator;
});