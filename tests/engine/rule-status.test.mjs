// 規則版次、核對狀態與改版紀錄：狀態檔必須與「規則目錄 × 指引文字」的實際比對結果一致，
// 且比對工具確實抓得到指引文字的變動。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import { GUIDELINE } from '../../js/engine/util.js';
import { DIAGNOSIS_RULES } from '../../js/diagnosis/rules.js';
import { buildCorpus, matchQuote, extractAnchors, anchorExists, checkRule, normalizeText } from '../../tools/lib/rule-match.mjs';
import { loadCorpus, computeStatus, allRules } from '../../tools/verify-rules.mjs';

const corpus = loadCorpus(E.CURRENT_EDITION);
const ALL = allRules();

test('狀態檔與重新比對的結果一致（規則或指引文字變動後必須重跑 verify-rules --write）', () => {
  assert.equal(E.RULE_STATUS.edition, E.CURRENT_EDITION);
  assert.match(E.RULE_STATUS.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
  const { status } = computeStatus(E.CURRENT_EDITION, corpus, E.RULE_STATUS.rules);
  assert.deepEqual(Object.keys(E.RULE_STATUS.rules).sort(), Object.keys(status).sort());
  for (const id of Object.keys(status)) assert.deepEqual(E.RULE_STATUS.rules[id], status[id], `${id} 的核對狀態已過期`);
});

test('每條規則（處方引擎與診斷）都有版次與核對狀態', () => {
  assert.equal(ALL.length, E.RULE_LIST.length + DIAGNOSIS_RULES.length);
  assert.equal(new Set(ALL.map((r) => r.id)).size, ALL.length, '規則代碼在兩份目錄間不得重複');
  for (const r of ALL) {
    const rv = E.ruleReview(r.id, r.cite?.chapter);
    assert.notEqual(rv.status, 'unchecked', `${r.id} 尚未核對`);
    assert.ok(E.REVIEW_STATUS_LABEL[rv.status], `${r.id} 狀態 ${rv.status} 沒有顯示文字`);
    if (r.source === 'TOOL') assert.equal(rv.status, 'tool');
    else if (r.source !== 'TW') assert.equal(rv.status, 'external');
    else { assert.ok(E.EDITIONS[rv.edition], `${r.id} 的版次 ${rv.edition} 未登錄`); assert.ok(rv.editionLabel); }
    if (rv.status === 'tool' || rv.status === 'external') assert.equal(rv.edition, null, `${r.id}：非指引條文不應標示指引版次`);
  }
  for (const r of E.RULE_LIST) assert.deepEqual(r.review, E.ruleReview(r.id, r.cite.chapter));
});

test('第十二章規則標示修訂版日期', () => {
  const ch12 = E.RULE_LIST.filter((r) => r.source === 'TW' && r.cite.chapter === '第十二章');
  assert.ok(ch12.length > 0);
  for (const r of ch12) assert.equal(r.review.revision, '2024/10/18 修訂版');
  assert.equal(E.RULES['DOSE-ADULT-INH'].review.revision, null);
});

test('核對摘要：條數加總正確，待複核清單與各規則一致', () => {
  const s = E.reviewSummary();
  assert.equal(s.total, ALL.length);
  assert.equal(Object.values(s.counts).reduce((a, b) => a + b, 0), s.total);
  assert.deepEqual(s.needsReview.slice().sort(), ALL.filter((r) => E.ruleReview(r.id).needsReview).map((r) => r.id).sort());
  assert.equal(s.edition, GUIDELINE.id, 'GUIDELINE.id 必須等於 CURRENT_EDITION');
  assert.equal(E.SOURCE_LABEL.TW, E.EDITIONS[E.CURRENT_EDITION].label);
});

test('searchRules 可依核對狀態篩選', () => {
  assert.equal(E.searchRules('', { review: 'quote' }).length, E.RULE_LIST.filter((r) => r.review.status === 'quote').length);
  assert.equal(E.searchRules('', { review: 'needsReview' }).length, E.RULE_LIST.filter((r) => r.review.needsReview).length);
});

test('原句比對：逐字、節略、表格被打斷、找不到', () => {
  const c = buildCorpus(['成人每日劑量為 5（4-6）mg/kg，\n最多 300 mg，一次口服。\n38-54Kg者每日 3 錠（50Kg以上，可考慮依 其他欄位文字 病人肝腎功能調整至每日4錠）']);
  assert.equal(matchQuote('成人每日劑量為 5（4-6）mg/kg，最多 300 mg', c).level, 'quote', '換行與全半形不影響');
  assert.equal(matchQuote('成人每日劑量為 5（4–6）mg/kg…一次口服', c).level, 'quote', '以「…」節略者每段都要找到');
  assert.equal(matchQuote('38-54Kg者每日 3 錠（50Kg以上，可考慮依病人肝腎功能調整至每日4錠）', c).level, 'partial');
  assert.equal(matchQuote('成人每日劑量為 10（8-12）mg/kg，最多 600 mg', c).level, 'missing');
  assert.equal(matchQuote('', c).level, 'missing');
  assert.equal(normalizeText('≧76 kg ～ 「A」'), normalizeText('≥76kg~A'));
});

test('章節錨點：取出章節、表、圖編號；劑量數字不會被誤認為章節', () => {
  assert.deepEqual(extractAnchors({ chapter: '第六章', ref: '6.1.3 3-1、表 6-1' }).sort(), ['6.1.3', '表 6-1'].sort());
  assert.deepEqual(extractAnchors({ chapter: '第三章', ref: '3.4.2-2-1(3)、圖 3-1 註 3' }).sort(), ['3.4.2', '圖 3-1'].sort());
  assert.deepEqual(extractAnchors({ chapter: '—', ref: 'RFC 5545' }), []);
  const c = buildCorpus(['8.5 兒童結核病的治療\n每日 7.5 mg/kg\n表 8-4 劑量']);
  assert.ok(anchorExists('8.5', c)); assert.ok(anchorExists('表 8-4', c));
  assert.ok(!anchorExists('7.5', c), '「7.5 mg/kg」是劑量不是章節');
  assert.ok(!anchorExists('表 8-40', c)); assert.ok(!anchorExists('8.6', c));
});

test('指引文字一旦變動，對應規則會被列為待複核', () => {
  const quoted = E.RULE_LIST.find((r) => r.review.status === 'quote');
  const firstPart = normalizeText(quoted.cite.quote.split(/…+/)[0]);
  const changed = { raw: corpus.raw, norm: corpus.norm.split(firstPart).join('（本句已於新版改寫）') };
  assert.equal(checkRule(quoted, corpus).found, 'quote');
  assert.equal(checkRule(quoted, changed).found, 'missing');
  assert.equal(computeStatus(E.CURRENT_EDITION, changed, E.RULE_STATUS.rules)[`status`][quoted.id].s, 'pending');

  const anchored = E.RULE_LIST.find((r) => r.review.status === 'anchor' && extractAnchors(r.cite).some((a) => a.startsWith('表')));
  const table = extractAnchors(anchored.cite).find((a) => a.startsWith('表'));
  const num = table.split(' ')[1];
  const noTable = buildCorpus([corpus.raw.normalize('NFKC').replace(new RegExp(`表\\s*${num}(?!\\d)`, 'g'), '表 99-99')]);
  const res = checkRule(anchored, noTable);
  assert.equal(res.found, 'missing'); assert.deepEqual(res.missingAnchors, [table]);
});

test('改版模擬：只有原句逐字相符或已人工核對者升到新版次，其餘保留舊版次並待複核', () => {
  const prev = E.RULE_STATUS.rules;
  const anchorId = ALL.find((r) => prev[r.id].s === 'anchor').id;
  const anchorId2 = ALL.filter((r) => prev[r.id].s === 'anchor')[1].id;
  const quoteId = ALL.find((r) => prev[r.id].s === 'quote').id;
  const reviews = { [anchorId2]: { edition: 'TW-TB-8', by: '測試', on: '2030-01-01' } };
  const { status } = computeStatus('TW-TB-8', corpus, prev, reviews);
  assert.deepEqual(status[quoteId], { s: 'quote', e: 'TW-TB-8' });
  assert.deepEqual(status[anchorId], { s: 'pending', e: 'TW-TB-7' }, '沒有原句可比對者不得自動視為已依新版核對');
  assert.deepEqual(status[anchorId2], { s: 'confirmed', e: 'TW-TB-8' });
  for (const r of ALL) {
    if (r.source === 'TOOL') assert.equal(status[r.id].s, 'tool');
    else if (r.source === 'TW' && status[r.id].s === 'pending') assert.equal(status[r.id].e, 'TW-TB-7');
  }
  // 再跑一次（已是新版次的狀態表）：結果穩定，待複核者不會因為重跑而自動過關
  const again = computeStatus('TW-TB-8', corpus, status, reviews).status;
  assert.deepEqual(again, status);
});

test('改版紀錄、已停用規則與人工核對紀錄格式正確', () => {
  const ids = new Set(ALL.map((r) => r.id));
  const retired = new Set(E.RETIRED_RULES.map((r) => r.id));
  let last = '9999-99-99';
  for (const c of E.RULE_CHANGELOG) {
    assert.match(c.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(c.date <= last, '改版紀錄須由新到舊'); last = c.date;
    assert.ok(E.EDITIONS[c.edition], `改版紀錄的版次 ${c.edition} 未登錄`);
    assert.ok(typeof c.summary === 'string' && c.summary.length > 0);
    if (c.added !== 'ALL') for (const id of c.added) assert.ok(ids.has(id) || retired.has(id), `新增的 ${id} 不存在`);
    for (const ch of c.changed) { assert.ok(ids.has(ch.id) || retired.has(ch.id), `修改的 ${ch.id} 不存在`); assert.ok(ch.what); }
    for (const id of c.retired) assert.ok(retired.has(id), `停用的 ${id} 必須移到 RETIRED_RULES`);
  }
  for (const r of E.RETIRED_RULES) {
    assert.ok(!ids.has(r.id), `已停用的 ${r.id} 不得仍在現行目錄（引擎才不會引用到）`);
    assert.ok(!Object.values(E.ALERT_RULE).includes(r.id), `已停用的 ${r.id} 不得仍被警示代碼引用`);
    for (const k of ['title', 'condition', 'action', 'retiredOn', 'reason', 'edition']) assert.ok(r[k], `停用規則 ${r.id} 缺 ${k}`);
    assert.ok(E.EDITIONS[r.edition]); assert.ok(r.cite && r.cite.chapter);
    if (r.replacedBy) assert.ok(ids.has(r.replacedBy));
    assert.ok(E.RULE_CHANGELOG.some((c) => c.retired.includes(r.id)), `停用規則 ${r.id} 必須寫入改版紀錄`);
  }
  for (const [id, h] of Object.entries(E.HUMAN_REVIEWS)) {
    assert.ok(ids.has(id), `人工核對紀錄的 ${id} 不存在`); assert.ok(E.EDITIONS[h.edition]); assert.ok(h.by); assert.match(h.on, /^\d{4}-\d{2}-\d{2}$/);
  }
});
