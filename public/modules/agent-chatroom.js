/**
 * Client Frontend Autonome v2.0 : public/modules/agent-chatroom.js
 * - Conversation naturelle en continu avec 1 rôle (1-à-1) ou plusieurs personnages invités
 * - Enregistrement automatique en temps réel dans les logs serveur + sauvegarde locale de secours
 * - Bouton "Nouvelle conv. (Reset)" avec archivage automatique dans les logs
 * - Visionneuse intégrée des logs de la chatroom + export .log / sauvegarde vers /cms (L2_PROJECT)
 */

const DEFAULT_PERSONAS = [
  { id: 'architecte', handle: '@architecte', name: 'Architecte Système', roleTitle: 'Architecture & Code', accent: '#38bdf8', badge: 'ARCH' },
  { id: 'auditeur', handle: '@auditeur', name: 'Auditeur Qualité', roleTitle: 'Sécurité & Audit', accent: '#f59e0b', badge: 'AUDIT' },
  { id: 'analyste_rup', handle: '@analyste_rup', name: 'Analyste RUP & CVNU', roleTitle: 'Budget & Cycle 28j', accent: '#10b981', badge: 'CVNU' },
  { id: 'redacteur', handle: '@redacteur', name: 'Rédacteur & Synthèse', roleTitle: 'Docs & Comptes-rendus', accent: '#a78bfa', badge: 'EDIT' }
];

class MultiAgentChatroomV2 {
  constructor() {
    this.storagePosKey = 'gemini_os_chatroom_icon_pos_v2';
    this.localBackupKey = 'gemini_os_chatroom_local_backup_v2';
    this.localLogKey = 'gemini_os_chatroom_local_logs_v2';
    this.personas = [...DEFAULT_PERSONAS];
    this.activeRoles = new Set(['architecte']);
    this.session = {
      sessionId: `ROOM-${Date.now()}`,
      messages: []
    };
    this.isSending = false;
    this.showingLogs = false;
    this.topZ = 230;
  }

  async init() {
    this.injectStyles();
    this.injectDesktopIconAndWindow();
    await this.syncStateFromServer();
    this.bindEvents();
    if (window.lucide) window.lucide.createIcons();
  }

