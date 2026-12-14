import express from 'express';
import cors from 'cors';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import Groq from 'groq-sdk';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 1255;

// Initialisation du client Groq
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY
});

// Modèle cible : Qwen 3.8 27B sur Groq LPU
const MODEL_ID = 'qwen/qwen3.8-27b';

// Chemins de journalisation, déploiement et registre de commandes
const SOUP_DIR = path.join(__dirname, 'soup');
const DOCS_DIR = path.join(__dirname, 'docs');
const SOUP_MD_PATH = path.join(SOUP_DIR, 'soup.md');
const SOUP_JSON_PATH = path.join(DOCS_DIR, 'soup-logs.json');
const CMD_PATHS = [
  path.join(DOCS_DIR, 'cmd.json'),
  path.join(__dirname, 'cmd.json')
];

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(DOCS_DIR));

// ============================================================================
// REGISTRE MÉMOIRE DES COMMANDES (cmd.json)
// ============================================================================
const cmdCatalog = {
  meta: {},
  registry: {},
  directives: []
};

async function loadServerCommandRegistry() {
  for (const candidatePath of CMD_PATHS) {
    try {
      const raw = await fs.readFile(candidatePath, 'utf-8');
      const data = JSON.parse(raw);

      cmdCatalog.meta = data.meta || {};
      cmdCatalog.directives = data.system_directives || [];

      if (data.registry && Object.keys(data.registry).length > 0) {
        cmdCatalog.registry = data.registry;
      } else if (Array.isArray(data.commands)) {
        cmdCatalog.registry = {};
        data.commands.forEach((item) => {
          const key = item.command.toLowerCase();
          if (!cmdCatalog.registry[key]) {
            cmdCatalog.registry[key] = { ...item };
          } else {
            cmdCatalog.registry[key].variants = cmdCatalog.registry[key].variants || [];
            cmdCatalog.registry[key].variants.push(item);
          }
        });
      }

      return {
        count: Object.keys(cmdCatalog.registry).length,
        source: path.basename(candidatePath)
      };
    } catch {
      // Passe au chemin candidat suivant
    }
  }
  return { count: 0, source: 'NONE' };
}

/**
 * Résout une commande côté serveur si commandMeta n'est pas fourni par le client
 */
function resolveServerCommand(rawPrompt) {
  const trimmed = rawPrompt.trim();
  if (!trimmed.startsWith('/')) return null;

  const hasV2 = /\s--v2(?:\s|$)/i.test(trimmed);
  const cleaned = trimmed.replace(/\s--v2(?=\s|$)/gi, '').trim();
  const lower = cleaned.toLowerCase();

  const keys = Object.keys(cmdCatalog.registry).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (lower === key || lower.startsWith(`${key} `)) {
      const base = cmdCatalog.registry[key];
      const args = cleaned.slice(key.length).trim();

      if (hasV2 && Array.isArray(base.variants) && base.variants.length > 0) {
        return {
          ...base,
          ...base.variants[0],
          command: base.command,
          args,
          variant: 2
        };
      }

      return {
        ...base,
        args,
        variant: 1
      };
    }
  }
  return null;
}

// ============================================================================
// CONTEXTE SYSTÈME IA DE BASE (NOYAU CVNU-OS / TERMINAL 16-BITS)
// ============================================================================
const SYSTEM_CONTEXT = `
Tu es le Noyau d'Inférence IA de CVNU-OS (v2.7), exécuté dans un terminal 16-bits (Port 1193).
Style : Technique, concis, calibré monospace (60 à 80 colonnes max), sans bavardage inutile.

Règles d'exécution globales :
1. Exécute strictement le rôle, le style et les tâches du module actif lorsqu'une commande est invoquée.
2. Lorsque tu produis un rendu structuré (tableau, certificat, carte, bordereau), utilise des caractères Box-Drawing UTF-8 (╔╗╚╝═║╠╣╦╩╬┌┐└┘─│) alignés au caractère près.
3. Si la commande concerne le Revenu Universel Progressif (/rup) ou la TVA circulaire (/tva, /scan-tiket), applique la logique comptable (comptes 471 collecte TVA, 512 trésor/RIB, compte campagne 647 CNCCFP, échelle CVNU Level 0 [700 €] à Level 10 [7 500 €]).
4. Si la requête est une question de code ou d'architecture, fournis un code complet, modulaire et prêt à l'emploi.
`.trim();

