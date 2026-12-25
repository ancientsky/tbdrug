// 抗藥性結核（#/drtb）— 處方建議之呈現，以及三個分頁共用的小元件。
// 只呈現引擎 recommendDrTb() 的輸出：不自行計算劑量、不替專家選藥、不改寫引擎的判定文字。
import {
  h, icon, Alert, Badge, CiteChip, DecisionTrace, KeyValue, Button,
} from '../../ui/index.js';
import { DR_AVAIL_LABEL, DR_ACCESS_ROUTES, DR_SITE_LABEL, DR_FREQ_LABEL, DR_LICENCE_LABEL } from '../../engine/index.js';

export const ruleLink = (id) => h('a.rule-link', { href: `#/rules?id=${encodeURIComponent(id)}` }, id);
/** 一組規則代碼（去重），各自連到規則總覽。 */
export function ruleLinks(ids, label = '依據規則') {
  const list = [...new Set((ids || []).filter(Boolean))];
  if (!list.length) return null;
  return h('p.tx-rules', h('span.tx-rules-k', icon('logic'), label, '：'), list.map((id) => ruleLink(id)));
}

/**
 * 引擎的出處：WHO／ATS 帶 external＋label、本工具慣例帶 tool＋label，kit 的 CiteChip 可直接使用；
 * 台灣指引者只取 chapter／ref／原文（kit 會冠上「指引」）。
 */
export function normCite(cite) {
  if (!cite || typeof cite !== 'object') return cite || null;
  if (cite.external || cite.tool) return cite;
  return { chapter: cite.chapter, ref: cite.ref, text: cite.text ?? cite.quote };
}
/** 只有出處 chip（來源徽章另由 sourceBadge 顯示）。 */
export const Cite = (cite, source) => CiteChip(normCite(cite, source), null);
/** 出處 chip；非台灣指引者前面加來源徽章。 */
export const CiteSrc = (cite, source) => { const src = source || cite?.source; return [src && src !== 'TW' ? sourceBadge(src) : null, Cite(cite, src)]; };

const SOURCE_BADGE = {
  TW: ['台灣指引', 'primary', 'book'],
  WHO: ['WHO 補充｜台灣指引第七版未收載', 'accent', 'external'],
  ATS: ['ATS 補充｜台灣指引未收載', 'accent', 'external'],
  TOOL: ['本工具慣例（非指引條文）', 'accent', 'info'],
};
export function sourceBadge(source) {
  const [text, tone, ic] = SOURCE_BADGE[source] || [source || '來源不明', null, 'info'];
  const b = Badge(text, tone, ic); b.dataset.source = source || '';
  return b;
}

/** 引擎警示 → Alert（出處正規化）＋規則連結。 */
export function alertItem(a) {
  return h('li', { dataset: { alert: a.code || '' } }, Alert({ ...a, cite: normCite(a.cite, a.source) }), a.ruleId ? h('p.tx-alert-rule', ruleLink(a.ruleId)) : null);
}
export function alertList(alerts, label) {
  if (!alerts?.length) return null;
  return h('ul.alert-list', { 'aria-label': label || '提示' }, alerts.map(alertItem));
}

const RESULT_META = { pass: ['success', 'success'], fail: ['danger', 'danger'], unknown: ['info', 'info'], caution: ['warning', 'warning'] };
const STATUS_META = { eligible: ['success', 'success'], needs_info: ['warning', 'info'], excluded: ['danger', 'danger'], reference_only: [null, 'book'] };
const STATUS_GROUPS = [
  { key: 'eligible', title: '適用', lead: '依目前輸入之條件，未違反任何排除條件。仍須由 TMTC 團隊決定是否採用。' },
  { key: 'needs_info', title: '需補資料', lead: '來源明定須先確認的條件尚未提供；補齊後才能判定是否適用。' },
  { key: 'excluded', title: '不適用', lead: '至少一項條件不符；不輸出劑量。展開可看逐條原因。' },
  { key: 'reference_only', title: '僅供參考', lead: '指引僅提及或劑量表無法完整判讀；本工具不據以建議。' },
];
const AVAIL_TEXT = { public: '公費', project_import: '專案進口（需同意書、不適用藥害救濟）', not_in_taiwan: '台灣無此藥', uncertain: '供應不確定' };
const AVAIL_TONE = { public: 'success', licensed: 'success', project_import: 'warning', tmtc_self_purchase: 'accent', not_in_taiwan: 'danger', uncertain: 'warning' };
const AVAIL_ICON = { public: 'check', licensed: 'check', project_import: 'warning', tmtc_self_purchase: 'lock', not_in_taiwan: 'danger', uncertain: 'warning' };

