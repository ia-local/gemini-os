/**
 * Calcule un score de surprise normalisé dans [0.05, 1.0] à partir
 * des signaux issus de /logs (soup.md + références) et de /audit.
 */
export function computeSurpriseFromSignals(signal = {}) {
  let score = 0.05;

  if (signal.valueChanged) score += 0.25;
  if (signal.widthMismatch) score += 0.30;
  if (signal.refConflict) score += 0.35;
  if (signal.auditMismatch) score += 0.55;

  const clamped = Math.min(1.0, Math.max(0.05, score));
  return Number(clamped.toFixed(4));
}

/**
 * Applique les écarts de /logs et /audit sur les entrées CMS avant consolidation.
 * Chaque signal peut cibler une entrée par `entryId` ou par `key`.
 */
export function attachSurpriseFromLogsAndAudit(memoryState, findings = []) {
  const byId = new Map();
  const byKey = new Map();

  for (const f of findings) {
    const surprise = computeSurpriseFromSignals(f);
    if (f.entryId) byId.set(f.entryId, { surprise, finding: f });
    if (f.key) byKey.set(f.key, { surprise, finding: f });
  }

  const updateTier = (entries = []) =>
    entries.map((entry) => {
      const match = byId.get(entry.id) ?? byKey.get(entry.key);
      if (!match) return { ...entry };
      return {
        ...entry,
        surprise: match.surprise,
        last_audit_signal: match.finding,
      };
    });

  return {
    l1: updateTier(memoryState.l1),
    l2: updateTier(memoryState.l2),
    l3: updateTier(memoryState.l3),
  };
}

/**
 * Chaîne complète : /logs + /audit -> surprise -> consolidateMemory().
 */
export function runLogsAuditConsolidation({
  memoryState,
  findings = [],
  consolidateMemory,
  consolidateOpts = {},
}) {
  const enrichedState = attachSurpriseFromLogsAndAudit(memoryState, findings);
  const result = consolidateMemory(enrichedState, consolidateOpts);
  return {
    enrichedState,
    ...result,
  };
}