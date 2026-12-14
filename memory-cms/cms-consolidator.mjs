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
export function computeSurprise({ prevValue, newValue, auditFailed = false }) {
  if (auditFailed) return 1.0;
  if (prevValue === undefined || prevValue === null || prevValue === newValue) {
    return 0.05;
  }
  const a = String(prevValue);
  const b = String(newValue);
  const maxLen = Math.max(a.length, b.length, 1);
  let commonPrefix = 0;
  while (commonPrefix < Math.min(a.length, b.length) && a[commonPrefix] === b[commonPrefix]) {
    commonPrefix += 1;
  }
  const diffRatio = 1 - commonPrefix / maxLen;
  return Number(Math.min(1.0, Math.max(0.05, diffRatio)).toFixed(4));
}

export function effectiveDecay(entry, { alphaH = 0.15, alphaS = 0.20, minD = 0.01, maxD = 0.90 } = {}) {
  const base = Number(entry.decay_rate ?? 0.25);
  const hits = Math.max(0, Number(entry.hits ?? 0));
  const surprise = Math.min(1.0, Math.max(0.0, Number(entry.surprise ?? 0.1)));
  const raw = base * Math.exp(-alphaH * Math.log1p(hits)) + alphaS * surprise;
  return Number(Math.min(maxD, Math.max(minD, raw)).toFixed(4));
}

export function retentionScore(entry) {
  if (entry.pinned) return Infinity;
  const conf = Number(entry.confidence ?? 0.8);
  const hits = Math.max(0, Number(entry.hits ?? 0));
  const surprise = Math.min(1.0, Math.max(0.0, Number(entry.surprise ?? 0.1)));
  const dEff = effectiveDecay(entry);
  const score = conf * (1 + Math.log1p(hits)) * (1 + 0.5 * surprise) * (1 - dEff);
  return Number(score.toFixed(4));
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