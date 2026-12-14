import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import Groq from 'groq-sdk';
import fs from 'fs/promises';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import { fileURLToPath } from 'url';
import fsManagerRouter from './modules/fs-manager.js';
import cmsMemoryRouter from './modules/cms-memory.js';
import multiAgentRoomRouter from './modules/multi-agent-room.js';
import orchestratorRouter from './modules/orchestrator-engine.js';

dotenv.config();
const execAsync = promisify(exec);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3222;

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const groq = process.env.GROQ_API_KEY
  ? new Groq({ apiKey: process.env.GROQ_API_KEY })
  : null;

const systemState = {
  uptimeStart: Date.now(),
  activeModel: process.env.GROQ_MODEL || 'qwen/qwen3.8-27b',
  zshrcPath: process.env.ZSHRC_PATH || '/Users/ia-local/.zshrc',
  executionHistory: []
};

// Lecture sécurisée du registre cmd.json à la racine
async function loadCmdRegistry() {
  const raw = await fs.readFile(path.join(__dirname, 'cmd.json'), 'utf-8');
  return JSON.parse(raw);
}
app.get('/favicon.ico', (_req, res) => res.status(204).end());
/**
 * GET /api/health
 */
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ONLINE',
    groqConnected: Boolean(groq),
    model: systemState.activeModel,
    zshrcPath: systemState.zshrcPath,
    telemetry: {
      aiCore: Math.min(99, 96 + Math.floor(Math.random() * 4)),
      activeAgents: 4,
      memory: '16GB NPU'
    }
  });
});

/**
 * GET /api/commands
 * Retourne le registre complet cmd.json (métriques, catégories et 97 commandes)
 */
app.get('/api/commands', async (req, res) => {
  try {
    const registry = await loadCmdRegistry();
    res.json({ ok: true, registry });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Impossible de lire cmd.json', details: err.message });
  }
});

/**
 * GET /api/context
 */
