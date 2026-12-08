// 決策邏輯總覽：可搜尋、可篩選的規則目錄。
// 規則來源：../engine/rules.js 與 ../diagnosis/rules.js，各自 export `RULES`
// （物件 {id: rule} 或陣列）；每條規則 { id, title, domain, condition, action, cite:{chapter, ref}, source }。
import { h, mount, Card, Badge, CiteChip, EmptyState, Loading, Alert, Disclosure, textField, selectField, citeLabel, SOURCE_LABEL, announce, CopyButton } from '../ui/index.js';

const DOMAIN_LABEL = {
  dosing: '劑量', dose: '劑量', fdc: '複方', regimen: '處方與療程', treatment: '處方與療程', tb: '結核病治療',
  ltbi: '潛伏結核感染', schedule: '排程', interruption: '中斷處理', audit: '處方審核', adverse: '不良反應',
  'ltbi-contact': 'LTBI：接觸者檢查', 'ltbi-infant': 'LTBI：嬰幼兒', 'ltbi-monitoring': 'LTBI：監測', 'ltbi-pathway': 'LTBI：診療流程', 'ltbi-screening': 'LTBI：檢驗對象', 'ltbi-special': 'LTBI：特殊族群', 'ltbi-test': 'LTBI：檢驗判讀', 'tb-dst': '藥物感受性試驗', 'tb-reporting': '通報與分類',
  engine: '處方引擎規則', diagnosis: '診斷', 'tb-diagnosis': '結核病診斷', 'ltbi-diagnosis': '潛伏結核感染診斷', 'ltbi-dx': '潛伏結核感染診斷', interruption_ltbi: 'LTBI 中斷處理', monitoring: '監測', pediatric: '兒童', hiv: '愛滋病毒感染', renal: '腎功能', dr: '抗藥性', resistance: '抗藥性',
};
const domainLabel = (d) => DOMAIN_LABEL[d] || d || '其他';

function normalize(mod, origin, reviewOf) {
  // Accept `RULES`, any export named *RULES (e.g. DIAGNOSIS_RULES), or a default export; array or {id: rule}.
  const raws = Object.entries(mod || {}).filter(([k, v]) => (k === 'RULES' || /RULES$/.test(k) || k === 'default') && v && typeof v === 'object').map(([, v]) => v);
  if (!raws.length) return [];
  const list = raws.flatMap((raw) => (Array.isArray(raw) ? raw : Object.entries(raw).map(([id, r]) => ({ id, ...r }))));
  return list.filter((r) => r && typeof r === 'object').map((r, i) => ({
    id: String(r.id ?? `${origin}-${i + 1}`),
    title: r.title || r.name || String(r.id ?? ''),
    domain: r.domain || r.category || origin,
    condition: r.condition ?? r.when ?? '',
    action: r.action ?? r.then ?? r.outcome ?? '',
    note: r.note ?? r.notes ?? '',
    cite: r.cite ?? null,
    source: r.source || 'TW',
    review: reviewOf ? reviewOf(String(r.id ?? ''), r.cite?.chapter) : null,
  }));
}

async function loadRules() {
  const sources = [['engine', '../engine/rules.js'], ['diagnosis', '../diagnosis/rules.js']];
  const results = await Promise.allSettled(sources.map(([, p]) => import(p)));
  const rules = []; const missing = [];
  // 版次與核對狀態由處方引擎的規則模組提供（涵蓋診斷規則）；該模組未載入時不顯示。
  const meta = results[0].status === 'fulfilled' && typeof results[0].value.ruleReview === 'function' ? results[0].value : null;
  results.forEach((res, i) => { if (res.status === 'fulfilled') rules.push(...normalize(res.value, sources[i][0], meta?.ruleReview)); else missing.push(sources[i][0]); });
  const seen = new Set();
  return { rules: rules.filter((r) => (seen.has(r.id) ? false : seen.add(r.id))), missing, meta };
}

