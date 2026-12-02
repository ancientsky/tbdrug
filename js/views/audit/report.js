// 審核結果呈現：判定橫幅、依嚴重度分組之發現、處方 vs 指引對照表、決策邏輯、可貼入個管紀錄之文字摘要。
// 判定與發現一律直接使用 auditTbPrescription / auditLtbiPrescription 的輸出，本檔不另行判斷。
import { h, icon, fmt, citeLabel, SOURCE_LABEL, Badge, CiteChip, AlertList, DataTable, DecisionTrace, KeyValue } from '../../ui/index.js';
import { DRUGS, FDC_PRODUCTS, fdcDose, checkDoseAgainstRange, normalizePatient } from '../../engine/index.js';
import { freqLabel, ROLE_LABEL, drugName } from './catalog.js';

export const VERDICT = {
  pass: { icon: 'success', tone: 'success', lead: '依目前輸入的資料，未發現與指引建議不一致之處。' },
  caution: { icon: 'warning', tone: 'warning', lead: '有與指引建議不同、建議與主治醫師確認的項目。' },
  fail: { icon: 'danger', tone: 'danger', lead: '有與指引建議明顯不同的項目，建議儘速與主治醫師討論確認。' },
};
export const GROUPS = [
  { level: 'danger', title: '與指引建議不一致', short: '不一致', icon: 'danger' },
  { level: 'warning', title: '需注意、建議確認', short: '需注意', icon: 'warning' },
  { level: 'info', title: '說明（不影響判定）', short: '說明', icon: 'info' },
];
export const DISCLAIMER = '本審核僅比對輸入之處方與《結核病診治指引》第七版的文字建議，無法得知完整臨床情境。處方與指引不同時，可能有正當的臨床理由（如過敏或不良反應、抗藥性、共病、藥物交互作用或專家建議）；請先與主治醫師或病審委員討論，再作任何結論。本工具用於輔助、不取代專業審查。';

const count = (findings, level) => findings.filter((f) => f.level === level).length;

/** 出處 chip：非臺灣指引（cite.external）不加「指引」前綴，改用 cite.label，並保留補充來源徽章 */
export function Cite(cite, source) {
  // 來源徽章取自 finding 本身（source 與其規則一致）；kit 之 CiteChip 處理 cite.external／cite.tool 不加「指引」前綴。
  return CiteChip(cite, source || (cite && cite.tool ? 'TOOL' : 'TW'));
}
const citeText = (c) => citeLabel(c);
/** 判定標籤（含未檢核限定語），例：「符合指引（療程長度未檢核）」 */
export const verdictText = (res) => `${res.verdictLabel}${res.verdictQualifier ? `（${res.verdictQualifier}）` : ''}`;
const UNCHECKED_CODES = ['ITEM_NOT_CHECKED'];

/** 判定橫幅：圖示＋文字＋顏色（不只靠顏色） */
export function VerdictBanner(res, { action } = {}) {
  const v = VERDICT[res.verdict];
  const n = GROUPS.map((g) => `${g.short} ${count(res.findings, g.level)} 項`).join('・');
  const unchecked = res.findings.filter((f) => UNCHECKED_CODES.includes(f.code)).length;
  const q = res.verdictQualifier;
  const lead = q && res.verdict === 'pass' ? '依已輸入的資料未發現與指引不一致之處；上方「另請確認」所列項目本工具未能完整檢核。' : v.lead;
  return h('div.au-verdict', { class: `tone-${v.tone}${q ? ' is-qualified' : ''}`, dataset: { verdict: res.verdict, qualifier: q || '' } },
    h('span.au-verdict-icon', { 'aria-hidden': 'true' }, icon(v.icon)),
    h('div.au-verdict-body',
      h('p.au-verdict-kicker', '審核判定'),
      h('p.au-verdict-label', res.verdictLabel),
      q ? h('div.au-verdict-q', h('span.au-verdict-q-lead', '另請確認：'), h('ul', q.split('；').filter(Boolean).map((x) => h('li', x)))) : null,
      h('p.au-verdict-lead', lead),
      h('p.au-verdict-counts', n, unchecked ? h('span.au-verdict-unchecked', icon('warning'), `未能檢核 ${unchecked} 項`) : null),
      action ? h('div.au-verdict-action.no-print', action) : null));
}

