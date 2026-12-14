import express from 'express';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const L2_FILE = path.join(DATA_DIR, 'cms_l2.json');
const L3_FILE = path.join(DATA_DIR, 'cms_l3.json');

// Constantes de fréquences et de décroissance adaptative (Nested Learning / Hope)
const CMS_CONFIG = {
  L1_MAX_ITEMS: 40,
  L2_MAX_ITEMS: 100,
  L3_MAX_ITEMS: 100,
  PROMOTE_L1_TO_L2_MIN_HITS: 3,
  PROMOTE_L1_TO_L2_MIN_SCORE: 0.72,
  PROMOTE_L2_TO_L3_MIN_HITS: 6,
  PROMOTE_L2_TO_L3_MIN_SCORE: 0.88,
  DECAY_LAMBDA_L1: 0.045, // Décroissance rapide (par minute)
  DECAY_LAMBDA_L2: 0.002  // Décroissance lente (par heure)
};

// État volatile haute fréquence L1_SESSION en mémoire vive (par sessionId)
const l1Sessions = new Map();

function getL1Store(sessionId = 'ia-local-default') {
  if (!l1Sessions.has(sessionId)) {
    l1Sessions.set(sessionId, [
      {
        id: 'L1-BOOT-01',
        key: 'session.node',
        value: 'BAVENT-NODE [BN-01] /Users/ia-local/.zshrc',
        tier: 'L1_SESSION',
        hits: 1,
        pinned: false,
        baseScore: 0.78,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'kernel_init'
      }
    ]);
  }
  return l1Sessions.get(sessionId);
}

/**
 * Initialisation garantie du répertoire ./data et des fichiers persistants L2 / L3
 */
async function ensureCmsStorage() {
  if (!fsSync.existsSync(DATA_DIR)) {
    await fs.mkdir(DATA_DIR, { recursive: true });
  }

  if (!fsSync.existsSync(L2_FILE)) {
    const initialL2 = [
      {
        id: 'L2-PRJ-01',
        key: 'project.workspace',
        value: 'gemini-os-v1.1 (/Volumes/devOps/projets/gemini-os)',
        tier: 'L2_PROJECT',
        hits: 4,
        pinned: true,
        baseScore: 0.86,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'architecture_v1.1'
      },
      {
        id: 'L2-PRJ-02',
        key: 'project.registry',
        value: 'cmd.json v2.6.12 (97 commandes / 7 categories)',
        tier: 'L2_PROJECT',
        hits: 3,
        pinned: false,
        baseScore: 0.79,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'cmd_sync'
      }
    ];
    await fs.writeFile(L2_FILE, JSON.stringify(initialL2, null, 2), 'utf-8');
  }

  if (!fsSync.existsSync(L3_FILE)) {
    const initialL3 = [
      {
        id: 'L3-INV-01',
        key: 'profile.identity',
        value: 'ia-local@gemini-os | Architecte IA & Ingenierie Civique',
        tier: 'L3_PROFILE',
        hits: 12,
        pinned: true,
        baseScore: 0.99,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'profile_invariant'
      },
      {
        id: 'L3-INV-02',
        key: 'profile.tui_calibration',
        value: 'Desktop 76 cols / Mobile Termux 48 cols (no double-width emoji borders)',
        tier: 'L3_PROFILE',
        hits: 10,
        pinned: true,
        baseScore: 0.97,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'tui_spec'
      },
      {
        id: 'L3-INV-03',
        key: 'profile.audio_ref',
        value: 'Frequence de reference 432 Hz | Groq LPU llama-3.1-8b-instant',
        tier: 'L3_PROFILE',
        hits: 8,
        pinned: true,
        baseScore: 0.95,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'env_invariant'
      }
    ];
    await fs.writeFile(L3_FILE, JSON.stringify(initialL3, null, 2), 'utf-8');
  }
}

async function readJsonArray(filePath) {
  await ensureCmsStorage();
  const raw = await fs.readFile(filePath, 'utf-8');
  return JSON.parse(raw);
}

async function writeJsonArray(filePath, arr) {
  await ensureCmsStorage();
  await fs.writeFile(filePath, JSON.stringify(arr, null, 2), 'utf-8');
}

/**
 * Calcul dynamique du score de rétention [0.00 .. 1.00]
 */
