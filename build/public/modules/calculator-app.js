/**
 * Module Autonome Gemini-OS v1.1 : public/modules/calculator-app.js
 * - Icône déplaçable "Calculatrice" sur le bureau /home
 * - Mode 1 : Calculatrice Scientifique (trigonométrie, puissances, racines, log, fréquence 432 Hz)
 * - Mode 2 : Calculateur Fiscal & CVNU (TVA 20% / 10% / 5.5% / 2.1% + barème RUP 750 € - 7 500 € / cycle 28 jours)
 * - Export direct du résultat vers L1_SESSION (/cms) ou le Terminal Zsh ($CALC_RES)
 */

class GeminiCalculatorModule {
  constructor() {
    this.storagePosKey = 'gemini_os_calc_icon_pos_v1';
    this.expression = '';
    this.lastResult = '0';
    this.topZ = 220;
  }

  init() {
    this.injectStyles();
    this.injectIconAndWindow();
    this.bindEvents();
    if (window.lucide) window.lucide.createIcons();
  }

  injectStyles() {
    if (document.getElementById('gemini-calc-styles')) return;
    const style = document.createElement('style');
    style.id = 'gemini-calc-styles';
    style.textContent = `
      .badge-slate-cyan { background: linear-gradient(135deg, #0f172a, #0284c7); }
      .calc-tabs {
        display: flex; gap: 6px; background: rgba(15, 23, 42, 0.8);
        padding: 4px; border-radius: 8px; border: 1px solid rgba(148, 163, 184, 0.2);
      }
      .calc-tab {
        flex: 1; background: transparent; border: none; color: #94a3b8;
        padding: 5px 8px; border-radius: 6px; font-size: 11.5px; font-weight: 600; cursor: pointer;
      }
      .calc-tab.is-active { background: #38bdf8; color: #090d16; }

      .calc-display {
        background: #070b14; border: 1px solid rgba(56, 189, 248, 0.3);
        border-radius: 9px; padding: 10px 12px; text-align: right; font-family: var(--font-mono);
      }
      .calc-expr { font-size: 11.5px; color: #94a3b8; min-height: 16px; overflow-x: auto; }
      .calc-res { font-size: 22px; font-weight: 700; color: #38bdf8; margin-top: 2px; }

      .calc-keypad {
        display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; flex: 1;
      }
      .calc-key {
        background: rgba(30, 41, 59, 0.85); border: 1px solid rgba(148, 163, 184, 0.2);
        color: #f1f5f9; border-radius: 7px; font-family: var(--font-mono); font-size: 13px;
        cursor: pointer; padding: 8px 4px; transition: background 0.12s ease;
      }
      .calc-key:hover { background: rgba(56, 189, 248, 0.2); border-color: #38bdf8; }
      .calc-key.is-op { color: #38bdf8; font-weight: 700; }
      .calc-key.is-fn { color: #818cf8; font-size: 11.5px; }
      .calc-key.is-eq { background: #38bdf8; color: #090d16; font-weight: 700; }
      .calc-key.is-clear { color: #f87171; }

      /* Panneau Fiscal / CVNU */
      .cvnu-panel { display: none; flex-direction: column; gap: 10px; font-size: 12px; }
      .cvnu-panel.is-active { display: flex; }
      .calc-sci-panel { display: flex; flex-direction: column; gap: 8px; flex: 1; }
      .calc-sci-panel.is-hidden { display: none; }

      .cvnu-box {
        background: rgba(15, 23, 42, 0.78); border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 8px;
      }
      .cvnu-box h4 { font-size: 11.5px; color: #38bdf8; text-transform: uppercase; }
      .cvnu-row { display: flex; align-items: center; gap: 8px; }
      .cvnu-row input, .cvnu-row select {
        flex: 1; background: #090d16; border: 1px solid rgba(148, 163, 184, 0.25);
        color: #f1f5f9; padding: 5px 8px; border-radius: 6px; font-family: var(--font-mono); font-size: 12px;
      }
      .cvnu-kpi-line {
        display: flex; justify-content: space-between; font-family: var(--font-mono);
        font-size: 12px; color: #34d399; padding-top: 4px; border-top: 1px dashed rgba(148, 163, 184, 0.2);
      }

      .calc-footer-actions { display: flex; gap: 6px; }
      .calc-export-btn {
        flex: 1; background: rgba(52, 211, 153, 0.14); border: 1px solid rgba(52, 211, 153, 0.4);
        color: #6ee7b7; padding: 5px 8px; border-radius: 6px; font-size: 11px; cursor: pointer; font-weight: 600;
      }
      .calc-export-btn:hover { background: rgba(52, 211, 153, 0.28); color: #fff; }
    `;
    document.head.appendChild(style);
  }