const asText = (v) => (Array.isArray(v) ? v.join(' ') : (v && typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')));
const body = (v) => (Array.isArray(v) ? h('ul', v.map((x) => h('li', asText(x)))) : h('p', asText(v)));

/** 「第七版（本章為 2024/10/18 修訂版）」；本工具慣例與外部來源不標示指引版次 */
function editionText(rv) {
  if (!rv || !rv.editionLabel) return null;
  return rv.revision ? `${rv.editionLabel}（本章為 ${rv.revision}）` : rv.editionLabel;
}
function reviewRows(rv) {
  if (!rv) return null;
  const human = rv.human ? `；人工核對：${rv.human.by}，${rv.human.on}` : (rv.status === 'tool' || rv.status === 'external' ? '' : '；人工核對：尚未登錄');
  return [
    editionText(rv) ? [h('dt', '依據版次'), h('dd', h('p', editionText(rv)))] : null,
    h('dt', '核對狀態'), h('dd', h('p', `${rv.statusLabel}（自動比對日期 ${rv.checkedOn}）${human}`)),
  ];
}

/** 版次、自動核對結果與待複核提醒 */
function reviewOverview(meta) {
  const s = meta.reviewSummary();
  const n = (k) => s.counts[k] || 0;
  const pendingAlert = s.needsReview.length
    ? Alert({ level: 'warning', title: `有 ${s.needsReview.length} 條規則尚未依${s.editionLabel}核對`, detail: '這些規則仍是先前版次的內容，或其原句、章節在現行指引文字中找不到。請在「核對狀態」選「待複核」查看；使用到這些規則的建議，請對照指引原文確認。' })
    : null;
  return [pendingAlert, Card({ title: '依據版次與核對情形', icon: 'book' },
    h('p', `目前依據：${s.editionLabel}${s.note ? `（${s.note}）` : ''}。共 ${s.total} 條規則，最近一次自動比對日期 ${s.checkedOn}。`),
    h('ul',
      h('li', `所附原句與指引逐字相符：${n('quote')} 條；大部分相符（節錄或表格）：${n('partial')} 條`),
      h('li', `沒有附原句，僅確認引用的章節、表、圖仍在：${n('anchor')} 條${n('manual') ? `；無法自動比對：${n('manual')} 條` : ''}`),
      h('li', `本工具慣例（不依指引條文）：${n('tool')} 條；外部來源（未與原文比對）：${n('external')} 條`),
      h('li', `已登錄人工核對：${n('confirmed')} 條；待複核：${s.needsReview.length} 條`)),
    h('p.muted', '自動比對只能確認原句或章節編號仍在指引中，不能代替熟悉指引的人逐條核對內容。'))];
}

function changelogSection(meta) {
  const edLabel = (e) => meta.EDITIONS[e]?.short || e;
  const log = meta.RULE_CHANGELOG.map((c) => h('li',
    h('p', h('strong', `${c.date}｜${edLabel(c.edition)}`), `　${c.summary}`),
    (c.added !== 'ALL' && c.added.length) || c.changed.length || c.retired.length ? h('ul',
      c.added !== 'ALL' && c.added.length ? h('li', `新增：${c.added.join('、')}`) : null,
      c.changed.map((x) => h('li', `修改 ${x.id}：${x.what}`)),
      c.retired.length ? h('li', `停用：${c.retired.join('、')}`) : null) : null));
  const retired = meta.RETIRED_RULES.length
    ? h('div.stack', meta.RETIRED_RULES.map((r) => h('article.card.rule', { id: `retired-${r.id}` },
      h('div.row', Badge('已停用', 'warning'), h('span.rule-id', r.id)),
      h('h3', r.title),
      h('dl.trace-dl',
        h('dt', '原條件'), h('dd', h('p', asText(r.condition))),
        h('dt', '原建議'), h('dd', h('p', asText(r.action))),
        h('dt', '最後適用版次'), h('dd', h('p', meta.EDITIONS[r.edition]?.label || r.edition)),
        h('dt', '停用'), h('dd', h('p', `${r.retiredOn}｜${r.reason}${r.replacedBy ? `（由 ${r.replacedBy} 取代）` : ''}`))),
      h('div.trace-meta', CiteChip(r.cite, null)))))
    : h('p.muted', '目前沒有已停用的規則。指引改版後被取代或刪除的規則會保留在這裡，不會直接刪除。');
  return h('section', { 'aria-labelledby': 'rules-log-h' }, h('h2#rules-log-h', '改版紀錄與已停用規則'),
    Disclosure({ summary: `改版紀錄（${meta.RULE_CHANGELOG.length} 筆）` }, h('ul', log)),
    Disclosure({ summary: `已停用的規則（${meta.RETIRED_RULES.length} 條）` }, retired));
}

function ruleCard(r, isTarget) {
  const link = `${location.origin}${location.pathname}#/rules?id=${encodeURIComponent(r.id)}`;
  return h('article.card.rule', { id: `rule-${r.id}`, class: isTarget ? 'is-target' : '', 'aria-labelledby': `rule-h-${r.id}` },
    h('div.row', Badge(domainLabel(r.domain), 'primary'), r.source === 'TOOL' ? Badge('本工具慣例（非指引條文）', 'accent', 'info') : (r.source && r.source !== 'TW' ? Badge(`補充來源：${SOURCE_LABEL[r.source] || r.source}`, 'accent', 'external') : Badge('台灣指引', 'success', 'success')), r.review?.needsReview ? Badge('待複核', 'warning', 'info') : null, h('span.rule-id', r.id)),
    h('h3', { id: `rule-h-${r.id}`, tabindex: '-1' }, r.title),
    h('dl.trace-dl',
      r.condition ? [h('dt', '條件'), h('dd', body(r.condition))] : null,
      r.action ? [h('dt', '建議'), h('dd', body(r.action))] : null,
      r.note ? [h('dt', '備註'), h('dd', body(r.note))] : null,
      reviewRows(r.review)),
    h('div.trace-meta', CiteChip(r.cite, null), h('span.no-print', CopyButton(link, { label: '複製連結' }))));
}

export default {
  title: '決策邏輯',
  lead: '本工具所有處方、劑量、排程與審核判定所依據的規則。可搜尋、篩選，並連回指引章節。',
  async render(container, ctx) {
    mount(container, Loading('載入規則…'));
    const { rules, missing, meta } = await loadRules();
    const targetId = ctx.query.get('id');

    if (!rules.length) {
      mount(container, EmptyState({ title: '規則目錄尚未就緒', text: '規則模組仍在建置中。完成後，這裡會列出每一條決策規則與其指引出處。', icon: 'logic' }));
      return undefined;
    }

    const domains = [...new Set(rules.map((r) => r.domain))].sort((a, b) => domainLabel(a).localeCompare(domainLabel(b), 'zh-Hant'));
    const q = textField({ label: '搜尋規則', name: 'q', type: 'search', placeholder: '例如：腎功能、EMB、3HP、中斷', value: ctx.query.get('q') || '', hint: '可輸入藥名、情境、章節或規則代碼' });
    const dom = selectField({ label: '領域', name: 'domain', options: [{ value: '', label: '全部領域' }, ...domains.map((d) => ({ value: d, label: domainLabel(d) }))], value: '' });
    const src = selectField({ label: '來源', name: 'source', options: [{ value: '', label: '全部來源' }, { value: 'TW', label: '台灣指引' }, { value: 'SUPP', label: '補充來源（WHO／ATS 等）' }, { value: 'TOOL', label: '本工具慣例' }], value: '' });
    const rev = selectField({ label: '核對狀態', name: 'review', options: [{ value: '', label: '全部狀態' }, { value: 'needsReview', label: '待複核' }, { value: 'quote', label: '原句逐字相符' }, { value: 'partial', label: '原句大部分相符' }, { value: 'anchor', label: '僅確認章節仍在' }, { value: 'confirmed', label: '已人工核對' }], value: ctx.query.get('review') || '' });
    const count = h('p.muted', { role: 'status' });
    const list = h('div.stack');
    const haystack = new Map(rules.map((r) => [r.id, [r.id, r.title, domainLabel(r.domain), asText(r.condition), asText(r.action), asText(r.note), citeLabel(r.cite)].join(' ').toLowerCase()]));

    let timer = null;
    function draw(initial) {
      const terms = q.value.toLowerCase().split(/\s+/).filter(Boolean);
      const hits = rules.filter((r) => (!dom.value || r.domain === dom.value)
        && (!src.value || (src.value === 'TW' ? r.source === 'TW' : src.value === 'TOOL' ? r.source === 'TOOL' : (r.source !== 'TW' && r.source !== 'TOOL')))
        && (!rev.value || !r.review || (rev.value === 'needsReview' ? r.review.needsReview : r.review.status === rev.value))
        && terms.every((t) => haystack.get(r.id).includes(t)));
      count.textContent = `顯示 ${hits.length} 條規則（共 ${rules.length} 條）`;
      mount(list, hits.length ? hits.map((r) => ruleCard(r, r.id === targetId)) : EmptyState({ title: '沒有符合的規則', text: '請調整關鍵字或篩選條件。', icon: 'search', level: 3 }));
      if (!initial) { clearTimeout(timer); timer = setTimeout(() => announce(`找到 ${hits.length} 條規則`), 500); }
    }
    q.input.addEventListener('input', () => draw(false));
    dom.on(() => draw(false)); src.on(() => draw(false)); rev.on(() => draw(false));

    mount(container, h('div.stack-lg',
      missing.length ? Alert({ level: 'info', title: '部分規則模組尚未載入', detail: `尚未載入：${missing.map(domainLabel).join('、')}。目前僅顯示已載入的規則。` }) : null,
      targetId && !rules.some((r) => r.id === targetId) ? Alert({ level: 'warning', title: `找不到規則「${targetId}」`, detail: '這個連結指向的規則代碼不存在，可能已更名。請用下方搜尋。' }) : null,
      meta ? reviewOverview(meta) : null,
      meta ? changelogSection(meta) : null,
      Card({ title: '搜尋與篩選', icon: 'search', class: 'no-print' }, h('div.rules-toolbar', q, dom, src, meta ? rev : null)),
      h('section', { 'aria-labelledby': 'rules-list-h' }, h('h2#rules-list-h', '規則清單'), count, list)));
    draw(true);

    if (targetId) {
      requestAnimationFrame(() => {
        const node = document.getElementById(`rule-${targetId}`);
        if (node) { node.scrollIntoView({ block: 'start' }); node.querySelector('h3')?.focus({ preventScroll: true }); }
      });
    }
    return () => clearTimeout(timer);
  },
};
