// gemini-os-cms-tui.mjs
// Noyau unifie Gemini-OS (76 cols / 48 cols mobile) + gestionnaire /cms (L1/L2/L3)

const BORDERS_DOUBLE = {
  tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║',
  lj: '╠', rj: '╣', tj: '╦', bj: '╩', x: '╬'
};
const BORDERS_SINGLE = {
  tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│',
  lj: '├', rj: '┤', tj: '┬', bj: '┴', x: '┼'
};
const SHADING = ['·', ':', '░', '▒', '▓', '█'];

function fit(str, width) {
  const s = String(str ?? '');
  if (s.length > width) return s.slice(0, Math.max(0, width - 1)) + '…';
  return s.padEnd(width, ' ');
}

function center(str, width) {
  const s = String(str ?? '');
  if (s.length >= width) return fit(s, width);
  const pad = width - s.length;
  const left = Math.floor(pad / 2);
  const right = pad - left;
  return ' '.repeat(left) + s + ' '.repeat(right);
}

function gauge(ratio, slots = 10) {
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
  const scaled = clamped * slots;
  let out = '';
  for (let i = 0; i < slots; i++) {
    const diff = scaled - i;
    if (diff >= 1) out += '█';
    else if (diff >= 0.75) out += '▓';
    else if (diff >= 0.5) out += '▒';
    else if (diff >= 0.25) out += '░';
    else if (diff > 0.05) out += '·';
    else out += ' ';
  }
  return out;
}

export class CmsTuiEngine {
  constructor(initialState = {}) {
    this.state = {
      node: 'BN-01',
      port: 3222,
      cvnuLevel: 5,
      rupAmount: 4100.0,
      mobile: Boolean(initialState.mobile),
      l1: initialState.l1 ?? [
        { id: 'l1-001', key: 'cms_tui_bind', val: 'Gemini-OS 76c', hits: 3, conf: 0.92, decay: 0.25, pinned: false }
      ],
      l2: initialState.l2 ?? [
        { id: 'l2-qbit-v35', key: 'qbit_studio', val: 'v3.5 3D/1024b', hits: 5, conf: 0.96, decay: 0.08, pinned: false }
      ],
      l3: initialState.l3 ?? [
        { id: 'l3-stack', key: 'ui_contract', val: 'DSFR+RGAA+1.0ch', hits: 14, conf: 1.0, decay: 0.01, pinned: true }
      ]
    };
  }

  retentionScore(e) {
    if (e.pinned) return Infinity;
    return Number((e.conf * (1 + Math.log1p(e.hits)) * (1 - e.decay)).toFixed(2));
  }

  allEntries() {
    return [
      ...this.state.l1.map((x) => ({ ...x, tier: 'L1' })),
      ...this.state.l2.map((x) => ({ ...x, tier: 'L2' })),
      ...this.state.l3.map((x) => ({ ...x, tier: 'L3' }))
    ];
  }

  exec(rawCmd = '/cms status') {
    const tokens = String(rawCmd).trim().split(/\s+/).filter(Boolean);
    if (tokens.includes('--mobile')) this.state.mobile = true;
    if (tokens.includes('--desktop')) this.state.mobile = false;

    const jsonMode = tokens.includes('--json');
    const filtered = tokens.filter((t) => !t.startsWith('--') && t !== '/cms');
    const sub = filtered[0] ?? 'status';
    const arg1 = filtered[1];

    let lastAction = `STATUS L1:${this.state.l1.length} L2:${this.state.l2.length} L3:${this.state.l3.length}`;

    if (sub === 'pin' && arg1) {
      const target = this.allEntries().find((e) => e.id === arg1 || e.key === arg1);
      if (target) {
        const list = this.state[target.tier.toLowerCase()];
        const item = list.find((x) => x.id === target.id);
        if (item) item.pinned = true;
        lastAction = `PIN ${target.id} [OK]`;
      } else {
        lastAction = `PIN ${arg1} [NOT_FOUND]`;
      }
    } else if (sub === 'unpin' && arg1) {
      const target = this.allEntries().find((e) => e.id === arg1 || e.key === arg1);
      if (target) {
        const list = this.state[target.tier.toLowerCase()];
        const item = list.find((x) => x.id === target.id);
        if (item) item.pinned = false;
        lastAction = `UNPIN ${target.id} [OK]`;
      } else {
        lastAction = `UNPIN ${arg1} [NOT_FOUND]`;
      }
    } else if (sub === 'purge') {
      const before = this.state.l1.length;
      this.state.l1 = this.state.l1.filter((x) => x.pinned);
      lastAction = `PURGE L1: -${before - this.state.l1.length} (KEPT ${this.state.l1.length})`;
    } else if (sub === 'consolidate') {
      let moved = 0;
      const keepL1 = [];
      for (const item of this.state.l1) {
        if (!item.pinned && this.retentionScore(item) < 0.3) continue;
        if (!item.pinned && item.hits >= 3) {
          this.state.l2.push({ ...item, id: `l2-${item.id.split('-').pop()}`, decay: 0.08 });
          moved++;
        } else {
          keepL1.push(item);
        }
      }
      this.state.l1 = keepL1;
      lastAction = `CONSOLIDATE L1->L2: +${moved} PROMOTED`;
    }

    if (jsonMode) {
      return JSON.stringify({
        node: this.state.node,
        port: this.state.port,
        lastAction,
        tiers: {
          L1_SESSION: this.state.l1,
          L2_PROJECT: this.state.l2,
          L3_PROFILE: this.state.l3
        }
      }, null, 2);
    }

    return this.state.mobile ? this.render48(lastAction) : this.render76(lastAction);
  }