/** 單一發現：等級文字、說明、期望 vs 實際、出處 chip（非 TW 來源加「補充來源」） */
/** 複方相關發現：逐成分列出換算 mg/kg 與單方範圍（engine 之 checkDoseAgainstRange），並附 engine 之單方補充建議（fdcDose） */
function FdcBreakdown(f, ctx) {
  if (!f.product || !FDC_PRODUCTS[f.product] || !ctx || !ctx.patientInput) return null;
  const item = (ctx.items || []).find((it) => it.code === f.product);
  if (!item || !item.tablets) return null;
  const n = normalizePatient(ctx.patientInput);
  if (!n.ok) return null;
  const rows = Object.entries(FDC_PRODUCTS[f.product].components).filter(([d]) => DRUGS[d]).map(([d, mg]) => {
    const total = mg * item.tablets;
    const chk = checkDoseAgainstRange(d, total, n.patient);
    const r = chk.range && chk.range[0] != null ? chk.range : null;
    const range = r ? `${r[0]}–${r[1]} mg/kg` : '—';
    // 與 engine（audit.js fdcFindings 之成分說明）相同之分類與用語
    const overMax = chk.maxMg != null && total > chk.maxMg + 1e-9;
    const below = r && chk.mgPerKg < r[0];
    const above = r && chk.mgPerKg > r[1];
    const g = overMax ? ['高於單方最大劑量', 'warning', 'warning']
      : below && chk.maxMg != null && total >= chk.maxMg ? [`已達單方每日上限 ${chk.maxMg} mg，故可接受`, 'success', 'success']
        : chk.status === 'slightly_low' ? ['略低於範圍（5% 以內）', 'warning', 'warning']
          : above ? ['高於 mg/kg 範圍但未超過單方最大劑量', 'info', 'info']
            : below ? ['低於範圍', 'danger', 'danger'] : ['在範圍內', 'success', 'success'];
    return h('li', h('strong', d), h('span.au-fb-mg', `${fmt.num(total, 1)} mg`), h('span.au-fb-kg', `${fmt.num(chk.mgPerKg, 1)} mg/kg`), h('span.au-fb-range', `範圍 ${range}`), Badge(g[0], g[1], g[2]));
  });
  const fd = fdcDose(f.product, n.patient);
  const tips = [];
  const noClean = (fd.alerts || []).find((a) => a.code === 'FDC_NO_CLEAN_COUNT');
  if (Array.isArray(fd.supplements) && fd.supplements.length) tips.push(`可另補單方：${fd.supplements.map((x) => `${x.name} ${fmt.num(x.doseMg, 1)} mg（合計 ${fmt.num(x.totalMg, 1)} mg，${fmt.num(x.mgPerKg, 1)} mg/kg）`).join('、')}`);
  if (fd.preferSingleDrugs) tips.push('或改以單方依體重開立');
  return h('div.au-fb',
    h('p.au-fb-title', `${FDC_PRODUCTS[f.product].aliases[0]} ${item.tablets} 錠：各成分換算`),
    h('ul.au-fb-list', rows),
    tips.length ? h('p.au-fb-tip', icon('info'), `本工具建議：${tips.join('；')}。`) : null,
    noClean && !tips.length ? h('p.au-fb-tip', icon('info'), noClean.detail) : null);
}