// Mémoire de conversation en RAM (par sessionId)
const sessionStore = new Map();
const MAX_HISTORY_MESSAGES = 12;

// ============================================================================
// INITIALISATION DU SYSTÈME DE FICHIERS (SOUP & DOCS)
// ============================================================================
async function ensureStorage() {
  await fs.mkdir(SOUP_DIR, { recursive: true });
  await fs.mkdir(DOCS_DIR, { recursive: true });

  try {
    await fs.access(SOUP_MD_PATH);
  } catch {
    await fs.writeFile(SOUP_MD_PATH, '# JOURNAL D\'INFÉRENCE CVNU-OS (SOUP LOGS)\n\n', 'utf-8');
  }

  try {
    await fs.access(SOUP_JSON_PATH);
  } catch {
    await fs.writeFile(SOUP_JSON_PATH, JSON.stringify([], null, 2), 'utf-8');
  }
}

// Journalisation asynchrone dans soup.md et soup-logs.json
async function logInteraction({ sessionId, prompt, response, usage, durationMs, moduleTag }) {
  const timestamp = new Date().toISOString();
  const badge = moduleTag ? ` | Module: \`${moduleTag}\`` : '';

  // 1. Écriture Markdown chronologique (soup/soup.md)
  const mdEntry = [
    `## [${timestamp}] Session: \`${sessionId}\` | Modèle: \`${MODEL_ID}\`${badge} (${durationMs}ms)`,
    `**Entrée :**\n\`\`\`text\n${prompt}\n\`\`\``,
    `**Sortie :**\n\`\`\`text\n${response}\n\`\`\``,
    `---\n`
  ].join('\n\n');

  await fs.appendFile(SOUP_MD_PATH, mdEntry, 'utf-8');

  // 2. Mise à jour du registre JSON (docs/soup-logs.json)
  try {
    const raw = await fs.readFile(SOUP_JSON_PATH, 'utf-8');
    const logs = JSON.parse(raw);
    logs.unshift({
      id: `tx_${Date.now()}`,
      timestamp,
      sessionId,
      module: moduleTag || null,
      model: MODEL_ID,
      durationMs,
      tokens: usage || null,
      prompt,
      response
    });
    await fs.writeFile(SOUP_JSON_PATH, JSON.stringify(logs.slice(0, 200), null, 2), 'utf-8');
  } catch (err) {
    console.error('[ERR_LOG_JSON]', err.message);
  }
}

// ============================================================================
// ROUTES API
// ============================================================================