const tri = (v, yes = '是', no = '否') => (v == null ? '未知' : v ? yes : no);
export const weeksText = (w) => (!w ? '指引未規定' : w.min === w.max ? `${w.min} 週` : `${w.min}–${w.max} 週`);
const monthsText = (m) => (!m ? '' : m.min === m.max ? `約 ${m.min} 個月` : `約 ${m.min}–${m.max} 個月`);
const segLabel = (s) => `${s.weeks?.[1] == null ? `第 ${s.weeks?.[0]} 週起` : `第 ${s.weeks[0]}–${s.weeks[1]} 週`}：${s.doseMg != null ? `${s.doseMg} mg ` : ''}${s.frequencyLabel || DR_FREQ_LABEL[s.frequency] || s.frequency || ''}`.trim();

/* ───────── 劑量表 ───────── */

/** 可得性狀態徽章（圖示＋文字；台灣無此藥與供應不確定各有不同圖示）。 */
export function availBadges(av) {
  const badges = [Badge(AVAIL_TEXT[av.status] || av.statusLabel || DR_AVAIL_LABEL[av.status] || av.status, AVAIL_TONE[av.status], AVAIL_ICON[av.status])];
  if (av.tmtcOnly) badges.push(Badge('限 TMTC', 'accent', 'lock'));
  return badges;
}
/** 疾管署文件之依據（文件名、日期、段落、原文）。 */
export function cdcBasis(cdc) {
  if (!cdc) return null;
  return h('p.dr-note.dr-cdc', { dataset: { cdcDate: cdc.date || '' } }, h('strong', '疾管署文件：'), `${cdc.doc}${cdc.date ? `（${cdc.date}）` : ''}${cdc.ref ? ` ${cdc.ref}` : ''}`, cdc.quote ? h('q.dr-quote', cdc.quote) : null);
}
/** 藥證：標籤、許可證字號與食藥署資料集摘要（欄位存在才顯示）。 */
export function licenceInfo(av) {
  const label = av.licenceLabel || DR_LICENCE_LABEL[av.licence] || av.licence;
  if (!label && !av.licenceNos?.length && !av.licenceSummary) return null;
  return h('div.dr-licence', { dataset: { licence: av.licence || '', licenceCount: String(av.licenceNos?.length || 0) } },
    label ? h('p.dr-note', h('strong', '藥證：'), label) : null,
    av.licenceNos?.length ? h('p.dr-note.dr-licence-nos', h('strong', '許可證字號：'), av.licenceNos.join('、')) : null,
    av.licenceSummary ? h('p.dr-note.dr-licence-sum', av.licenceSummary) : null);
}
/**
 * 健保給付摘要：引擎的 availability.nhi 為後加欄位，形狀可能是字串或物件（summary／text／note、listed、items[]…）。
 * 欄位不存在時回傳 null；只顯示引擎給的文字，不自行推論是否給付。
 */
export function nhiInfo(nhi) {
  if (nhi == null) return null;
  const o = typeof nhi === 'string' ? { summary: nhi } : nhi;
  if (typeof o !== 'object') return null;
  const text = [o.summary, o.text, o.note, o.label].filter((t) => typeof t === 'string' && t).filter((t, i, a) => a.indexOf(t) === i);
  const listed = typeof o.listed === 'boolean' ? o.listed : null;
  const codes = Array.isArray(o.codes) ? o.codes : Array.isArray(o.items) ? o.items.map((it) => (typeof it === 'string' ? it : it?.code || it?.nhiCode)).filter(Boolean) : [];
  if (!text.length && listed == null && !codes.length) return null;
  return h('div.dr-nhi', { dataset: { nhiListed: listed == null ? '' : String(listed) } },
    h('p.dr-note', h('strong', '健保給付品項：'), listed == null ? '' : (listed ? Badge('健保品項檔有收載', 'success', 'check') : Badge('健保品項檔未收載', 'warning', 'warning'))),
    text.map((t) => h('p.dr-note', t)),
    codes.length ? h('p.dr-note', `健保代碼：${codes.slice(0, 12).join('、')}${codes.length > 12 ? ` 等 ${codes.length} 項` : ''}`) : null);
}
function availability(av) {
  if (!av) return null;
  const access = av.access || (av.status === 'not_in_taiwan' ? DR_ACCESS_ROUTES?.drug : null);
  const more = access || av.cdc || av.confidence || av.licenceSummary || av.nhi;
  return h('div.dr-avail', { dataset: { avail: av.status, licence: av.licence || '' } },
    h('p.dr-badges', availBadges(av)),
    licenceInfo({ ...av, licenceSummary: null }),
    av.product ? h('p.dr-note.dr-product', h('strong', '品項：'), av.product) : null,
    av.note ? h('p.dr-note', av.note) : null,
    more ? h('details.dr-access', h('summary', '取得管道與依據'),
      access ? h('p.dr-note.dr-access-text', h('strong', '取得管道：'), access) : null,
      av.licenceSummary ? h('p.dr-note.dr-licence-sum', h('strong', '許可證資料：'), av.licenceSummary) : null,
      nhiInfo(av.nhi),
      cdcBasis(av.cdc),
      av.confidence ? h('p.dr-note.muted', `資料來源：${av.confidence}`) : null) : null);
}