function FindingItem(f, ctx) {
  const g = GROUPS.find((x) => x.level === f.level) || GROUPS[2];
  const unchecked = UNCHECKED_CODES.includes(f.code);
  return h('li.au-finding', { class: `level-${f.level}${unchecked ? ' is-unchecked' : ''}`, dataset: { code: f.code, level: f.level } },
    h('span.au-finding-icon', { 'aria-hidden': 'true' }, icon(g.icon)),
    h('div.au-finding-body',
      h('p.au-finding-title', h('span.au-finding-level', `${g.short}：`), f.title, unchecked ? h('span.au-flag', icon('warning'), '未能檢核') : null),
      f.detail ? h('p.au-finding-detail', f.detail) : null,
      ['FDC_COMPONENT_LOW', 'FDC_NO_CLEAN_COUNT', 'FDC_BAND_NOTE', 'FDC_BAND_MISMATCH'].includes(f.code) ? FdcBreakdown(f, ctx) : null,
      (f.expected || f.actual) ? h('dl.au-ea',
        h('div.au-ea-item.is-rx', h('dt', '醫師處方'), h('dd', f.actual || '—')),
        h('div.au-ea-item.is-gl', h('dt', '指引建議'), h('dd', f.expected || '—'))) : null,
      h('div.au-finding-meta', Cite(f.cite, f.source),
        f.guidelineCite && f.cite && f.cite.tool ? h('span.au-gcite', '相關指引背景：', citeLabel(f.guidelineCite)) : null,
        f.ruleId ? h('a.rule-link', { href: `#/rules?id=${encodeURIComponent(f.ruleId)}` }, `查看規則 ${f.ruleId}`) : null)));
}

export function FindingsSection(findings, headingLevel = 3, ctx = null) {
  if (!findings.length) {
    return h('div.au-none', icon('success'), h('p', '沒有與指引不一致或需注意的項目。'));
  }
  return h('div.au-groups', GROUPS.map((g) => {
    const known = GROUPS.map((x) => x.level);
    const list = findings.filter((f) => f.level === g.level || (g.level === 'info' && !known.includes(f.level)));
    if (!list.length) return null;
    return h('section.au-group', { class: `level-${g.level}`, dataset: { level: g.level } },
      h(`h${headingLevel}.au-group-title`, icon(g.icon), g.title, h('span.au-group-count', `${list.length} 項`)),
      h('ul.au-findings', list.map((f) => FindingItem(f, ctx))));
  }));
}

/* ───────── 對照表 ───────── */
/** 以 engine 提供的 finding.drug／finding.product（複方成分）對應到藥物 */
function findingsFor(drug, findings) {
  return findings.filter((f) => {
    if (f.drug) return f.drug === drug;
    if (!f.product || !FDC_PRODUCTS[f.product] || !(drug in FDC_PRODUCTS[f.product].components)) return false;
    // 複方層級之發現：若標題指名某成分（如「ethambutol 明顯低於…」），只歸於該成分
    const comps = Object.keys(FDC_PRODUCTS[f.product].components).filter((d) => DRUGS[d]);
    const inTitle = comps.filter((d) => f.title.includes(DRUGS[d].name));
    const named = inTitle.length ? inTitle : comps.filter((d) => (f.detail || '').includes(DRUGS[d].name));
    return named.length ? named.includes(drug) : true;
  });
}
const STATUS = {
  danger: ['不一致', 'danger', 'danger'], warning: ['需注意', 'warning', 'warning'], info: ['附說明', 'info', 'info'],
  ok: ['一致', 'success', 'success'], unlisted: ['無建議可比對', 'info', 'info'], notRx: ['未開立', 'info', 'info'], notRxOpt: ['未開立（選用）', 'primary', 'info'],
};

export function comparisonRows(res, mode) {
  const order = [];
  const exp = new Map();
  for (const d of res.expected.drugs || []) { exp.set(d.drug, d); order.push(d.drug); }
  for (const d of Object.keys(res.normalized)) if (!order.includes(d)) order.push(d);
  return order.map((drug) => {
    const rx = res.normalized[drug];
    const e = exp.get(drug);
    const rel = findingsFor(drug, res.findings);
    const worst = ['danger', 'warning', 'info'].find((l) => rel.some((f) => f.level === l));
    let status;
    if (worst) status = worst;
    else if (rx && e) status = 'ok';
    else if (rx) status = 'unlisted';
    else status = e && e.role && e.role !== 'core' ? 'notRxOpt' : 'notRx';
    let guide = mode === 'ltbi' && !res.expected.eligible ? '此處方不適用，無建議劑量' : '不在建議處方中';
    if (e) {
      if (e.contraindicated || e.doseMg == null) guide = '不建議使用';
      else guide = [`${fmt.num(e.doseMg, 1)} mg`, e.frequencyLabel || freqLabel(e.frequency), e.role ? ROLE_LABEL[e.role] || e.role : null];
    }
    return {
      drug, name: DRUGS[drug]?.name || drug, status, rel,
      rxText: rx ? [`${fmt.num(rx.mg, 1)} mg`, freqLabel(rx.frequency)] : ['未開立'],
      sources: rx ? rx.sources.join(' + ') : '',
      mgkg: rx ? `${fmt.num(rx.mgPerKg, 1)}` : '—',
      guide,
    };
  });
}