  injectIconAndWindow() {
    const iconsLayer = document.getElementById('desktop-icons-layer');
    const canvas = document.getElementById('desktop-canvas');
    const drawerNav = document.querySelector('.drawer-nav');
    if (!iconsLayer || !canvas) return;

    // 1. Icône bureau /home
    if (!document.querySelector('[data-icon-id="icon-calculator"]')) {
      const iconBtn = document.createElement('button');
      iconBtn.className = 'desktop-icon';
      iconBtn.dataset.iconId = 'icon-calculator';
      iconBtn.dataset.openWin = 'win-calculator';
      iconBtn.style.top = '224px';
      iconBtn.style.left = '336px';

      try {
        const saved = JSON.parse(localStorage.getItem(this.storagePosKey) || 'null');
        if (saved) {
          iconBtn.style.transform = `translate(${saved.x}px, ${saved.y}px)`;
          iconBtn.setAttribute('data-x', saved.x);
          iconBtn.setAttribute('data-y', saved.y);
        }
      } catch {
        // Ignorer
      }

      iconBtn.innerHTML = `
        <div class="desktop-icon__badge badge-slate-cyan"><i data-lucide="calculator"></i></div>
        <span class="desktop-icon__label">Calculatrice</span>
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

    // 2. Entrée Tiroir Gauche
    if (drawerNav && !drawerNav.querySelector('[data-open-win="win-calculator"]')) {
      const navBtn = document.createElement('button');
      navBtn.className = 'drawer-nav__item';
      navBtn.dataset.openWin = 'win-calculator';
      navBtn.innerHTML = `<i data-lucide="calculator"></i><span>Calculatrice</span>`;
      navBtn.addEventListener('click', () => this.openWindow());
      drawerNav.appendChild(navBtn);
    }

    // 3. Fenêtre Calculatrice
    if (!document.getElementById('win-calculator')) {
      const win = document.createElement('section');
      win.className = 'os-window is-hidden';
      win.id = 'win-calculator';
      win.style.cssText = 'top: 84px; left: 320px; width: 390px; height: 470px; z-index: 55;';
      win.innerHTML = `
        <header class="win-header">
          <div class="win-controls">
            <button class="ctrl ctrl-close" data-calc-win="close"></button>
            <button class="ctrl ctrl-min" data-calc-win="minimize"></button>
          </div>
          <h2 class="win-title"><i data-lucide="calculator" class="icon-xs"></i> Calculatrice Scientifique &amp; CVNU</h2>
          <span style="font-size:10px;color:#38bdf8;font-family:var(--font-mono);">432Hz</span>
        </header>
        <div class="win-body">
          <div class="calc-tabs">
            <button class="calc-tab is-active" data-calc-tab="sci">Scientifique</button>
            <button class="calc-tab" data-calc-tab="cvnu">Fiscal &amp; CVNU (€)</button>
          </div>

          <div class="calc-display">
            <div class="calc-expr" id="calc-expr-display"></div>
            <div class="calc-res" id="calc-res-display">0</div>
          </div>

          <!-- PANNEAU SCIENTIFIQUE -->
          <div class="calc-sci-panel" id="calc-panel-sci">
            <div class="calc-keypad">
              <button class="calc-key is-fn" data-val="sin(">sin</button>
              <button class="calc-key is-fn" data-val="cos(">cos</button>
              <button class="calc-key is-fn" data-val="tan(">tan</button>
              <button class="calc-key is-fn" data-val="sqrt(">√</button>
              <button class="calc-key is-clear" data-act="clear">AC</button>

              <button class="calc-key is-fn" data-val="log10(">log</button>
              <button class="calc-key is-fn" data-val="PI">π</button>
              <button class="calc-key is-fn" data-val="432">432Hz</button>
              <button class="calc-key is-op" data-val="(">(</button>
              <button class="calc-key is-op" data-val=")">)</button>

              <button class="calc-key" data-val="7">7</button>
              <button class="calc-key" data-val="8">8</button>
              <button class="calc-key" data-val="9">9</button>
              <button class="calc-key is-op" data-val="/">÷</button>
              <button class="calc-key is-clear" data-act="back">⌫</button>

              <button class="calc-key" data-val="4">4</button>
              <button class="calc-key" data-val="5">5</button>
              <button class="calc-key" data-val="6">6</button>
              <button class="calc-key is-op" data-val="*">×</button>
              <button class="calc-key is-fn" data-val="**">xʸ</button>

              <button class="calc-key" data-val="1">1</button>
              <button class="calc-key" data-val="2">2</button>
              <button class="calc-key" data-val="3">3</button>
              <button class="calc-key is-op" data-val="-">−</button>
              <button class="calc-key is-op" data-val="%">%</button>

              <button class="calc-key" data-val="0">0</button>
              <button class="calc-key" data-val=".">.</button>
              <button class="calc-key is-fn" data-val="E">e</button>
              <button class="calc-key is-op" data-val="+">+</button>
              <button class="calc-key is-eq" data-act="eval">=</button>
            </div>
          </div>

          <!-- PANNEAU FISCAL & BARÈME CVNU / RUP -->
          <div class="cvnu-panel" id="calc-panel-cvnu">
            <div class="cvnu-box">
              <h4>Calculateur TVA / Taxe IA</h4>
              <div class="cvnu-row">
                <input type="number" id="cvnu-ht-input" value="1000" step="10" placeholder="Montant HT (€)" />
                <select id="cvnu-tva-rate">
                  <option value="0.20">TVA 20 % (Standard)</option>
                  <option value="0.10">TVA 10 % / Taxe IA max</option>
                  <option value="0.068">Taxe IA 6.8 % (Plancher)</option>
                  <option value="0.055">TVA 5.5 % (Réduit)</option>
                </select>
              </div>
              <div class="cvnu-kpi-line">
                <span id="cvnu-tva-amount">Taxe : 200.00 €</span>
                <span id="cvnu-ttc-amount">TTC : 1200.00 €</span>
              </div>
            </div>

            <div class="cvnu-box">
              <h4>Simulation Dotation RUP (Cycle 28 jours)</h4>
              <div class="cvnu-row">
                <label for="cvnu-level-range" style="white-space:nowrap;">Niveau CVNU : <strong id="cvnu-level-val">5</strong>/10</label>
                <input type="range" id="cvnu-level-range" min="0" max="10" value="5" />
              </div>
              <div class="cvnu-kpi-line">
                <span id="cvnu-rup-cycle">Cycle 28j : 4125.00 €</span>
                <span id="cvnu-rup-daily">Soit 147.32 € / jour</span>
              </div>
            </div>
          </div>

          <div class="calc-footer-actions">
            <button class="calc-export-btn" id="calc-send-cms">Pousser L1_SESSION (/cms)</button>
            <button class="calc-export-btn" id="calc-send-term">Injecter $CALC_RES</button>
          </div>
        </div>
      `;

      canvas.appendChild(win);
    }
  }

  openWindow() {
    const win = document.getElementById('win-calculator');
    if (!win) return;
    win.classList.remove('is-hidden');
    this.topZ += 1;
    win.style.zIndex = Math.min(445, this.topZ);
  }

  evaluateSafeExpression(rawExpr) {
    const sanitized = rawExpr
      .replace(/sin\(/g, 'Math.sin(')
      .replace(/cos\(/g, 'Math.cos(')
      .replace(/tan\(/g, 'Math.tan(')
      .replace(/sqrt\(/g, 'Math.sqrt(')
      .replace(/log10\(/g, 'Math.log10(')
      .replace(/\bPI\b/g, 'Math.PI')
      .replace(/\bE\b/g, 'Math.E');

    // Validation stricte des caractères autorisés avant évaluation
    if (!/^[0-9+\-*/().%\sMathsincoqrtlgPIE]+$/.test(sanitized)) {
      throw new Error('Syntaxe invalide');
    }

    const result = Function(`"use strict"; return (${sanitized});`)();
    if (!Number.isFinite(result)) throw new Error('Division par zéro / Infini');
    return Number(result.toFixed(8)).toString();
  }

  updateCvnuCalculations() {
    const ht = parseFloat(document.getElementById('cvnu-ht-input')?.value) || 0;
    const rate = parseFloat(document.getElementById('cvnu-tva-rate')?.value) || 0.2;
    const tax = ht * rate;
    const ttc = ht + tax;

    document.getElementById('cvnu-tva-amount').textContent = `Taxe : ${tax.toFixed(2)} €`;
    document.getElementById('cvnu-ttc-amount').textContent = `TTC : ${ttc.toFixed(2)} €`;

    // Barème RUP : Plancher 750 € (niv 0) -> Plafond 7 500 € (niv 10) sur cycle 28 jours
    const level = parseInt(document.getElementById('cvnu-level-range')?.value || '5', 10);
    document.getElementById('cvnu-level-val').textContent = String(level);
    const rupCycle = 750 + ((7500 - 750) * level) / 10;
    const rupDaily = rupCycle / 28;

    document.getElementById('cvnu-rup-cycle').textContent = `Cycle 28j : ${rupCycle.toFixed(2)} €`;
    document.getElementById('cvnu-rup-daily').textContent = `Soit ${rupDaily.toFixed(2)} € / jour`;

    this.lastResult = `${ttc.toFixed(2)} € (RUP: ${rupCycle.toFixed(2)} €)`;
    document.getElementById('calc-res-display').textContent = this.lastResult;
  }

  bindEvents() {
    const win = document.getElementById('win-calculator');
    if (!win) return;

    win.addEventListener('mousedown', () => {
      this.topZ += 1;
      win.style.zIndex = Math.min(445, this.topZ);
    });

    win.querySelectorAll('[data-calc-win]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        win.classList.add('is-hidden');
      });
    });

    if (window.interact) {
      window.interact('#win-calculator').draggable({
        allowFrom: '.win-header',
        ignoreFrom: '.win-controls',
        listeners: {
          move: (ev) => {
            const x = (parseFloat(win.getAttribute('data-x')) || 0) + ev.dx;
            const y = (parseFloat(win.getAttribute('data-y')) || 0) + ev.dy;
            win.style.transform = `translate(${x}px, ${y}px)`;
            win.setAttribute('data-x', x);
            win.setAttribute('data-y', y);
          }
        }
      });
    }

    // Onglets Scientifique vs Fiscal/CVNU
    win.querySelectorAll('[data-calc-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        win.querySelectorAll('[data-calc-tab]').forEach((t) => t.classList.remove('is-active'));
        tab.classList.add('is-active');
        const mode = tab.dataset.calcTab;
        document.getElementById('calc-panel-sci').classList.toggle('is-hidden', mode !== 'sci');
        document.getElementById('calc-panel-cvnu').classList.toggle('is-active', mode === 'cvnu');
        if (mode === 'cvnu') this.updateCvnuCalculations();
      });
    });

    // Touches Scientifiques
    win.querySelectorAll('.calc-key').forEach((key) => {
      key.addEventListener('click', () => {
        const val = key.dataset.val;
        const act = key.dataset.act;
        const exprEl = document.getElementById('calc-expr-display');
        const resEl = document.getElementById('calc-res-display');

        if (act === 'clear') {
          this.expression = '';
          this.lastResult = '0';
          exprEl.textContent = '';
          resEl.textContent = '0';
          return;
        }
        if (act === 'back') {
          this.expression = this.expression.slice(0, -1);
          exprEl.textContent = this.expression;
          return;
        }
        if (act === 'eval') {
          try {
            this.lastResult = this.evaluateSafeExpression(this.expression || '0');
            resEl.textContent = this.lastResult;
          } catch (err) {
            resEl.textContent = err.message;
          }
          return;
        }
        if (val) {
          this.expression += val;
          exprEl.textContent = this.expression;
        }
      });
    });

    // Écouteurs Fiscal & CVNU
    ['cvnu-ht-input', 'cvnu-tva-rate', 'cvnu-level-range'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', () => this.updateCvnuCalculations());
    });

    // Export vers /cms (L1_SESSION)
    document.getElementById('calc-send-cms').addEventListener('click', async () => {
      if (window.GeminiCMS) {
        await window.GeminiCMS.recordSignal({
          key: 'calc.last_result',
          value: this.lastResult,
          tier: 'L1_SESSION',
          source: 'calculator_app'
        });
      }
      document.getElementById('calc-expr-display').textContent = '✓ Enregistré dans L1_SESSION (/cms)';
    });

    // Injection dans le terminal Zsh
    document.getElementById('calc-send-term').addEventListener('click', () => {
      const termWin = document.getElementById('win-terminal');
      const termInput = document.getElementById('zsh-terminal-input');
      if (termWin) termWin.classList.remove('is-hidden');
      if (termInput) {
        termInput.value = `export CALC_RES="${this.lastResult}"`;
        termInput.focus();
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const calcApp = new GeminiCalculatorModule();
  calcApp.init();
  window.GeminiCalculator = calcApp;
});