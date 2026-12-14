import express from 'express';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const LOGS_DIR = path.join(DATA_DIR, 'logs');
const CMD_JSON_PATH = path.join(PROJECT_ROOT, 'cmd.json');
const CMS_L2_PATH = path.join(DATA_DIR, 'cms_l2.json');
const ACTIVE_SESSION_PATH = path.join(DATA_DIR, 'chatroom_active.json');
const SESSIONS_ARCHIVE_PATH = path.join(LOGS_DIR, 'sessions_archive.json');

/**
 * Chargement automatique de GROQ_API_KEY depuis .env ou ~/.zsh_config/api_keys.sh
 * si la variable n'est pas déjà présente dans process.env
 */
function resolveGroqApiKey() {
  if (process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()) {
    return process.env.GROQ_API_KEY.trim();
  }

  const candidateFiles = [
    path.join(PROJECT_ROOT, '.env'),
    path.resolve(PROJECT_ROOT, '..', '.env'),
    path.join(process.env.HOME || '', '.zsh_config', 'api_keys.sh'),
    path.join(process.env.HOME || '', '.zshrc')
  ];

  for (const filePath of candidateFiles) {
    try {
      if (!filePath || !fsSync.existsSync(filePath)) continue;
      const content = fsSync.readFileSync(filePath, 'utf-8');
      const match = content.match(/(?:export\s+)?GROQ_API_KEY\s*=\s*["']?([a-zA-Z0-9_-]+)["']?/);
      if (match && match[1]) {
        process.env.GROQ_API_KEY = match[1];
        return match[1];
      }
    } catch {
      // Ignore les fichiers illisibles
    }
  }
  return '';
}

const AGENT_PERSONAS = {
  architecte: {
    id: 'architecte',
    handle: '@architecte',
    name: 'Architecte Système',
    roleTitle: 'Architecture logicielle & Gemini-OS',
    cmdRef: '/ia_role architecte',
    accent: '#38bdf8',
    badge: 'ARCH',
    systemPrompt:
      'Tu es l’Architecte Système de Gemini-OS. Tu réponds directement et précisément à la demande de l’utilisateur (explication, code, rédaction ou conception). Ne parle d’architecture logicielle que si la question porte sur le code ou le système ; sinon réponds pleinement au sujet demandé.'
  },
  auditeur: {
    id: 'auditeur',
    handle: '@auditeur',
    name: 'Auditeur Qualité',
    roleTitle: 'Sécurité, robustesse & conformité',
    cmdRef: '/audit',
    accent: '#f59e0b',
    badge: 'AUDIT',
    systemPrompt:
      'Tu es l’Auditeur Qualité et Sécurité de Gemini-OS. Tu analyses avec rigueur ce que l’utilisateur te soumet (texte, code, idée ou budget), tu relèves les incohérences ou points d’amélioration et tu proposes des solutions concrètes.'
  },
  analyste_rup: {
    id: 'analyste_rup',
    handle: '@analyste_rup',
    name: 'Analyste RUP & CVNU',
    roleTitle: 'Économie circulaire, CVNU & budget',
    cmdRef: '/rup',
    accent: '#10b981',
    badge: 'CVNU',
    systemPrompt:
      'Tu es l’Analyste RUP & CVNU, expert en économie circulaire, fiscalité et Revenu Universel Progressif (barème 750€ à 7500€ sur cycle de 28 jours, Taxe IA 6.8%-10%). Tu rédiges des analyses complètes, structurées et chiffrées adaptées à la demande.'
  },
  redacteur: {
    id: 'redacteur',
    handle: '@redacteur',
    name: 'Rédacteur & Synthèse',
    roleTitle: 'Rédaction longue, articles & comptes-rendus',
    cmdRef: '/article',
    accent: '#a78bfa',
    badge: 'EDIT',
    systemPrompt:
      'Tu es le Rédacteur de Gemini-OS. Tu rédiges des textes complets, structurés, fluides et documentés (articles, essais, synthèses, scripts) en respectant la longueur et le ton demandés par l’utilisateur.'
  }
};

function getTodayDateStr() {
  return new Date().toISOString().slice(0, 10);
}

function getDailyLogPath() {
  return path.join(LOGS_DIR, `chatroom_${getTodayDateStr()}.log`);
}

function createFreshSession(activeRole = 'architecte') {
  const persona = AGENT_PERSONAS[activeRole] || AGENT_PERSONAS.architecte;
  const hasKey = Boolean(resolveGroqApiKey());
  return {
    sessionId: `ROOM-${Date.now()}`,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    activeRoles: [persona.id],
    messages: [
      {
        id: `MSG-WELCOME-${Date.now()}`,
        senderId: persona.id,
        senderName: persona.name,
        handle: persona.handle,
        badge: persona.badge,
        accent: persona.accent,
        engine: hasKey ? 'groq-lpu' : 'no-api-key',
        content: hasKey
          ? `Session prête avec ${persona.name} (${persona.handle}) — Moteur Groq LPU connecté.`
          : `Session ouverte avec ${persona.name} (${persona.handle}). Attention : GROQ_API_KEY n’est pas détectée dans l’environnement du serveur Node.`,
        timestamp: new Date().toISOString()
      }
    ]
  };
}

async function ensureStorage() {
  if (!fsSync.existsSync(DATA_DIR)) {
    await fs.mkdir(DATA_DIR, { recursive: true });
  }
  if (!fsSync.existsSync(LOGS_DIR)) {
    await fs.mkdir(LOGS_DIR, { recursive: true });
  }
  if (!fsSync.existsSync(ACTIVE_SESSION_PATH)) {
    const initial = createFreshSession('architecte');
    await fs.writeFile(ACTIVE_SESSION_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    await appendLogEntry(initial.sessionId, 'SYSTEM', 'Initialisation de la session Chatroom');
  }
}

async function readActiveSession() {
  await ensureStorage();
  try {
    const raw = await fs.readFile(ACTIVE_SESSION_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.messages)) {
      return createFreshSession('architecte');
    }
    return parsed;
  } catch {
    return createFreshSession('architecte');
  }
}

async function saveActiveSession(sessionObj) {
  await ensureStorage();
  sessionObj.updatedAt = new Date().toISOString();
  await fs.writeFile(ACTIVE_SESSION_PATH, JSON.stringify(sessionObj, null, 2), 'utf-8');
}

async function archiveSessionSnapshot(sessionObj, reason = 'reset') {
  await ensureStorage();
  let archives = [];
  if (fsSync.existsSync(SESSIONS_ARCHIVE_PATH)) {
    try {
      archives = JSON.parse(await fs.readFile(SESSIONS_ARCHIVE_PATH, 'utf-8'));
    } catch {
      archives = [];
    }
  }
  archives.unshift({
    ...sessionObj,
    archivedAt: new Date().toISOString(),
    archiveReason: reason
  });
  await fs.writeFile(SESSIONS_ARCHIVE_PATH, JSON.stringify(archives.slice(0, 50), null, 2), 'utf-8');
}

async function appendLogEntry(sessionId, speaker, text) {
  await ensureStorage();
  const ts = new Date().toISOString();
  const cleanText = String(text || '').replace(/\r?\n/g, '\n    ');
  const line = `[${ts}] [${sessionId}] [${speaker}] ${cleanText}\n`;
  await fs.appendFile(getDailyLogPath(), line, 'utf-8');
}

async function loadCmdRegistry() {
  try {
    if (fsSync.existsSync(CMD_JSON_PATH)) {
      const raw = await fs.readFile(CMD_JSON_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      return parsed.commands || parsed || {};
    }
  } catch {
    // Ignore si cmd.json absent
  }
  return {};
}

async function saveSummaryToCmsL2(summaryText, sessionId) {
  let l2List = [];
  if (fsSync.existsSync(CMS_L2_PATH)) {
    try {
      l2List = JSON.parse(await fs.readFile(CMS_L2_PATH, 'utf-8'));
    } catch {
      l2List = [];
    }
  }
  const now = Date.now();
  const entry = {
    id: `L2-ROOM-${String(l2List.length + 1).padStart(2, '0')}`,
    key: `chatroom.session.${sessionId}`,
    value: summaryText.slice(0, 260),
    tier: 'L2_PROJECT',
    hits: 3,
    pinned: true,
    baseScore: 0.9,
    createdAt: now,
    updatedAt: now,
    source: 'chatroom_v2'
  };
  l2List.unshift(entry);
  await fs.writeFile(CMS_L2_PATH, JSON.stringify(l2List.slice(0, 100), null, 2), 'utf-8');
  return entry;
}

/**
 * Appel LLM réel via Groq LPU avec historique dédoublonné et remontée explicite d'erreur
 */
async function generateConversationalReply(persona, previousMessages, currentUserText, cmdContext) {
  const apiKey = resolveGroqApiKey();

  if (!apiKey) {
    return {
      engine: 'error-no-key',
      content: `[Configuration requise] La variable GROQ_API_KEY est absente côté serveur Node.js.\nAjoutez GROQ_API_KEY="gsk_..." dans /Volumes/devOps/projets/gemini-os/build/.env ou lancez le serveur avec : GROQ_API_KEY="gsk_..." node srv.js`
    };
  }

  // On exclut le message de bienvenue système et on prend uniquement les tours précédents (sans le message courant)
  const historyTurns = previousMessages
    .filter((m) => !String(m.id || '').startsWith('MSG-WELCOME-'))
    .slice(-10)
    .map((m) => ({
      role: m.senderId === 'user' ? 'user' : 'assistant',
      content: m.senderId === 'user' ? m.content : `[${m.senderName}]: ${m.content}`
    }));

  const fullSystemPrompt = [
    persona.systemPrompt,
    cmdContext ? `Instruction de commande active : ${cmdContext}` : '',
    'Réponds en français de manière complète, naturelle et structurée. Si l’utilisateur demande un texte long (ex: 1000 mots), développe l’intégralité du texte sans le raccourcir.'
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'qwen/qwen3.8-27b',
        temperature: 0.65,
        max_tokens: 2400,
        messages: [
          { role: 'system', content: fullSystemPrompt },
          ...historyTurns,
          { role: 'user', content: currentUserText }
        ]
      })
    });

    if (!response.ok) {
      const errBody = await response.text();
      return {
        engine: `error-http-${response.status}`,
        content: `[Erreur API Groq HTTP ${response.status}] Impossible de générer la réponse : ${errBody.slice(0, 220)}`
      };
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      return {
        engine: 'error-empty',
        content: '[Erreur API Groq] Réponse vide reçue du modèle.'
      };
    }

    return {
      engine: 'groq-lpu',
      content
    };
  } catch (err) {
    return {
      engine: 'error-network',
      content: `[Erreur Réseau] Échec de connexion à Groq LPU : ${err.message}`
    };
  }
}