export function ComparisonTable(res, mode) {
  const rows = comparisonRows(res, mode);
  const caption = mode === 'tb'
    ? `醫師處方 vs 指引建議（${res.expected.phaseLabel ? `${res.expected.phaseLabel}，` : ''}每次劑量）`
    : `醫師處方 vs 指引建議（${res.expected.regimenId}，每次劑量）`;
  const table = DataTable({
    caption,
    rowHeader: 'drug',
    columns: [
      { key: 'drug', label: '藥物', render: (r) => h('span.au-drug', h('strong', r.drug), h('span.au-drug-name', r.name)) },
      { key: 'rxText', label: '醫師處方', render: (r) => h('span.au-rx', h('span.au-dose', r.rxText[0]), r.rxText[1] ? h('span', r.rxText[1]) : null, r.mgkg !== '—' ? h('span.au-mgkg', `${r.mgkg} mg/kg`) : null, r.sources ? h('span.au-src', r.sources) : null) },
      { key: 'guide', label: '指引建議', render: (r) => (Array.isArray(r.guide) ? h('span.au-rx', h('span.au-dose', r.guide[0]), h('span', r.guide[1]), r.guide[2] ? h('span.au-role', r.guide[2]) : null) : r.guide) },
      { key: 'status', label: '比對', render: (r) => { const [t, tone, ic] = STATUS[r.status]; return Badge(t, tone, ic); } },
    ],
    rows,
    empty: '沒有可比對的藥物',
  });
  table.classList.add('au-compare');
  return table;
}

