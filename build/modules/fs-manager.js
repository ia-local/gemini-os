import express from 'express';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Racine absolue verrouillée sur ./workspace à la racine du projet
const PROJECT_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.join(PROJECT_ROOT, 'workspace');

// Initialisation garantie du dossier ./workspace et d'un fichier d'accueil
async function ensureWorkspaceInitialized() {
  if (!fsSync.existsSync(WORKSPACE_ROOT)) {
    await fs.mkdir(WORKSPACE_ROOT, { recursive: true });
    await fs.writeFile(
      path.join(WORKSPACE_ROOT, 'README.md'),
      [
        '# Gemini-OS Workspace (/Users/ia-local/workspace)',
        '',
        'Répertoire de travail persistant synchronisé avec le terminal Zsh et l’explorateur graphique.',
        '- Commandes supportées : `ls -la`, `pwd`, `cd`, `mkdir`, `touch`, `rm`, `cat`, `vim <fichier>`',
        '- Raccourcis Vim : `i` (Insertion), `Esc` (Normal), `:w` (Sauvegarder), `:wq` (Sauvegarder & Quitter), `:q!` (Forcer quitter)'
      ].join('\n'),
      'utf-8'
    );
    await fs.mkdir(path.join(WORKSPACE_ROOT, 'projets'), { recursive: true });
    await fs.mkdir(path.join(WORKSPACE_ROOT, 'notes-cms'), { recursive: true });
  }
}

/**
 * Stockage des sessions persistantes en mémoire (clé = sessionId)
 * Conserve le répertoire courant (cwdRel) et les variables d'environnement entre requêtes.
 */
const sessions = new Map();

function getSession(sessionId = 'ia-local-default') {
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, {
      id: sessionId,
      cwdRel: '', // '' correspond à la racine ./workspace
      env: {
        USER: 'ia-local',
        HOME: '/Users/ia-local/workspace',
        SHELL: '/bin/zsh',
        EDITOR: 'vim'
      },
      updatedAt: Date.now()
    });
  }
  const sess = sessions.get(sessionId);
  sess.updatedAt = Date.now();
  return sess;
}

/**
 * Résout un chemin utilisateur (relatif au cwd de session ou absolu virtuel ~/...)
 * et vérifie strictement qu'il reste confiné dans WORKSPACE_ROOT (protection Path Traversal).
 */
function resolveSafePath(session, targetPath = '.') {
  let normalizedInput = (targetPath || '.').trim();

  // Gestion du tilde (~) comme racine du workspace
  if (normalizedInput === '~' || normalizedInput === '/') {
    normalizedInput = '';
  } else if (normalizedInput.startsWith('~/')) {
    normalizedInput = normalizedInput.slice(2);
  } else if (normalizedInput.startsWith('/')) {
    normalizedInput = normalizedInput.slice(1);
  } else {
    normalizedInput = path.posix.join(session.cwdRel || '.', normalizedInput);
  }

  const resolvedAbs = path.resolve(WORKSPACE_ROOT, normalizedInput);
  const relativeFromRoot = path.relative(WORKSPACE_ROOT, resolvedAbs);

  // Vérification stricte de confinement
  if (relativeFromRoot.startsWith('..') || path.isAbsolute(relativeFromRoot)) {
    throw new Error(`Accès refusé : chemin hors de ./workspace (${targetPath})`);
  }

  return {
    absPath: resolvedAbs,
    relPath: relativeFromRoot === '' ? '' : relativeFromRoot.split(path.sep).join('/'),
    displayPath: relativeFromRoot === '' ? '~/workspace' : `~/workspace/${relativeFromRoot.split(path.sep).join('/')}`
  };
}

/**
 * Formate les permissions UNIX rwxr-xr-x à partir du mode fs.Stats
 */
function formatUnixMode(stats) {
  const typeChar = stats.isDirectory() ? 'd' : stats.isSymbolicLink() ? 'l' : '-';
  const perms = [
    (stats.mode & 0o400) ? 'r' : '-',
    (stats.mode & 0o200) ? 'w' : '-',
    (stats.mode & 0o100) ? 'x' : '-',
    (stats.mode & 0o040) ? 'r' : '-',
    (stats.mode & 0o020) ? 'w' : '-',
    (stats.mode & 0o010) ? 'x' : '-',
    (stats.mode & 0o004) ? 'r' : '-',
    (stats.mode & 0o002) ? 'w' : '-',
    (stats.mode & 0o001) ? 'x' : '-'
  ].join('');
  return `${typeChar}${perms}`;
}

