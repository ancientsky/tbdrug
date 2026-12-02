// Visual components: dose display with mg/kg gauge, treatment timeline, decision trace.

import { h, uid, icon, fmt, SOURCE_LABEL } from './dom.js';
import { Badge, CiteChip } from './components.js';

export const FREQ_LABEL = {
  daily: '每日 1 次', qd: '每日 1 次', tiw: '每週 3 次', biw_tiw: '每週 2–3 次', biw: '每週 2 次',
  weekly: '每週 1 次', bid: '每日 2 次', tid: '每日 3 次',
};

/**
 * DosePill({ drug, name, doseMg, unit='mg', frequency, mgPerKg, range|rangeMgPerKg:[lo,hi], targetMgPerKg,
 *            maxMg, tablets:[string | { label } | { strengthMg, count }], notes:[string], badge })
 * Shows the dose, the tablet breakdown and a mg/kg gauge with a text equivalent.
 */
export function DosePill(d) {
  const range = d.rangeMgPerKg || d.range;
  const hasGauge = Array.isArray(range) && range.length === 2 && d.mgPerKg != null && Number.isFinite(Number(d.mgPerKg));
  let status = null;
  if (hasGauge) status = d.mgPerKg < range[0] - 1e-9 ? 'low' : (d.mgPerKg > range[1] + 1e-9 ? 'high' : 'ok');
  // 引擎以體重分級（表 6-1／6-2）判定為符合時（inRange / bandConformant），不得顯示為超出範圍：
  // 指引的分級劑量換算 mg/kg 有時略出其所列範圍，屬指引本身的不一致。
  const numericOut = status === 'low' || status === 'high';
  const band = numericOut && (d.inRange === true || d.bandConformant === true);
  if (band) status = 'ok';
  const statusText = band ? '依指引體重分級（換算 mg/kg 略出所列範圍）'
    : { low: '低於建議範圍', high: '高於建議範圍', ok: '在建議範圍內' }[status];
  const tabs = (d.tablets || []).map((t) => (typeof t === 'string' ? t : (t.label || `${t.product ? `${t.product} ` : ''}${t.strengthMg} mg × ${t.count} 顆`)));
  const freq = FREQ_LABEL[d.frequency] || d.frequency || '';
  return h('div.dose', { class: status && status !== 'ok' ? 'is-out' : '' },
    h('div.dose-top',
      h('span.dose-code', d.drug),
      d.name ? h('span.dose-name', d.name) : null,
      d.badge ? Badge(d.badge, 'accent') : null,
      h('span.dose-amount', d.doseMg != null ? `${Number(d.doseMg).toLocaleString('zh-TW')} ` : '— ', h('small', `${d.unit || 'mg'}${freq ? `・${freq}` : ''}`))),
    tabs.length ? h('ul.dose-tabs', { 'aria-label': '劑型與顆數' }, tabs.map((t) => h('li', Badge(t, 'primary', 'pill')))) : null,
    hasGauge ? h('div.dose-gauge', gaugeSvg(d.mgPerKg, range, d.targetMgPerKg),
      h('p.dose-gauge-text',
        `換算 ${fmt.num(d.mgPerKg, 1)} mg/kg；建議 ${range[0]}–${range[1]} mg/kg`,
        d.maxMg ? `，每日上限 ${Number(d.maxMg).toLocaleString('zh-TW')} mg` : '', '。 ',
        Badge(statusText, status === 'ok' ? 'success' : 'danger', status === 'ok' ? 'success' : 'warning'))) : null,
    d.notes && d.notes.length ? h('ul.dose-notes', d.notes.map((n) => h('li', n))) : null);
}

function gaugeSvg(value, [lo, hi], target) {
  const W = 300; const pad = 8;
  const max = Math.max(hi * 1.45, value * 1.12, 1);
  const x = (v) => pad + (Math.max(0, Math.min(max, v)) / max) * (W - pad * 2);
  return h('svg', { viewBox: `0 0 ${W} 34`, 'aria-hidden': 'true', focusable: 'false', preserveAspectRatio: 'none' },
    h('rect', { class: 'gauge-track', x: pad, y: 6, width: W - pad * 2, height: 8, rx: 4 }),
    h('rect', { class: 'gauge-range', x: x(lo), y: 4, width: Math.max(2, x(hi) - x(lo)), height: 12, rx: 3 }),
    target != null ? h('line', { class: 'tl-axis', x1: x(target), x2: x(target), y1: 2, y2: 18 }) : null,
    h('circle', { class: 'gauge-marker', cx: x(value), cy: 10, r: 7 }),
    h('text', { class: 'gauge-label', x: x(lo), y: 31, 'text-anchor': 'middle' }, String(lo)),
    h('text', { class: 'gauge-label', x: x(hi), y: 31, 'text-anchor': 'middle' }, String(hi)));
}

/**
 * Timeline({ title, segments:[{ label, days, kind:'phase'|'gap', detail, start, end }], markers:[{ day, label }], unitDays=30 })
 * SVG bar (role="img" with a summary label) plus a visible ordered legend that is the full text alternative.
 * `start`/`end` are optional ISO dates shown in the legend; a "month" is 30 days per the guideline.
 */
