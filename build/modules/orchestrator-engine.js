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
const ORCHESTRATOR_RUNS_PATH = path.join(DATA_DIR, 'orchestrator_runs.json');

function resolveGroqApiKey() {
  if (process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()) {
    return process.env.GROQ_API_KEY.trim();
  }
  const candidates = [
    path.join(PROJECT_ROOT, '.env'),
    path.resolve(PROJECT_ROOT, '..', '.env'),
    path.join(process.env.HOME || '', '.zsh_config', 'api_keys.sh'),
    path.join(process.env.HOME || '', '.zshrc')
  ];
  for (const fp of candidates) {
    try {
      if (!fp || !fsSync.existsSync(fp)) continue;
      const raw = fsSync.readFileSync(fp, 'utf-8');
      const m = raw.match(/(?:export\s+)?GROQ_API_KEY\s*=\s*["']?([a-zA-Z0-9_-]+)["']?/);
      if (m && m[1]) {
        process.env.GROQ_API_KEY = m[1];
        return m[1];
      }
    } catch {
      // Ignore
    }
  }
  return '';
}

const AGENT_NODES = {
  architecte: {
    id: 'architecte',
    name: 'Architecte Système',
    handle: '@architecte',
    badge: 'ARCH',
    accent: '#38bdf8',
    roleDesc: 'Structure le plan, l’architecture technique et les étapes d’exécution.',
    systemPrompt:
      'Tu es l’Architecte Système dans un pipeline multi-agents Gemini-OS. Ton rôle est de poser la structure, le plan d’action et les choix techniques en t’appuyant sur l’objectif et les étapes précédentes.'
  },
  analyste_rup: {
    id: 'analyste_rup',
    name: 'Analyste RUP & CVNU',
    handle: '@analyste_rup',
    badge: 'CVNU',
    accent: '#10b981',
    roleDesc: 'Évalue l’impact économique, les métriques CVNU (750€-7500€, cycle 28j) et les ressources.',
    systemPrompt:
      'Tu es l’Analyste RUP & CVNU dans un pipeline multi-agents. Tu enrichis la proposition précédente avec des métriques économiques, un chiffrage cohérent (cycle 28 jours, Taxe IA 6.8%-10%) et des critères de viabilité.'
  },
  auditeur: {
    id: 'auditeur',
    name: 'Auditeur Qualité',
    handle: '@auditeur',
    badge: 'AUDIT',
    accent: '#f59e0b',
    roleDesc: 'Vérifie la robustesse, les failles, les biais et impose des garde-fous.',
    systemPrompt:
      'Tu es l’Auditeur Qualité & Sécurité dans un pipeline multi-agents. Tu relis critiquement les contributions précédentes, tu identifies les angles morts ou risques et tu proposes des corrections concrètes.'
  },
  redacteur: {
    id: 'redacteur',
    name: 'Rédacteur & Synthèse',
    handle: '@redacteur',
    badge: 'EDIT',
    accent: '#a78bfa',
    roleDesc: 'Consolide toutes les contributions en un livrable final clair et actionnable.',
    systemPrompt:
      'Tu es le Rédacteur & Synthétiseur final du pipeline multi-agents. À partir de l’objectif initial et de toutes les contributions des agents précédents, rédige le livrable final complet, propre, structuré et directement exploitable.'
  }
};

const WORKFLOW_MODES = {
  pipeline: {
    id: 'pipeline',
    label: 'Pipeline Séquentiel (Hand-off)',
    description: 'Chaque agent reçoit la sortie de l’agent précédent et l’enrichit jusqu’à la synthèse finale.',
    defaultOrder: ['architecte', 'analyste_rup', 'auditeur', 'redacteur']
  },
  debate: {
    id: 'debate',
    label: 'Débat Contradictoire + Arbitrage',
    description: 'L’Architecte et l’Analyste proposent, l’Auditeur challenge, le Rédacteur arbitre et synthétise.',
    defaultOrder: ['architecte', 'analyste_rup', 'auditeur', 'redacteur']
  },
  express: {
    id: 'express',
    label: 'Duo Express (Conception + Rédaction)',
    description: 'Exécution rapide en 2 passes : cadrage technique puis rédaction finale.',
    defaultOrder: ['architecte', 'redacteur']
  }
};

async function ensureStorage() {
  if (!fsSync.existsSync(DATA_DIR)) await fs.mkdir(DATA_DIR, { recursive: true });
  if (!fsSync.existsSync(LOGS_DIR)) await fs.mkdir(LOGS_DIR, { recursive: true });
  if (!fsSync.existsSync(ORCHESTRATOR_RUNS_PATH)) {
    await fs.writeFile(ORCHESTRATOR_RUNS_PATH, JSON.stringify([], null, 2), 'utf-8');
  }
}

async function appendOrchestratorLog(runId, line) {
  await ensureStorage();
  const dateStr = new Date().toISOString().slice(0, 10);
  const logPath = path.join(LOGS_DIR, `orchestrator_${dateStr}.log`);
  const ts = new Date().toISOString();
  await fs.appendFile(logPath, `[${ts}] [${runId}] ${line}\n`, 'utf-8');
}

async function saveRunToHistory(runObj) {
  await ensureStorage();
  let runs = [];
  try {
    runs = JSON.parse(await fs.readFile(ORCHESTRATOR_RUNS_PATH, 'utf-8'));
  } catch {
    runs = [];
  }
  runs.unshift(runObj);
  await fs.writeFile(ORCHESTRATOR_RUNS_PATH, JSON.stringify(runs.slice(0, 30), null, 2), 'utf-8');
}

async function persistFinalOutputToL2(runObj) {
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
    id: `L2-ORCH-${String(l2List.length + 1).padStart(2, '0')}`,
    key: `orchestrator.run.${runObj.runId}`,
    value: `[${runObj.mode}] ${runObj.goal.slice(0, 90)} -> ${runObj.finalOutput.slice(0, 160)}`,
    tier: 'L2_PROJECT',
    hits: 4,
    pinned: true,
    baseScore: 0.92,
    createdAt: now,
    updatedAt: now,
    source: 'multi_agent_orchestrator'
  };
  l2List.unshift(entry);
  await fs.writeFile(CMS_L2_PATH, JSON.stringify(l2List.slice(0, 100), null, 2), 'utf-8');
  return entry;
}

async function loadCmdContext(goalText) {
  try {
    if (!fsSync.existsSync(CMD_JSON_PATH)) return '';
    const parsed = JSON.parse(await fs.readFile(CMD_JSON_PATH, 'utf-8'));
    const cmds = parsed.commands || parsed || {};
    const slashMatches = goalText.match(/\/[a-z0-9_-]+/gi) || [];
    return slashMatches
      .map((c) => (cmds[c.toLowerCase()] ? `${c} : ${cmds[c.toLowerCase()].role}` : ''))
      .filter(Boolean)
      .join(' | ');
  } catch {
    return '';
  }
}

/**
 * Exécute un nœud agent individuel en lui injectant le contexte accumulé des étapes précédentes
 */
async function executeAgentStep({ agent, stepIndex, totalSteps, goal, mode, accumulatedContext, cmdContext }) {
  const apiKey = resolveGroqApiKey();
  const startedAt = Date.now();

  const handoffPrompt = [
    `OBJECTIF GLOBAL DU WORKFLOW : ${goal}`,
    `TOPOLOGIE : ${WORKFLOW_MODES[mode]?.label || mode} (Étape ${stepIndex + 1}/${totalSteps})`,
    cmdContext ? `COMMANDES GEMINI-OS DÉTECTÉES : ${cmdContext}` : '',
    accumulatedContext
      ? `\n--- CONTRIBUTIONS DES AGENTS PRÉCÉDENTS ---\n${accumulatedContext}\n-------------------------------------------`
      : '\nTu es le premier agent à intervenir sur cet objectif.',
    `\nTa mission (${agent.name}) : ${agent.roleDesc} Produis une contribution claire, structurée et directement utile pour l’étape suivante.`
  ]
    .filter(Boolean)
    .join('\n');

  if (!apiKey) {
    return {
      step: stepIndex + 1,
      agentId: agent.id,
      agentName: agent.name,
      handle: agent.handle,
      badge: agent.badge,
      accent: agent.accent,
      durationMs: Date.now() - startedAt,
      engine: 'error-no-key',
      output: `[GROQ_API_KEY manquante] Configurez GROQ_API_KEY dans .env pour exécuter l'étape ${stepIndex + 1} (${agent.name}).`
    };
  }

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: mode === 'debate' ? 0.7 : 0.45,
        max_tokens: stepIndex === totalSteps - 1 ? 1800 : 850,
        messages: [
          { role: 'system', content: agent.systemPrompt },
          { role: 'user', content: handoffPrompt }
        ]
      })
    });

    if (!response.ok) {
      const errTxt = await response.text();
      return {
        step: stepIndex + 1,
        agentId: agent.id,
        agentName: agent.name,
        handle: agent.handle,
        badge: agent.badge,
        accent: agent.accent,
        durationMs: Date.now() - startedAt,
        engine: `error-http-${response.status}`,
        output: `[Erreur API HTTP ${response.status}] ${errTxt.slice(0, 200)}`
      };
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim() || '(Réponse vide)';

    return {
      step: stepIndex + 1,
      agentId: agent.id,
      agentName: agent.name,
      handle: agent.handle,
      badge: agent.badge,
      accent: agent.accent,
      durationMs: Date.now() - startedAt,
      engine: 'groq-lpu',
      output: content
    };
  } catch (err) {
    return {
      step: stepIndex + 1,
      agentId: agent.id,
      agentName: agent.name,
      handle: agent.handle,
      badge: agent.badge,
      accent: agent.accent,
      durationMs: Date.now() - startedAt,
      engine: 'error-network',
      output: `[Erreur Réseau] ${err.message}`
    };
  }
}