  injectStyles() {
    if (document.getElementById('gemini-chatroom-v2-styles')) return;
    const style = document.createElement('style');
    style.id = 'gemini-chatroom-v2-styles';
    style.textContent = `
      .badge-chatroom { background: linear-gradient(135deg, #0ea5e9, #6366f1); }

      .room-v2-layout {
        display: grid; grid-template-columns: 220px 1fr; gap: 10px; flex: 1; min-height: 0;
      }
      .room-v2-sidebar {
        background: rgba(15, 23, 42, 0.86); border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 9px; padding: 9px; display: flex; flex-direction: column; gap: 8px; overflow-y: auto;
      }
      .room-v2-sec-title {
        font-size: 10px; font-weight: 700; text-transform: uppercase; color: #94a3b8; letter-spacing: 0.05em;
        display: flex; justify-content: space-between; align-items: center;
      }
      .room-role-item {
        display: flex; flex-direction: column; gap: 3px;
        background: rgba(30, 41, 59, 0.65); border: 1px solid rgba(148, 163, 184, 0.18);
        border-radius: 8px; padding: 7px 8px; cursor: pointer; transition: all 0.15s ease;
      }
      .room-role-item:hover { border-color: rgba(56, 189, 248, 0.45); }
      .room-role-item.is-active {
        background: rgba(56, 189, 248, 0.14); border-color: #38bdf8;
      }
      .room-role-top {
        display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; font-weight: 600; color: #f1f5f9;
      }
      .room-role-sub {
        font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; align-items: center;
      }
      .room-solo-btn {
        background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(148, 163, 184, 0.25);
        color: #cbd5e1; font-size: 9.5px; padding: 1px 5px; border-radius: 4px; cursor: pointer;
      }
      .room-solo-btn:hover { background: #38bdf8; color: #090d16; border-color: #38bdf8; }

      .room-rec-box {
        margin-top: auto; background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.35);
        border-radius: 8px; padding: 7px 8px; font-size: 10.5px; color: #6ee7b7;
        display: flex; flex-direction: column; gap: 5px;
      }
      .room-rec-dot {
        display: inline-block; width: 7px; height: 7px; border-radius: 50%;
        background: #10b981; margin-right: 5px; box-shadow: 0 0 6px #10b981;
      }

      .room-v2-main {
        display: flex; flex-direction: column; gap: 8px; min-height: 0; position: relative;
      }
      .room-v2-status-bar {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: rgba(15, 23, 42, 0.78); border: 1px solid rgba(148, 163, 184, 0.18);
        border-radius: 7px; padding: 5px 10px; font-size: 11px; color: #cbd5e1;
      }
      .room-v2-feed {
        flex: 1; background: rgba(7, 11, 20, 0.92); border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 9px; padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px;
      }
      .room-v2-logs-view {
        display: none; flex: 1; background: #050811; border: 1px solid rgba(56, 189, 248, 0.35);
        border-radius: 9px; padding: 10px; font-family: var(--font-mono); font-size: 11px;
        color: #34d399; overflow-y: auto; white-space: pre-wrap; line-height: 1.45;
      }
      .room-v2-logs-view.is-visible { display: block; }
      .room-v2-feed.is-hidden { display: none; }

      .chat-bubble {
        max-width: 86%; padding: 9px 12px; border-radius: 10px; font-size: 12.5px; line-height: 1.5;
        background: rgba(30, 41, 59, 0.75); border: 1px solid rgba(148, 163, 184, 0.16);
        align-self: flex-start;
      }
      .chat-bubble.is-user {
        align-self: flex-end; background: rgba(56, 189, 248, 0.16);
        border-color: rgba(56, 189, 248, 0.4); color: #f8fafc;
      }
      .chat-bubble__meta {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        font-size: 10.5px; margin-bottom: 4px; opacity: 0.9;
      }
      .chat-bubble__text { white-space: pre-wrap; word-break: break-word; }

      .room-typing {
        font-size: 11px; color: #38bdf8; font-style: italic; padding: 2px 6px; display: none;
      }
      .room-typing.is-visible { display: block; }
    `;
    document.head.appendChild(style);
  }

