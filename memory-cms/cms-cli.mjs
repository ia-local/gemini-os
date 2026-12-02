import fs from 'node:fs/promises';
import path from 'node:path';
import { buildMemoryContext } from './cms-router.mjs';
import { consolidateMemory } from './cms-consolidator.mjs';

const STORE_DIR = path.resolve(import.meta.dirname, 'store');
const FILES = {
  L1_SESSION: 'l1-session.json',
  L2_PROJECT: 'l2-projects.json',
  L3_PROFILE: 'l3-profile.json',
};

async function loadStore(file) {
  return JSON.parse(await fs.readFile(path.join(STORE_DIR, file), 'utf8'));
}

async function saveStore(file, data) {
  await fs.writeFile(path.join(STORE_DIR, file), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export async function runCmsCommand(rawArgs = '') {
  const args = rawArgs.trim().split(/\s+/).filter(Boolean);
  const sub = args[0] ?? 'status';

  if (args.includes('--json')) {
    const ctx = await buildMemoryContext();
    return JSON.stringify(ctx, null, 2);
  }

  if (sub === 'status') {
    const [l1, l2, l3] = await Promise.all(Object.values(FILES).map(loadStore));
    const countPinned = (arr) => arr.filter((e) => e.pinned).length;
    return {
      l1: { total: l1.entries.length, pinned: countPinned(l1.entries), entries: l1.entries },
      l2: { total: l2.entries.length, pinned: countPinned(l2.entries), entries: l2.entries },
      l3: { total: l3.entries.length, pinned: countPinned(l3.entries), entries: l3.entries },
    };
  }

  if (sub === 'pin' || sub === 'unpin') {
    const target = args[1];
    if (!target) throw new Error('Usage: /cms pin <id_ou_clé>');
    const pinnedState = sub === 'pin';

    for (const [tier, file] of Object.entries(FILES)) {
      const store = await loadStore(file);
      const match = store.entries.find((e) => e.id === target || e.key === target);
      if (match) {
        match.pinned = pinnedState;
        match.updated_at = new Date().toISOString();
        await saveStore(file, store);
        return { updated: true, tier, id: match.id, key: match.key, pinned: match.pinned };
      }
    }
    return { updated: false, reason: `Entrée introuvable: ${target}` };
  }

  if (sub === 'purge') {
    const l1 = await loadStore(FILES.L1_SESSION);
    const before = l1.entries.length;
    l1.entries = l1.entries.filter((e) => e.pinned);
    l1.last_commands = [];
    await saveStore(FILES.L1_SESSION, l1);
    return { purged: before - l1.entries.length, kept_pinned: l1.entries.length };
  }

  if (sub === 'consolidate') {
    return consolidateMemory();
  }

  throw new Error(`Sous-commande /cms inconnue: ${sub}`);
}