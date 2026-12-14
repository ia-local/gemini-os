#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Configuration des chemins (adaptable via variables d'environnement ou arguments)
 */
const CMS_L2_PATH = process.env.CMS_L2_PATH || path.resolve('store/l2-projects.json');
const REPO_META_PATH = process.env.REPO_META_PATH || path.resolve('portfolio-repos.json');
const OUTPUT_PATH = process.env.PORTFOLIO_PROJECTS_OUT || path.resolve('docs/data/projects.json');
const GITHUB_OWNER = process.env.GITHUB_OWNER || 'ia-local';

/**
 * Lecture sécurisée d'un fichier JSON
 */
function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.warn(`[WARN] Impossible de lire ${filePath} : ${err.message}`);
    return fallback;
  }
}

/**
 * Inspecte un dépôt Git local pour détecter :
 * - le remote origin
 * - les modifications locales non commitées
 * - les commits en avance sur origin (non poussés)
 * - la présence d'un dossier /docs pour GitHub Pages
 */
function inspectLocalRepo(localDir) {
  if (!localDir || !fs.existsSync(localDir)) {
    return {
      existsLocally: false,
      hasGit: false,
      remoteUrl: null,
      hasUncommittedChanges: false,
      unpushedCommits: 0,
      hasDocsFolder: false,
    };
  }

  const hasDocsFolder =
    fs.existsSync(path.join(localDir, 'docs')) &&
    fs.statSync(path.join(localDir, 'docs')).isDirectory();

  const hasGit = fs.existsSync(path.join(localDir, '.git'));
  if (!hasGit) {
    return {
      existsLocally: true,
      hasGit: false,
      remoteUrl: null,
      hasUncommittedChanges: false,
      unpushedCommits: 0,
      hasDocsFolder,
    };
  }

  const runGit = (args) => {
    try {
      return execFileSync('git', ['-C', localDir, ...args], {
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      return '';
    }
  };

  const remoteUrl = runGit(['remote', 'get-url', 'origin']) || null;
  const statusPorcelain = runGit(['status', '--porcelain']);
  const aheadRaw = runGit(['rev-list', '--count', '@{u}..HEAD']);

  return {
    existsLocally: true,
    hasGit: true,
    remoteUrl,
    hasUncommittedChanges: statusPorcelain.length > 0,
    unpushedCommits: aheadRaw ? Number.parseInt(aheadRaw, 10) || 0 : 0,
    hasDocsFolder,
  };
}

/**
 * Détermine le statut lisible pour le portfolio à partir de la mémoire CMS et de Git
 */
function resolveDeploymentStatus({ meta, gitInfo, surprise }) {
  if (meta.pages_url) {
    if (gitInfo.hasUncommittedChanges || gitInfo.unpushedCommits > 0 || surprise > 0.5) {
      return {
        code: 'deployed_sync_needed',
        label: 'En ligne (GitHub Pages) — mise à jour locale en attente',
      };
    }
    return {
      code: 'deployed_pages',
      label: 'Déployé sur GitHub Pages',
    };
  }

  if (gitInfo.hasDocsFolder) {
    return {
      code: 'ready_for_pages',
      label: 'Prêt à activer sur GitHub Pages (/docs présent)',
    };
  }

  if (meta.repo_url || gitInfo.remoteUrl) {
    return {
      code: 'github_wip',
      label: 'Sur GitHub — vitrine /docs à finaliser',
    };
  }

  return {
    code: 'wip_local',
    label: 'En cours en local — à pousser sur GitHub',
  };
}

/**
 * Normalise un identifiant de projet (slug)
 */
function slugify(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildProjectsJson() {
  const l2Store = readJsonSafe(CMS_L2_PATH, { projects: {}, entries: [] });
  const repoCatalog = readJsonSafe(REPO_META_PATH, { projects: {} });

  const projectNames = new Set([
    ...Object.keys(l2Store.projects || {}),
    ...Object.keys(repoCatalog.projects || {}),
    ...(l2Store.entries || []).map((e) => e.project).filter(Boolean),
  ]);

  const items = [];

  for (const projectName of projectNames) {
    const slug = slugify(projectName);
    const l2Proj = (l2Store.projects && l2Store.projects[projectName]) || {};
    const meta =
      (repoCatalog.projects &&
        (repoCatalog.projects[projectName] || repoCatalog.projects[slug])) ||
      {};

    const relatedEntries = (l2Store.entries || []).filter(
      (e) => e.project === projectName
    );

    const milestoneEntry =
      relatedEntries.find((e) => e.key === 'latest_milestone') || relatedEntries[0];

    const maxSurprise = relatedEntries.reduce(
      (acc, e) => Math.max(acc, Number(e.surprise ?? 0.1)),
      0.1
    );
    const totalHits = relatedEntries.reduce(
      (acc, e) => acc + Number(e.hits ?? 0),
      0
    );

    const gitInfo = inspectLocalRepo(meta.local_path);
    const repoUrl =
      meta.repo_url ||
      (gitInfo.remoteUrl
        ? gitInfo.remoteUrl.replace(/\.git$/, '')
        : `https://github.com/${GITHUB_OWNER}/${slug}`);

    const status = resolveDeploymentStatus({
      meta,
      gitInfo,
      surprise: maxSurprise,
    });

    items.push({
      id: slug,
      title: meta.title || projectName,
      summary: meta.summary || milestoneEntry?.value || 'Prototype en cours de structuration.',
      version: l2Proj.version || meta.version || 'v0.1',
      stack: l2Proj.stack || meta.stack || [],
      status: status.code,
      status_label: status.label,
      repo_url: repoUrl,
      pages_url: meta.pages_url || null,
      sync: {
        exists_locally: gitInfo.existsLocally,
        has_docs_folder: gitInfo.hasDocsFolder,
        has_uncommitted_changes: gitInfo.hasUncommittedChanges,
        unpushed_commits: gitInfo.unpushedCommits,
      },
      cms_memory: {
        tier: 'L2_PROJECT',
        last_milestone: milestoneEntry?.value || null,
        confidence: milestoneEntry?.confidence ?? 0.85,
        hits: totalHits,
        surprise: Number(maxSurprise.toFixed(4)),
        updated_at: milestoneEntry?.updated_at || new Date().toISOString(),
      },
      next_steps: meta.next_steps || [],
    });
  }

  // Tri : projets déployés ou prêts en premier, puis par activité CMS (hits)
  const priority = {
    deployed_pages: 1,
    deployed_sync_needed: 2,
    ready_for_pages: 3,
    github_wip: 4,
    wip_local: 5,
  };

  items.sort((a, b) => {
    const pDiff = (priority[a.status] ?? 9) - (priority[b.status] ?? 9);
    if (pDiff !== 0) return pDiff;
    return b.cms_memory.hits - a.cms_memory.hits;
  });

  const output = {
    generated_at: new Date().toISOString(),
    source: 'Gemini-OS CMS (L2_PROJECT) + Git/GitHub Pages Inspector',
    total_projects: items.length,
    summary_counts: {
      deployed_pages: items.filter((p) => p.status.startsWith('deployed')).length,
      ready_for_pages: items.filter((p) => p.status === 'ready_for_pages').length,
      wip_or_github: items.filter((p) =>
        ['github_wip', 'wip_local'].includes(p.status)
      ).length,
    },
    projects: items,
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, 'utf-8');
  console.log(`[OK] ${OUTPUT_PATH} généré (${items.length} projet(s)).`);
}

buildProjectsJson();