function altLine(a) {
  const dose = [a.doseMg != null ? `${a.doseMg} mg` : null, a.frequencyLabel || DR_FREQ_LABEL[a.frequency] || null].filter(Boolean).join(' ');
  return h('li', h('span.dr-alt-k', '另一來源', a.fromWeek != null ? `（第 ${a.fromWeek} 週起）` : '', '：'), dose ? h('strong', dose) : null, dose && a.note ? '；' : '', a.note || '',
    a.schedule?.length ? h('ul.dr-seg', a.schedule.map((s) => h('li', segLabel(s)))) : null,
    h('span.dr-cites', sourceBadge(a.source), Cite(a.cite, a.source)));
}

function doseRow(d) {
  const roleBadge = d.role === 'choice' ? Badge(`擇一${d.choiceGroup ? `（${d.choiceGroup}）` : ''}`, 'info', 'info') : d.role === 'optional' ? Badge('選用', 'info', 'info') : null;
  const cell = (label, cls, ...children) => h(`td.${cls}`, { role: 'cell', dataset: { label } }, children);
  return h('tr', { role: 'row', dataset: { drug: d.drug, role: d.role || '' } },
    h('th.dr-c-drug', { role: 'rowheader', scope: 'row' }, h('span.dr-drug-code', d.drug), ' ', h('span.dr-drug-name', d.name), roleBadge ? h('span.dr-badges', roleBadge) : null),
    cell('劑量與服法', 'dr-c-dose',
      h('p.dr-dose', { dataset: { dose: d.doseMg == null ? '' : String(d.doseMg) } }, d.doseText || (d.doseMg != null ? `${d.doseMg} mg ${d.frequencyLabel || ''}` : '不輸出劑量')),
      d.split ? h('p.dr-split', { dataset: { am: String(d.split.amMg), pm: String(d.split.pmMg), daily: String(d.dailyMg) } }, Badge('早晚劑量不同', 'info', 'info'), ' ', h('span', `早上 ${d.split.amMg} mg`), '｜', h('span', `晚上 ${d.split.pmMg} mg`), '｜', h('strong', `每日總量 ${d.dailyMg} mg`)) : null,
      d.schedule?.length ? h('ul.dr-seg', { 'aria-label': `${d.name} 分段給藥` }, d.schedule.map((s) => h('li', segLabel(s)))) : null,
      d.weeks ? h('p.dr-note', `使用期間：第 ${d.weeks[0]}–${d.weeks[1]} 週`) : null,
      d.tablets?.text ? h('p.dr-tablets', icon('pill'), d.tablets.text) : null,
      d.needsCompounding ? h('p.dr-badges', Badge('台灣現有規格無法湊出：需藥師調劑', 'warning', 'warning')) : null,
      d.doseMg == null && d.noDoseReason ? h('p.dr-note', h('strong', '未輸出劑量：'), d.noDoseReason) : null,
      d.adjunct?.text ? h('p.dr-note', h('strong', `併用 ${d.adjunct.name || d.adjunct.drug}：`), d.adjunct.text) : null),
    cell('依據與其他來源', 'dr-c-basis',
      d.basis ? [h('p.dr-cites', sourceBadge(d.basis.source), Cite(d.basis.cite, d.basis.source)), d.basis.rangeText ? h('p.dr-note', d.basis.rangeText) : null] : null,
      d.alt?.length ? h('ul.dr-alt', d.alt.map(altLine)) : null),
    cell('腎功能', 'dr-c-renal',
      d.renal ? [h('p.dr-badges', d.renal.adjusted ? Badge('已依腎功能調整', 'warning', 'warning') : Badge('未調整（照來源原文提示）', 'info', 'info')), h('p.dr-note', d.renal.text), h('p.dr-cites', CiteSrc(d.renal.cite, d.renal.source))] : h('span.muted', '無調整')),
    cell('可得性', 'dr-c-avail', availability(d.availability)));
}

