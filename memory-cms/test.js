import test from 'node:test';
import assert from 'node:assert/strict';

function retentionScore(entry) {
  if (entry.pinned) return Infinity;
  const conf = Number(entry.confidence ?? 0.8);
  const hits = Math.max(0, Number(entry.hits ?? 0));
  const decay = Math.min(0.99, Math.max(0, Number(entry.decay_rate ?? 0.1)));
  return Number((conf * (1 + Math.log1p(hits)) * (1 - decay)).toFixed(4));
}

function effectiveDecay(
  entry,
  { alphaH = 0.15, alphaS = 0.2, minD = 0.01, maxD = 0.9 } = {}
) {
  const base = Number(entry.decay_rate ?? 0.25);
  const hits = Math.max(0, Number(entry.hits ?? 0));
  const surprise = Math.min(1.0, Math.max(0.0, Number(entry.surprise ?? 0.1)));
  const raw = base * Math.exp(-alphaH * Math.log1p(hits)) + alphaS * surprise;
  return Number(Math.min(maxD, Math.max(minD, raw)).toFixed(4));
}

function retentionScoreAdaptive(entry) {
  if (entry.pinned) return Infinity;
  const conf = Number(entry.confidence ?? 0.8);
  const hits = Math.max(0, Number(entry.hits ?? 0));
  const surprise = Math.min(1.0, Math.max(0.0, Number(entry.surprise ?? 0.1)));
  const dEff = effectiveDecay(entry);
  return Number(
    (conf * (1 + Math.log1p(hits)) * (1 + 0.5 * surprise) * (1 - dEff)).toFixed(4)
  );
}

function computeSurpriseFromSignals(signal = {}) {
  let score = 0.05;
  if (signal.valueChanged) score += 0.25;
  if (signal.widthMismatch) score += 0.30;
  if (signal.refConflict) score += 0.35;
  if (signal.auditMismatch) score += 0.55;
  return Number(Math.min(1.0, Math.max(0.05, score)).toFixed(4));
}