function computeRetentionScore(entry, now = Date.now()) {
  if (entry.pinned) return 1.0;
  const ageMinutes = Math.max(0, (now - (entry.updatedAt || entry.createdAt)) / 60000);
  const lambda = entry.tier === 'L1_SESSION' ? CMS_CONFIG.DECAY_LAMBDA_L1 : CMS_CONFIG.DECAY_LAMBDA_L2;
  const decayFactor = entry.tier === 'L3_PROFILE' ? 1.0 : Math.exp(-lambda * ageMinutes);
  const hitBoost = Math.min(0.35, (entry.hits - 1) * 0.06);
  const raw = (entry.baseScore || 0.65) * decayFactor + hitBoost;
  return Number(Math.min(0.99, Math.max(0.05, raw)).toFixed(2));
}

function hydrateScores(list, now = Date.now()) {
  return list
    .map((item) => ({
      ...item,
      retention: computeRetentionScore(item, now)
    }))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.retention - a.retention;
    });
}

/**
 * Utilitaires de formatage strict ASCII/UTF-8 Box-Drawing (76c Desktop / 48c Mobile)
 */
function sanitizeAsciiText(str) {
  return String(str || '')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function padLine(content, width) {
  const innerWidth = width - 4; // "║ " + inner + " ║"
  const clean = sanitizeAsciiText(content);
  const clipped = clean.length > innerWidth ? clean.slice(0, innerWidth - 1) + '~' : clean;
  return `║ ${clipped.padEnd(innerWidth, ' ')} ║`;
}

function renderCmsTui(snapshot, cols = 76) {
  const width = cols === 48 ? 48 : 76;
  const borderTop = `╔${'═'.repeat(width - 2)}╗`;
  const borderMid = `╠${'═'.repeat(width - 2)}╣`;
  const borderBot = `╚${'═'.repeat(width - 2)}╝`;

  const lines = [
    borderTop,
    padLine(`GEMINI-OS :: CONTINUUM MEMORY SYSTEM (/cms) [${width}c]`, width),
    padLine(`Session: ${snapshot.sessionId} | Sync: ${new Date().toISOString().slice(11, 19)} UTC`, width),
    borderMid
  ];

  if (snapshot.lastActionMessage) {
    lines.push(padLine(`> ACTION: ${snapshot.lastActionMessage}`, width));
    lines.push(borderMid);
  }

  const tiers = [
    { label: 'L1_SESSION (Haute Frequence / Volatile)', items: snapshot.L1_SESSION },
    { label: 'L2_PROJECT (Persiste data/cms_l2.json)', items: snapshot.L2_PROJECT },
    { label: 'L3_PROFILE (Invariants data/cms_l3.json)', items: snapshot.L3_PROFILE }
  ];

  for (const t of tiers) {
    const pinnedCount = t.items.filter((i) => i.pinned).length;
    lines.push(padLine(`[${t.label}] (${t.items.length} actifs | ${pinnedCount} pin)`, width));
    if (t.items.length === 0) {
      lines.push(padLine('  (aucune entree active)', width));
    } else {
      const previewLimit = width === 48 ? 3 : 4;
      for (const item of t.items.slice(0, previewLimit)) {
        const pinTag = item.pinned ? '[PIN]' : `[${item.retention.toFixed(2)}]`;
        lines.push(padLine(`  ${pinTag} ${item.id} | ${item.key}: ${item.value}`, width));
      }
      if (t.items.length > previewLimit) {
        lines.push(padLine(`  ... +${t.items.length - previewLimit} autre(s) entree(s)`, width));
      }
    }
    lines.push(borderMid);
  }

  lines.push(padLine('Cmds: /cms status | pin <id> | unpin <id> | purge | consolidate', width));
  lines.push(borderBot);
  lines.push('ia-local@gemini-os:~$');

  return lines.join('\n');
}

/**
 * Opérations métier CMS partagées entre l'API REST et le parseur de commande /cms
 */
async function getFullSnapshot(sessionId, lastActionMessage = null) {
  const now = Date.now();
  const l1 = hydrateScores(getL1Store(sessionId), now);
  const l2 = hydrateScores(await readJsonArray(L2_FILE), now);
  const l3 = hydrateScores(await readJsonArray(L3_FILE), now);

  return {
    sessionId,
    timestamp: new Date(now).toISOString(),
    lastActionMessage,
    metrics: {
      l1Count: l1.length,
      l2Count: l2.length,
      l3Count: l3.length,
      totalPinned: [...l1, ...l2, ...l3].filter((x) => x.pinned).length
    },
    L1_SESSION: l1,
    L2_PROJECT: l2,
    L3_PROFILE: l3
  };
}

async function ingestSignal(sessionId, { key, value, tier = 'L1_SESSION', source = 'runtime', pin = false }) {
  if (!key || value === undefined) throw new Error('Champs key et value obligatoires.');
  const now = Date.now();
  const cleanKey = String(key).trim();
  const cleanVal = String(value).trim();

  if (tier === 'L3_PROFILE') {
    const l3 = await readJsonArray(L3_FILE);
    const existing = l3.find((x) => x.key === cleanKey);
    if (existing) {
      existing.value = cleanVal;
      existing.hits += 1;
      existing.updatedAt = now;
      if (pin) existing.pinned = true;
    } else {
      l3.unshift({
        id: `L3-${String(l3.length + 1).padStart(2, '0')}-${Math.floor(Math.random() * 90 + 10)}`,
        key: cleanKey,
        value: cleanVal,
        tier: 'L3_PROFILE',
        hits: 1,
        pinned: Boolean(pin),
        baseScore: 0.92,
        createdAt: now,
        updatedAt: now,
        source
      });
    }
    await writeJsonArray(L3_FILE, l3.slice(0, CMS_CONFIG.L3_MAX_ITEMS));
    return `Entree enregistree dans L3_PROFILE (${cleanKey})`;
  }

  if (tier === 'L2_PROJECT') {
    const l2 = await readJsonArray(L2_FILE);
    const existing = l2.find((x) => x.key === cleanKey);
    if (existing) {
      existing.value = cleanVal;
      existing.hits += 1;
      existing.updatedAt = now;
      if (pin) existing.pinned = true;
    } else {
      l2.unshift({
        id: `L2-${String(l2.length + 1).padStart(2, '0')}-${Math.floor(Math.random() * 90 + 10)}`,
        key: cleanKey,
        value: cleanVal,
        tier: 'L2_PROJECT',
        hits: 1,
        pinned: Boolean(pin),
        baseScore: 0.80,
        createdAt: now,
        updatedAt: now,
        source
      });
    }
    await writeJsonArray(L2_FILE, l2.slice(0, CMS_CONFIG.L2_MAX_ITEMS));
    return `Entree enregistree dans L2_PROJECT (${cleanKey})`;
  }

  // Par défaut : L1_SESSION (haute fréquence)
  const l1 = getL1Store(sessionId);
  const existing = l1.find((x) => x.key === cleanKey);
  if (existing) {
    existing.value = cleanVal;
    existing.hits += 1;
    existing.updatedAt = now;
    if (pin) existing.pinned = true;
  } else {
    l1.unshift({
      id: `L1-${String(l1.length + 1).padStart(2, '0')}-${Math.floor(Math.random() * 90 + 10)}`,
      key: cleanKey,
      value: cleanVal,
      tier: 'L1_SESSION',
      hits: 1,
      pinned: Boolean(pin),
      baseScore: 0.70,
      createdAt: now,
      updatedAt: now,
      source
    });
  }
  if (l1.length > CMS_CONFIG.L1_MAX_ITEMS) {
    l1.splice(CMS_CONFIG.L1_MAX_ITEMS);
  }
  return `Signal pousse dans L1_SESSION (${cleanKey})`;
}

async function togglePinEntry(sessionId, targetIdentifier, shouldPin = true) {
  const needle = String(targetIdentifier || '').trim();
  if (!needle) throw new Error('Identifiant ou cle manquant pour pin/unpin.');

  // 1. Recherche dans L1_SESSION
  const l1 = getL1Store(sessionId);
  const itemL1 = l1.find((x) => x.id === needle || x.key === needle);
  if (itemL1) {
    itemL1.pinned = shouldPin;
    itemL1.updatedAt = Date.now();
    return `${shouldPin ? 'Epingle' : 'Desepingle'} dans L1_SESSION : ${itemL1.id} (${itemL1.key})`;
  }

  // 2. Recherche dans L2_PROJECT
  const l2 = await readJsonArray(L2_FILE);
  const itemL2 = l2.find((x) => x.id === needle || x.key === needle);
  if (itemL2) {
    itemL2.pinned = shouldPin;
    itemL2.updatedAt = Date.now();
    await writeJsonArray(L2_FILE, l2);
    return `${shouldPin ? 'Epingle' : 'Desepingle'} dans L2_PROJECT : ${itemL2.id} (${itemL2.key})`;
  }

  // 3. Recherche dans L3_PROFILE
  const l3 = await readJsonArray(L3_FILE);
  const itemL3 = l3.find((x) => x.id === needle || x.key === needle);
  if (itemL3) {
    itemL3.pinned = shouldPin;
    itemL3.updatedAt = Date.now();
    await writeJsonArray(L3_FILE, l3);
    return `${shouldPin ? 'Epingle' : 'Desepingle'} dans L3_PROFILE : ${itemL3.id} (${itemL3.key})`;
  }

  throw new Error(`Entree introuvable : "${needle}"`);
}

async function purgeEntries(sessionId, scope = 'session') {
  const l1 = getL1Store(sessionId);
  const beforeL1 = l1.length;
  const keptL1 = l1.filter((x) => x.pinned);
  l1Sessions.set(sessionId, keptL1);
  let purgedCount = beforeL1 - keptL1.length;

  if (scope === 'all') {
    const l2 = await readJsonArray(L2_FILE);
    const keptL2 = l2.filter((x) => x.pinned);
    purgedCount += l2.length - keptL2.length;
    await writeJsonArray(L2_FILE, keptL2);
  }

  return `Purge (${scope}) terminee : ${purgedCount} entree(s) non epinglee(s) supprimee(s).`;
}

async function consolidateHierarchy(sessionId) {
  const now = Date.now();
  const l1 = getL1Store(sessionId);
  const l2 = await readJsonArray(L2_FILE);
  const l3 = await readJsonArray(L3_FILE);

  let promotedL1toL2 = 0;
  let promotedL2toL3 = 0;

  // 1. Promotion L1_SESSION -> L2_PROJECT (épinglés ou hits >= 3 ou score >= 0.72)
  const remainingL1 = [];
  for (const item of l1) {
    const score = computeRetentionScore(item, now);
    if (item.pinned || item.hits >= CMS_CONFIG.PROMOTE_L1_TO_L2_MIN_HITS || score >= CMS_CONFIG.PROMOTE_L1_TO_L2_MIN_SCORE) {
      const existingL2 = l2.find((x) => x.key === item.key);
      if (existingL2) {
        existingL2.value = item.value;
        existingL2.hits += item.hits;
        existingL2.updatedAt = now;
        if (item.pinned) existingL2.pinned = true;
      } else {
        l2.unshift({
          ...item,
          id: item.id.replace(/^L1-/, 'L2-'),
          tier: 'L2_PROJECT',
          baseScore: Math.max(0.80, score),
          updatedAt: now
        });
      }
      promotedL1toL2 += 1;
    } else {
      remainingL1.push(item);
    }
  }
  l1Sessions.set(sessionId, remainingL1);

  // 2. Promotion L2_PROJECT -> L3_PROFILE (hits >= 6 ou score >= 0.88 et épinglé)
  const remainingL2 = [];
  for (const item of l2) {
    const score = computeRetentionScore(item, now);
    if ((item.pinned && item.hits >= 4) || item.hits >= CMS_CONFIG.PROMOTE_L2_TO_L3_MIN_HITS || score >= CMS_CONFIG.PROMOTE_L2_TO_L3_MIN_SCORE) {
      const existingL3 = l3.find((x) => x.key === item.key);
      if (existingL3) {
        existingL3.value = item.value;
        existingL3.hits += item.hits;
        existingL3.updatedAt = now;
      } else {
        l3.unshift({
          ...item,
          id: item.id.replace(/^L2-/, 'L3-'),
          tier: 'L3_PROFILE',
          pinned: true,
          baseScore: 0.94,
          updatedAt: now
        });
      }
      promotedL2toL3 += 1;
    } else {
      remainingL2.push(item);
    }
  }

  await writeJsonArray(L2_FILE, remainingL2.slice(0, CMS_CONFIG.L2_MAX_ITEMS));
  await writeJsonArray(L3_FILE, l3.slice(0, CMS_CONFIG.L3_MAX_ITEMS));

  return `Consolidation achevee : ${promotedL1toL2} (L1->L2), ${promotedL2toL3} (L2->L3).`;
}

const router = express.Router();

router.use(async (req, res, next) => {
  try {
    await ensureCmsStorage();
    req.cmsSessionId = req.headers['x-session-id'] || req.body?.sessionId || req.query?.sessionId || 'ia-local-default';
    next();
  } catch (err) {
    res.status(500).json({ ok: false, error: `Erreur stockage CMS: ${err.message}` });
  }
});

/**
 * GET /api/v2/cms/status
 */
router.get('/status', async (req, res) => {
  try {
    const snapshot = await getFullSnapshot(req.cmsSessionId);
    res.json({ ok: true, snapshot });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/v2/cms/ingest
 */
router.post('/ingest', async (req, res) => {
  try {
    const msg = await ingestSignal(req.cmsSessionId, req.body || {});
    const snapshot = await getFullSnapshot(req.cmsSessionId, msg);
    res.json({ ok: true, message: msg, snapshot });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/v2/cms/pin
 */
router.post('/pin', async (req, res) => {
  try {
    const { target, pin = true } = req.body || {};
    const msg = await togglePinEntry(req.cmsSessionId, target, Boolean(pin));
    const snapshot = await getFullSnapshot(req.cmsSessionId, msg);
    res.json({ ok: true, message: msg, snapshot });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/v2/cms/purge
 */
router.post('/purge', async (req, res) => {
  try {
    const { scope = 'session' } = req.body || {};
    const msg = await purgeEntries(req.cmsSessionId, scope);
    const snapshot = await getFullSnapshot(req.cmsSessionId, msg);
    res.json({ ok: true, message: msg, snapshot });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/v2/cms/consolidate
 */
router.post('/consolidate', async (req, res) => {
  try {
    const msg = await consolidateHierarchy(req.cmsSessionId);
    const snapshot = await getFullSnapshot(req.cmsSessionId, msg);
    res.json({ ok: true, message: msg, snapshot });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/v2/cms/exec
 * Parseur et exécuteur direct de la commande /cms de cmd.json
 * Syntaxe : /cms [status | pin <id|key> | unpin <id|key> | purge [--session|--all] | consolidate | set <key> <value>] [--mobile] [--json]
 */
router.post('/exec', async (req, res) => {
  const { input = '' } = req.body || {};
  const tokens = input.trim().split(/\s+/);
  const isJson = tokens.includes('--json');
  const isMobile = tokens.includes('--mobile');
  const cleanTokens = tokens.filter((t) => t !== '--json' && t !== '--mobile' && t !== '/cms');
  const subCmd = (cleanTokens[0] || 'status').toLowerCase();

  try {
    let actionMsg = null;

    if (subCmd === 'pin') {
      actionMsg = await togglePinEntry(req.cmsSessionId, cleanTokens[1], true);
    } else if (subCmd === 'unpin') {
      actionMsg = await togglePinEntry(req.cmsSessionId, cleanTokens[1], false);
    } else if (subCmd === 'purge') {
      const scope = cleanTokens.includes('--all') ? 'all' : 'session';
      actionMsg = await purgeEntries(req.cmsSessionId, scope);
    } else if (subCmd === 'consolidate') {
      actionMsg = await consolidateHierarchy(req.cmsSessionId);
    } else if (subCmd === 'set' || subCmd === 'add') {
      const key = cleanTokens[1];
      const val = cleanTokens.slice(2).join(' ');
      actionMsg = await ingestSignal(req.cmsSessionId, { key, value: val, tier: 'L1_SESSION', source: 'cli_cms' });
    } else if (subCmd !== 'status') {
      actionMsg = `Sous-commande inconnue (${subCmd}) — affichage du statut courant.`;
    }

    const snapshot = await getFullSnapshot(req.cmsSessionId, actionMsg);
    const tui = renderCmsTui(snapshot, isMobile ? 48 : 76);

    return res.json({
      ok: true,
      format: isJson ? 'json' : 'tui',
      snapshot,
      output: isJson ? JSON.stringify(snapshot, null, 2) : tui
    });
  } catch (err) {
    const snapshot = await getFullSnapshot(req.cmsSessionId, `ERREUR: ${err.message}`);
    const tui = renderCmsTui(snapshot, isMobile ? 48 : 76);
    return res.json({
      ok: true,
      format: isJson ? 'json' : 'tui',
      snapshot,
      output: isJson ? JSON.stringify({ error: err.message, snapshot }, null, 2) : tui
    });
  }
});

export default router;