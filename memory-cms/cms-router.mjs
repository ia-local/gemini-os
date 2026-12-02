import fs from 'node:fs/promises';
import path from 'node:path';

const STORE_DIR = path.resolve(import.meta.dirname, 'store');

async function readJson(fileName) {
  const raw = await fs.readFile(path.join(STORE_DIR, fileName), 'utf8');
  return JSON.parse(raw);
}

async function writeJson(fileName, data) {
  await fs.writeFile(
    path.join(STORE_DIR, fileName),
    `${JSON.stringify(data, null, 2)}\n`,
    'utf8'
  );
}

export async function recordSessionEvent(key, value, project = null) {
  const session = await readJson('l1-session.json');
  const existing = session.entries.find((e) => e.key === key && e.project === project);
  const now = new Date().toISOString();

  if (existing) {
    existing.value = value;
    existing.hits += 1;
    existing.confidence = Math.min(1, existing.confidence + 0.05);
    existing.updated_at = now;
  } else {
    session.entries.push({
      id: `l1-${Date.now()}`,
      tier: 'L1_SESSION',
      project: project ?? session.active_project ?? null,
      key,
      value,
      confidence: 0.75,
      decay_rate: 0.35,
      hits: 1,
      pinned: false,
      updated_at: now,
    });
  }

  await writeJson('l1-session.json', session);
}

export async function buildMemoryContext(activeProject = null) {
  const [l1, l2, l3] = await Promise.all([
    readJson('l1-session.json'),
    readJson('l2-projects.json'),
    readJson('l3-profile.json'),
  ]);

  const projectState = activeProject ? l2.projects[activeProject] ?? null : null;
  const projectEntries = activeProject
    ? l2.entries.filter((e) => e.project === activeProject)
    : l2.entries;

  return {
    slow_profile: { user: l3.user, preferences: l3.preferences, invariants: l3.entries },
    mid_project: { project: activeProject, snapshot: projectState, memories: projectEntries },
    fast_session: {
      session_id: l1.session_id,
      tui_cols: l1.tui_cols,
      recent_entries: l1.entries.slice(-8),
    },
  };
}