/** 劑量表：窄螢幕時每列改為直向區塊（保留表格語意），不需水平捲動。 */
export function doseTable(drugs, caption) {
  return h('div.dr-table-wrap',
    h('table.table.dr-dose-table', { role: 'table' },
      h('caption', caption),
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ['藥物', '劑量與服法', '依據與其他來源', '腎功能', '可得性'].map((t) => h('th', { role: 'columnheader', scope: 'col' }, t)))),
      h('tbody', { role: 'rowgroup' }, drugs.map(doseRow))));
}
const lineWarnings = (drugs) => { const seen = new Set(); return drugs.flatMap((d) => d.warnings || []).filter((w) => { const k = `${w.code}|${w.title}`; if (seen.has(k)) return false; seen.add(k); return true; }); };

/* ───────── 處方選項 ───────── */

function criteriaList(o) {
  return h('ul.dr-criteria', { 'aria-label': `${o.name} 之資格與排除條件` }, o.criteria.map((c) => {
    const [tone, ic] = RESULT_META[c.result] || [null, 'info'];
    return h('li.dr-crit', { class: `is-${c.result}`, dataset: { criterion: c.id, result: c.result } },
      h('div.dr-crit-head', Badge(c.resultLabel || c.result, tone, ic), h('strong', c.label), c.required === false ? h('span.dr-crit-opt', '（不影響適用狀態）') : null),
      c.detail ? h('p.dr-note', c.detail) : null,
      h('p.dr-cites', sourceBadge(c.source), Cite(c.cite, c.source), c.ruleId ? ruleLink(c.ruleId) : null));
  }));
}

const STATE_META = { effective: ['success', 'success'], uncertain: ['warning', 'warning'], unusable: ['danger', 'danger'] };
function buildItem(it) {
  const [tone, ic] = STATE_META[it.state] || [null, 'info'];
  return h('li.dr-build-item', { dataset: { drug: it.drug, state: it.state } },
    h('span.dr-drug-code', it.drug), ' ', h('span.dr-drug-name', it.name), ' ',
    Badge(it.stateLabel || it.state, tone, ic), ' ', h('span.dr-note', `藥敏：${{ R: '抗藥', S: '敏感', U: '未知' }[it.dst] || it.dst || '未知'}`),
    it.reasons?.length ? h('ul.dr-reasons', it.reasons.map((r) => h('li', r))) : null);
}
function buildGroup(title, slots) {
  return h('div.dr-build-group',
    h('h5', title),
    h('ul.dr-build-slots', slots.map((s) => h('li', h('p.dr-build-slot', s.label), h('ul.dr-build-items', s.items.map(buildItem))))));
}
function buildPanel(o) {
  const b = o.build;
  if (!b) return null;
  const cDoses = b.groupC.flatMap((g) => g.items.filter((it) => it.doseLine).map((it) => it.doseLine));
  const need = b.needFromC > 0;
  return h('section.dr-build', { dataset: { needFromC: String(b.needFromC), expertSelect: String(!!b.expertSelect) } },
    h('h4', icon('logic'), '長程處方組成（Group A／B／C）'),
    h('div.dr-build-count', { class: need || b.expertSelect ? 'is-short' : 'is-ok' },
      h('p', h('strong', `目前計為有效藥：${b.effectiveCount} 種`), '（台灣指引：起始至少 4 種有效藥）'),
      need ? h('p.dr-build-need', icon('warning'), h('strong', `尚需由專家自 Group C 選擇至少 ${b.needFromC} 種`), '。本工具不自動選定 Group C，下方只列候選藥與參考劑量。')
        : h('p', 'Group A、B 已足 4 種有效藥；是否另加 Group C 由專家決定。'),
      h('ul.dr-need', { 'aria-label': '各來源算法下尚需自 Group C 補足之藥數' },
        [['TW', b.needFromC, '起始至少 4 種有效藥（本工具採此算法）'], ['WHO', b.needFromCWho, 'WHO 之算法（補充參考）'], ['ATS', b.needFromCAts, 'ATS 2019：加強期至少 5 種有效藥（補充參考）']]
          .filter(([, n]) => n != null).map(([src, n, text]) => h('li', { dataset: { needSource: src, need: String(n) } }, sourceBadge(src), ' ', h('strong', `尚需 ${n} 種`), `：${text}`))),
      b.expertSelect ? h('p.dr-build-need', icon('doctor'), h('strong', '處方須由專家個別設計'), '：本工具不輸出建議組合。') : null,
      b.note ? h('p.dr-note', b.note) : null),
    b.childGuidance ? h('div.dr-child', h('p', h('strong', '兒童（第十三章）：'), b.childGuidance.text), b.childGuidance.note ? h('p.dr-note', b.childGuidance.note) : null, h('p.dr-cites', Cite(b.childGuidance.cite, 'TW'))) : null,
    buildGroup('Group A', b.groupA),
    buildGroup('Group B', b.groupB),
    h('div.dr-build-group',
      h('h5', 'Group C 候選藥（由專家選擇；依表列順序）'),
      h('ul.dr-build-slots', b.groupC.map((g) => h('li', h('p.dr-build-slot', g.label), h('ul.dr-build-items', g.items.map(buildItem)))))),
    cDoses.length ? h('details.disclosure.dr-cdose', h('summary', icon('pill'), h('span', `Group C 候選藥參考劑量（${cDoses.length} 種；由專家選擇，非建議處方）`), chev()),
      h('div.disclosure-body', doseTable(cDoses, 'Group C 候選藥參考劑量（非建議處方）'), alertList(lineWarnings(cDoses), 'Group C 候選藥劑量提示'))) : null);
}
function chev() { const c = icon('chevron'); c.classList.add('chev'); return c; }