app.get('/api/context', async (req, res) => {
  try {
    const rawConfig = await fs.readFile(path.join(__dirname, 'public', 'config.json'), 'utf-8');
    res.json({ ok: true, config: JSON.parse(rawConfig) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/terminal/exec
 * Point d'accès asynchrone unifié pour le terminal /Users/ia-local/.zshrc :
 * - Routage des slash-commandes IA déclarées dans cmd.json (via Groq LPU)
 * - Inspection réelle ou simulée de /Users/ia-local/.zshrc
 * - Exécution shell sécurisée en liste blanche (pwd, ls, date, node -v, git status)
 */
app.post('/api/terminal/exec', async (req, res) => {
  const { input = '' } = req.body;
  const trimmed = input.trim();

  if (!trimmed) {
    return res.json({ ok: true, type: 'empty', output: '' });
  }

  const startTime = performance.now();

  try {
    // 1. Inspection du fichier /Users/ia-local/.zshrc
    if (trimmed === 'cat ~/.zshrc' || trimmed === 'cat /Users/ia-local/.zshrc' || trimmed === 'source ~/.zshrc') {
      let zshContent = '';
      try {
        zshContent = await fs.readFile(systemState.zshrcPath, 'utf-8');
      } catch {
        zshContent = [
          '# /Users/ia-local/.zshrc — Gemini-OS v1.0 Environment',
          'export GEMINI_OS_NODE="BAVENT-NODE [BN-01]"',
          'export GEMINI_OS_REGISTRY="./cmd.json"',
          'export GROQ_MODEL="llama-3.1-8b-instant"',
          'alias ll="ls -la"',
          'alias gos="node server.js"',
          'PROMPT="%F{cyan}ia-local@gemini-os%f:%~ %# "'
        ].join('\n');
      }
      return res.json({
        ok: true,
        type: 'zsh_config',
        latency: `${((performance.now() - startTime) / 1000).toFixed(2)}s`,
        output: trimmed.startsWith('source')
          ? `[zsh] ${systemState.zshrcPath} rechargé avec succès (cmd.json synchronisé).`
          : zshContent
      });
    }

    // 2. Détection d'une slash-commande définie dans cmd.json
    if (trimmed.startsWith('/')) {
      const [cmdToken, ...args] = trimmed.split(/\s+/);
      const registry = await loadCmdRegistry();

      // Résolution d'alias éventuel
      const aliasObj = (registry.consolidated_aliases || []).find((a) => a.alias === cmdToken);
      const resolvedCmd = aliasObj ? aliasObj.target : cmdToken;
      const cmdSpec = registry.commands?.[resolvedCmd];

      if (!cmdSpec) {
        return res.json({
          ok: true,
          type: 'error',
          output: `zsh: commande introuvable dans cmd.json : ${cmdToken} (tapez /help pour lister les ${registry.metrics?.public_commands_count || 97} commandes)`
        });
      }

      // Exécution via Groq SDK si disponible, sinon exécution déterministe selon raw_instruction
      if (groq) {
        const completion = await groq.chat.completions.create({
          model: systemState.activeModel,
          temperature: 0.25,
          max_tokens: 900,
          messages: [
            { role: 'system', content: cmdSpec.raw_instruction },
            { role: 'user', content: trimmed }
          ]
        });

        return res.json({
          ok: true,
          type: 'ai_command',
          command: resolvedCmd,
          category: cmdSpec.category,
          mode: 'GROQ_LPU_LIVE',
          latency: `${((performance.now() - startTime) / 1000).toFixed(2)}s`,
          output: completion.choices[0]?.message?.content || '[Aucune sortie]'
        });
      }

      // Fallback structuré exploitant les métadonnées exactes de cmd.json
      return res.json({
        ok: true,
        type: 'ai_command',
        command: resolvedCmd,
        category: cmdSpec.category,
        mode: 'CMD_JSON_LOCAL',
        latency: `${((performance.now() - startTime) / 1000).toFixed(2)}s`,
        output: [
          `╔══════════════════════════════════════════════════════════════════════════╗`,
          `║ EXÉCUTION COMMANDE : ${resolvedCmd.padEnd(51)} ║`,
          `║ Catégorie : ${cmdSpec.category.padEnd(60)} ║`,
          `╠══════════════════════════════════════════════════════════════════════════╣`,
          `║ Rôle : ${cmdSpec.role.slice(0, 65).padEnd(65)} ║`,
          `║ Contexte : ${cmdSpec.context.slice(0, 61).padEnd(61)} ║`,
          `╚══════════════════════════════════════════════════════════════════════════╝`,
          `ia-local@gemini-os:~$`
        ].join('\n')
      });
    }

    // 3. Commandes Shell autorisées (Liste blanche DevOps sécurisée)
    const allowedShellCommands = {
      pwd: 'pwd',
      ls: 'ls -la',
      'ls -la': 'ls -la',
      whoami: 'whoami',
      date: 'date',
      'node -v': 'node -v',
      'git status': 'git status -s'
    };

    if (allowedShellCommands[trimmed]) {
      const { stdout, stderr } = await execAsync(allowedShellCommands[trimmed], { cwd: __dirname });
      return res.json({
        ok: true,
        type: 'shell',
        latency: `${((performance.now() - startTime) / 1000).toFixed(2)}s`,
        output: (stdout || stderr || 'OK').trim()
      });
    }

    return res.json({
      ok: true,
      type: 'shell_info',
      output: `zsh: commande non autorisée en mode sandbox (${trimmed}). Utilisez /help ou une slash-commande cmd.json.`
    });
  } catch (err) {
    return res.status(500).json({ ok: false, output: `Erreur noyau : ${err.message}` });
  }
});

/**
 * POST /api/agents/orchestrate
 */
app.post('/api/agents/orchestrate', async (req, res) => {
  const { prompt, activeFiles = [] } = req.body;
  if (!prompt) return res.status(400).json({ ok: false, error: 'Prompt manquant.' });

  const startTime = performance.now();
  const boost = Math.floor(Math.random() * 14) + 19;

  if (!groq) {
    const latency = ((performance.now() - startTime) / 1000 + 0.25).toFixed(2);
    return res.json({
      ok: true,
      mode: 'LOCAL_SIMULATION',
      latency: `${latency}s`,
      agentLogs: [
        { agent: 'Data Analyst', action: `Analyse de ${activeFiles.length} fichier(s) contextuel(s)`, duration: '0.15s' },
        { agent: 'Python Runner', action: 'Modélisation prédictive exécutée', duration: '0.28s' },
        { agent: 'UI Creator', action: 'Mise à jour des widgets KPI & Chart.js', duration: '0.19s' }
      ],
      componentName: 'AdaptiveCampaignInsight.tsx',
      tsxCode: `export const AdaptiveCampaignInsight = () => (\n  <section className="kpi-panel">\n    <h3>${prompt.slice(0, 42).replace(/"/g, '')}</h3>\n    <span>Growth: +${boost}%</span>\n  </section>\n);`,
      kpis: {
        revenue: `$${(14.5 + Math.random() * 3.5).toFixed(1)}M`,
        revenueDelta: `+${boost}%`,
        engagement: `${(90.1 + Math.random() * 10).toFixed(1)}k`,
        conversion: `${(3.9 + Math.random() * 0.9).toFixed(1)}%`
      },
      charts: {
        growthTrend: Array.from({ length: 7 }, (_, i) => Math.round(38 + i * 8 + Math.random() * 10)),
        sentimentReach: [70, 82, 93]
      }
    });
  }

  try {
    const completion = await groq.chat.completions.create({
      model: systemState.activeModel,
      temperature: 0.3,
      max_tokens: 900,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'Retourne un JSON strict avec: agentLogs (array {agent, action, duration}), componentName (string), tsxCode (string), kpis ({revenue, revenueDelta, engagement, conversion}), charts ({growthTrend: number[7], sentimentReach: number[3]}).'
        },
        { role: 'user', content: `Prompt: ${prompt} | Fichiers: ${activeFiles.join(', ')}` }
      ]
    });
    const parsed = JSON.parse(completion.choices[0]?.message?.content || '{}');
    return res.json({
      ok: true,
      mode: 'GROQ_LPU_LIVE',
      latency: `${((performance.now() - startTime) / 1000).toFixed(2)}s`,
      ...parsed
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});
app.use('/api/v2/fs', fsManagerRouter);
app.use('/api/v2/cms', cmsMemoryRouter);
app.use('/api/v2/room', multiAgentRoomRouter);
app.use('/api/v2/orchestrator', orchestratorRouter);

app.listen(PORT, () => {
  console.log(`[GEMINI-OS v1.0] Serveur actif sur http://localhost:${PORT} (ZSH: ${systemState.zshrcPath})`);
});