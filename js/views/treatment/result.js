// 結核病處方（#/treatment）— 結果呈現。只呈現引擎 recommendTbRegimen() 的輸出，不自行計算劑量。
import {
  h, icon, fmt, citeLabel, Card, Alert, Badge, CiteChip, DosePill, Timeline, DecisionTrace, DataTable, Disclosure, KeyValue,
} from '../../ui/index.js';
import { DRUGS, HISTORIES, SITES } from '../../engine/index.js';
import { RENAL_OPTIONS, ART_OPTIONS_SUPPORTED as ART_OPTIONS, COMORBID, LIVER, COMEDS } from './form.js';

const LETTER = { INH: 'H', RMP: 'R', PZA: 'Z', EMB: 'E', RFB: 'B' };
const ACTIVE_ROLES = ['core', 'optional'];
const LEVEL_META = {
  danger: { label: '禁忌／重要', icon: 'danger' },
  warning: { label: '注意', icon: 'warning' },
  info: { label: '說明', icon: 'info' },
  success: { label: '符合', icon: 'success' },
};
const CATEGORY_LABEL = {
  standard: '第一線標準處方', retreatment_empiric: '再治（藥敏未知）經驗性處方', hr_tb: 'INH 抗藥（Hr-TB）',
  mdr_rr_referral: 'RMP 抗藥：轉介', intolerance: '藥物不耐：表 5-3 替代處方', pediatric: '兒童處方（表 8-1）',
};
const ROLE_LABEL = { core: '必用', optional: '選用', choice: '擇一' };