/**
 * Génère le listing détaillé d'un répertoire (pour l'UI graphique et `ls -la`)
 */
async function listDirectoryEntries(absDir, relDir) {
  const names = await fs.readdir(absDir);
  const entries = [];

  for (const name of names) {
    const fullPath = path.join(absDir, name);
    const stats = await fs.stat(fullPath);
    entries.push({
      name,
      relPath: relDir ? `${relDir}/${name}` : name,
      isDirectory: stats.isDirectory(),
      size: stats.size,
      mode: formatUnixMode(stats),
      mtime: stats.mtime.toISOString(),
      ext: stats.isDirectory() ? 'dir' : path.extname(name).replace('.', '').toLowerCase() || 'txt'
    });
  }

  // Tri : dossiers en premier, puis ordre alphabétique
  entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, 'fr');
  });

  return entries;
}

const router = express.Router();

// Middleware d'initialisation workspace + attachement session
router.use(async (req, res, next) => {
  try {
    await ensureWorkspaceInitialized();
    const sessionId = req.headers['x-session-id'] || req.body?.sessionId || req.query?.sessionId || 'ia-local-default';
    req.fsSession = getSession(sessionId);
    next();
  } catch (err) {
    res.status(500).json({ ok: false, error: `Erreur initialisation workspace: ${err.message}` });
  }
});

/**
 * GET /api/v2/fs/list?path=...
 * Retourne le contenu du dossier demandé (ou du cwd de session par défaut)
 */