const router = express.Router();

router.get('/config', async (_req, res) => {
  await ensureStorage();
  let runs = [];
  try {
    runs = JSON.parse(await fs.readFile(ORCHESTRATOR_RUNS_PATH, 'utf-8'));
  } catch {
    runs = [];
  }
  res.json({
    ok: true,
    groqConnected: Boolean(resolveGroqApiKey()),
    agents: Object.values(AGENT_NODES),
    modes: Object.values(WORKFLOW_MODES),
    recentRuns: runs.slice(0, 10)
  });
});

/**
 * POST /api/v2/orchestrator/run
 * Exécute un workflow multi-agents complet (séquentiel / débat / express)
 */
router.post('/run', async (req, res) => {
  try {
    const {
      goal = '',
      mode = 'pipeline',
      agentSequence = null,
      autoSaveL2 = true
    } = req.body || {};

    const cleanGoal = String(goal).trim();
    if (!cleanGoal) {
      return res.status(400).json({ ok: false, error: 'Veuillez saisir un objectif pour lancer l’orchestrateur.' });
    }

    const selectedMode = WORKFLOW_MODES[mode] ? mode : 'pipeline';
    const rawSeq = Array.isArray(agentSequence) && agentSequence.length > 0
      ? agentSequence
      : WORKFLOW_MODES[selectedMode].defaultOrder;

    const validAgents = rawSeq.map((id) => AGENT_NODES[id]).filter(Boolean);
    if (validAgents.length === 0) {
      return res.status(400).json({ ok: false, error: 'Aucun agent valide dans la séquence.' });
    }

    const runId = `ORCH-${Date.now()}`;
    const cmdContext = await loadCmdContext(cleanGoal);
    await appendOrchestratorLog(runId, `START mode=${selectedMode} agents=[${validAgents.map((a) => a.id).join('->')}] goal="${cleanGoal}"`);

    const stepsResults = [];
    let accumulatedContext = '';

    for (let i = 0; i < validAgents.length; i += 1) {
      const agent = validAgents[i];
      const stepRes = await executeAgentStep({
        agent,
        stepIndex: i,
        totalSteps: validAgents.length,
        goal: cleanGoal,
        mode: selectedMode,
        accumulatedContext,
        cmdContext
      });

      stepsResults.push(stepRes);
      accumulatedContext += `\n[Étape ${i + 1} • ${agent.name} (${agent.handle})]:\n${stepRes.output}\n`;
      await appendOrchestratorLog(runId, `STEP_${i + 1} (${agent.handle}, ${stepRes.durationMs}ms, ${stepRes.engine})`);
    }

    const finalStep = stepsResults[stepsResults.length - 1];
    const runRecord = {
      runId,
      createdAt: new Date().toISOString(),
      goal: cleanGoal,
      mode: selectedMode,
      sequence: validAgents.map((a) => a.id),
      steps: stepsResults,
      finalOutput: finalStep ? finalStep.output : ''
    };

    await saveRunToHistory(runRecord);

    let l2Entry = null;
    if (autoSaveL2 && runRecord.finalOutput) {
      l2Entry = await persistFinalOutputToL2(runRecord);
      await appendOrchestratorLog(runId, `SAVED_L2 id=${l2Entry.id}`);
    }

    res.json({
      ok: true,
      run: runRecord,
      l2Entry
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;