function attachSurpriseFromLogsAndAudit(memoryState, findings = []) {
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

function consolidateMemory({ l1 = [], l2 = [], l3 = [] }, opts = {}) {
  const minScore = opts.minScore ?? 0.25;
  const l1ToL2Hits = opts.l1ToL2Hits ?? 3;
  const l2ToL3Hits = opts.l2ToL3Hits ?? 8;
  const maxPromotionSurprise = opts.maxPromotionSurprise ?? 0.6;

  const nextL1 = [];
  const nextL2 = l2.map((item) => ({ ...item }));
  const nextL3 = l3.map((item) => ({ ...item }));

  const promotedToL2 = [];
  const promotedToL3 = [];
  const blockedBySurprise = [];
  const evicted = [];

  for (const entry of l1) {
    const score = retentionScoreAdaptive(entry);
    if (!entry.pinned && score < minScore) {
      evicted.push(entry.id);
      continue;
    }
    const hits = Number(entry.hits ?? 0);
    const surprise = Number(entry.surprise ?? 0.1);
    if (!entry.pinned && hits >= l1ToL2Hits) {
      if (surprise > maxPromotionSurprise) {
        blockedBySurprise.push(entry.id);
        nextL1.push({ ...entry });
      } else {
        nextL2.push({ ...entry, tier: 'L2_PROJECT', decay_rate: 0.08 });
        promotedToL2.push(entry.id);
      }
    } else {
      nextL1.push({ ...entry });
    }
  }

  const remainingL2 = [];
  for (const entry of nextL2) {
    const score = retentionScoreAdaptive(entry);
    if (!entry.pinned && score < minScore) {
      evicted.push(entry.id);
      continue;
    }
    const hits = Number(entry.hits ?? 0);
    const conf = Number(entry.confidence ?? 0);
    const surprise = Number(entry.surprise ?? 0.1);
    if (!entry.pinned && hits >= l2ToL3Hits && conf >= 0.9) {
      if (surprise > maxPromotionSurprise) {
        blockedBySurprise.push(entry.id);
        remainingL2.push({ ...entry });
      } else {
        nextL3.push({ ...entry, tier: 'L3_PROFILE', decay_rate: 0.01 });
        promotedToL3.push(entry.id);
      }
    } else {
      remainingL2.push(entry);
    }
  }

  return {
    l1: nextL1,
    l2: remainingL2,
    l3: nextL3,
    report: { promotedToL2, promotedToL3, blockedBySurprise, evicted },
  };
}

function runLogsAuditConsolidation({
  memoryState,
  findings = [],
  consolidateOpts = {},
}) {
  const enrichedState = attachSurpriseFromLogsAndAudit(memoryState, findings);
  const result = consolidateMemory(enrichedState, consolidateOpts);
  return {
    enrichedState,
    ...result,
  };
}

test('Calcule correctement le score de rétention et la rétention infinie si pinned', () => {
  assert.equal(
    retentionScore({ confidence: 0.9, hits: 2, decay_rate: 0.35, pinned: false }),
    1.2277
  );
  assert.equal(
    retentionScore({ confidence: 1.0, hits: 12, decay_rate: 0.01, pinned: true }),
    Infinity
  );
});

test('Promeut L1 -> L2 -> L3 et évince les entrées sous le seuil minimal', () => {
  const state = {
    l1: [
      { id: 'l1-promo', tier: 'L1_SESSION', key: 'k1', value: 'v1', confidence: 0.9, decay_rate: 0.35, hits: 3, surprise: 0.1, pinned: false },
      { id: 'l1-evict', tier: 'L1_SESSION', key: 'k2', value: 'v2', confidence: 0.2, decay_rate: 0.5, hits: 0, surprise: 0.1, pinned: false },
    ],
    l2: [
      { id: 'l2-promo', tier: 'L2_PROJECT', key: 'k3', value: 'v3', confidence: 0.95, decay_rate: 0.08, hits: 8, surprise: 0.1, pinned: false },
    ],
    l3: [
      { id: 'l3-pin', tier: 'L3_PROFILE', key: 'k4', value: 'v4', confidence: 1.0, decay_rate: 0.01, hits: 12, surprise: 0.05, pinned: true },
    ],
  };

  const res = consolidateMemory(state);
  assert.deepEqual(res.report.promotedToL2, ['l1-promo']);
  assert.deepEqual(res.report.promotedToL3, ['l2-promo']);
  assert.deepEqual(res.report.evicted, ['l1-evict']);
  assert.equal(res.l1.length, 0);
  assert.ok(res.l2.some((x) => x.id === 'l1-promo' && x.tier === 'L2_PROJECT'));
  assert.ok(res.l3.some((x) => x.id === 'l2-promo' && x.tier === 'L3_PROFILE'));
  assert.ok(res.l3.some((x) => x.id === 'l3-pin' && x.pinned === true));
});

test('Applique une décroissance effective plus élevée quand la surprise augmente', () => {
  const lowSurprise = { confidence: 0.9, decay_rate: 0.35, hits: 4, surprise: 0.1, pinned: false };
  const highSurprise = { confidence: 0.9, decay_rate: 0.35, hits: 4, surprise: 0.8, pinned: false };

  assert.equal(effectiveDecay(lowSurprise), 0.2949);
  assert.equal(effectiveDecay(highSurprise), 0.4349);
  assert.ok(effectiveDecay(highSurprise) > effectiveDecay(lowSurprise));
  assert.equal(retentionScoreAdaptive(lowSurprise), 1.7387);
  assert.equal(retentionScoreAdaptive(highSurprise), 1.858);
});

test('Bloque la promotion L1 -> L2 et L2 -> L3 lorsque surprise > 0.6', () => {
  const state = {
    l1: [
      { id: 'l1-surpris', tier: 'L1_SESSION', key: 'k_s1', value: 'v_s1', confidence: 0.95, decay_rate: 0.35, hits: 5, surprise: 0.75, pinned: false },
    ],
    l2: [
      { id: 'l2-surpris', tier: 'L2_PROJECT', key: 'k_s2', value: 'v_s2', confidence: 0.95, decay_rate: 0.08, hits: 10, surprise: 0.65, pinned: false },
    ],
    l3: [],
  };

  const res = consolidateMemory(state);
  assert.deepEqual(res.report.promotedToL2, []);
  assert.deepEqual(res.report.promotedToL3, []);
  assert.deepEqual(res.report.blockedBySurprise, ['l1-surpris', 'l2-surpris']);
  assert.equal(res.l1.length, 1);
  assert.equal(res.l1[0].id, 'l1-surpris');
  assert.equal(res.l2.length, 1);
  assert.equal(res.l2[0].id, 'l2-surpris');
  assert.equal(res.l3.length, 0);
});

test('runLogsAuditConsolidation calcule surprise depuis les écarts et bloque la promotion si surprise > 0.6', () => {
  const state = {
    l1: [
      { id: 'l1-audit-err', tier: 'L1_SESSION', key: 'tui_layout', value: '76c', confidence: 0.95, decay_rate: 0.35, hits: 5, surprise: 0.1, pinned: false },
      { id: 'l1-audit-ok', tier: 'L1_SESSION', key: 'cms_focus', value: 'v2', confidence: 0.9, decay_rate: 0.35, hits: 4, surprise: 0.5, pinned: false },
    ],
    l2: [],
    l3: [],
  };

  const findings = [
    {
      entryId: 'l1-audit-err',
      valueChanged: true,
      widthMismatch: true,
      refConflict: false,
      auditMismatch: true,
    },
    {
      entryId: 'l1-audit-ok',
      valueChanged: true,
      widthMismatch: false,
      refConflict: false,
      auditMismatch: false,
    },
  ];

  const out = runLogsAuditConsolidation({
    memoryState: state,
    findings,
    consolidateOpts: { maxPromotionSurprise: 0.6 },
  });

  const errEntryEnriched = out.enrichedState.l1.find((e) => e.id === 'l1-audit-err');
  const okEntryEnriched = out.enrichedState.l1.find((e) => e.id === 'l1-audit-ok');

  assert.equal(errEntryEnriched.surprise, 1.0);
  assert.equal(okEntryEnriched.surprise, 0.3);
  assert.deepEqual(out.report.blockedBySurprise, ['l1-audit-err']);
  assert.deepEqual(out.report.promotedToL2, ['l1-audit-ok']);
  assert.equal(out.l1.length, 1);
  assert.equal(out.l1[0].id, 'l1-audit-err');
  assert.equal(out.l2.length, 1);
  assert.equal(out.l2[0].id, 'l1-audit-ok');
});