// 潛伏結核感染（#/ltbi）共用：標籤、日期、文字輸出、小型視覺元件。
// 本檔只負責呈現；所有臨床判斷一律來自 js/engine（recommendLtbi / ltbiResume / ltbiSwitch …）。
import { h, icon, fmt, uid, Badge, CiteChip, DataTable } from '../../ui/index.js';
import * as E from '../../engine/index.js';

export const REGIMEN_IDS = Object.keys(E.LTBI_REGIMENS);

/**
 * 唯一的「安心」色調判定：結果被拒、被阻擋或帶有危險警示時，任何成功樣式一律改為中性（文字不變）。
 * reassuringTone(blocked) → 'success' | null（Badge 之中性樣式）；verdict 之中性為 'info'。
 */
export const reassuringTone = (blocked, tone = 'success') => (blocked ? null : tone);
export const verdictTone = (tone, blocked) => (tone === 'success' && blocked ? 'info' : tone);
/** 結果是否不得呈現成功樣式：被拒／不可排程／任何危險警示 */
export const isBlocked = (res, extra = false) => !!extra || !res || res.ok === false || res.schedulable === false || (res.alerts || []).some((a) => a && a.level === 'danger');
export const FREQ = { daily: '每日 1 次', weekly: '每週 1 次', tiw: '每週 3 次' };
export const DRUG_ZH = { INH: 'isoniazid', RPT: 'rifapentine', RMP: 'rifampicin', LFX: 'levofloxacin', MFX: 'moxifloxacin' };

/** 處方短標籤（不含劑量）："3HP・每週 1 次・12 劑" */
export function regimenShort(id) {
  const r = E.LTBI_REGIMENS[id];
  return r ? `${r.id}・${FREQ[r.frequency] || r.frequency}・${r.doses} 劑` : id;
}
export const regimenOptions = () => REGIMEN_IDS.map((id) => ({ value: id, label: E.LTBI_REGIMENS[id].name }));

/** 本機今日（YYYY-MM-DD）。 */
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const isIso = (s) => E.isIsoDate(s);

/** 無法以現有劑型湊出時的顯示文字（引擎 needsCompounding／tablets:null） */
export const tabletFallback = (d) => (d.needsCompounding ? '無整顆／半顆規格：需由藥師調劑分包' : '現有劑型無法湊出：需個別調配');
export const tabletShort = (d) => (d.tablets && d.tablets.length ? d.tablets.map((t) => `${t.strengthMg} mg × ${t.count} 顆`).join(' + ') : tabletFallback(d));
/** 劑量列是否需個別化（引擎旗標） */
export const lineNeedsIndividual = (d) => !!d && (d.individualize || d.inRange === false);

/** 一劑的文字：「INH 900 mg（isoniazid 300 mg × 3 顆）」 */
export function doseText(d) {
  const tabs = Array.isArray(d.tablets) && d.tablets.length ? d.tablets.map((t) => t.label || `${t.strengthMg} mg × ${t.count} 顆`).join(' + ') : tabletFallback(d);
  return `${d.drug} ${fmt.mg(d.doseMg)}（${tabs}）${lineNeedsIndividual(d) ? '［劑量需個別化］' : ''}`;
}
/** 複方簡稱與成分（成分取自引擎 fdcInfo） */
export function fdcName(f) {
  if (!f) return '';
  return f.product === 'HP-FDC' ? 'HP 複方' : /^RFN/.test(f.product) ? 'Rifinah 二合一' : f.product === 'RH-DT' ? 'RH 75/50 兒童可溶錠' : f.label;
}
export function fdcComponents(f) {
  const info = f && E.fdcInfo(f.product);
  const comp = info && info.components;
  return comp ? Object.entries(comp).map(([k, v]) => `${k} ${v} mg`).join(' / ') : '';
}
export function fdcText(f) {
  return f && f.tablets ? `${fdcName(f)}（${fdcComponents(f) || f.label}）每次 ${f.tablets} 顆` : null;
}