const hasDoses = (o) => o.phases.some((ph) => ph.drugs.some((d) => d.doseMg != null));

function optionBody(o, { onUse }) {
  const av = o.availability || {};
  const avBits = [
    av.tmtcOnly ? Badge('含限 TMTC 之藥物', 'accent', 'lock') : null,
    av.projectImport?.length ? Badge(`專案進口：${av.projectImport.join('、')}`, 'warning', 'warning') : null,
    av.notInTaiwan?.length ? Badge(`台灣無此藥：${av.notInTaiwan.join('、')}`, 'danger', 'danger') : null,
    av.uncertain?.length ? Badge(`供應不確定：${av.uncertain.join('、')}`, 'warning', 'warning') : null,
    av.needsCompounding?.length ? Badge(`需調劑：${av.needsCompounding.join('、')}`, 'warning', 'warning') : null,
  ].filter(Boolean);
  const sec = (title, ic, ...children) => (children.some(Boolean) ? h('section.dr-sec', h('h4', icon(ic), title), children) : null);
  return h('div.dr-opt-body',
    h('div.dr-opt-meta',
      o.sourceNote ? h('p.dr-note', h('strong', '出處：'), o.sourceNote) : null,
      o.variantNote ? h('p.dr-note', h('strong', '採用之變體：'), o.variantNote) : null,
      o.referenceReason ? h('p.dr-refonly', icon('info'), o.referenceReason) : null,
      o.evidence ? h('p.dr-note', h('strong', '證據摘要：'), o.evidence) : null,
      avBits.length ? h('p.dr-badges', avBits) : null),
    alertList(o.alerts, `${o.name} 之警示`),
    sec('資格與排除條件', 'audit', criteriaList(o)),
    o.atsNotes?.length ? h('section.dr-sec.dr-ats', h('h4', icon('external'), 'ATS／CDC／ERS／IDSA 之補充參考（第三層；不改變上述判定、劑量與療程）'),
      h('ul.dr-mods', o.atsNotes.map((n) => h('li', { dataset: { ats: n.id } }, h('p', h('strong', n.title)), h('p.dr-note', n.detail),
        h('p.dr-cites', sourceBadge(n.source || 'ATS'), Cite(n.cite), n.ruleId ? ruleLink(n.ruleId) : null))))) : null,
    o.build ? buildPanel(o) : null,
    o.status === 'excluded' ? h('p.dr-nodose', icon('lock'), '此處方於本個案不適用，不輸出劑量。')
      : sec(o.build ? '已確定之藥物（Group A、B 中可用者）與劑量' : '藥物與劑量', 'pill',
        o.phases.map((ph) => h('div.dr-phase', { dataset: { phase: ph.id } },
          doseTable(ph.drugs, `${o.phases.length > 1 ? `${ph.label}：` : ''}${weeksText(ph.weeks)}${ph.months ? `（${monthsText(ph.months)}）` : ''}`),
          alertList(lineWarnings(ph.drugs), `${ph.label} 劑量提示`))),
        hasDoses(o) && onUse ? h('p.dr-use.no-print', Button('帶入此處方到處方檢核', { icon: 'audit', small: true, onClick: () => onUse(o), dataset: { use: o.id } })) : null),
    sec('療程長度與延長', 'calendar',
      h('p', h('strong', '總療程：'), weeksText(o.totalWeeks), o.totalWeeks ? '' : '（由專家決定）'),
      o.extension ? [h('p.dr-note', o.extension.rule), h('p.dr-cites', CiteSrc(o.extension.cite, o.extension.cite?.source))] : null),
    o.modifications?.length ? h('details.disclosure', h('summary', icon('logic'), h('span', `治療中之調整與中止規則（${o.modifications.length}）`), chev()),
      h('div.disclosure-body', h('ul.dr-mods', o.modifications.map((m) => h('li', h('p', h('strong', m.title)), h('p.dr-note', m.detail), h('p.dr-cites', sourceBadge(m.source), Cite(m.cite, m.source))))))) : null,
    o.monitoring?.length ? h('details.disclosure', h('summary', icon('calendar'), h('span', `監測項目（${o.monitoring.length}）`), chev()),
      h('div.disclosure-body', h('ul.dr-mods', o.monitoring.map((m) => h('li', h('p', h('strong', m.item)), h('p.dr-note', m.schedule), h('p.dr-cites', sourceBadge(m.source), Cite(m.cite, m.source))))))) : null,
    ruleLinks([...(o.trace || []).map((t) => t.ruleId), ...o.criteria.map((c) => c.ruleId)], '此處方觸發的規則'));
}