/** 「每次 X mg，每日 N 次（每日共 Y mg）」；分次之每日總量；或一般「X mg 每日 1 次」。 */
export function doseWording(d) {
  if (d.doseMg == null) return '';
  const per = typeof d.perDose === 'number' ? d.perDose : d.doseMg;
  const times = d.timesPerDay ?? ({ bid: 2, tid: 3, qid: 4 }[d.frequency] ?? 1);
  const total = d.dailyTotalMg ?? per * times;
  if (times > 1) return `每次 ${per.toLocaleString('zh-TW')} mg，每日 ${times} 次（每日共 ${total.toLocaleString('zh-TW')} mg）`;
  if (d.divided || /^(bid_|tid_)/.test(d.frequency || '')) return `每日共 ${d.doseMg.toLocaleString('zh-TW')} mg（${d.frequencyLabel || '分次服用'}）`;
  return `${d.doseMg.toLocaleString('zh-TW')} mg ${d.frequencyLabel || ''}`.trim();
}
export const periodLabel = (p) => (p.toDay == null ? `第 ${p.fromDay} 治療日起` : `第 ${p.fromDay}–${p.toDay} 治療日`);
const timesOf = (d) => d.timesPerDay ?? ({ bid: 2, tid: 3, qid: 4 }[d.frequency] ?? 1);
export const ruleLink = (id) => h('a.rule-link', { href: `#/rules?id=${encodeURIComponent(id)}` }, id);
/** 一組規則代碼（去重），各自連到規則總覽。 */
export function ruleLinks(trace, label = '依據規則') {
  const ids = [...new Set((trace || []).map((t) => t.ruleId).filter(Boolean))];
  if (!ids.length) return null;
  return h('p.tx-rules', h('span.tx-rules-k', icon('logic'), label, '：'), ids.map((id) => ruleLink(id)));
}
/** 依 ruleId+inputs+outcome 去除完全相同的重複步驟（同一規則對多個階段觸發時）。 */
export function dedupeTrace(trace) {
  const seen = new Set();
  return (trace || []).filter((t) => { const k = `${t.ruleId}|${JSON.stringify(t.inputs)}|${t.outcome}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** 檢視層防護：病人已標示無法使用、但引擎仍列為處方用藥者（例如 Hr-TB 合併藥物不耐）。 */
export function intolerantHit(drug, disease) {
  const L = LETTER[drug.drug];
  return !!(L && (disease.intolerant || []).includes(L));
}
export function excludedReason(drug, disease) {
  if (drug.role === 'omitted') return drug.omittedReason || drug.roleNote || '不屬於本處方';
  if (drug.contraindicated) return `禁忌，不可開立${drug.notes?.length ? `：${drug.notes[0]}` : ''}`;
  if (intolerantHit(drug, disease)) return '您已勾選此藥因不良反應無法使用；引擎仍將其列入標準參考處方，需由專家個人化調整';
  return null;
}
export const isActive = (drug, disease) => ACTIVE_ROLES.includes(drug.role) && !drug.contraindicated && !excludedReason(drug, disease);

function dosePill(d, extraBadges = []) {
  const badges = [];
  if (d.role === 'optional') badges.push(Badge('選用', 'info', 'info'));
  if (d.role === 'choice') badges.push(Badge('擇一選項', 'info', 'info'));
  if (d.individualize) badges.push(Badge('需個別化確認', 'warning', 'warning'));
  if (d.bandConformant) badges.push(Badge('依指引體重分級', 'primary', 'check'));
  if (d.inRange === false) badges.push(Badge('現有劑型無法精確給藥', 'danger', 'warning'));
  if (DRUGS[d.drug]?.injectable) badges.push(Badge(d.route || '注射', 'accent', 'pill'));
  if (d.cumulativeDoseG) badges.push(Badge(`累積約 ${d.cumulativeDoseG.min === d.cumulativeDoseG.max ? d.cumulativeDoseG.max : `${d.cumulativeDoseG.min}–${d.cumulativeDoseG.max}`} g（上限 120 g）`, d.cumulativeDoseG.max > 120 ? 'danger' : 'accent', 'warning'));
  if (d.after2MonthsDoseMg != null) badges.push(Badge(`第 3 個月起 ${d.after2MonthsDoseMg} mg`, 'info', 'calendar'));
  if (d.renalAssumedNormal) badges.push(Badge('腎功能正常時之劑量（腎功能不明）', 'danger', 'warning'));
  if (d.tableDiscrepancy) badges.push(Badge(`${d.tableDiscrepancy.used} 與 ${d.tableDiscrepancy.other} 不一致`, 'warning', 'book'));
  if (d.pendingPrecondition) badges.push(Badge('待排除 RMP 抗藥後加入（目前不可開立）', 'danger', 'lock'));
  if (d.onlyFirstMonths) badges.push(Badge(`限期：僅前 ${d.onlyFirstMonths} 個月${d.tableMonths && d.tableMonths !== d.onlyFirstMonths ? `（表列 ${d.tableMonths} 個月，因累積 120 g 上限縮短）` : ''}`, 'accent', 'calendar'));
  if (d.replaced) badges.push(Badge(`取代 ${d.replaced}（增強型 ART）`, 'warning', 'warning'));
  badges.push(...extraBadges);
  const multi = timesOf(d) > 1;
  const divided = !multi && (d.divided || /^(bid_|tid_)/.test(d.frequency || ''));
  return h('li.tx-drug', { dataset: { drug: d.drug, role: d.role } },
    badges.length || d.roleNote ? h('div.tx-drug-meta', badges, d.roleNote ? h('p.tx-rolenote', d.roleNote) : null) : null,
    multi || divided ? h('p.tx-dosing', icon('pill'), doseWording(d)) : null,
    d.tableDiscrepancy ? h('p.small.tx-discrepancy', `劑量採${d.tableDiscrepancy.used}；${d.tableDiscrepancy.other}：${d.tableDiscrepancy.otherText || '建議不同'}。`) : null,
    d.dosePeriods?.length > 1 ? h('ul.tx-periods', { 'aria-label': `${d.drug} 劑量期間` }, d.dosePeriods.map((p) => h('li', h('strong', periodLabel(p)), `：${p.doseText || `${Number(p.doseMg).toLocaleString('zh-TW')} mg`}`, p.note ? h('span.muted', `（${p.note}）`) : null))) : null,
    DosePill({
      drug: d.drug, name: `${d.name}${d.zh && d.zh !== d.name ? `（${d.zh}）` : ''}`, doseMg: d.doseMg,
      unit: multi ? 'mg／次' : (divided ? 'mg／日' : 'mg'),
      frequency: multi ? `每日 ${timesOf(d)} 次（每日共 ${(d.dailyTotalMg ?? d.doseMg * timesOf(d)).toLocaleString('zh-TW')} mg）` : (d.frequencyLabel || d.frequency),
      mgPerKg: d.mgPerKg, rangeMgPerKg: d.rangeMgPerKg, targetMgPerKg: d.targetMgPerKg, maxMg: d.maxMg,
      tablets: d.tablets ? d.tablets.map((t) => t.label) : (DRUGS[d.drug]?.injectable ? [] : ['需由藥師調劑／個別化（無整顆錠數）']),
      notes: d.notes,
    }),
    d.alerts?.length ? h('ul.alert-list', d.alerts.map((a) => h('li', Alert(a)))) : null,
    ruleLinks(d.trace));
}

function excludedLine(d, reason) {
  return h('li.tx-excluded', { dataset: { drug: d.drug, excluded: 'true' } },
    h('span.tx-excluded-ico', { 'aria-hidden': 'true' }, icon('close')),
    h('div',
      h('p.tx-excluded-head', h('strong', d.drug), ' ', h('span.muted', d.name), ' ', Badge('不列入處方', 'danger', 'danger')),
      h('p.tx-excluded-why', reason),
      ruleLinks(d.trace)));
}

/* ───────── FDC ───────── */
function compStatus(c) {
  if (c.overMax) return { text: `高於單方最大劑量 ${fmt.mg(c.maxMg)}`, tone: 'danger', icon: 'warning' };
  if (c.aboveRange) return { text: '高於單方範圍', tone: 'warning', icon: 'warning' };
  if (c.belowRange) return { text: '低於單方範圍', tone: 'warning', icon: 'warning' };
  return { text: '在範圍內', tone: 'success', icon: 'success' };
}
const noClean = (f) => f.preferSingleDrugs || f.cleanDefault === false;
function fdcCard(f, phase, disease) {
  const suit = f.suitable;
  if (suit && noClean(f)) return fdcNoCleanCard(f, phase, disease);
  const head = h('div.tx-fdc-head',
    h('h4.tx-fdc-title', f.label),
    suit ? Badge('適用', 'success', 'success') : Badge('不適用', 'danger', 'danger'),
    f.tablets != null ? h('p.tx-fdc-tabs', h('span.tx-fdc-n', String(f.tablets)), ' 錠／日', h('span.muted', `・${f.frequency === 'daily' ? '每日 1 次' : f.frequency}`)) : h('p.tx-fdc-tabs.muted', '無對應顆數'));
  const comps = f.components.length ? h('ul.tx-comps', { 'aria-label': `${f.label}每日 ${f.tablets} 錠之成分換算` }, f.components.map((c) => {
    const st = compStatus(c);
    return h('li.tx-comp', { dataset: { drug: c.drug } },
      h('span.tx-comp-drug', h('strong', c.drug), ' ', h('span.muted', c.name)),
      h('span.tx-comp-mg', h('span.tx-comp-num', fmt.num(c.mg, 0)), ' mg'),
      h('span.tx-comp-kg', h('span.tx-comp-perkg', fmt.num(c.mgPerKg, 1)), ' mg/kg', c.rangeMgPerKg ? h('span.muted', `（單方 ${c.rangeMgPerKg[0]}–${c.rangeMgPerKg[1]}）`) : null),
      Badge(st.text, st.tone, st.icon));
  })) : null;
  const comp = (f.complements || []).filter((d) => !excludedReason({ ...d, role: 'core' }, disease));
  return h('li.tx-fdc', { class: suit ? 'is-suitable' : 'is-unsuitable', dataset: { product: f.product } },
    head,
    f.altTablets ? h('p.small', Badge(`可考慮 ${f.altTablets} 錠`, f.altOverMax ? 'warning' : 'info', 'info'), ' ', f.altNote || `可考慮依肝腎功能調整為每日 ${f.altTablets} 錠。`) : null,
    !suit && f.reasons.length ? h('div.tx-fdc-why', h('p.tx-fdc-why-k', '不適用原因'), h('ul', f.reasons.map((r) => h('li', r)))) : null,
    comps ? (suit ? comps : Disclosure({ summary: '成分換算（參考）' }, comps)) : null,
    suit && comp.length ? h('div.tx-fdc-comp', h('p.tx-fdc-why-k', `另需單方（複方不含 ${comp.map((d) => d.drug).join('、')}）`), h('ul.tx-drugs', comp.map((d) => dosePill(d)))) : null,
    f.notes?.length ? h('ul.dose-notes', f.notes.map((n) => h('li', n))) : null,
    f.alerts?.length ? h('ul.alert-list', f.alerts.map((a) => h('li', Alert(a)))) : null,
    h('div.tx-fdc-foot', CiteChip(f.cite), ruleLinks(f.trace)));
}

function pendingBlock(ph) {
  const span = ph.months.min === ph.months.max ? `${ph.months.min} 個月` : `${ph.months.min}–${ph.months.max} 個月`;
  return h('section.tx-phase.tx-phase-pending', { dataset: { phase: ph.id, pending: 'true' } },
    h('div.tx-phase-head', h('h3.tx-phase-title', ph.label), h('p.tx-phase-meta', h('span', span)), Badge('處方未定', 'warning', 'pause')),
    h('p.tx-pending', icon('doctor'), h('span', h('strong', '此階段本工具不輸出藥物與劑量。'), '請依藥敏結果與專家建議決定處方；不可視為空白處方或延續前一階段。')),
    ph.note ? h('p.small', ph.note) : null);
}
/** 無理想錠數（如 AKT ≥~76 kg）：不呈現任何錠數為預設，列出各錠數之成分分級與需補之單方。 */
function fdcNoCleanCard(f, phase, disease) {
  const opts = f.tabletOptions?.length ? f.tabletOptions : [{ tablets: f.tablets, components: f.components }, f.altTablets ? { tablets: f.altTablets, components: f.altComponents || [] } : null].filter(Boolean);
  const GL = { slightly_low: '略低於單方範圍', low: '低於單方範圍', high: '高於單方範圍', very_high: '明顯高於單方範圍', over_max: '超過單方最大劑量' };
  const gradeBadge = (c) => (c.grade && c.grade !== 'ok' ? Badge(GL[c.grade] || c.grade, c.grade === 'over_max' || c.grade === 'very_high' ? 'danger' : 'warning', 'warning') : (c.inRange === false ? Badge(c.belowRange ? '低於單方範圍' : '高於單方範圍', 'warning', 'warning') : Badge('在範圍內', 'success', 'success')));
  return h('li.tx-fdc.is-noclean', { dataset: { product: f.product, noClean: 'true' } },
    h('div.tx-fdc-head', h('h4.tx-fdc-title', f.label), Badge('無理想錠數：建議以單方開立', 'warning', 'warning')),
    h('p.small', '此體重沒有任何錠數能讓所有成分同時落在單方建議範圍；下列錠數僅供比較，不是建議的預設。'),
    h('ul.tx-fdc-opts', opts.map((o) => h('li', { dataset: { tablets: String(o.tablets) } },
      h('p.tx-fdc-why-k', `${o.tablets} 錠／日（僅供比較）`),
      h('ul.tx-comps', (o.components || []).map((c) => h('li.tx-comp', { dataset: { drug: c.drug } },
        h('span.tx-comp-drug', h('strong', c.drug), ' ', h('span.muted', c.name || '')),
        h('span.tx-comp-mg', h('span.tx-comp-num', fmt.num(c.mg, 0)), ' mg'),
        h('span.tx-comp-kg', h('span.tx-comp-perkg', fmt.num(c.mgPerKg, 1)), ' mg/kg', c.rangeMgPerKg ? h('span.muted', `（單方 ${c.rangeMgPerKg[0]}–${c.rangeMgPerKg[1]}）`) : null),
        gradeBadge(c))))))),
    f.supplements?.length ? h('p.small', '若仍使用複方，需另補：', f.supplements.map((x) => `${x.drug} ${x.doseMg} mg（合計 ${x.totalMg} mg，${x.mgPerKg} mg/kg）`).join('、')) : null,
    f.alerts?.length ? h('ul.alert-list', f.alerts.map((a) => h('li', Alert(a)))) : null,
    h('div.tx-fdc-foot', CiteChip(f.cite), ruleLinks(f.trace)));
}
function phaseBlock(ph, rec, ctx) {
  if (ph.pending) return pendingBlock(ph);
  const { disease, mode } = ctx;
  const pend = (rec.pendingDrugs || rec.scheduling?.pendingDrugs || []).filter((p) => p.phaseId === ph.id).map((p) => p.drug);
  ph.drugs.forEach((d) => { if (pend.includes(d.drug)) d.pendingPrecondition = true; });
  const active = ph.drugs.filter((d) => isActive(d, disease));
  const excluded = ph.drugs.filter((d) => !isActive(d, disease)).map((d) => [d, excludedReason(d, disease)]);
  const span = ph.months.min === ph.months.max ? `${ph.months.min} 個月` : `${ph.months.min}–${ph.months.max} 個月`;
  const dosesTxt = ph.doses.min === ph.doses.max ? `${ph.doses.min}` : `${ph.doses.min}–${ph.doses.max}`;
  let body;
  if (mode === 'fdc') {
    const fdcDrugs = active.filter((d) => ['INH', 'RMP', 'PZA', 'EMB'].includes(d.drug)).map((d) => d.drug);
    const others = active.filter((d) => !fdcDrugs.includes(d.drug));
    const opts = ph.fdcOptions || [];
    const good = opts.filter((o) => o.suitable && !noClean(o)); const bad = opts.filter((o) => !o.suitable);
    const unclean = opts.filter((o) => o.suitable && noClean(o));
    body = h('div.stack',
      opts.length ? null : h('p.tx-empty', icon('info'), '此階段沒有可用的複方製劑選項（處方未同時含 INH 與 RMP，或為抗藥／藥物不耐處方），請以單方開立。'),
      good.length ? h('ul.tx-fdcs', { 'aria-label': `${ph.label}適用的複方` }, good.map((f) => fdcCard(f, ph, disease))) : (opts.length ? h('p.tx-empty', icon('warning'), '沒有適用的複方製劑，請以單方開立（不適用原因見下）。') : null),
      unclean.length ? h('ul.tx-fdcs', { 'aria-label': `${ph.label}無理想錠數的複方` }, unclean.map((f) => fdcCard(f, ph, disease))) : null,
      bad.length ? Disclosure({ summary: `不適用的複方（${bad.length}）`, icon: 'close' }, h('ul.tx-fdcs', bad.map((f) => fdcCard(f, ph, disease)))) : null,
      others.length ? h('div.stack', h('p.tx-fdc-why-k', '複方以外，本階段另需'), h('ul.tx-drugs', others.map((d) => dosePill(d)))) : null);
  } else {
    body = h('ul.tx-drugs', { 'aria-label': `${ph.label}用藥` }, active.map((d) => dosePill(d)));
  }
  const choices = (ph.choices || []).map((c) => h('div.tx-choice',
    h('h4.tx-choice-title', icon('pill'), c.label, ' ', Badge('擇一', 'info')),
    c.note ? h('p.small.muted', c.note) : null,
    h('ul.tx-drugs', c.options.filter((o) => !o.contraindicated).map((o) => dosePill(o))),
    c.options.some((o) => o.contraindicated) ? h('ul.tx-excl-list', c.options.filter((o) => o.contraindicated).map((o) => excludedLine(o, excludedReason(o, disease)))) : null));
  return h('section.tx-phase', { dataset: { phase: ph.id } },
    h('div.tx-phase-head',
      h('h3.tx-phase-title', ph.label),
      h('p.tx-phase-meta', h('span', span), h('span', `約 ${dosesTxt} 劑（每日服藥日數）`)),
      ph.extendedForFloor ? Badge('已延長以符合最短療程', 'warning', 'calendar') : null),
    ph.note ? h('p.small.tx-phase-note', icon('info'), ph.note) : null,
    ph.limitedDrugs?.length ? h('ul.tx-limited', ph.limitedDrugs.map((l) => h('li', Badge('限期藥物', 'accent', 'calendar'), ` ${l.drug}：本階段至多前 ${l.maxMonths} 個月（${l.reason}），之後停用；其餘藥物繼續至階段結束。`))) : null,
    body,
    choices,
    excluded.length ? h('div.tx-excl', h('p.tx-fdc-why-k', icon('close'), `不列入處方（${excluded.length}）`), h('ul.tx-excl-list', excluded.map(([d, r]) => excludedLine(d, r)))) : null);
}

/* ───────── sections ───────── */
function verdict(rec, ctx) {
  const tone = rec.referral ? 'danger' : rec.expertConsult ? 'warning' : 'success';
  const flags = [];
  if (rec.referral && rec.pendingPrecondition) flags.push(Badge(rec.pendingPrecondition.kind === 'art_agent_specified' ? '待指定 ART 藥物：暫不輸出處方' : '待檢驗結果：暫不輸出處方', 'danger', 'lock'));
  else if (rec.referral) flags.push(Badge('轉介／不輸出處方', 'danger', 'danger'));
  if (rec.expertConsult) flags.push(Badge('務必與結核病專家討論', 'warning', 'doctor'));
  const indiv = rec.phases.some((ph) => ph.drugs.some((d) => isActive(d, ctx.disease) && d.individualize));
  if (indiv) flags.push(Badge('含需個別化確認之劑量', 'warning', 'warning'));
  const intol = rec.phases.some((ph) => ph.drugs.some((d) => ACTIVE_ROLES.includes(d.role) && intolerantHit(d, ctx.disease)));
  if (intol) flags.push(Badge('含病人無法使用之藥物（已排除）', 'danger', 'danger'));
  if ((rec.pendingDrugs || []).length) flags.push(Badge(`處方未完整：${rec.pendingDrugs.map((p) => p.drug).join('、')} 待排除 RMP 抗藥後加入`, 'danger', 'lock'));
  if (rec.artReviewRequired || rec.artNoRifamycin) flags.push(Badge('需先檢視 ART（無可併用之 rifamycin）', 'danger', 'danger'));
  if (rec.rifamycinSwappedForArt) flags.push(Badge('已依 ART 將 RMP 改為 rifabutin', 'warning', 'warning'));
  if (rec.incomplete) flags.push(Badge('處方不完整：不可照表開立', 'danger', 'danger'));
  const srcs = new Set([...rec.trace, ...rec.alerts].map((x) => x.source).filter(Boolean));
  if ([...srcs].some((x) => !['TW', 'TOOL'].includes(x))) flags.push(Badge('含補充來源', 'accent', 'external'));
  if (srcs.has('TOOL')) flags.push(Badge('含本工具慣例（非指引條文）', 'accent', 'info'));
  const tm = rec.totalMonths;
  return h('div.tx-verdict', { class: `tone-${tone}` },
    h('span.tx-verdict-ico', { 'aria-hidden': 'true' }, icon(rec.referral ? 'danger' : rec.expertConsult ? 'doctor' : 'pill')),
    h('div.tx-verdict-body',
      h('p.tx-kicker', rec.pendingPrecondition ? (rec.pendingPrecondition.kind === 'art_agent_specified' ? '待指定抗愛滋病毒藥物' : '待檢驗結果') : (CATEGORY_LABEL[rec.category] || rec.category)),
      h('p.tx-code', { dataset: { testid: 'regimen-code' } }, h('span.sr-only', '處方代碼：'), rec.regimenCode),
      h('p.tx-title', rec.situation || rec.title),
      !rec.referral && tm ? h('p.tx-total', icon('calendar'), `總療程 ${tm.min === tm.max ? tm.min : `${tm.min}–${tm.max}`} 個月`) : null,
      lfxClock(rec),
      flags.length ? h('div.tx-flags', flags) : null,
      rec.referenceCode && rec.referenceCode !== rec.regimenCode ? h('p.tx-summary', '指引原列處方：', h('strong.tx-mono', rec.referenceCode), rec.referral ? '（本病人無法照表使用，不輸出處方）' : rec.incomplete ? '（本病人無法照表使用）' : '（已依限期／調整標示，見下方）') : null,
      !rec.referral && rec.prescriptionText ? h('div.tx-rxtext', { dataset: { testid: 'prescription-text' } }, h('p.tx-rxtext-k', icon('pill'), '建議處方（僅列實際可開立之藥物）'), h('p', rec.prescriptionText)) : null,
      rec.prescriptionText || rec.background ? null : (rec.summary ? h('p.tx-summary', rec.summary) : null),
      (rec.background || (rec.referral && rec.summary)) ? h('div.tx-background', h('p.tx-background-k', icon('book'), '說明（引述指引或情境，可能提及未列入本處方之藥物）'), h('p', rec.background || rec.summary)) : null));
}
function lfxClock(rec) {
  const a = (rec.alerts || []).find((x) => x.code === 'HR_LFX_CLOCK');
  return a ? h('p.tx-clock', icon('warning'), h('span', h('strong', '療程起算：'), a.title)) : null;
}

/** 引擎標示的處方調整：移除之藥物、最短療程（durationFloor）。 */
function adjustments(rec) {
  const removed = rec.removedDrugs || [];
  const floors = rec.phases.length ? (rec.durationFloor?.reasons || []) : [];
  const extended = rec.phases.filter((ph) => ph.extendedForFloor);
  if (!removed.length && !floors.length && !rec.insufficientReason) return null;
  return h('section.tx-sec.tx-adjust', { 'aria-labelledby': 'tx-adj2-h' },
    h('h3#tx-adj2-h.tx-sec-title', icon('warning'), '處方調整與療程下限'),
    rec.insufficientReason ? h('div.tx-adjust-block', h('p.tx-fdc-why-k', icon('danger'), '不輸出處方的原因'), h('p.small', rec.insufficientReason),
      rec.referenceCode ? h('p.small', '指引原列處方（僅供與專家討論，非本工具處方）：', h('strong.tx-mono', rec.referenceCode)) : null) : null,
    removed.length ? h('div.tx-adjust-block', h('p.tx-fdc-why-k', icon('close'), `已自指引處方移除（${removed.length}）`),
      h('ul.tx-notes', removed.map((r) => h('li', h('strong', r.drug), `（${r.phase}）：${r.why}`)))) : null,
    floors.length ? h('div.tx-adjust-block', h('p.tx-fdc-why-k', icon('calendar'), `最短療程 ${rec.durationFloor.months} 個月的依據`),
      h('ul.tx-notes', floors.map((f) => h('li', f.reason, ' ', CiteChip(f.cite)))),
      extended.length ? h('p.small', Badge('已延長', 'warning', 'calendar'), ` ${extended.map((ph) => ph.label).join('、')}已延長以符合最短療程，需專家確認。`) : null) : null);
}

export function disclaimer() {
  return h('p.tx-disclaimer', { role: 'note' }, icon('info'),
    h('span', h('strong', '決策輔助，不取代臨床判斷。'), '劑量依輸入之體重與條件由指引規則推導；開立前請核對病人實際狀況、藥物交互作用與最新指引，必要時諮詢結核病專家。'));
}

function alertsSection(alerts) {
  if (!alerts.length) return null;
  const groups = ['danger', 'warning', 'info', 'success'].map((lv) => [lv, alerts.filter((a) => a.level === lv)]).filter(([, l]) => l.length);
  return h('section.tx-sec', { 'aria-labelledby': 'tx-alerts-h' },
    h('h3#tx-alerts-h.tx-sec-title', icon('warning'), `提醒與警示（${alerts.length}）`),
    groups.map(([lv, list]) => h('div.tx-alert-group', { dataset: { level: lv } },
      h('h4.tx-alert-group-title', icon(LEVEL_META[lv].icon), `${LEVEL_META[lv].label}（${list.length}）`),
      h('ul.alert-list', list.map((a) => h('li', { dataset: { alert: a.code } }, Alert(a), a.ruleId ? h('p.tx-alert-rule', ruleLink(a.ruleId)) : null))))));
}

function timeline(rec) {
  const segs = rec.phases.map((ph) => ({
    label: ph.pending ? `${ph.label}（待定）` : ph.label, days: ph.days.min,
    detail: ph.pending ? '處方未定：依藥敏結果與專家建議' : `${ph.months.min === ph.months.max ? '' : `可延長至 ${ph.months.max} 個月；`}${ph.drugs.filter((d) => ACTIVE_ROLES.includes(d.role) && !d.contraindicated).map((d) => (d.onlyFirstMonths ? `${d.drug}（僅前 ${d.onlyFirstMonths} 個月）` : d.drug)).join('、')}`,
  }));
  const total = segs.reduce((s, x) => s + x.days, 0);
  const markers = [];
  let off = 0;
  rec.phases.forEach((ph) => {
    const lim = ph.limitedDrugs?.length ? ph.limitedDrugs : ph.drugs.filter((d) => ACTIVE_ROLES.includes(d.role) && d.onlyFirstMonths && d.onlyFirstMonths < ph.months.min).map((d) => ({ drug: d.drug, maxMonths: d.onlyFirstMonths }));
    ph.drugs.filter((d) => ACTIVE_ROLES.includes(d.role) && d.dosePeriods?.length > 1).forEach((d) => d.dosePeriods.slice(1).forEach((p) => {
      if (p.fromDay - 1 < ph.days.min) markers.push({ day: off + p.fromDay - 1, label: `${d.drug} 自第 ${p.fromDay} 治療日起改為 ${p.doseMg} mg` });
    }));
    lim.forEach((l) => { if (l.maxMonths * 30 < ph.days.min) markers.push({ day: off + l.maxMonths * 30, label: `${l.drug} 至遲於此停用（限期藥物）` }); });
    off += ph.days.min;
  });
  if (total >= 60) markers.push({ day: 60, label: '約第 2 個月：驗痰（塗片、培養）、胸部 X 光' });
  if (total >= 150) markers.push({ day: 150, label: '約第 5 個月：驗痰' });
  markers.push({ day: total, label: '完治時：驗痰、胸部 X 光' });
  markers.sort((a, b) => a.day - b.day);
  return Timeline({ title: '療程時間軸（以最短療程繪製，1 個月＝30 天）', segments: segs, markers });
}

function adjuncts(rec) { return h('div#tx-adj-wrap', adjunctSection(rec.adjuncts)); }
export function adjunctSection(list) {
  if (!list?.length) return null;
  return h('section.tx-sec', { 'aria-labelledby': 'tx-adj-h' },
    h('h3#tx-adj-h.tx-sec-title', icon('pill'), '輔助用藥'),
    h('ul.tx-adjuncts', list.map((a) => h('li.tx-adjunct', { dataset: { adjunct: a.id } },
      h('div.tx-adjunct-head', h('strong', a.name), a.strength === 'should' ? Badge('應給予', 'primary', 'check') : a.strength === 'recommended' ? Badge('建議給予', 'primary', 'check') : Badge('可考慮', 'info', 'info')),
      h('p.tx-adjunct-dose', a.dose),
      a.reasons?.length ? h('p.small.muted', `理由：${a.reasons.join('、')}`) : null,
      h('div.row', CiteChip(a.cite))))));
}

function monitoringTable(rec) {
  if (!rec.monitoring?.length) return null;
  return h('section.tx-sec', { 'aria-labelledby': 'tx-mon-h' },
    h('h3#tx-mon-h.tx-sec-title', icon('calendar'), '監測計畫'),
    DataTable({
      caption: '治療期間監測項目', captionHidden: true, rowHeader: 'when',
      columns: [{ key: 'when', label: '時間' }, { key: 'item', label: '項目', render: (m) => h('span', m.item, h('span.tx-mon-cite', citeLabel(m.cite))) }],
      rows: rec.monitoring,
    }));
}

/** RMP 抗藥之轉介結果：導向抗藥性結核處方輔助頁（帶入本頁的病人條件與已知藥敏）。 */
function drtbHandoff() {
  return h('div.tx-drtb-link.no-print', { dataset: { testid: 'drtb-link' } },
    h('p', icon('doctor'), h('span', '本頁不輸出抗藥性結核病處方。「抗藥性結核」頁可依第十二章逐條列出各處方的適用條件、劑量與但書，供 TMTC 專家與公衛檢核使用（不取代轉介）。')),
    h('a.btn.btn-primary', { href: '#/drtb?from=treatment' }, icon('arrow'), '前往抗藥性結核處方輔助'));
}

function drOptions(rec) {
  if (!rec.drOptions) return null;
  return h('section.tx-sec', { 'aria-labelledby': 'tx-dr-h' },
    h('h3#tx-dr-h.tx-sec-title', icon('doctor'), '第十二章抗藥性處方選項（僅供與 TMTC 討論，非本工具處方）'),
    DataTable({
      caption: '抗藥性結核病處方選項與排除條件', captionHidden: true, rowHeader: 'name',
      columns: [
        { key: 'name', label: '選項' }, { key: 'composition', label: '組成' }, { key: 'duration', label: '療程' },
        { key: 'excluded', label: '本病人排除條件', render: (o) => (o.excluded.length ? h('span', Badge('不適用', 'danger', 'close'), ' ', o.excluded.join('；')) : Badge('無排除條件', 'success', 'check')) },
      ],
      rows: rec.drOptions,
    }),
    rec.drReference ? h('p.small', rec.drReference.bpalDosing, ' ', CiteChip(rec.drReference.cite)) : null);
}

function traceCard(rec) {
  const trace = dedupeTrace(rec.trace);
  const nonTw = trace.filter((t) => t.source && !['TW', 'TOOL'].includes(t.source)).length;
  const tool = trace.filter((t) => t.source === 'TOOL').length;
  return h('section.tx-trace-card', { 'aria-labelledby': 'tx-trace-h' },
    h('div.tx-trace-head',
      h('h3#tx-trace-h.tx-sec-title', icon('logic'), '決策邏輯（可查詢）'),
      h('p.small', `本建議由 ${trace.length} 條規則依序推導${nonTw ? `，其中 ${nonTw} 條為補充來源` : ''}${tool ? `，${tool} 條為本工具慣例（非指引條文）` : ''}。每條規則列出成立條件、實際使用的資料、結論與指引出處，點選規則代碼可在「決策邏輯」頁查看完整規則。`)),
    DecisionTrace(trace, { title: '展開完整推導過程', headingLevel: 4 }));
}

/** 已填條件的摘要（列印與複製用）。 */
export function conditionPairs(patient, disease) {
  const p = patient; const d = disease;
  const age = p.ageMonths != null ? `${p.ageMonths} 個月` : (p.ageYears != null ? `${p.ageYears} 歲` : '—');
  const c = p.conditions || {};
  const listed = [...COMORBID, ...LIVER, ...COMEDS].filter((o) => c[o.value]).map((o) => o.label);
  const dst = Object.entries(d.dst || {}).filter(([, v]) => v !== 'U').map(([k, v]) => `${k.toUpperCase()} ${v}`);
  return [
    ['年齡', age], ['體重', p.weightKg != null ? `${p.weightKg} kg` : '—'],
    p.sex ? ['性別', p.sex === 'F' ? '女' : '男'] : null,
    p.pregnant ? ['懷孕', '是'] : null, p.breastfeeding ? ['哺乳', '是'] : null,
    ['腎功能', RENAL_OPTIONS.find((o) => o.value === p.renal)?.label || '正常'],
    p.hiv?.positive ? ['HIV', `陽性；${ART_OPTIONS.find((o) => o.value === p.hiv.art)?.label || ''}${p.hiv.cd4 != null ? `；CD4 ${p.hiv.cd4}` : ''}`] : null,
    listed.length ? ['共病／用藥', listed.join('、')] : null,
    ['治療史', HISTORIES[d.history] || d.history], ['部位', SITES[d.site] || d.site],
    d.cavitaryOrExtensive ? ['胸部 X 光', '廣泛或開洞'] : null,
    d.month2CulturePositive ? ['第 2 個月培養', '陽性'] : null,
    d.pzaFullIntensive === false ? ['PZA', '加強期未全程使用'] : null,
    dst.length ? ['藥敏', dst.join('、')] : null,
    d.rmpMolecular && d.rmpMolecular !== 'not_done' ? ['rpoB', d.rmpMolecular === 'resistant' ? '突變（抗藥）' : '未突變'] : null,
    d.intolerant?.length ? ['無法使用', d.intolerant.join('、')] : null,
  ].filter(Boolean);
}

/** 完整結果。ctx = { patient, disease, mode, modeControl, actions } */
export function renderResult(rec, ctx) {
  const { disease } = ctx;
  const pieces = [verdict(rec, ctx), disclaimer(), ctx.actions];
  if (rec.referral && rec.pendingPrecondition) {
    pieces.push(pendingPreconditionBlock(rec, ctx), adjuncts(rec), alertsSection(rec.alerts), rec.notes?.length ? notesSection(rec.notes) : null, traceCard(rec));
    return h('div.tx-result-body.stack', pieces);
  }
  if (rec.referral) {
    pieces.push(rec.drtbAvailable ? drtbHandoff() : null, adjustments(rec), adjuncts(rec), alertsSection(rec.alerts), drOptions(rec), rec.notes?.length ? notesSection(rec.notes) : null, traceCard(rec));
    return h('div.tx-result-body.stack', pieces);
  }
  const intolDrugs = [...new Set(rec.phases.flatMap((ph) => ph.drugs.filter((d) => ACTIVE_ROLES.includes(d.role) && intolerantHit(d, disease)).map((d) => d.drug)))];
  const viewAlerts = intolDrugs.length ? [{ level: 'danger', code: 'VIEW_INTOLERANT_LISTED', title: `處方含病人無法使用的藥物（${intolDrugs.join('、')}）：已自處方排除`,
    detail: '您勾選的不耐藥物仍出現在引擎輸出的標準參考處方中（例如 INH 抗藥合併藥物不耐時）。本頁已將其標示為「不列入處方」，剩餘藥物可能不足，請與結核病專家討論個人化處方。', cite: null, source: 'TW' }] : [];
  pieces.push(
    adjustments(rec),
    traceCard(rec),
    h('section.tx-sec', { 'aria-labelledby': 'tx-tl-h' }, h('h3#tx-tl-h.tx-sec-title', icon('calendar'), '療程'), timeline(rec)),
    h('section.tx-sec.tx-rx', { 'aria-labelledby': 'tx-rx-h' },
      h('div.tx-rx-head', h('h3#tx-rx-h.tx-sec-title', icon('pill'), '處方劑量'), ctx.modeControl),
      h('p.small.muted', ctx.mode === 'fdc' ? '複方顯示：列出所有複方選項之每日錠數、成分 mg 與 mg/kg，以及是否適用。' : '單方顯示：每種藥物之每日劑量、顆數與 mg/kg（對照建議範圍）。'),
      rec.phases.map((ph) => phaseBlock(ph, rec, ctx))),
    adjuncts(rec),
    alertsSection([...viewAlerts, ...rec.alerts]),
    rec.notes?.length ? notesSection(rec.notes) : null,
    monitoringTable(rec));
  return h('div.tx-result-body.stack', pieces);
}
/** 待檢驗結果（pendingPrecondition）：不同於一般轉介——先完成指定檢驗；僅列指引原列處方（無劑量）。 */
function pendingPreconditionBlock(rec, ctx = {}) {
  const pp = rec.pendingPrecondition;
  const art = pp.kind === 'art_agent_specified';
  const field = art ? 'art' : (/recent/.test(pp.kind || '') ? 'rmpMolecularRecent' : 'rmpMolecular');
  return h('section.tx-sec.tx-pending-precondition', { 'aria-labelledby': 'tx-pp-h' },
    h('h3#tx-pp-h.tx-sec-title', icon('lock'), art ? '待指定抗愛滋病毒藥物：指定藥名後才能決定 rifamycin' : `待檢驗結果：${pp.neededTest || '需先完成指定檢驗'}`),
    art && pp.neededTest ? h('p', h('strong', '需要：'), pp.neededTest) : null,
    pp.message ? h('p', pp.message) : null,
    pp.reason && pp.reason !== pp.message ? h('p.small', pp.reason) : null,
    ctx.focusField ? h('button.btn.btn-sm.no-print', { type: 'button', onclick: () => ctx.focusField(field) }, icon('arrow'), art ? '前往 ART 藥物欄位' : '前往 RMP 檢測欄位') : null,
    h('p.tx-pp-interim', icon('doctor'), h('span', h('strong', art ? '確認抗愛滋病毒藥物前之暫時治療，' : '檢驗結果出來前之暫時治療，'), '須與結核病專家共同決定；本工具不輸出劑量，也不可排入行事曆。')),
    rec.referenceCode || rec.referencePhases?.length ? h('div.tx-pp-ref',
      h('p.tx-fdc-why-k', icon('book'), `指引原列處方（僅供參考，非處方）${rec.referenceCode ? `：${rec.referenceCode}` : ''}`),
      rec.referencePhases?.length ? h('ul.tx-notes', rec.referencePhases.map((ph) => h('li', h('strong', `${ph.label}（${ph.months.min === ph.months.max ? ph.months.min : `${ph.months.min}–${ph.months.max}`} 個月）`), '：',
        ph.drugs.map((d) => `${d.drug} ${d.name || ''}${d.role === 'optional' ? '（選用）' : ''}${d.pendingPrecondition ? '［待檢驗結果］' : ''}`).join('、')))) : null) : null);
}
function notesSection(notes) {
  return h('section.tx-sec', { 'aria-labelledby': 'tx-notes-h' }, h('h3#tx-notes-h.tx-sec-title', icon('book'), '表 5-3 註解'), h('ul.tx-notes', notes.map((n) => h('li', n))));
}

export function dangerList(rec, acked = []) {
  return (rec.alerts || []).filter((a) => a.level === 'danger').map((a) => ({ ...a, acknowledged: acked.includes(a.code) }));
}
export function printHeader(patient, disease, rec, acked = []) {
  const dangers = rec ? dangerList(rec, acked) : [];
  return h('div.print-only.tx-print-head',
    (rec?.pendingDrugs || []).length ? h('div.tx-print-danger', h('p', h('strong', '處方未完整：'), rec.pendingDrugs.map((p) => p.message || `${p.drug} 待加入`).join('；'))) : null,
    dangers.length ? h('div.tx-print-danger', h('p', h('strong', `危險警示（${dangers.length}）`)), h('ul', dangers.map((a) => h('li', `${a.acknowledged ? '［已確認］' : '［未確認］'}${a.title}（${a.code}）`)))) : null,
    h('p', h('strong', '結核病處方建議摘要'), `（列印日期 ${fmt.date(new Date().toISOString().slice(0, 10))}）`),
    KeyValue(conditionPairs(patient, disease)));
}

/** 純文字摘要（複製用）。 */
export function textSummary(rec, { patient, disease, mode, acked = [] }) {
  const L = [];
  const dangers = rec.ok ? dangerList(rec, acked) : [];
  if (dangers.length) {
    L.push(`!!! 危險警示（${dangers.length}）!!!`);
    dangers.forEach((a) => L.push(`${a.acknowledged ? '［已確認］' : '［未確認］'}${a.title}（${a.code}）`));
    L.push('');
  }
  if (rec.ok && (rec.pendingDrugs || []).length) { L.push(`!!! 處方未完整：${rec.pendingDrugs.map((p) => p.message || `${p.drug} 待加入`).join('；')}`); L.push(''); }
  L.push('【結核病處方建議】（決策輔助，不取代臨床判斷）');
  L.push(conditionPairs(patient, disease).map(([k, v]) => `${k}：${v}`).join('；'));
  if (!rec.ok) { L.push(`${rec.alerts?.[0]?.title || '輸入資料有誤'}（未輸出處方）：`); rec.errors.forEach((e) => L.push(`- ${e.message}`)); return L.join('\n'); }
  L.push(`${rec.situation || rec.title}`);
  if (rec.prescriptionText && !rec.referral) L.push(`建議處方：${rec.prescriptionText}`);
  if (rec.background) L.push(`（說明：${rec.background}）`);
  L.push(`處方：${rec.regimenCode}${rec.referral ? '' : `；總療程 ${rec.totalMonths.min === rec.totalMonths.max ? rec.totalMonths.min : `${rec.totalMonths.min}–${rec.totalMonths.max}`} 個月`}`);
  if (rec.referral) L.push(`※ 需轉介／專家個別化處方，本工具不輸出劑量。${rec.insufficientReason ? rec.insufficientReason : ''}${rec.referenceCode ? `（指引原列：${rec.referenceCode}）` : ''}`);
  if (rec.expertConsult) L.push('※ 務必與結核病專家討論。');
  if (rec.incomplete) L.push(`※ 處方不完整（已移除：${(rec.removedDrugs || []).map((r) => `${r.drug} ${r.why}`).join('、')}），不可照表開立。`);
  for (const ph of rec.phases) {
    L.push('');
    L.push(`■ ${ph.label}（${ph.months.min === ph.months.max ? ph.months.min : `${ph.months.min}–${ph.months.max}`} 個月）`);
    if (ph.pending) { L.push('  處方未定：依藥敏結果與專家建議'); continue; }
    const act = ph.drugs.filter((d) => isActive(d, disease));
    (ph.limitedDrugs || []).forEach((l) => L.push(`  ※ ${l.drug} 僅前 ${l.maxMonths} 個月（${l.reason}）`));
    if (mode === 'fdc' && ph.fdcOptions?.some((f) => f.suitable)) {
      const f = ph.fdcOptions.find((o) => o.suitable);
      L.push(`  ${f.label}：每日 ${f.tablets} 錠（${f.components.map((c) => `${c.drug} ${c.mg} mg`).join('、')}）`);
      const covered = new Set(f.covers);
      act.filter((d) => !covered.has(d.drug)).forEach((d) => L.push(`  + ${drugText(d)}`));
    } else act.forEach((d) => { L.push(`  ${drugText(d)}`); (d.dosePeriods?.length > 1 ? d.dosePeriods : []).forEach((p) => L.push(`    · ${periodLabel(p)}：${p.doseText || `${p.doseMg} mg`}`)); });
    (ph.choices || []).forEach((c) => L.push(`  ${c.label}：${c.options.filter((o) => !o.contraindicated).map((o) => `${o.drug} ${o.doseMg} mg`).join(' 或 ')}`));
    ph.drugs.filter((d) => !isActive(d, disease)).forEach((d) => L.push(`  （不列入：${d.drug}－${excludedReason(d, disease)}）`));
  }
  if (rec.adjuncts.length) { L.push(''); rec.adjuncts.forEach((a) => L.push(`輔助：${a.name} ${a.dose}（${{ should: '應給予', recommended: '建議給予' }[a.strength] || '可考慮'}）`)); }
  const imp = rec.alerts.filter((a) => a.level === 'warning');
  if (imp.length) { L.push(''); imp.forEach((a) => L.push(`[${LEVEL_META[a.level].label}] ${a.title}`)); }
  L.push(''); L.push(`決策規則：${[...new Set(rec.trace.map((t) => t.ruleId))].join('、')}`);
  return L.join('\n');
}
function drugText(d) {
  const tabs = d.tablets ? `（${d.tablets.map((t) => `${t.strengthMg} mg × ${t.count}`).join(' + ')}）` : (DRUGS[d.drug]?.injectable ? '' : '（需由藥師調劑／個別化）');
  return `${d.drug} ${d.name} ${doseWording(d)}${tabs}${d.mgPerKg != null ? `，${d.mgPerKg} mg/kg` : ''}${d.role === 'optional' ? '［選用］' : ''}${d.onlyFirstMonths ? `［僅前 ${d.onlyFirstMonths} 個月］` : ''}${d.pendingPrecondition ? '［待排除 RMP 抗藥後加入，目前不可開立］' : ''}`;
}