  injectDesktopIconAndWindow() {
    const iconsLayer = document.getElementById('desktop-icons-layer');
    const canvas = document.getElementById('desktop-canvas');
    const drawerNav = document.querySelector('.drawer-nav');
    if (!iconsLayer || !canvas) return;

    // 1. Icône bureau /home
    if (!document.querySelector('[data-icon-id="icon-chatroom"]')) {
      const iconBtn = document.createElement('button');
      iconBtn.className = 'desktop-icon';
      iconBtn.dataset.iconId = 'icon-chatroom';
      iconBtn.dataset.openWin = 'win-chatroom';
      iconBtn.style.top = '324px';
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
        <div class="desktop-icon__badge badge-chatroom"><i data-lucide="messages-square"></i></div>
        <span class="desktop-icon__label">Chatroom IA</span>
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

    // 2. Raccourci dans le tiroir gauche
    if (drawerNav && !drawerNav.querySelector('[data-open-win="win-chatroom"]')) {
      const navBtn = document.createElement('button');
      navBtn.className = 'drawer-nav__item';
      navBtn.dataset.openWin = 'win-chatroom';
      navBtn.innerHTML = `<i data-lucide="messages-square"></i><span>Chatroom IA</span>`;
      navBtn.addEventListener('click', () => this.openWindow());
      drawerNav.appendChild(navBtn);
    }

    // 3. Fenêtre Chatroom v2.0
    if (!document.getElementById('win-chatroom')) {
      const win = document.createElement('section');
      win.className = 'os-window is-hidden';
      win.id = 'win-chatroom';
      win.style.cssText = 'top: 52px; left: 155px; width: 820px; height: 520px; z-index: 60;';
      win.innerHTML = `
        <header class="win-header">
          <div class="win-controls">
            <button class="ctrl ctrl-close" data-room-win="close"></button>
            <button class="ctrl ctrl-min" data-room-win="minimize"></button>
            <button class="ctrl ctrl-max" data-room-win="maximize"></button>
          </div>
          <h2 class="win-title"><i data-lucide="messages-square" class="icon-xs"></i> Chatroom Multi-Agents — Conversation &amp; Logs Auto</h2>
          <div style="display:flex;gap:6px;">
            <button class="btn-mini" id="room-btn-logs" title="Afficher / Masquer le journal brut">Logs (.log)</button>
            <button class="btn-mini" id="room-btn-cms" title="Enregistrer la synthèse dans L2_PROJECT">Sauver /cms</button>
            <button class="btn-mini" id="room-btn-reset" style="border-color:rgba(248,113,113,0.5);color:#fca5a5;" title="Archiver dans les logs et démarrer une nouvelle conversation">Nouvelle conv.</button>
          </div>
        </header>
        <div class="win-body">
          <div class="room-v2-layout">
            <aside class="room-v2-sidebar">
              <div class="room-v2-sec-title">
                <span>Personnages / Rôles</span>
                <button class="room-solo-btn" id="room-btn-all" title="Inviter tous les personnages">@all</button>
              </div>
              <div id="room-roles-list" style="display:flex;flex-direction:column;gap:6px;"></div>

              <div class="room-rec-box">
                <div><span class="room-rec-dot"></span><strong>Enregistrement Auto</strong></div>
                <div id="room-log-filename" style="font-family:var(--font-mono);font-size:10px;color:#cbd5e1;">chatroom_auto.log</div>
                <button class="btn-mini" id="room-btn-download-log" style="width:100%;margin-top:2px;">Exporter le .log</button>
              </div>
            </aside>

            <div class="room-v2-main">
              <div class="room-v2-status-bar">
                <span id="room-active-interlocutors">Interlocuteur : Architecte Système</span>
                <span id="room-session-badge" style="font-family:var(--font-mono);font-size:10px;color:#38bdf8;">0 msg</span>
              </div>

              <div class="room-v2-feed" id="room-v2-feed"></div>
              <pre class="room-v2-logs-view" id="room-v2-logs-view"></pre>
              <div class="room-typing" id="room-typing-indicator">Réponse en cours...</div>

              <form class="prompt-composer" id="room-v2-form">
                <input type="text" id="room-v2-input" placeholder="Écris ton message naturellement (ou @all, @auditeur, /reset)..." autocomplete="off" required />
                <button type="submit" class="btn-send" id="room-v2-submit"><i data-lucide="send" class="icon-sm"></i></button>
              </form>
            </div>
          </div>
        </div>
      `;
      canvas.appendChild(win);
    }
  }

  openWindow() {
    const win = document.getElementById('win-chatroom');
    if (!win) return;
    win.classList.remove('is-hidden');
    this.topZ += 1;
    win.style.zIndex = Math.min(445, this.topZ);
    this.renderRolesSidebar();
    this.renderMessages();
  }

  recordLocalBackupAndLog(speaker, text) {
    try {
      localStorage.setItem(this.localBackupKey, JSON.stringify(this.session));
      const prevLogs = localStorage.getItem(this.localLogKey) || '';
      const line = `[${new Date().toISOString()}] [${this.session.sessionId}] [${speaker}] ${text}\n`;
      localStorage.setItem(this.localLogKey, (prevLogs + line).slice(-25000));
    } catch {
      // Ignore quota
    }
  }

  async syncStateFromServer() {
    try {
      const res = await fetch('/api/v2/room/state');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok) {
        if (Array.isArray(data.personas) && data.personas.length > 0) {
          this.personas = data.personas;
        }
        if (data.session) {
          this.session = data.session;
          if (Array.isArray(data.session.activeRoles) && data.session.activeRoles.length > 0) {
            this.activeRoles = new Set(data.session.activeRoles);
          }
        }
        if (data.logFile) {
          const el = document.getElementById('room-log-filename');
          if (el) el.textContent = data.logFile;
        }
        localStorage.setItem(this.localBackupKey, JSON.stringify(this.session));
      }
    } catch {
      // Restauration depuis la sauvegarde locale si serveur non joignable
      try {
        const saved = JSON.parse(localStorage.getItem(this.localBackupKey) || 'null');
        if (saved && Array.isArray(saved.messages) && saved.messages.length > 0) {
          this.session = saved;
          if (Array.isArray(saved.activeRoles)) this.activeRoles = new Set(saved.activeRoles);
        } else {
          this.session = {
            sessionId: `ROOM-LOCAL-${Date.now()}`,
            activeRoles: ['architecte'],
            messages: [
              {
                id: 'MSG-BOOT-LOCAL',
                senderId: 'architecte',
                senderName: 'Architecte Système',
                handle: '@architecte',
                badge: 'ARCH',
                accent: '#38bdf8',
                content: 'Conversation prête (sauvegarde locale active). Choisis un rôle à gauche ou écris directement ton message.',
                timestamp: new Date().toISOString()
              }
            ]
          };
        }
      } catch {
        // Ignore
      }
    }

    this.renderRolesSidebar();
    this.renderMessages();
  }