/** 指引建議摘要 */
export function ExpectedSummary(res, mode) {
  const e = res.expected;
  if (mode === 'tb') {
    const rec = res.recommendation;
    const phase = rec.phases.find((p) => p.id === e.phaseId);
    const fdc = phase ? phase.fdcOptions.filter((o) => o.suitable && o.tablets).map((o) => `${o.label} ${o.tablets} 錠${o.altTablets ? `（或 ${o.altTablets} 錠）` : ''}`) : [];
    return KeyValue([
      ['情境', rec.situation || rec.title],
      rec.pendingPrecondition ? ['建議處方', h('span', h('strong', rec.pendingPrecondition.kind === 'art_agent_specified' ? '待指定抗愛滋病毒藥物：' : '待檢驗結果：'), rec.pendingPrecondition.message || rec.pendingPrecondition.neededTest || '', rec.referenceCode ? h('span.au-src', `指引原列處方（僅供參考，不含劑量）：${rec.referenceCode}`) : null)] :
      ['建議處方', rec.referral ? '需轉介：本工具不輸出處方' : `${rec.prescriptionText || e.regimenCode || '—'}${e.regimenCode ? `（${e.regimenCode}）` : ''}`],
      rec.background ? ['指引說明', h('span.au-bg', rec.background)] : null,
      res.comedicationNotes?.length ? ['併用藥物', res.comedicationNotes.join('；')] : null,
      rec.adjuncts?.length ? ['輔助治療', h('ul.au-reasons', rec.adjuncts.map((a) => h('li', `${a.name}${a.dose ? `：${a.dose}` : ''}${a.strength === 'consider' ? '（可考慮）' : ''}${a.reasons?.length ? `（${a.reasons.join('、')}）` : ''}`)))] : null,
      e.referenceCode && e.referenceCode !== e.regimenCode && !rec.pendingPrecondition ? ['指引原列處方', `${e.referenceCode}${rec.removedDrugs?.length ? '（部分藥物因不耐／抗藥／禁忌已移除）' : ''}`] : null,
      ['審核階段', e.phaseLabel || (rec.referral ? '需轉介：不提供處方' : '—')],
      rec.referral ? null : ['建議總療程', e.totalMonths ? `${e.totalMonths.min === e.totalMonths.max ? e.totalMonths.min : `${e.totalMonths.min}–${e.totalMonths.max}`} 個月（1 個月以 30 天計）` : '—'],
      rec.durationFloor && rec.durationFloor.months > 0 && !rec.referral ? ['最短療程', h('span', `${rec.durationFloor.months} 個月：`, rec.durationFloor.reasons.map((x) => x.reason).join('；'))] : null,
      ['療程長度審核', res.durationChecked ? '已檢核' : (rec.referral ? '需轉介，由 TMTC／專家決定' : '未檢核（未填預計總療程）')],
      fdc.length ? ['依體重可用複方', fdc.join('；')] : null,
      rec.referral ? ['說明', '此情境依指引須轉介 TMTC 或由專家設計處方，本工具僅檢核各藥劑量與禁忌。'] : null,
    ]);
  }
  return KeyValue([
    ['審核處方', e.name],
    ['是否適用', e.eligible ? '適用於此病人' : h('span', (res.recommendation.regimens || []).find((x) => x.id === e.regimenId)?.pendingPrecondition?.kind === 'art_agent_specified' ? '待指定抗愛滋病毒藥物：必須先輸入具體的抗愛滋病毒藥物（不是只有類別），才能判定此處方是否適用及其劑量' : '不適用於此病人', e.ineligibleReasons?.length ? h('ul.au-reasons', e.ineligibleReasons.map((x) => h('li', x))) : null)],
    !e.eligible && e.eligibleAlternatives?.length ? ['可考慮的適用處方', h('ul.au-alts', e.eligibleAlternatives.map((a) => h('li',
      h('strong', a.id), a.preferred ? Badge('優先', 'success', 'success') : null, ' ', a.name,
      a.drugs?.length ? h('span.au-src', a.drugs.map((d) => `${d.drug} ${fmt.num(d.doseMg, 1)} mg ${freqLabel(d.frequency)}`).join('＋')) : null)))] : null,
    ['劑次／完治期限', `${e.doses} 劑次，需於 ${e.deadlineDays} 天內完成`],
    e.fdc ? ['複方', `${e.fdc.label}${e.fdc.tablets ? `：每次 ${e.fdc.tablets} 顆` : ''}。${e.fdc.note || ''}`] : null,
    e.eligible && res.recommendation.recommendedIds?.length ? ['此病人適用之建議處方', res.recommendation.recommendedIds.join('、')] : null,
  ]);
}

/** 其他指引提醒（去除已在發現中出現的同名提醒） */
export function OtherAlerts(res) {
  // 審核發現之去重由 engine 處理；此處只略過已由 engine 轉為發現之同一則警示（依代碼對應，不比對文字）
  const relayed = new Set(res.findings.flatMap((f) => [f.code, f.code.replace(/^(REC|DRUG)_ALERT_/, ''), ...(f.alertCodes || [])]));
  const rest = (res.alerts || []).filter((a) => !relayed.has(a.code));
  return rest.length ? AlertList(rest) : null;
}