/* 表 9-1：ART 與 rifamycin（引擎 artRifamycin） */
export const ART_STATUS = {
  ok: { text: '可併用', tone: 'success', icon: 'check' },
  adjust: { text: '需調整 ART 劑量', tone: 'warning', icon: 'warning' },
  caution: { text: '需監測病毒量', tone: 'warning', icon: 'warning' },
  no: { text: '不建議併用', tone: 'danger', icon: 'danger' },
  unspecified: { text: '需指定藥物', tone: 'danger', icon: 'danger' },
  unknown: { text: '表 9-1 未列', tone: 'info', icon: 'info' },
};
export function artTable(art, blocked = false) {
  const rows = [
    { reg: '3HP', key: 'hp3', sub: '每週 rifapentine 900 mg' },
    { reg: '1HP', key: 'hp1', sub: '每日 rifapentine 600 mg' },
    { reg: '3HR、4R', key: 'rmp', sub: 'rifampin' },
  ].map((r) => ({ ...r, ...E.artRifamycin(art, r.key) }));
  return DataTable({
    caption: `ART「${E.ART_LABEL[art] || art}」與含 rifamycin 處方（表 9-1）`,
    rowHeader: 'reg',
    columns: [
      { key: 'reg', label: '處方', render: (r) => [r.reg, h('span.lt-td-sub', r.sub)] },
      { key: 'status', label: '判定', render: (r) => { const s = ART_STATUS[r.status] || ART_STATUS.unknown; return Badge(s.text, s.tone === 'success' ? reassuringTone(blocked) : s.tone, s.icon); } },
      { key: 'note', label: '說明（表 9-1）' },
    ],
    rows,
  });
}

/** 決定性的唯讀事實列（dl）。 */
export function facts(items) {
  return h('dl.lt-facts', items.filter(Boolean).map((f) => h('div.lt-fact', { class: f.tone ? `tone-${f.tone}` : '' },
    h('dt', f.k), h('dd', f.icon ? icon(f.icon) : null, h('span', f.v), f.sub ? h('span.lt-fact-sub', f.sub) : null))));
}

/** 醒目的結論區塊（圖示＋文字＋顏色，不只靠顏色）。 */
export function verdict({ tone = 'info', kicker, label, sub, extra, headingLevel }) {
  tone = tone || 'info';
  const ico = { danger: 'danger', warning: 'warning', success: 'success', info: 'info' }[tone] || 'info';
  return h('div.lt-verdict', { class: `tone-${tone}` },
    h('span.lt-verdict-icon', { 'aria-hidden': 'true' }, icon(ico)),
    h('div.lt-verdict-body',
      kicker ? h('p.lt-kicker', kicker) : null,
      h(headingLevel ? `h${headingLevel}.lt-verdict-label` : 'p.lt-verdict-label', label),
      sub ? h('p.lt-verdict-sub', sub) : null,
      extra || null));
}

/** 持續顯示的免責說明（結果附近）。 */
export function disclaimer() {
  return h('p.lt-disclaimer.small', icon('info'),
    h('span', '依《結核病診治指引》第七版規則計算，僅供臨床決策輔助；開立前請再確認病人條件、併用藥物與禁忌，並以臨床判斷為準，必要時諮詢專家或轉介 TMTC。'));
}

export function waiting(text) { return h('div.lt-waiting', icon('info'), h('p', text)); }

export const cites = (cite, source) => h('span.lt-cites', CiteChip(cite, source));

/**
 * 劑次圖：已服（實心）／剩餘（空心）。≤ 40 劑逐劑畫點，否則畫比例條。皆附文字說明。
 */
