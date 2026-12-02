import fs from 'node:fs/promises';
import path from 'node:path';
import { recordSessionEvent } from './cms-router.mjs';
import { consolidateMemory } from './cms-consolidator.mjs';

/**
 * Audite une trace d'exécution { command, output, expectedCols }
 * et retourne un rapport structuré.
 */
export function auditTrace({ command, output, expectedCols = 76 }) {
  const findings = [];

  if (command.includes('--json')) {
    try {
      JSON.parse(output);
    } catch {
      findings.push({ severity: 'MAJEUR', rule: 'json_rfc8259_valid', fix: 'Sortie JSON invalide' });
    }
  } else {
    const lines = String(output).split('\n').filter((l) => !l.startsWith('ia-local@gemini-os:'));
    const badLine = lines.find((l) => l.length > expectedCols);
    if (badLine) {
      findings.push({
        severity: 'MAJEUR',
        rule: `tui_width_${expectedCols}c`,
        fix: `Ligne de ${badLine.length} cols (> ${expectedCols})`
      });
    }
    if (!String(output).includes('ia-local@gemini-os:~$')) {
      findings.push({
        severity: 'MINEUR',
        rule: 'prompt_footer',
        fix: 'Prompt terminal final manquant'
      });
    }
  }

  return { passed: findings.length === 0, findings };
}

/**
 * Exécute un cycle complet : enregistrement L1 -> audit -> consolidation -> évaluation.
 */
export async function runLearningCycle(traces, evalSuite, project = 'Gemini-OS') {
  const auditResults = [];

  for (const trace of traces) {
    const report = auditTrace(trace);
    auditResults.push(report);

    await recordSessionEvent(
      `trace:${trace.command}`,
      { passed: report.passed, findings: report.findings },
      project
    );

    for (const f of report.findings) {
      await recordSessionEvent(`rule:${f.rule}`, f.fix, project);
    }
  }

  const consolidation = await consolidateMemory();

  let evalPassed = 0;
  for (const testCase of evalSuite) {
    const res = auditTrace(testCase);
    if (res.passed) evalPassed += 1;
  }

  return {
    audited: auditResults.length,
    audit_passed: auditResults.filter((r) => r.passed).length,
    consolidation,
    eval_score: `${evalPassed}/${evalSuite.length}`
  };
}