const router = express.Router();

router.use(async (_req, res, next) => {
  try {
    await ensureStorage();
    next();
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/state', async (_req, res) => {
  try {
    const session = await readActiveSession();
    const cmdRegistry = await loadCmdRegistry();
    const hasKey = Boolean(resolveGroqApiKey());

    const personas = Object.values(AGENT_PERSONAS).map((p) => {
      const baseCmd = p.cmdRef.split(' ')[0];
      return {
        ...p,
        cmdRole: cmdRegistry[baseCmd]?.role || p.roleTitle
      };
    });

    res.json({
      ok: true,
      groqConnected: hasKey,
      personas,
      session,
      logFile: path.basename(getDailyLogPath())
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/roles', async (req, res) => {
  try {
    const { activeRoles = ['architecte'] } = req.body || {};
    const validRoles = activeRoles.filter((id) => AGENT_PERSONAS[id]);
    const session = await readActiveSession();
    session.activeRoles = validRoles.length > 0 ? validRoles : ['architecte'];
    await saveActiveSession(session);
    await appendLogEntry(session.sessionId, 'SYSTEM', `Rôles actifs : ${session.activeRoles.join(', ')}`);
    res.json({ ok: true, session });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/message', async (req, res) => {
  try {
    const { content = '', activeRoles = null } = req.body || {};
    const text = String(content).trim();
    if (!text) {
      return res.status(400).json({ ok: false, error: 'Message vide.' });
    }

    const session = await readActiveSession();
    if (Array.isArray(activeRoles) && activeRoles.length > 0) {
      const valid = activeRoles.filter((id) => AGENT_PERSONAS[id]);
      if (valid.length > 0) session.activeRoles = valid;
    }

    if (/^\/(reset|clear|new)$/i.test(text)) {
      await archiveSessionSnapshot(session, 'slash_reset');
      await appendLogEntry(session.sessionId, 'SYSTEM', 'Session archivée via commande /reset.');
      const fresh = createFreshSession(session.activeRoles[0] || 'architecte');
      await saveActiveSession(fresh);
      await appendLogEntry(fresh.sessionId, 'SYSTEM', 'Nouvelle session démarrée.');
      return res.json({ ok: true, reset: true, session: fresh, replies: fresh.messages });
    }

    // Copie de l'historique AVANT l'ajout du message courant pour éviter tout doublon dans le prompt LLM
    const previousHistory = [...session.messages];

    const userMsg = {
      id: `MSG-USR-${Date.now()}`,
      senderId: 'user',
      senderName: 'ia-local',
      handle: '@ia-local',
      badge: 'USER',
      accent: '#e2e8f0',
      content: text,
      timestamp: new Date().toISOString()
    };
    session.messages.push(userMsg);
    await saveActiveSession(session); // Sauvegarde immédiate du message utilisateur avant l'appel réseau
    await appendLogEntry(session.sessionId, '@ia-local', text);

    const mentions = (text.match(/@(architecte|auditeur|analyste_rup|redacteur|all)/gi) || []).map((m) =>
      m.slice(1).toLowerCase()
    );

    let targetIds = [];
    if (mentions.includes('all')) {
      targetIds = Object.keys(AGENT_PERSONAS);
    } else if (mentions.length > 0) {
      targetIds = [...new Set(mentions)];
    } else {
      targetIds = session.activeRoles.length > 0 ? session.activeRoles : ['architecte'];
    }

    const cmdRegistry = await loadCmdRegistry();
    const slashCmds = text.match(/\/[a-z0-9_-]+/gi) || [];
    const cmdContext = slashCmds
      .map((c) => (cmdRegistry[c.toLowerCase()] ? `${c}: ${cmdRegistry[c.toLowerCase()].role}` : ''))
      .filter(Boolean)
      .join(' | ');

    const newReplies = [];
    for (const agentId of targetIds) {
      const persona = AGENT_PERSONAS[agentId];
      if (!persona) continue;

      const result = await generateConversationalReply(persona, previousHistory, text, cmdContext);

      const agentMsg = {
        id: `MSG-AGT-${Date.now()}-${agentId}`,
        senderId: persona.id,
        senderName: persona.name,
        handle: persona.handle,
        badge: persona.badge,
        accent: persona.accent,
        engine: result.engine,
        content: result.content,
        timestamp: new Date().toISOString()
      };

      session.messages.push(agentMsg);
      newReplies.push(agentMsg);
      await appendLogEntry(session.sessionId, `${persona.handle} (${result.engine})`, result.content);
    }

    await saveActiveSession(session);

    res.json({
      ok: true,
      session,
      userMessage: userMsg,
      replies: newReplies,
      logFile: path.basename(getDailyLogPath())
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/reset', async (req, res) => {
  try {
    const oldSession = await readActiveSession();
    const keepRole = req.body?.roleId || oldSession.activeRoles?.[0] || 'architecte';

    await archiveSessionSnapshot(oldSession, 'manual_reset');
    await appendLogEntry(
      oldSession.sessionId,
      'SYSTEM',
      `--- FIN DE SESSION (${oldSession.messages.length} messages) — ARCHIVÉE DANS sessions_archive.json ---`
    );

    const freshSession = createFreshSession(keepRole);
    await saveActiveSession(freshSession);
    await appendLogEntry(freshSession.sessionId, 'SYSTEM', `--- NOUVELLE SESSION DÉMARRÉE (Rôle: ${keepRole}) ---`);

    res.json({
      ok: true,
      session: freshSession,
      logFile: path.basename(getDailyLogPath())
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/logs', async (_req, res) => {
  try {
    await ensureStorage();
    const files = (await fs.readdir(LOGS_DIR))
      .filter((f) => f.startsWith('chatroom_') && f.endsWith('.log'))
      .sort()
      .reverse();

    const todayPath = getDailyLogPath();
    const content = fsSync.existsSync(todayPath) ? await fs.readFile(todayPath, 'utf-8') : '(Aucun log aujourd’hui)';

    res.json({
      ok: true,
      currentFile: path.basename(todayPath),
      files,
      content
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/archive-cms', async (_req, res) => {
  try {
    const session = await readActiveSession();
    const userTurns = session.messages.filter((m) => m.senderId === 'user').map((m) => m.content);
    const lastTopic = userTurns[userTurns.length - 1] || 'Session Chatroom';
    const summary = `Session ${session.sessionId} (${session.messages.length} msgs) — Sujet : ${lastTopic}`;
    const entry = await saveSummaryToCmsL2(summary, session.sessionId);
    await appendLogEntry(session.sessionId, 'SYSTEM', `Synthèse poussée vers L2_PROJECT (${entry.id})`);
    res.json({ ok: true, entry });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;