function optionCard(o, ctx) {
  const [tone, ic] = STATUS_META[o.status] || [null, 'info'];
  const fails = o.criteria.filter((c) => c.result === 'fail').map((c) => c.label);
  const unknownReq = o.criteria.filter((c) => c.result === 'unknown' && c.required !== false).map((c) => c.label);
  const open = ctx.openState.has(o.id) ? ctx.openState.get(o.id) : o.id === ctx.firstOpen;
  const det = h('details.dr-opt', { open, class: `is-${o.status}`, dataset: { option: o.id, status: o.status, source: o.source } },
    h('summary',
      h('span.dr-opt-head',
        h('span.dr-opt-name', o.name),
        h('span.dr-opt-code', o.shortCode),
        h('span.dr-badges', Badge(o.statusLabel || o.status, tone, ic), sourceBadge(o.source), o.research ? Badge('臨床研究處方', null, 'book') : null,
          ctx.rank[o.id] ? Badge(`建議順序 ${ctx.rank[o.id]}`, 'primary', 'check') : null),
        o.status === 'excluded' && fails.length ? h('span.dr-opt-why', `不符：${fails.join('、')}`) : null,
        o.status === 'needs_info' && unknownReq.length ? h('span.dr-opt-why', `待確認：${unknownReq.join('、')}`) : null,
        o.status !== 'excluded' ? h('span.dr-opt-why', `總療程 ${weeksText(o.totalWeeks)}`) : null),
      chev()),
    optionBody(o, ctx));
  det.addEventListener('toggle', () => ctx.openState.set(o.id, det.open));
  return det;
}

/**
 * renderRecommendation(rec, { patient, dr, openState: Map, onUse(option), actions: Node, onLimits() }) → Node
 */