  render76(lastAction) {
    const b = BORDERS_DOUBLE;
    const s = BORDERS_SINGLE;
    const lines = [];
    // Total = 1 + 37 + 1 + 36 + 1 = 76
    lines.push(`${b.tl}${b.h.repeat(74)}${b.tr}`);
    lines.push(`${b.v}${center('GEMINI-OS // UNIFIED TUI & CONTINUUM MEMORY SYSTEM (/cms)', 74)}${b.v}`);
    lines.push(`${b.lj}${b.h.repeat(37)}${b.tj}${b.h.repeat(36)}${b.rj}`);
    lines.push(`${b.v}${fit(` NODE:${this.state.node} PORT:${this.state.port} LVL:${this.state.cvnuLevel}`, 37)}${b.v}${fit(` ACT: ${lastAction}`, 36)}${b.v}`);
    lines.push(`${b.lj}${b.h.repeat(37)}${b.x}${b.h.repeat(36)}${b.rj}`);

    const leftRows = [
      ' TIERS & RETENTION [1.00CH]',
      ` ${s.h.repeat(35)}`,
      ` L1 SESSION (${String(this.state.l1.length).padStart(2, '0')}) [${gauge(this.state.l1.length / 6, 8)}]`,
      ` L2 PROJECT (${String(this.state.l2.length).padStart(2, '0')}) [${gauge(this.state.l2.length / 6, 8)}]`,
      ` L3 PROFILE (${String(this.state.l3.length).padStart(2, '0')}) [${gauge(this.state.l3.length / 4, 8)}]`,
      ` RUP BASE: ${this.state.rupAmount.toFixed(2)} EUR`,
      ' CMDS: pin | unpin | purge | cons',
      ' FLAGS: --mobile | --json'
    ];

    const entries = this.allEntries().slice(0, 8);
    const rightRows = [];
    for (let i = 0; i < 8; i++) {
      const e = entries[i];
      if (!e) {
        rightRows.push(' · [EMPTY SLOT]');
      } else {
        const pinTag = e.pinned ? '*' : ' ';
        const score = e.pinned ? 'INF ' : this.retentionScore(e).toFixed(2);
        rightRows.push(` ${e.tier}${pinTag} ${e.key}:${e.val} [${score}]`);
      }
    }

    for (let i = 0; i < 8; i++) {
      lines.push(`${b.v}${fit(leftRows[i], 37)}${b.v}${fit(rightRows[i], 36)}${b.v}`);
    }

    lines.push(`${b.bl}${b.h.repeat(37)}${b.bj}${b.h.repeat(36)}${b.br}`);
    lines.push('ia-local@gemini-os:~$');
    return lines.join('\n');
  }

  render48(lastAction) {
    const b = BORDERS_DOUBLE;
    const lines = [];
    // Total = 1 + 46 + 1 = 48
    lines.push(`${b.tl}${b.h.repeat(46)}${b.tr}`);
    lines.push(`${b.v}${center('GEMINI-OS // /CMS [MOBILE 48C]', 46)}${b.v}`);
    lines.push(`${b.lj}${b.h.repeat(46)}${b.rj}`);
    lines.push(`${b.v}${fit(` ${lastAction}`, 46)}${b.v}`);
    lines.push(`${b.v}${fit(` L1:${this.state.l1.length} L2:${this.state.l2.length} L3:${this.state.l3.length} | ${this.state.rupAmount}E`, 46)}${b.v}`);
    for (const e of this.allEntries().slice(0, 5)) {
      const p = e.pinned ? '[PIN]' : '[   ]';
      lines.push(`${b.v}${fit(` ${e.tier}${p} ${e.key}=${e.val}`, 46)}${b.v}`);
    }
    lines.push(`${b.bl}${b.h.repeat(46)}${b.br}`);
    lines.push('ia-local@gemini-os:~$');
    return lines.join('\n');
  }
}

// Exemple d'execution directe :
// const cms = new CmsTuiEngine();
// console.log(cms.exec('/cms status'));