router.get('/list', async (req, res) => {
  try {
    const requested = req.query.path !== undefined ? String(req.query.path) : req.fsSession.cwdRel;
    const target = resolveSafePath(req.fsSession, requested || '.');
    const stat = await fs.stat(target.absPath);

    if (!stat.isDirectory()) {
      return res.status(400).json({ ok: false, error: 'La cible n’est pas un répertoire.' });
    }

    const entries = await listDirectoryEntries(target.absPath, target.relPath);
    res.json({
      ok: true,
      cwd: req.fsSession.cwdRel,
      displayCwd: req.fsSession.cwdRel ? `~/workspace/${req.fsSession.cwdRel}` : '~/workspace',
      viewedPath: target.relPath,
      viewedDisplayPath: target.displayPath,
      entries
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * GET /api/v2/fs/read?path=...
 * Lit un fichier texte pour l'éditeur Vim ou l'aperçu rapide
 */
router.get('/read', async (req, res) => {
  try {
    const target = resolveSafePath(req.fsSession, String(req.query.path || ''));
    let content = '';
    let isNewFile = false;

    try {
      const stat = await fs.stat(target.absPath);
      if (stat.isDirectory()) {
        return res.status(400).json({ ok: false, error: 'Impossible d’ouvrir un répertoire dans Vim.' });
      }
      content = await fs.readFile(target.absPath, 'utf-8');
    } catch (err) {
      if (err.code === 'ENOENT') {
        isNewFile = true;
        content = '';
      } else {
        throw err;
      }
    }

    res.json({
      ok: true,
      relPath: target.relPath,
      displayPath: target.displayPath,
      fileName: path.basename(target.absPath),
      content,
      isNewFile
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/v2/fs/write
 * Sauvegarde (:w) le contenu d'un fichier dans ./workspace
 */
router.post('/write', async (req, res) => {
  try {
    const { filePath, content = '' } = req.body;
    if (!filePath) return res.status(400).json({ ok: false, error: 'Chemin de fichier manquant.' });

    const target = resolveSafePath(req.fsSession, filePath);
    await fs.mkdir(path.dirname(target.absPath), { recursive: true });
    await fs.writeFile(target.absPath, content, 'utf-8');
    const stat = await fs.stat(target.absPath);

    res.json({
      ok: true,
      relPath: target.relPath,
      displayPath: target.displayPath,
      bytes: stat.size,
      lines: content.split('\n').length,
      message: `"${target.relPath}" ${content.split('\n').length}L, ${stat.size}B écrit`
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/v2/fs/mkdir
 * Création de dossier depuis l'interface graphique
 */
router.post('/mkdir', async (req, res) => {
  try {
    const { dirPath } = req.body;
    if (!dirPath) return res.status(400).json({ ok: false, error: 'Nom de dossier manquant.' });
    const target = resolveSafePath(req.fsSession, dirPath);
    await fs.mkdir(target.absPath, { recursive: true });
    res.json({ ok: true, relPath: target.relPath, message: `Dossier créé : ${target.displayPath}` });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * DELETE /api/v2/fs/delete
 * Suppression d'un fichier ou dossier depuis l'interface graphique
 */
router.delete('/delete', async (req, res) => {
  try {
    const targetPath = req.body?.targetPath || req.query?.path;
    if (!targetPath) return res.status(400).json({ ok: false, error: 'Cible manquante.' });
    const target = resolveSafePath(req.fsSession, targetPath);
    if (target.absPath === WORKSPACE_ROOT) {
      return res.status(403).json({ ok: false, error: 'Impossible de supprimer la racine ./workspace.' });
    }
    await fs.rm(target.absPath, { recursive: true, force: true });
    res.json({ ok: true, message: `Supprimé : ${target.displayPath}` });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/v2/fs/exec
 * Interpréteur de commandes système persistantes :
 * Supporte : pwd, cd, ls, ls -la, mkdir, touch, rm, cat, vim <fichier>
 */
router.post('/exec', async (req, res) => {
  const { input = '' } = req.body;
  const trimmed = input.trim();
  const session = req.fsSession;

  if (!trimmed) {
    return res.json({ ok: true, handled: true, output: '', cwd: session.cwdRel });
  }

  // Découpage respectant les guillemets simples ou doubles
  const tokens = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((t) => t.replace(/^["']|["']$/g, '')) || [];
  const cmd = tokens[0];
  const args = tokens.slice(1);

  try {
    switch (cmd) {
      case 'pwd': {
        const display = session.cwdRel ? `/Users/ia-local/workspace/${session.cwdRel}` : '/Users/ia-local/workspace';
        return res.json({ ok: true, handled: true, type: 'shell', cwd: session.cwdRel, output: display });
      }

      case 'cd': {
        const dest = args[0] || '~';
        const target = resolveSafePath(session, dest);
        const stat = await fs.stat(target.absPath);
        if (!stat.isDirectory()) {
          return res.json({ ok: true, handled: true, type: 'error', cwd: session.cwdRel, output: `cd: n'est pas un répertoire: ${dest}` });
        }
        session.cwdRel = target.relPath;
        return res.json({
          ok: true,
          handled: true,
          type: 'shell',
          cwd: session.cwdRel,
          displayCwd: target.displayPath,
          fsChanged: true,
          output: `Répertoire actif : ${target.displayPath}`
        });
      }

      case 'ls': {
        const flags = args.filter((a) => a.startsWith('-')).join('');
        const pathArg = args.find((a) => !a.startsWith('-')) || '.';
        const showHidden = flags.includes('a');
        const longFormat = flags.includes('l');

        const target = resolveSafePath(session, pathArg);
        const stat = await fs.stat(target.absPath);

        if (!stat.isDirectory()) {
          const line = longFormat
            ? `${formatUnixMode(stat)}  1 ia-local  staff  ${String(stat.size).padStart(6)}  ${path.basename(target.absPath)}`
            : path.basename(target.absPath);
          return res.json({ ok: true, handled: true, type: 'shell', cwd: session.cwdRel, output: line });
        }

        let entries = await listDirectoryEntries(target.absPath, target.relPath);
        if (!showHidden) {
          entries = entries.filter((e) => !e.name.startsWith('.'));
        }

        if (longFormat) {
          const lines = [`total ${entries.length * 8}`];
          if (showHidden) {
            lines.push(`drwxr-xr-x  2 ia-local  staff     64  .`);
            lines.push(`drwxr-xr-x  4 ia-local  staff    128  ..`);
          }
          for (const e of entries) {
            const dateStr = e.mtime.slice(0, 16).replace('T', ' ');
            const suffix = e.isDirectory ? '/' : '';
            lines.push(`${e.mode}  1 ia-local  staff  ${String(e.size).padStart(6)}  ${dateStr}  ${e.name}${suffix}`);
          }
          return res.json({ ok: true, handled: true, type: 'zsh_config', cwd: session.cwdRel, output: lines.join('\n') });
        }

        const compact = entries.map((e) => (e.isDirectory ? `${e.name}/` : e.name)).join('   ');
        return res.json({ ok: true, handled: true, type: 'shell', cwd: session.cwdRel, output: compact || '(répertoire vide)' });
      }

      case 'mkdir': {
        const dirArgs = args.filter((a) => !a.startsWith('-'));
        if (dirArgs.length === 0) {
          return res.json({ ok: true, handled: true, type: 'error', cwd: session.cwdRel, output: 'mkdir: opérande manquant' });
        }
        const created = [];
        for (const d of dirArgs) {
          const target = resolveSafePath(session, d);
          await fs.mkdir(target.absPath, { recursive: true });
          created.push(target.displayPath);
        }
        return res.json({
          ok: true,
          handled: true,
          type: 'shell',
          cwd: session.cwdRel,
          fsChanged: true,
          output: `Dossier(s) créé(s) : ${created.join(', ')}`
        });
      }

      case 'touch': {
        if (args.length === 0) {
          return res.json({ ok: true, handled: true, type: 'error', cwd: session.cwdRel, output: 'touch: opérande de fichier manquant' });
        }
        const touched = [];
        for (const f of args) {
          const target = resolveSafePath(session, f);
          await fs.mkdir(path.dirname(target.absPath), { recursive: true });
          const handle = await fs.open(target.absPath, 'a');
          await handle.close();
          const now = new Date();
          await fs.utimes(target.absPath, now, now);
          touched.push(target.displayPath);
        }
        return res.json({
          ok: true,
          handled: true,
          type: 'shell',
          cwd: session.cwdRel,
          fsChanged: true,
          output: `Fichier(s) mis à jour : ${touched.join(', ')}`
        });
      }

      case 'rm': {
        const targets = args.filter((a) => !a.startsWith('-'));
        const recursive = args.some((a) => a.includes('r') || a.includes('R'));
        if (targets.length === 0) {
          return res.json({ ok: true, handled: true, type: 'error', cwd: session.cwdRel, output: 'rm: opérande manquant' });
        }
        const removed = [];
        for (const t of targets) {
          const resolved = resolveSafePath(session, t);
          if (resolved.absPath === WORKSPACE_ROOT) {
            return res.json({ ok: true, handled: true, type: 'error', cwd: session.cwdRel, output: 'rm: suppression de la racine workspace interdite' });
          }
          const stat = await fs.stat(resolved.absPath);
          if (stat.isDirectory() && !recursive) {
            return res.json({ ok: true, handled: true, type: 'error', cwd: session.cwdRel, output: `rm: ${t}: est un répertoire (utilisez rm -rf)` });
          }
          await fs.rm(resolved.absPath, { recursive, force: true });
          removed.push(resolved.displayPath);
        }
        return res.json({
          ok: true,
          handled: true,
          type: 'shell',
          cwd: session.cwdRel,
          fsChanged: true,
          output: `Supprimé : ${removed.join(', ')}`
        });
      }

      case 'cat': {
        if (!args[0]) {
          return res.json({ ok: true, handled: true, type: 'error', cwd: session.cwdRel, output: 'cat: fichier manquant' });
        }
        const target = resolveSafePath(session, args[0]);
        const content = await fs.readFile(target.absPath, 'utf-8');
        return res.json({ ok: true, handled: true, type: 'zsh_config', cwd: session.cwdRel, output: content });
      }

      case 'vim':
      case 'vi': {
        const fileName = args[0] || 'nouveau_fichier.txt';
        const target = resolveSafePath(session, fileName);
        let content = '';
        let isNewFile = false;

        try {
          const stat = await fs.stat(target.absPath);
          if (stat.isDirectory()) {
            return res.json({ ok: true, handled: true, type: 'error', cwd: session.cwdRel, output: `vim: ${fileName} est un répertoire` });
          }
          content = await fs.readFile(target.absPath, 'utf-8');
        } catch (err) {
          if (err.code === 'ENOENT') {
            isNewFile = true;
            content = '';
          } else {
            throw err;
          }
        }

        return res.json({
          ok: true,
          handled: true,
          type: 'vim_open',
          cwd: session.cwdRel,
          vimPayload: {
            relPath: target.relPath,
            displayPath: target.displayPath,
            fileName: path.basename(target.absPath),
            content,
            isNewFile
          },
          output: `[vim] Ouverture de ${target.displayPath} ${isNewFile ? '[Nouveau fichier]' : ''}`
        });
      }

      default:
        // Non géré par le module FS : le frontend transmettra au endpoint v1.0 /api/terminal/exec
        return res.json({ ok: true, handled: false, cwd: session.cwdRel });
    }
  } catch (err) {
    return res.json({
      ok: true,
      handled: true,
      type: 'error',
      cwd: session.cwdRel,
      output: `zsh: ${err.message}`
    });
  }
});

export default router;