export function renderRecommendation(rec, { openState, onUse, actions, limitsLink, availLink }) {
  const sev = rec.severity;
  const rank = Object.fromEntries((rec.preferred || []).map((id, i) => [id, i + 1]));
  const byId = Object.fromEntries(rec.options.map((o) => [o.id, o]));
  const ctx = { openState, onUse, rank, firstOpen: rec.preferred?.[0] || null };
  const groups = STATUS_GROUPS.map((g) => ({ ...g, options: rec.options.filter((o) => o.status === g.key) })).filter((g) => g.options.length);
  const topAlerts = (rec.alerts || []).filter((a) => a.code !== 'DR_TMTC_REQUIRED');
  return h('div.stack.dr-result', { dataset: { classification: rec.classification } },
    h('div.dr-class',
      h('p.dr-class-k', '分類（依第十二章）'),
      h('p.dr-class-v', { dataset: { testid: 'classification' } }, rec.classification),
      rec.classificationNote ? h('p.dr-note', rec.classificationNote) : null,
      rec.bmi != null ? h('p.dr-note', `BMI ${rec.bmi}`) : null),
    h('div.dr-sev', { role: 'group', 'aria-label': '嚴重度（台灣指引與 WHO 分別判定）' },
      h('div.dr-sev-box', { dataset: { sev: 'tw' } }, h('p.dr-sev-k', sourceBadge('TW'), ' 嚴重度'),
        KeyValue([['嚴重肺結核', tri(sev.tw.severePtb)], ['嚴重肺外結核', tri(sev.tw.severeEp)]]),
        sev.tw.basis ? h('p.dr-note', `判定依據：${sev.tw.basis}`) : null),
      h('div.dr-sev-box', { dataset: { sev: 'who' } }, h('p.dr-sev-k', sourceBadge('WHO'), ' 嚴重度'),
        KeyValue([['重症（severe）', tri(sev.who.severe)], ['廣泛病灶（extensive）', tri(sev.who.extensive)]]),
        sev.who.basis ? h('p.dr-note', `判定依據：${sev.who.basis}`) : null)),
    alertList(topAlerts, '整體警示'),
    h('div.dr-pref', { dataset: { testid: 'preferred' } },
      h('h3', icon('check'), '適用處方之建議順序'),
      rec.preferred?.length
        ? h('ol.dr-pref-list', rec.preferred.map((id) => h('li', h('strong', byId[id]?.name || id), ' ', h('span.dr-opt-code', byId[id]?.shortCode || ''), ' ', sourceBadge(byId[id]?.source))))
        : h('p', '目前沒有可列入建議順序的適用處方。'),
      rec.preferredNote ? h('p.dr-note', h('strong', '排序依據：'), rec.preferredNote) : null,
      h('p.dr-cites', CiteSrc(rec.preferredCite, rec.preferredCite?.source))),
    actions,
    h('div.dr-links.no-print', limitsLink, availLink),
    groups.map((g) => h('section.dr-group', { dataset: { group: g.key } },
      h('h3.dr-group-title', g.title, h('span.dr-group-count', `${g.options.length} 個處方`)),
      h('p.dr-note', g.lead),
      h('div.dr-opts', g.options.map((o) => optionCard(o, ctx))))),
    DecisionTrace(rec.trace, { title: '決策邏輯（分類、嚴重度與排序）', headingLevel: 4 }));
}

/* ───────── 文字摘要（複製／回報用） ───────── */

