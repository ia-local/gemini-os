import fs from 'node:fs/promises';
import path from 'node:path';

const STORE_DIR = path.resolve(import.meta.dirname, 'store');

async function readJson(fileName) {
  return JSON.parse(await fs.readFile(path.join(STORE_DIR, fileName), 'utf8'));
}

async function writeJson(fileName, data) {
  await fs.writeFile(
    path.join(STORE_DIR, fileName),
    `${JSON.stringify(data, null, 2)}\n`,
    'utf8'
  );
}

/**
 * Calcule un score de rétention inspiré des mémoires associatives à décroissance :
 * un signal répété (hits) et fiable (confidence) résiste mieux à l'oubli.
 */
function retentionScore(entry) {
  if (entry.pinned) return Infinity;
  return entry.confidence * (1 + Math.log1p(entry.hits)) * (1 - entry.decay_rate);
}

export async function consolidateMemory({ promoteToL2Hits = 3, promoteToL3Hits = 8 } = {}) {
  const l1 = await readJson('l1-session.json');
  const l2 = await readJson('l2-projects.json');
  const l3 = await readJson('l3-profile.json');

  const remainingL1 = [];

  for (const item of l1.entries) {
    if (!item.pinned && retentionScore(item) < 0.25) {
      continue; // Oubli contrôlé du bruit de session
    }

    if (item.hits >= promoteToL2Hits && item.project) {
      l2.entries.push({
        ...item,
        id: `l2-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tier: 'L2_PROJECT',
        decay_rate: 0.08,
      });
    } else {
      remainingL1.push(item);
    }
  }

  const remainingL2 = [];
  for (const item of l2.entries) {
    if (item.hits >= promoteToL3Hits && item.confidence >= 0.9) {
      l3.entries.push({
        ...item,
        id: `l3-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tier: 'L3_PROFILE',
        project: null,
        decay_rate: 0.01,
      });
    } else {
      remainingL2.push(item);
    }
  }

  l1.entries = remainingL1;
  l2.entries = remainingL2;

  await Promise.all([
    writeJson('l1-session.json', l1),
    writeJson('l2-projects.json', l2),
    writeJson('l3-profile.json', l3),
  ]);

  return {
    l1_count: l1.entries.length,
    l2_count: l2.entries.length,
    l3_count: l3.entries.length,
  };
}