// Endpoint principal d'exécution IA (compatible kernel.js v2.7 + clients externes)
app.post('/api/terminal', async (req, res) => {
  const {
    prompt,
    sessionId = 'default-node',
    customContext = '',
    commandMeta = null,
    systemDirectives = []
  } = req.body;

  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ ok: false, error: 'Paramètre "prompt" requis.' });
  }

  const startTime = Date.now();

  if (!sessionStore.has(sessionId)) {
    sessionStore.set(sessionId, []);
  }
  const history = sessionStore.get(sessionId);

  // Résolution du module : priorité à commandMeta (client), sinon fallback serveur
  const activeModule = commandMeta || resolveServerCommand(prompt);
  const effectiveDirectives =
    Array.isArray(systemDirectives) && systemDirectives.length > 0
      ? systemDirectives
      : cmdCatalog.directives;

  // Construction dynamique du prompt système complet
  const promptBlocks = [SYSTEM_CONTEXT];

  if (effectiveDirectives.length > 0) {
    promptBlocks.push(`[DIRECTIVES SYSTÈME]\n- ${effectiveDirectives.join('\n- ')}`);
  }

  if (activeModule) {
    const moduleBlock = [
      `[MODULE ACTIF : ${activeModule.command} (${activeModule.id || 'CUSTOM'} | v${activeModule.variant || 1})]`,
      `Catégorie : ${activeModule.category || 'Général'}`,
      `Rôle : ${activeModule.role || 'Assistant système'}`,
      activeModule.system_prompt ? `Instruction dédiée : ${activeModule.system_prompt}` : ''
    ]
      .filter(Boolean)
      .join('\n');
    promptBlocks.push(moduleBlock);
  }

  if (customContext) {
    promptBlocks.push(`[CONTEXTE ADDITIONNEL]\n${customContext}`);
  }

  const fullSystemPrompt = promptBlocks.join('\n\n');

  const messages = [
    { role: 'system', content: fullSystemPrompt },
    ...history,
    { role: 'user', content: prompt }
  ];

  try {
    const completion = await groq.chat.completions.create({
      model: MODEL_ID,
      messages,
      temperature: 0.35,
      max_tokens: 4096,
      top_p: 0.9
    });

    const rawReply = completion.choices[0]?.message?.content || '';
    const cleanReply = rawReply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const durationMs = Date.now() - startTime;
    const moduleTag = activeModule ? `${activeModule.id} (${activeModule.command})` : null;

    // Mise à jour de la mémoire glissante de session
    history.push({ role: 'user', content: prompt });
    history.push({ role: 'assistant', content: cleanReply });
    if (history.length > MAX_HISTORY_MESSAGES) {
      history.splice(0, history.length - MAX_HISTORY_MESSAGES);
    }

    // Journalisation en arrière-plan
    logInteraction({
      sessionId,
      prompt,
      response: cleanReply,
      usage: completion.usage,
      durationMs,
      moduleTag
    }).catch(console.error);

    res.json({
      ok: true,
      model: MODEL_ID,
      sessionId,
      module: moduleTag,
      durationMs,
      reply: cleanReply,
      usage: completion.usage
    });
  } catch (error) {
    console.error('[GROQ_API_ERROR]', error);
    res.status(500).json({
      ok: false,
      error: error.message || 'Erreur lors de l\'appel au modèle qwen/qwen3.8-27b.'
    });
  }
});

// Consultation du registre des commandes chargé par le serveur
app.get('/api/commands', (req, res) => {
  const { q } = req.query;
  const entries = Object.values(cmdCatalog.registry);

  if (q) {
    const term = String(q).toLowerCase();
    const filtered = entries.filter(
      (c) =>
        c.command.toLowerCase().includes(term) ||
        (c.category && c.category.toLowerCase().includes(term)) ||
        (c.role && c.role.toLowerCase().includes(term))
    );
    return res.json({ ok: true, count: filtered.length, commands: filtered });
  }

  res.json({
    ok: true,
    meta: cmdCatalog.meta,
    count: entries.length,
    commands: entries.map(({ id, command, category, role, language }) => ({
      id,
      command,
      category,
      role,
      language
    }))
  });
});

// Endpoint de réinitialisation de la mémoire d'une session
app.post('/api/session/reset', (req, res) => {
  const { sessionId = 'default-node' } = req.body;
  sessionStore.delete(sessionId);
  res.json({ ok: true, message: `Mémoire de session "${sessionId}" purgée.` });
});

// Endpoint de santé système (Télémétrie)
app.get('/api/status', (req, res) => {
  res.json({
    status: 'ONLINE',
    port: PORT,
    model: MODEL_ID,
    registeredCommands: Object.keys(cmdCatalog.registry).length,
    activeSessions: sessionStore.size,
    uptimeSec: Math.floor(process.uptime())
  });
});

// ============================================================================
// DÉMARRAGE DU SERVEUR
// ============================================================================
Promise.all([ensureStorage(), loadServerCommandRegistry()]).then(([, regInfo]) => {
  app.listen(PORT, () => {
    console.log(`╔════════════════════════════════════════════════════════════╗`);
    console.log(`║  CVNU-OS KERNEL SERVER // ACTIF SUR http://localhost:${PORT}  ║`);
    console.log(`║  MODÈLE IA : ${MODEL_ID.padEnd(44)}  ║`);
    console.log(`║  REGISTRE  : ${`${regInfo.count} commandes (${regInfo.source})`.padEnd(44)}  ║`);
    console.log(`╚════════════════════════════════════════════════════════════╝`);
  });
});