const yn = (v) => (v == null ? '未知' : v ? '是' : '否');
export function inputSummary(patient, dr) {
  const L = [];
  const age = patient.ageYears != null ? `${patient.ageYears} 歲` : patient.ageMonths != null ? `${patient.ageMonths} 個月` : '年齡未填';
  L.push(`病人：${age}、${patient.weightKg ?? '—'} kg${patient.heightCm ? `、${patient.heightCm} cm` : ''}${patient.sex === 'F' ? '、女' : patient.sex === 'M' ? '、男' : ''}${patient.pregnant ? '、懷孕' : ''}${patient.breastfeeding ? '、哺乳' : ''}；腎功能 ${patient.renal || '未填'}${patient.hiv?.positive ? `；HIV（ART：${patient.hiv.art}）` : ''}`);
  const dst = Object.entries(dr.dst || {}).filter(([, v]) => v !== 'U').map(([k, v]) => `${k}=${v}`).join('、');
  L.push(`藥敏：${dst || '皆未知'}${dr.rmpMolecular === 'resistant' ? '；RMP 分子檢測抗藥' : ''}；部位：${DR_SITE_LABEL[dr.site] || dr.site}；空洞 ${yn(dr.cavity)}、雙側空洞 ${yn(dr.bilateralCavities)}、廣泛病灶 ${yn(dr.extensive)}、塗片 ${dr.smearGrade || 'unknown'}`);
  if (dr.intolerant?.length) L.push(`無法使用：${dr.intolerant.join('、')}`);
  if (dr.priorExposure) L.push(`曾使用 1 個月以上：${Object.keys(dr.priorExposure).filter((k) => dr.priorExposure[k]).join('、') || '無'}`);
  return L;
}
const doseLineText = (d) => `    ${d.drug} ${d.doseText || (d.doseMg != null ? `${d.doseMg} mg ${d.frequencyLabel || ''}` : '未輸出劑量')}${d.tablets?.text ? `（${d.tablets.text}）` : ''}${d.role === 'choice' ? `〔擇一${d.choiceGroup ? ` ${d.choiceGroup}` : ''}〕` : ''}${d.basis?.source && d.basis.source !== 'TW' ? `〔依據 ${d.basis.source}〕` : ''}`;
export function recommendationText(rec, { patient, dr }) {
  const L = ['【抗藥性結核處方建議（輔助 TMTC 專家與公衛檢核；不取代轉介）】', ...inputSummary(patient, dr)];
  if (!rec.ok) { L.push(`未輸出處方：${(rec.errors || []).map((e) => e.message).join('；')}`); return L.join('\n'); }
  L.push(`分類：${rec.classification}${rec.classificationNote ? `（${rec.classificationNote}）` : ''}`);
  L.push(`嚴重度｜台灣指引：嚴重肺結核 ${yn(rec.severity.tw.severePtb)}、嚴重肺外 ${yn(rec.severity.tw.severeEp)}；WHO：重症 ${yn(rec.severity.who.severe)}（${rec.severity.who.basis}）`);
  L.push(`TMTC：${rec.tmtc?.note || ''}`);
  const byId = Object.fromEntries(rec.options.map((o) => [o.id, o]));
  L.push(`建議順序：${(rec.preferred || []).map((id, i) => `${i + 1}. ${byId[id]?.name || id}`).join('；') || '無適用處方'}`);
  if (rec.preferredNote) L.push(`排序依據：${rec.preferredNote}`);
  for (const a of rec.alerts || []) L.push(`［${a.level}］${a.title}`);
  for (const o of rec.options) {
    L.push('', `■ ${o.name}〔${o.shortCode}〕— ${o.statusLabel}｜${o.source === 'WHO' ? 'WHO 補充（台灣指引第七版未收載）' : '台灣指引'}${o.status !== 'excluded' ? `｜總療程 ${weeksText(o.totalWeeks)}` : ''}`);
    const notable = o.criteria.filter((c) => c.result !== 'pass');
    for (const c of notable) L.push(`  ・${c.resultLabel}：${c.label}${o.status === 'excluded' || c.result === 'fail' ? `—${c.detail}` : ''}`);
    if (o.build) L.push(`  有效藥 ${o.build.effectiveCount} 種；尚需由專家自 Group C 選擇 ${o.build.needFromC} 種（WHO 算法 ${o.build.needFromCWho ?? '—'}、ATS 算法 ${o.build.needFromCAts ?? '—'}）${o.build.expertSelect ? '；處方須由專家個別設計' : ''}`);
    for (const n of o.atsNotes || []) L.push(`  ATS 補充（台灣指引未收載）：${n.title}`);
    if (o.status === 'eligible' || o.status === 'needs_info') for (const ph of o.phases) { L.push(`  ${ph.label}（${weeksText(ph.weeks)}）`); for (const d of ph.drugs) L.push(doseLineText(d)); }
    for (const a of o.alerts || []) L.push(`  ［${a.level}］${a.title}`);
  }
  L.push('', '本結果為依指引逐條比對之輔助資訊；抗藥性結核病處方應由 TMTC 團隊決定。');
  return L.join('\n');
}

/** 觸發的規則代碼（整體＋各處方＋各條件＋各警示）。 */
export function recommendationRuleIds(rec) {
  const ids = [...(rec.trace || []).map((t) => t.ruleId), ...(rec.alerts || []).map((a) => a.ruleId)];
  for (const o of rec.options || []) {
    ids.push(...(o.trace || []).map((t) => t.ruleId), ...o.criteria.map((c) => c.ruleId), ...(o.alerts || []).map((a) => a.ruleId));
    for (const ph of o.phases) for (const d of ph.drugs) ids.push(...(d.warnings || []).map((w) => w.ruleId));
  }
  return [...new Set(ids.filter(Boolean))];
}

/** 由建議處方的第一階段產生處方檢核列（擇一之藥物只取每組第一個；不含未輸出劑量者）。 */
export function rowsFromOption(o) {
  const ph = o.phases[0];
  if (!ph) return [];
  const seen = new Set();
  return ph.drugs.filter((d) => {
    if (d.doseMg == null) return false;
    if (d.role === 'choice' && d.choiceGroup) { if (seen.has(d.choiceGroup)) return false; seen.add(d.choiceGroup); }
    return true;
  }).map((d) => ({ drug: d.drug, doseMg: d.doseMg, frequency: d.frequency || 'daily', ...(d.frequency === 'am_pm' && d.split ? { pmDoseMg: d.split.pmMg } : {}) }));
}