export function Timeline({ title = '療程時間軸', segments = [], markers = [], unitDays = 30 }) {
  const total = segments.reduce((s, x) => s + (x.days || 0), 0) || 1;
  const W = 720; const padX = 10; const barY = 26; const barH = 26;
  const x = (day) => padX + (day / total) * (W - padX * 2);
  let acc = 0;
  // 同一治療階段（phaseId／id 相同，例如中斷後接續的「加強期（續）」）沿用同一顏色，不因中斷而換色。
  const phaseColour = new Map();
  const rects = []; const legend = [];
  segments.forEach((s, i) => {
    const isGap = s.kind === 'gap';
    const key = s.phaseId ?? s.id ?? `seg-${i}`;
    if (!isGap && !phaseColour.has(key)) phaseColour.set(key, phaseColour.size);
    const cls = isGap ? 'tl-gap' : `tl-phase-${phaseColour.get(key) % 4}`;
    rects.push(h('rect', { class: cls, x: x(acc) + 1, y: barY, width: Math.max(2, x(acc + s.days) - x(acc) - 2), height: barH, rx: 6 }));
    legend.push(h('li', h('span.swatch', { class: cls, 'aria-hidden': 'true' }),
      h('strong', s.label), h('span', `${s.days} 天（約 ${fmt.num(s.days / unitDays, 1)} 個月）`),
      s.start ? h('span.muted', `${fmt.date(s.start)} → ${fmt.date(s.end)}`) : null,
      s.detail ? h('span.muted', s.detail) : null, isGap ? Badge('中斷', 'danger', 'pause') : null));
    acc += s.days;
  });
  const ticks = [];
  const step = total / unitDays > 14 ? 3 : 1;
  for (let m = 0; m * unitDays <= total + 0.5; m += step) {
    ticks.push(h('line', { class: 'tl-axis', x1: x(m * unitDays), x2: x(m * unitDays), y1: barY + barH + 2, y2: barY + barH + 8 }));
    ticks.push(h('text', { class: 'tl-text', x: x(m * unitDays), y: barY + barH + 22, 'text-anchor': m === 0 ? 'start' : 'middle' }, `${m}月`));
  }
  const marks = markers.filter((m) => m.day >= 0 && m.day <= total).map((m, i) => h('g', null,
    h('line', { class: 'tl-axis', x1: x(m.day), x2: x(m.day), y1: 14, y2: barY + barH }),
    h('circle', { class: 'tl-marker', cx: x(m.day), cy: 12, r: 5 }),
    h('text', { class: 'tl-text', x: x(m.day), y: 9, 'text-anchor': 'middle', 'font-size': 10 }, String(i + 1))));
  const summary = `${title}：共 ${total} 天，${segments.map((s) => `${s.label} ${s.days} 天`).join('、')}`;
  const lid = uid('tl');
  return h('figure.timeline', { style: { margin: 0 } },
    h('svg', { viewBox: `0 0 ${W} ${barY + barH + 28}`, role: 'img', 'aria-label': summary }, rects, ticks, marks),
    h('figcaption', { id: lid, class: 'sr-only' }, `${title}（文字說明如下）`),
    h('ol.timeline-legend', { 'aria-labelledby': lid }, legend),
    markers.length ? h('ol.timeline-legend', { 'aria-label': '時間軸標記' }, markers.map((m, i) => h('li', Badge(String(i + 1)), h('span', `第 ${m.day} 天`), m.date ? h('span.muted', fmt.date(m.date)) : null, h('span', m.label)))) : null);
}

/**
 * DecisionTrace(trace, { title='決策邏輯', open=false, headingLevel=3 })
 * trace: [{ ruleId, title, when, inputs, outcome, cite, source }]
 *   - when:    the condition that fired (string)
 *   - inputs:  object { 體重: '52 kg', … } | array of strings | string — the data the rule used
 *   - outcome: what the rule concluded (string)
 *   - cite / source: guideline citation; source ≠ 'TW' is flagged as 補充來源
 * Renders a keyboard-accessible <details> panel with ordered steps and a link to #/rules?id=<ruleId>.
 */
export function DecisionTrace(trace = [], { title = '決策邏輯', open = false, headingLevel = 3 } = {}) {
  const chev = icon('chevron'); chev.classList.add('chev');
  const steps = (trace || []).filter(Boolean);
  const inputsNode = (inputs) => {
    if (inputs == null || inputs === '') return null;
    const items = Array.isArray(inputs) ? inputs.map(String)
      : (typeof inputs === 'object' ? Object.entries(inputs).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}：${typeof v === 'boolean' ? (v ? '是' : '否') : v}`) : [String(inputs)]);
    return items.length ? h('ul.trace-inputs', items.map((t) => h('li', t))) : null;
  };
  return h('details.trace', { open },
    h('summary', h('span.trace-ico', { 'aria-hidden': 'true' }, icon('logic')), h('span', title, ' ', h('span.trace-count', steps.length ? `共 ${steps.length} 條規則` : '無')), chev),
    h('div.trace-body',
      steps.length ? h('ol.trace-steps', steps.map((s) => {
        const inp = inputsNode(s.inputs);
        return h('li.trace-step',
          h(`h${headingLevel}.trace-title`, s.title || s.ruleId || '規則'),
          h('dl.trace-dl',
            s.when ? [h('dt', '條件'), h('dd', s.when)] : null,
            inp ? [h('dt', '使用的資料'), h('dd', inp)] : null,
            s.outcome ? [h('dt', '結論'), h('dd.trace-outcome', s.outcome)] : null),
          h('div.trace-meta', CiteChip(s.cite, s.source),
            s.source === 'TW' || !s.source || s.source === 'TOOL' ? null : h('span.sr-only', `非台灣指引內容，來源 ${SOURCE_LABEL[s.source] || s.source}`),
            s.ruleId ? h('a.rule-link', { href: `#/rules?id=${encodeURIComponent(s.ruleId)}` }, `查看規則 ${s.ruleId}`) : null));
      })) : h('p.muted', '此結果沒有可顯示的決策步驟。'),
      h('p.small.muted', { style: { marginTop: 'var(--sp-3)' } }, '完整規則清單與出處請見「', h('a', { href: '#/rules' }, '決策邏輯'), '」。')));
}