export function doseStrip({ taken, total, label = '劑次進度', takenWord = '已服' }) {
  const remaining = Math.max(0, total - taken);
  const pct = total ? Math.round((taken / total) * 100) : 0;
  const text = `${label}：${takenWord} ${taken} 劑、剩餘 ${remaining} 劑，共 ${total} 劑（${pct}%）`;
  let svg;
  if (total <= 40) {
    const per = total <= 14 ? total : Math.ceil(total / 2);
    const rows = Math.ceil(total / per); const gap = 6; const r = 9; const cell = r * 2 + gap;
    const W = per * cell; const H = rows * cell;
    const dots = [];
    for (let i = 0; i < total; i += 1) {
      const cx = (i % per) * cell + r + 1; const cy = Math.floor(i / per) * cell + r + 1;
      dots.push(h('circle', { class: i < taken ? 'lt-pip is-taken' : 'lt-pip', cx, cy, r }));
    }
    svg = h('svg.lt-pips', { viewBox: `0 0 ${W + 2} ${H + 2 - gap}`, 'aria-hidden': 'true', focusable: 'false' }, dots);
  } else {
    const W = 600; const tw = total ? (taken / total) * W : 0;
    svg = h('svg.lt-bar', { viewBox: `0 0 ${W} 20`, preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' },
      h('rect', { class: 'lt-bar-rest', x: 0.75, y: 0.75, width: W - 1.5, height: 18.5, rx: 9 }),
      tw > 0 ? h('rect', { class: 'lt-bar-taken', x: 0, y: 0, width: Math.max(4, tw), height: 20, rx: 10 }) : null);
  }
  return h('figure.lt-strip', { role: 'group', 'aria-label': text },
    svg,
    h('figcaption.lt-legend',
      h('span', h('span.lt-key.is-taken', { 'aria-hidden': 'true' }), `${takenWord} ${taken} 劑`),
      h('span', h('span.lt-key', { 'aria-hidden': 'true' }), `剩餘 ${remaining} 劑`),
      h('span.muted', `共 ${total} 劑（完成 ${pct}%）`)));
}

/**
 * 時間窗圖：開始日 → 完治期限，標出接續日與預計完成日；超過期限的部分以斜線＋文字標示。
 */
export function windowBar({ start, deadline, marks = [], over = null, label = '完治期限時間窗' }) {
  const allDates = [start, deadline, ...marks.map((m) => m.date), over].filter(Boolean);
  const end = allDates.reduce((a, b) => (b > a ? b : a), deadline);
  const span = Math.max(1, E.diffDays(start, end));
  const W = 600; const pad = 14;
  const x = (d) => pad + (E.diffDays(start, d) / span) * (W - pad * 2);
  const parts = [
    h('rect', { class: 'lt-win-track', x: pad, y: 18, width: W - pad * 2, height: 14, rx: 7 }),
    h('rect', { class: 'lt-win-ok', x: pad, y: 18, width: Math.max(2, x(deadline) - pad), height: 14, rx: 7 }),
  ];
  if (over && over > deadline) parts.push(h('rect', { class: 'lt-win-over', x: x(deadline), y: 18, width: Math.max(3, x(over) - x(deadline)), height: 14, rx: 3 }));
  parts.push(h('line', { class: 'lt-win-deadline', x1: x(deadline), x2: x(deadline), y1: 8, y2: 42 }));
  marks.forEach((m, i) => {
    parts.push(h('line', { class: 'lt-win-mark', x1: x(m.date), x2: x(m.date), y1: 12, y2: 38 }));
    parts.push(h('circle', { class: `lt-win-dot k-${m.kind || 'a'}`, cx: x(m.date), cy: 25, r: 7 }));
    parts.push(h('text', { class: 'lt-win-num', x: x(m.date), y: 29, 'text-anchor': 'middle' }, String(i + 1)));
  });
  const summary = `${label}：開始 ${fmt.date(start)}，完治期限 ${fmt.date(deadline)}；${marks.map((m, i) => `${i + 1}. ${m.label} ${fmt.date(m.date)}`).join('；')}${over && over > deadline ? `；超過期限 ${E.diffDays(deadline, over)} 天` : ''}`;
  return h('figure.lt-window', { role: 'group', 'aria-label': summary },
    h('svg', { viewBox: `0 0 ${W} 46`, 'aria-hidden': 'true', focusable: 'false', preserveAspectRatio: 'none' }, parts),
    h('ol.lt-window-legend',
      h('li', h('span.lt-key.k-start', { 'aria-hidden': 'true' }), h('span', '開始 ', h('strong', fmt.date(start)))),
      marks.map((m, i) => h('li', h('span.lt-num', { 'aria-hidden': 'true' }, String(i + 1)), h('span', `${m.label} `, h('strong', fmt.date(m.date))), m.badge || null)),
      h('li', h('span.lt-key.k-deadline', { 'aria-hidden': 'true' }), h('span', '完治期限 ', h('strong', fmt.date(deadline)))),
      over && over > deadline ? h('li', Badge(`超過期限 ${E.diffDays(deadline, over)} 天`, 'danger', 'warning')) : null));
}

/** 欄位標籤（給錯誤摘要使用） */
export const fieldLabel = (f) => (f.el.querySelector('.field-label, legend')?.textContent || f.name || '').replace(/＊/g, '').trim();

/** 數字欄位：非空且不合法者回傳；空值清除錯誤。 */
export function invalidNumbers(fields) {
  return fields.filter((f) => {
    if (!f || f.el.hidden || f.el.closest('[hidden]')) return false;
    if (!f.input || f.input.tagName !== 'INPUT' || f.input.type !== 'text') return false;
    if (f.input.value.trim() === '') { if (f.input.getAttribute('aria-invalid')) f.setError(null); return false; }
    return !f.validate();
  });
}

/** debounce 的播報：摘要相同不重播。 */
export function announcer(ctx, delay = 450) {
  let t = null; let last = null;
  const say = (msg, opts) => {
    clearTimeout(t);
    if (!msg || msg === last) return;
    t = setTimeout(() => { last = msg; ctx.announce(msg, opts); }, delay);
  };
  say.cancel = () => clearTimeout(t);
  return say;
}

export function watch(el, fn) { el.addEventListener('input', fn); el.addEventListener('change', fn); }

/* ───────── LTBI 排程守門（engine phasesFromLtbiRecommendation） ───────── */
export const EXPERT_ACK_TITLE = '此處方需經專家（TMTC）討論，或含需個別化之劑量';
/** 守門要求確認之代碼 → 標題（取自引擎的 alerts；EXPERT_CONSULT_REQUIRED 為固定文字） */
export function gateTitleOf(rec, reg, gate) {
  const pool = [...(rec.alerts || []), ...(reg.alerts || []), ...[...(reg.drugs || []), ...(reg.altDrug ? [reg.altDrug] : [])].flatMap((d) => d.alerts || [])];
  const fromErr = {};
  for (const e of (gate && gate.errors) || []) (e.alertCodes || []).forEach((c, i) => { if (e.alertTitles && e.alertTitles[i]) fromErr[c] = e.alertTitles[i]; });
  return (code) => (code === 'EXPERT_CONSULT_REQUIRED' ? EXPERT_ACK_TITLE
    : code === 'COMEDICATION_REVIEW_REQUIRED' ? (fromErr[code] || `已評估併用藥物與 rifamycin 之交互作用${reg.comedicationCaution ? `（${(pool.find((a) => a.code === 'LTBI_COMEDICATION') || {}).title || '見提醒事項'}）` : ''}，並與開立該藥之醫師討論監測與劑量`)
      : (pool.find((a) => a.code === code) || {}).title || fromErr[code] || code);
}
/**
 * 逐項確認（每則危險警示一個核取方塊；預設不勾選，不提供「全部確認」）。
 * acked：Set（由呼叫端持有並於輸入變更時重設）；onChange() 於任一勾選變更時呼叫。
 */
export function ackPanel({ codes, titleOf, acked, onChange }) {
  const id = uid('ack');
  return h('fieldset.lt-ack', { 'aria-describedby': `${id}-hint` },
    h('legend', icon('warning'), ` 排程前須逐項確認（${codes.length} 項）`),
    h('p.small.lt-ack-hint', { id: `${id}-hint` }, '這些是處方建議中的重要警示。請逐項確認已閱讀並已處理（或已與專家討論），才可排入行事曆或匯出提醒。條件變更後需重新確認。'),
    h('ul.lt-ack-list', codes.map((c, i) => {
      const iid = `${id}-${i}`;
      const input = h('input', { type: 'checkbox', id: iid, value: c, dataset: { code: c } });
      input.checked = false;
      input.addEventListener('change', () => { if (input.checked) acked.add(c); else acked.delete(c); onChange(); });
      return h('li', h('label.choice', { for: iid }, input, h('span', '我已閱讀並處理：', h('strong', titleOf(c)))));
    })));
}
/** 守門未通過時的說明（引擎訊息原文） */
export function gateBlocked(gate, extra) {
  const e = (gate.errors || [])[0] || {};
  return h('div.lt-gated', { dataset: { code: e.code || '' } }, icon('lock'),
    h('div', h('p', h('strong', e.code === 'ACTIVE_TB_NOT_EXCLUDED' ? '無法排程或匯出：尚未排除活動性結核病' : e.code === 'DANGER_ALERT_UNACKNOWLEDGED' ? '需先逐項確認才可排程或匯出' : '無法排程或匯出')),
      h('p.small', e.message || ''), extra || null));
}