  renderRolesSidebar() {
    const listEl = document.getElementById('room-roles-list');
    const statusEl = document.getElementById('room-active-interlocutors');
    if (!listEl) return;

    listEl.innerHTML = this.personas
      .map((p) => {
        const active = this.activeRoles.has(p.id);
        return `
          <div class="room-role-item ${active ? 'is-active' : ''}" data-role-toggle="${p.id}">
            <div class="room-role-top">
              <span style="color:${active ? p.accent : '#f1f5f9'};">${p.name}</span>
              <button type="button" class="room-solo-btn" data-role-solo="${p.id}" title="Parler uniquement avec ${p.name}">1-à-1</button>
            </div>
            <div class="room-role-sub">
              <span>${p.roleTitle}</span>
              <span style="font-family:var(--font-mono);color:${p.accent};">${active ? 'ACTIF' : p.handle}</span>
            </div>
          </div>
        `;
      })
      .join('');

    // Clic sur "1-à-1" -> bascule en conversation exclusive avec ce personnage
    listEl.querySelectorAll('[data-role-solo]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const roleId = btn.dataset.roleSolo;
        this.activeRoles = new Set([roleId]);
        this.renderRolesSidebar();
        await this.persistRolesSelection();
      });
    });

    // Clic sur la carte -> ajoute ou retire le personnage de la discussion
    listEl.querySelectorAll('[data-role-toggle]').forEach((card) => {
      card.addEventListener('click', async () => {
        const roleId = card.dataset.roleToggle;
        if (this.activeRoles.has(roleId)) {
          if (this.activeRoles.size > 1) {
            this.activeRoles.delete(roleId);
          }
        } else {
          this.activeRoles.add(roleId);
        }
        this.renderRolesSidebar();
        await this.persistRolesSelection();
      });
    });

    if (statusEl) {
      const names = this.personas.filter((p) => this.activeRoles.has(p.id)).map((p) => p.name);
      statusEl.textContent =
        names.length === 1 ? `Mode 1-à-1 : ${names[0]}` : `Salon (${names.length}) : ${names.join(', ')}`;
    }
  }

  async persistRolesSelection() {
    const rolesArr = Array.from(this.activeRoles);
    this.session.activeRoles = rolesArr;
    localStorage.setItem(this.localBackupKey, JSON.stringify(this.session));
    try {
      await fetch('/api/v2/room/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeRoles: rolesArr })
      });
    } catch {
      // Ignore si hors ligne
    }
  }

  renderMessages() {
    const feedEl = document.getElementById('room-v2-feed');
    const countBadge = document.getElementById('room-session-badge');
    if (!feedEl) return;

    const msgs = this.session.messages || [];
    if (countBadge) countBadge.textContent = `${msgs.length} msg • auto-log`;

    feedEl.innerHTML = msgs
      .map((m) => {
        const isUser = m.senderId === 'user';
        const timeStr = m.timestamp ? new Date(m.timestamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
        return `
          <div class="chat-bubble ${isUser ? 'is-user' : ''}" style="${!isUser ? `border-left: 3px solid ${m.accent || '#38bdf8'};` : ''}">
            <div class="chat-bubble__meta">
              <strong style="color:${isUser ? '#38bdf8' : m.accent || '#38bdf8'};">${m.senderName}</strong>
              <span style="color:#64748b;font-family:var(--font-mono);font-size:10px;">${timeStr}</span>
            </div>
            <div class="chat-bubble__text">${this.escapeHtml(m.content)}</div>
          </div>
        `;
      })
      .join('');

    feedEl.scrollTop = feedEl.scrollHeight;
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  async sendMessage(text) {
    if (this.isSending) return;
    this.isSending = true;

    const typingEl = document.getElementById('room-typing-indicator');
    if (typingEl) typingEl.classList.add('is-visible');

    // Si la vue logs est ouverte, rebascule sur la conversation
    if (this.showingLogs) {
      this.toggleLogsView(false);
    }

    const userMsg = {
      id: `MSG-USR-${Date.now()}`,
      senderId: 'user',
      senderName: 'Vous (ia-local)',
      handle: '@ia-local',
      badge: 'USER',
      accent: '#e2e8f0',
      content: text,
      timestamp: new Date().toISOString()
    };

    this.session.messages.push(userMsg);
    this.renderMessages();
    this.recordLocalBackupAndLog('@ia-local', text);

    try {
      const res = await fetch('/api/v2/room/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: text,
          activeRoles: Array.from(this.activeRoles)
        })
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      if (data.ok && data.session) {
        this.session = data.session;
        this.renderMessages();
        localStorage.setItem(this.localBackupKey, JSON.stringify(this.session));
      }
    } catch {
      // Fallback conversationnel local si serveur indisponible
      const activeList = this.personas.filter((p) => this.activeRoles.has(p.id));
      const targets = activeList.length > 0 ? activeList : [this.personas[0]];

      for (const p of targets) {
        const replyText = `[${p.name}] Bien reçu concernant "${text}". La note est enregistrée dans le journal local de la session.`;
        const replyMsg = {
          id: `MSG-LOC-${Date.now()}-${p.id}`,
          senderId: p.id,
          senderName: p.name,
          handle: p.handle,
          badge: p.badge,
          accent: p.accent,
          content: replyText,
          timestamp: new Date().toISOString()
        };
        this.session.messages.push(replyMsg);
        this.recordLocalBackupAndLog(p.handle, replyText);
      }
      this.renderMessages();
    } finally {
      this.isSending = false;
      if (typingEl) typingEl.classList.remove('is-visible');
    }
  }

  async resetConversation() {
    const keepRole = Array.from(this.activeRoles)[0] || 'architecte';
    this.recordLocalBackupAndLog('SYSTEM', '--- RÉINITIALISATION DE LA CONVERSATION ---');

    try {
      const res = await fetch('/api/v2/room/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleId: keepRole })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok && data.session) {
        this.session = data.session;
        this.activeRoles = new Set(data.session.activeRoles || [keepRole]);
      }
    } catch {
      const p = this.personas.find((x) => x.id === keepRole) || this.personas[0];
      this.session = {
        sessionId: `ROOM-LOCAL-${Date.now()}`,
        activeRoles: [p.id],
        messages: [
          {
            id: `MSG-RESET-${Date.now()}`,
            senderId: p.id,
            senderName: p.name,
            handle: p.handle,
            badge: p.badge,
            accent: p.accent,
            content: `Conversation réinitialisée. La session précédente a été archivée dans les logs. On repart de zéro avec ${p.name} !`,
            timestamp: new Date().toISOString()
          }
        ]
      };
    }

    localStorage.setItem(this.localBackupKey, JSON.stringify(this.session));
    if (this.showingLogs) this.toggleLogsView(false);
    this.renderRolesSidebar();
    this.renderMessages();
  }

  async toggleLogsView(forceState = null) {
    this.showingLogs = forceState !== null ? forceState : !this.showingLogs;
    const feedEl = document.getElementById('room-v2-feed');
    const logsEl = document.getElementById('room-v2-logs-view');
    const btnEl = document.getElementById('room-btn-logs');

    if (!feedEl || !logsEl) return;

    if (!this.showingLogs) {
      logsEl.classList.remove('is-visible');
      feedEl.classList.remove('is-hidden');
      if (btnEl) btnEl.textContent = 'Logs (.log)';
      return;
    }

    feedEl.classList.add('is-hidden');
    logsEl.classList.add('is-visible');
    if (btnEl) btnEl.textContent = 'Retour Chat';
    logsEl.textContent = 'Chargement du journal de la Chatroom...';

    try {
      const res = await fetch('/api/v2/room/logs');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      logsEl.textContent = `=== FICHIER : ${data.currentFile} ===\n\n${data.content}`;
    } catch {
      const localLogs = localStorage.getItem(this.localLogKey) || '(Aucun log enregistré localement)';
      logsEl.textContent = `=== JOURNAL LOCAL NAVIGATEUR ===\n\n${localLogs}`;
    }
    logsEl.scrollTop = logsEl.scrollHeight;
  }

  async downloadLogFile() {
    let textContent = '';
    let fileName = `chatroom_${new Date().toISOString().slice(0, 10)}.log`;

    try {
      const res = await fetch('/api/v2/room/logs');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      textContent = data.content || '';
      if (data.currentFile) fileName = data.currentFile;
    } catch {
      textContent = localStorage.getItem(this.localLogKey) || '';
    }

    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  bindEvents() {
    const win = document.getElementById('win-chatroom');
    if (!win) return;

    win.addEventListener('mousedown', () => {
      this.topZ += 1;
      win.style.zIndex = Math.min(445, this.topZ);
    });

    win.querySelectorAll('[data-room-win]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = b.dataset.roomWin;
        if (act === 'close' || act === 'minimize') win.classList.add('is-hidden');
        if (act === 'maximize') win.classList.toggle('is-maximized');
      });
    });

    if (window.interact) {
      window.interact('#win-chatroom').draggable({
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

    document.getElementById('room-btn-all')?.addEventListener('click', async () => {
      this.personas.forEach((p) => this.activeRoles.add(p.id));
      this.renderRolesSidebar();
      await this.persistRolesSelection();
    });

    document.getElementById('room-btn-reset')?.addEventListener('click', () => this.resetConversation());
    document.getElementById('room-btn-logs')?.addEventListener('click', () => this.toggleLogsView());
    document.getElementById('room-btn-download-log')?.addEventListener('click', () => this.downloadLogFile());

    document.getElementById('room-btn-cms')?.addEventListener('click', async () => {
      const btn = document.getElementById('room-btn-cms');
      try {
        const res = await fetch('/api/v2/room/archive-cms', { method: 'POST' });
        const data = await res.json();
        if (data.ok && window.GeminiCMS) {
          await window.GeminiCMS.refreshStatus();
        }
        if (btn) {
          btn.textContent = '✓ Enregistré';
          setTimeout(() => (btn.textContent = 'Sauver /cms'), 2000);
        }
      } catch {
        // Ignore
      }
    });

    const form = document.getElementById('room-v2-form');
    const input = document.getElementById('room-v2-input');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return;
      input.value = '';
      await this.sendMessage(val);
    });
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const chatroom = new MultiAgentChatroomV2();
  await chatroom.init();
  window.GeminiChatroom = chatroom;
});