/* ───────── 決策邏輯：把 inputs 轉成可讀文字 ───────── */
const KEY_LABEL = {
  weightKg: '體重 (kg)', ageYears: '年齡 (歲)', drug: '藥物', prescribedMg: '處方劑量 (mg)', expectedMg: '建議劑量 (mg)', mgPerKg: 'mg/kg',
  product: '複方', tablets: '錠數', expectedTablets: '建議錠數', items: '處方項目', drugs: '成分', phase: '階段', month: '治療月份',
  renal: '腎功能', planned: '預計療程 (月)', min: '建議下限 (月)', max: '建議上限 (月)', regimenId: '處方', regimen: '處方', reasons: '原因',
  expected: '建議', actual: '實際', conflict: '頻率不一致', category: '情境', history: '治療史', site: '部位', pregnant: '懷孕',
  danger: '不一致數', warning: '需注意數', info: '說明數', plannedDoses: '預計劑次', required: '應服劑次', dot: '都治', indexDst: '指標個案藥敏',
  anticoagulant: '口服抗凝血劑', hiv: 'HIV', art: '抗病毒治療', strength: '建議強度', addedDrugs: '新加入藥物', poorResponse: '治療反應不佳',
};
const fmtVal = (v) => {
  if (Array.isArray(v)) return v.length ? v.map(fmtVal).join('、') : '無';
  if (v && typeof v === 'object') return Object.entries(v).map(([k, x]) => `${KEY_LABEL[k] || k} ${fmtVal(x)}`).join('；');
  if (typeof v === 'boolean') return v ? '是' : '否';
  return v;
};
export function traceForDisplay(trace) {
  return trace.map((t) => {
    const inputs = t.inputs && typeof t.inputs === 'object' && !Array.isArray(t.inputs)
      ? Object.fromEntries(Object.entries(t.inputs).filter(([, v]) => v != null).map(([k, v]) => [KEY_LABEL[k] || k, typeof v === 'boolean' ? v : fmtVal(v)]))
      : t.inputs;
    return { ...t, inputs };
  });
}
export const Trace = (res) => DecisionTrace(traceForDisplay(res.trace), { title: '決策邏輯（可查詢每條規則）', headingLevel: 4 });

/* ───────── 純文字摘要（貼入個案管理紀錄） ───────── */
export function summaryText({ res, mode, date, inputLines, rxLines }) {
  const L = [];
  L.push(`【處方審核｜${mode === 'tb' ? '活動性結核病' : '潛伏結核感染'}】${date}`);
  L.push(`審核判定：${verdictText(res)}（${GROUPS.map((g) => `${g.short} ${count(res.findings, g.level)}`).join('、')}）`);
  L.push(`病人條件：${inputLines.join('；')}`);
  L.push(`處方內容：${rxLines.join('；')}`);
  if (mode === 'tb') { const rec = res.recommendation; L.push(`指引建議：${rec.situation || rec.title}；${rec.referral ? '需轉介，本工具不輸出處方' : `處方 ${rec.prescriptionText || res.expected.regimenCode}${res.expected.regimenCode ? `（${res.expected.regimenCode}）` : ''}`}${res.expected.phaseLabel ? `，審核階段：${res.expected.phaseLabel}` : ''}`); }
  else {
    const e = res.expected;
    L.push(`指引建議：${e.name}${e.eligible ? '' : `（不適用於此病人${e.ineligibleReasons?.length ? `：${e.ineligibleReasons.join('；')}` : ''}）`}`);
    if (!e.eligible && e.eligibleAlternatives?.length) L.push(`可考慮的適用處方：${e.eligibleAlternatives.map((x) => `${x.id}${x.preferred ? '（優先）' : ''}`).join('、')}`);
  }
  if (res.verdictQualifier) L.push(`另請確認：${res.verdictQualifier}${res.findings.some((f) => f.code === 'DR_AUDIT_SCOPE') ? '；抗藥性結核病處方之設計屬 TMTC 團隊權責，本工具僅做基本檢核' : ''}`);
  if (res.findings.length) {
    L.push('審核發現：');
    res.findings.forEach((f, i) => {
      const g = GROUPS.find((x) => x.level === f.level);
      const ea = (f.expected || f.actual) ? `（處方：${f.actual || '—'}；指引：${f.expected || '—'}）` : '';
      const src = f.source && f.source !== 'TW' ? `［補充來源：${SOURCE_LABEL[f.source] || f.source}］` : '';
      L.push(`${i + 1}. [${g ? g.short : f.level}] ${f.title}${ea}${f.cite ? ` ${citeText(f.cite)}` : ''}${src}`);
    });
  } else L.push('審核發現：無');
  L.push('備註：處方與指引不同可能有臨床理由，以上僅供與主治醫師／病審討論參考，非最終結論。');
  return L.join('\n');
}

export function rxLine(item) {
  const fq = freqLabel(item.frequency);
  if (FDC_PRODUCTS[item.code]) return `${FDC_PRODUCTS[item.code].aliases[0]} ${item.tablets} 錠 ${fq}`;
  return `${drugName(item.code)} ${item.doseMg} mg ${fq}`;
}
