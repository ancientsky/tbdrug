// 抗藥性結核病（RR/MDR/pre-XDR/XDR）處方建議、處方檢核與療程事件：docs/mdr/DESIGN.md §7。
// 劑量之期望值皆直接取自來源表（第十二章 表 12-1、表 12-2、STREAM 劑量表；第十三章 表 13-2；WHO 操作手冊 2025 Annex 4），不由引擎回推。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../js/engine/index.js';
import * as D from '../../js/engine/drtb-data.js';
import { adult, child, assertClean, assertSerializable, assertTrace, assertAlerts, mulberry32 } from './helpers.mjs';
import { scan } from './robust-helpers.mjs';
import { matchQuote } from '../../tools/lib/rule-match.mjs';
import { loadCorpus } from '../../tools/verify-rules.mjs';

const corpus = loadCorpus(E.CURRENT_EDITION);
const fired = new Set();
const MDR = { rmp: 'R', inh: 'R', fq: 'S' };
const mild = { cavity: false, bilateralCavities: false, extensive: false, smearGrade: 'neg' };
const full = { ...mild, priorExposure: {}, priorFailure: false, neuropathyGrade: 0, labs: { hb: 13, plt: 250, anc: 3000, qtcMs: 420, altUln: 1 } };
// 預設身高取 BMI 約 22，避免無關之「BMI<17 避免 linezolid」干擾；需測 BMI 者另行指定身高
const A = (w, x = {}) => adult(w, { renal: 'normal', heightCm: Math.round(Math.sqrt(w / 22) * 100), weightConfirmed: true, ...x });
const LEAK = /\b[a-z]{3,}[A-Z][a-z]+[A-Z][A-Za-z]*\b|\b[A-Z]{3,}_[A-Z_]{3,}\b|[（(](?!rpoB[)）]|inhA[)）]|katG[)）]|eGFR[)）])[a-z]+[A-Z][A-Za-z]*[)）]/;
const TEXT_KEYS = ['title', 'detail', 'message', 'label', 'note', 'doseText', 'name', 'rule', 'text', 'rangeText', 'statement', 'handling', 'classificationNote', 'preferredNote', 'verdictQualifier', 'noDoseReason', 'referenceReason', 'sourceNote', 'variantNote', 'compositionNote', 'evidence', 'schedule', 'item', 'recommended', 'prescribed', 'stateLabel', 'statusLabel', 'resultLabel', 'frequencyLabel', 'outcomeLabel', 'verdictLabel', 'basis', 'durationText', 'researchNote', 'access'];

/** 走訪整個結果：蒐集已觸發之規則，並檢查每個引用、警示與文字 */
function check(res, label = '') {
  assertClean(res); assertSerializable(res);
  const bad = []; scan(res, 'r', bad); assert.deepEqual(bad, [], `${label} 含不當字樣`);
  const seen = new Set();
  const walk = (o, path) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o);
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    if (Array.isArray(o.trace)) { assertTrace(o, { allowEmpty: false }); for (const t of o.trace) fired.add(t.ruleId); }
    if (Array.isArray(o.alerts)) assertAlerts(o);
    if (typeof o.level === 'string' && typeof o.code === 'string') {
      assert.ok(E.RULES[o.ruleId], `${label}${path} ${o.code} 無有效 ruleId`);
      assert.ok(o.cite && o.cite.ref, `${label}${path} ${o.code} 無引用`);
      assert.ok(o.title && o.detail, `${label}${path} ${o.code} 無文字`);
      assert.notEqual(o.level, 'success');
    }
    if (o.source === 'TW' && typeof o.quote === 'string') assert.equal(matchQuote(o.quote, corpus).level, 'quote', `${label}${path} 引句非逐字：${o.quote}`);
    for (const [k, v] of Object.entries(o)) {
      if (k === 'trace' || k === 'inputs') continue;
      if (typeof v === 'string' && TEXT_KEYS.includes(k)) { const m = v.match(LEAK); assert.ok(!m, `${label}${path}.${k} 含程式識別字 ${m && m[0]}：${v.slice(0, 80)}`); }
      walk(v, `${path}.${k}`);
    }
  };
  walk(res, '');
  return res;
}
const rec = (p, dr) => check(E.recommendDrTb(p, dr), 'rec');
const aud = (p, dr, rx) => check(E.auditDrTbPrescription(p, dr, rx), 'aud');
const evt = (p, dr, ev) => check(E.drTbCourseEvent(p, dr, ev), 'evt');
const opt = (r, id) => r.options.find((o) => o.id === id);
const crit = (o, id) => o.criteria.find((c) => c.id === id);
const lines = (o) => [...o.phases.flatMap((ph) => ph.drugs), ...(o.build ? o.build.groupC.flatMap((s) => s.items.map((i) => i.doseLine).filter(Boolean)) : [])];
const line = (o, drug, phase = 0) => o.phases[phase].drugs.find((l) => l.drug === drug);
const cLine = (o, drug) => o.build.groupC.flatMap((s) => s.items).find((i) => i.drug === drug);
const codes = (a) => a.findings.map((f) => f.code);
const finding = (a, code) => a.findings.find((f) => f.code === code);

/* ------------------------------------------------------------------ */
test('DR 輸入：非 RMP 抗藥、無效輸入皆不輸出任何劑量', () => {
  for (const dr of [{}, undefined, null, { dst: { inh: 'R' } }, { dst: { rmp: 'S' } }, { dst: { rmp: 'U' }, rmpMolecular: 'sensitive' }]) {
    const r = E.recommendDrTb(A(60), dr);
    assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'NOT_RR'); assert.ok(!('options' in r));
    assert.ok(r.trace.some((t) => t.ruleId === 'DR-NOT-RR')); for (const t of r.trace) fired.add(t.ruleId);
    assert.ok(!/\d+ ?mg/.test(JSON.stringify(r)), '無效輸入不得出現劑量');
  }
  const bads = [
    [A(60), { dst: { rmp: 'R', xyz: 'R' } }, 'dst'], [A(60), { dst: { rmp: 'R', fq: 'X' } }, 'dst.fq'], [A(60), { dst: MDR, site: 'liver' }, 'site'],
    [A(60), { dst: MDR, cavity: 'yes' }, 'cavity'], [A(60), { dst: MDR, cavity: false, bilateralCavities: true }, 'bilateralCavities'], [A(60), { dst: MDR, smearGrade: '4+' }, 'smearGrade'],
    [A(60), { dst: MDR, labs: { hb: 80 } }, 'labs.hb'], [A(60), { dst: MDR, labs: { qtcMs: 50 } }, 'labs.qtcMs'], [A(60), { dst: MDR, neuropathyGrade: 5 }, 'neuropathyGrade'],
    [A(60), { dst: MDR, intolerant: ['XYZ'] }, 'intolerant'], [A(60), { dst: MDR, priorExposure: { BDQ: 'yes' } }, 'priorExposure'], [A(60), { dst: MDR, inhMutation: 'rpoB' }, 'inhMutation'],
    [A(60, { heightCm: 5 }), { dst: MDR }, 'heightCm'], [{ ageYears: 40 }, { dst: MDR }, 'weightKg'], [A(60), 'x', 'dr'], [A(60), { dst: MDR, comeds: { azole: 1 } }, 'comeds.azole'],
  ];
  for (const [p, dr, field] of bads) {
    for (const r of [E.recommendDrTb(p, dr), E.auditDrTbPrescription(p, dr, { items: [{ drug: 'BDQ', doseMg: 400 }] }), E.drTbCourseEvent(p, dr, { regimenId: 'BPALM', type: 'pregnancy' })]) {
      assert.equal(r.ok, false, field); assert.ok(r.errors.some((e) => e.field === field), `${field}: ${JSON.stringify(r.errors)}`);
      assert.ok(!('options' in r) && !('comparison' in r) && !('outcome' in r));
      assert.equal(r.alerts[0].code, 'INVALID_INPUT');
    }
  }
  // 處方與事件之格式錯誤
  for (const rx of [null, {}, { items: [] }, { items: [null] }, { items: [{ drug: 'XX', doseMg: 1 }] }, { items: [{ drug: 'BDQ' }] }, { items: [{ drug: 'BDQ', doseMg: 400, frequency: 'qod' }] },
    { items: [{ drug: 'BDQ', doseMg: 400 }, { code: 'bdq', doseMg: 200 }] }, { regimenId: 'NOPE', items: [{ drug: 'BDQ', doseMg: 400 }] }, { items: [{ drug: 'BDQ', doseMg: 400 }], weekOfTreatment: 0 }, { items: [{ drug: 'BDQ', doseMg: 400 }], bdqScheme: 'x' }]) {
    const r = E.auditDrTbPrescription(A(60), { dst: MDR }, rx); assert.equal(r.ok, false, JSON.stringify(rx)); assert.ok(Array.isArray(r.errors) && r.errors.length);
  }
  for (const ev of [null, {}, { regimenId: 'BPALM' }, { regimenId: 'X', type: 'pregnancy' }, { regimenId: 'BPALM', type: 'bdq_interruption' }, { regimenId: 'BPALM', type: 'lzd_permanent_stop', week: 0 },
    { regimenId: 'BPALM', type: 'new_resistance', drug: 'ZZ' }, { regimenId: 'BPALM', type: 'culture_positive' }, { regimenId: 'ORAL9', type: 'bdq_interruption', days: 5, duringLoading: 'x' }]) {
    const r = E.drTbCourseEvent(A(60), { dst: MDR }, ev); assert.equal(r.ok, false, JSON.stringify(ev)); assert.ok(r.errors.length);
  }
});

test('DR 分類：依第十二章定義；兒童加註第十三章寫法不同', () => {
  const cls = (dst, extra = {}) => rec(A(60), { dst, ...extra }).classification;
  assert.equal(cls({ rmp: 'R' }), 'RR-TB'); assert.equal(cls({ rmp: 'R', inh: 'S' }), 'RR-TB'); assert.equal(cls({ rmp: 'R', inh: 'R' }), 'MDR-TB');
  assert.equal(cls({ rmp: 'R', fq: 'R' }), 'pre-XDR-TB'); assert.equal(cls({ rmp: 'R', inh: 'R', fq: 'R' }), 'pre-XDR-TB');
  assert.equal(cls({ rmp: 'R', fq: 'R', bdq: 'R' }), 'XDR-TB'); assert.equal(cls({ rmp: 'R', fq: 'R', lzd: 'R' }), 'XDR-TB');
  assert.equal(cls({ rmp: 'R', inh: 'R', bdq: 'R' }), 'MDR-TB'); // BDQ 抗藥而 FQ 非抗藥：非 XDR
  assert.equal(cls({ rmp: 'U' }, { rmpMolecular: 'resistant' }), 'RR-TB');
  const disc = rec(A(60), { dst: { rmp: 'S' }, rmpMolecular: 'resistant' }); assert.ok(disc.alerts.some((a) => a.code === 'DR_RMP_DISCORDANT'));
  const kid = rec(child(8, 25, { renal: 'normal' }), { dst: { rmp: 'R', fq: 'R' } });
  assert.equal(kid.classification, 'pre-XDR-TB'); assert.match(kid.classificationNote, /第十三章/); assert.ok(kid.alerts.some((a) => a.code === 'DR_CHILD_CLASSIFICATION'));
  const r = rec(A(60), { dst: MDR });
  assert.equal(r.tmtc.required, true); assert.equal(r.alerts[0].code, 'DR_TMTC_REQUIRED'); assert.ok(r.limitations.length > 10);
  for (const c of r.limitations) assert.ok(E.DR_LIMITATIONS.some((l) => l.code === c), c);
  assert.deepEqual(r.options.map((o) => o.id).sort(), [...D.DR_REGIMEN_ORDER].sort());
});

test('DR 嚴重度：台灣定義與 WHO 定義分開輸出', () => {
  const s = (p, dr) => rec(p, { dst: MDR, ...dr }).severity;
  assert.equal(s(A(60), { bilateralCavities: true }).tw.severePtb, true);
  assert.equal(s(A(60), { cavity: true, bilateralCavities: false }).tw.severePtb, false); // 成人單側空洞不算
  assert.equal(s(A(60), {}).tw.severePtb, null);
  assert.equal(s(child(8, 25), { cavity: true, bilateralCavities: false }).tw.severePtb, true); // 兒童：有空洞即算
  assert.equal(s(child(8, 25), { cavity: false, extensive: true }).tw.severePtb, true);
  assert.equal(s(child(8, 25), { cavity: false, extensive: false }).tw.severePtb, false);
  assert.equal(s(child(16, 50), { cavity: true, bilateralCavities: false, extensive: false }).tw.severePtb, null); // 15–17 歲兩定義結論不同
  for (const site of ['miliary', 'cns', 'bone_joint', 'disseminated']) assert.equal(s(A(60), { site }).tw.severeEp, true, site);
  for (const site of ['pulmonary', 'lymph', 'pleural', 'pericardial', 'ep_other']) assert.equal(s(A(60), { site }).tw.severeEp, false, site);
  // WHO GL26：空洞且塗片 1+ 以上，或塗片 2+ 以上
  assert.equal(s(A(60), { cavity: true, smearGrade: '1+' }).who.severe, true); assert.equal(s(A(60), { cavity: false, smearGrade: '2+' }).who.severe, true);
  assert.equal(s(A(60), { cavity: false, smearGrade: '1+' }).who.severe, false); assert.equal(s(A(60), { cavity: true, smearGrade: 'scanty' }).who.severe, false);
  assert.equal(s(A(60), { cavity: true }).who.severe, null); assert.equal(s(A(60), { smearGrade: '1+' }).who.severe, null);
});

test('DR 資格：BPaLM / BPaL / BPaLC', () => {
  const r = rec(A(60), { dst: MDR, ...full });
  assert.equal(opt(r, 'BPALM').status, 'eligible'); assert.equal(r.preferred[0], 'BPALM'); assert.equal(opt(r, 'BPAL').status, 'excluded'); assert.equal(opt(r, 'BPALC').status, 'excluded');
  assert.deepEqual(r.preferred, ['BPALM', 'BDLLFXC', 'ORAL9', 'ORAL9_LZD', 'BLMZ', 'BLLFXCZ', 'BDLLFXZ', 'LONG']);
  assert.ok(!r.preferred.some((id) => D.DR_REGIMENS[id].research)); // STREAM 不列入建議順序
  // FQ 未知：仍可 BPaLM（WHO：先以 BPaLM 開始）；未提供之資料僅提醒，不阻擋
  const u = rec(A(60), { dst: { rmp: 'R' } });
  assert.equal(opt(u, 'BPALM').status, 'eligible'); assert.equal(crit(opt(u, 'BPALM'), 'prior_exposure').result, 'unknown'); assert.equal(crit(opt(u, 'BPALM'), 'prior_exposure').required, false);
  assert.equal(crit(opt(u, 'BPALM'), 'lzd_avoid').result, 'unknown'); assert.ok(opt(u, 'BPALM').alerts.some((a) => a.code === 'DR_CONFIRM_BEFORE_PRESCRIBING'));
  // 年齡：<14 排除；14 歲放行並加註
  assert.equal(crit(opt(rec(child(13.9, 45, { renal: 'normal' }), { dst: MDR, ...full }), 'BPALM'), 'age').result, 'fail');
  const c14 = opt(rec(child(14, 45, { renal: 'normal' }), { dst: MDR, ...full }), 'BPALM'); assert.equal(crit(c14, 'age').result, 'caution'); assert.equal(c14.status, 'eligible');
  assert.equal(crit(opt(rec(child(15, 45, { renal: 'normal' }), { dst: MDR, ...full }), 'BPALM'), 'age').result, 'pass');
  // 懷孕／哺乳
  for (const x of [{ pregnant: true }, { breastfeeding: true }]) for (const id of ['BPALM', 'BPAL', 'BPALC']) {
    const o = opt(rec(A(60, { sex: 'F', ageYears: 30, ...x }), { dst: { rmp: 'R', fq: id === 'BPALM' ? 'S' : 'R' }, ...full, cavity: true, smearGrade: '2+' }), id);
    assert.equal(o.status, 'excluded'); assert.equal(crit(o, 'pregnancy').result, 'fail'); assert.ok(lines(o).every((l) => l.doseMg == null));
  }
  // 嚴重肺外結核（台灣三種＋WHO 之全身性）；心包膜僅加註
  for (const site of ['miliary', 'cns', 'bone_joint', 'disseminated']) assert.equal(crit(opt(rec(A(60), { dst: MDR, ...full, site }), 'BPALM'), 'site').result, 'fail', site);
  assert.equal(crit(opt(rec(A(60), { dst: MDR, ...full, site: 'pericardial' }), 'BPALM'), 'site').result, 'caution');
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, site: 'pleural' }), 'BPALM').status, 'eligible');
  // pre-XDR：BPaLM 排除，BPaL 適用；重症時 WHO 建議 BPaLC（BPaL 僅加註，不排除）
  const px = rec(A(60), { dst: { rmp: 'R', inh: 'R', fq: 'R' }, ...full });
  assert.equal(opt(px, 'BPALM').status, 'excluded'); assert.equal(opt(px, 'BPAL').status, 'eligible'); assert.equal(opt(px, 'BPALC').status, 'excluded'); assert.equal(px.preferred[0], 'BPAL');
  const pxs = rec(A(60), { dst: { rmp: 'R', fq: 'R' }, ...full, cavity: true, smearGrade: '1+' });
  assert.equal(opt(pxs, 'BPALC').status, 'eligible'); assert.equal(opt(pxs, 'BPAL').status, 'eligible'); assert.equal(crit(opt(pxs, 'BPAL'), 'who_severity').result, 'caution');
  const pxu = rec(A(60), { dst: { rmp: 'R', fq: 'R' } }); assert.equal(opt(pxu, 'BPALC').status, 'needs_info'); // 重症為其適應症：未知則需補資料
  // MFX 無法使用：BPaLM 排除、BPaL 適用
  const im = rec(A(60), { dst: MDR, ...full, intolerant: ['MFX'] }); assert.equal(opt(im, 'BPALM').status, 'excluded'); assert.equal(opt(im, 'BPAL').status, 'eligible');
  // 成分抗藥；WHO 之 delamanid 抗藥（與 pretomanid 交叉抗藥）
  for (const k of ['bdq', 'lzd', 'pa', 'dlm']) assert.equal(opt(rec(A(60), { dst: { ...MDR, [k]: 'R' }, ...full }), 'BPALM').status, 'excluded', k);
  // 用藥史超過 1 個月而未以藥敏排除抗藥 → 需補資料；已證實敏感 → 通過（含 FQ）
  for (const k of ['BDQ', 'LZD', 'Pa', 'DLM', 'CFZ', 'fq']) assert.equal(opt(rec(A(60), { dst: MDR.fq && k === 'fq' ? { rmp: 'R', inh: 'R' } : MDR, ...full, priorExposure: { [k]: true } }), 'BPALM').status, 'needs_info', k);
  assert.equal(opt(rec(A(60), { dst: { ...MDR, bdq: 'S' }, ...full, priorExposure: { BDQ: true } }), 'BPALM').status, 'eligible');
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, priorExposure: { fq: true } }), 'BPALM').status, 'eligible'); // FQ 藥敏已為 S
  // linezolid 起始避免條件（台灣）：Hb<8、PLT<75、BMI<17（成人）、Grade 3–4 神經病變
  const lz = (x, p = A(60)) => opt(rec(p, { dst: MDR, ...full, ...x }), 'BPALM');
  assert.equal(lz({ labs: { ...full.labs, hb: 7.9 } }).status, 'excluded'); assert.equal(lz({ labs: { ...full.labs, hb: 8 } }).status, 'eligible');
  assert.equal(lz({ labs: { ...full.labs, plt: 74 } }).status, 'excluded'); assert.equal(lz({ neuropathyGrade: 3 }).status, 'excluded'); assert.equal(lz({ neuropathyGrade: 2 }).status, 'eligible');
  assert.equal(lz({}, A(48, { heightCm: 170 })).status, 'excluded'); // BMI 16.6
  assert.equal(lz({}, A(50, { heightCm: 170 })).status, 'eligible'); // BMI 17.3
  const wl = lz({ labs: { ...full.labs, plt: 120, anc: 600 } }); assert.equal(wl.status, 'eligible'); assert.equal(crit(wl, 'lzd_who').result, 'caution'); // WHO 專屬門檻：僅提醒
  // 兒童不套用 BMI<17
  const k15 = rec(child(15, 40, { renal: 'normal', heightCm: 165 }), { dst: MDR, ...full }); assert.ok(k15.bmi < 17); assert.equal(opt(k15, 'BPALM').status, 'eligible'); assert.ok(crit(opt(k15, 'BPALM'), 'lzd_bmi_child'));
  // QTc>500：不排除但為危險警示
  const q = lz({ labs: { ...full.labs, qtcMs: 510 } }); assert.equal(q.status, 'eligible'); assert.ok(q.alerts.some((a) => a.code === 'DR_QTC_OVER_500' && a.level === 'danger'));
});

test('DR 資格：9 個月全口服處方與 LZD 替換', () => {
  const ok = rec(A(60), { dst: MDR, ...full });
  assert.equal(opt(ok, 'ORAL9').status, 'eligible'); assert.equal(opt(ok, 'ORAL9_LZD').status, 'eligible');
  // FQ：R 排除；U 需補資料（前提條件）
  assert.equal(opt(rec(A(60), { dst: { rmp: 'R', fq: 'R' }, ...full }), 'ORAL9').status, 'excluded');
  const u = rec(A(60), { dst: { rmp: 'R' }, ...full }); assert.equal(opt(u, 'ORAL9').status, 'needs_info'); assert.equal(crit(opt(u, 'ORAL9'), 'fq').required, true); assert.equal(opt(u, 'ORAL9_LZD').status, 'needs_info');
  // 嚴重肺結核：成人雙側空洞
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, cavity: true, bilateralCavities: true }), 'ORAL9').status, 'excluded');
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, cavity: true, bilateralCavities: false }), 'ORAL9').status, 'eligible');
  const nocxr = opt(rec(A(60), { dst: MDR, ...full, cavity: undefined, bilateralCavities: undefined, extensive: undefined }), 'ORAL9'); assert.equal(nocxr.status, 'needs_info'); assert.equal(crit(nocxr, 'severe_ptb').result, 'unknown');
  // 嚴重肺外：四種（含心包膜）
  for (const site of ['miliary', 'cns', 'bone_joint', 'pericardial', 'disseminated']) assert.equal(opt(rec(A(60), { dst: MDR, ...full, site }), 'ORAL9').status, 'excluded', site);
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, site: 'lymph' }), 'ORAL9').status, 'eligible');
  // 懷孕：ORAL9 不適用（PTO），LZD 替換適用
  const pg = rec(A(60, { sex: 'F', ageYears: 30, pregnant: true }), { dst: MDR, ...full });
  assert.equal(opt(pg, 'ORAL9').status, 'excluded'); assert.equal(opt(pg, 'ORAL9_LZD').status, 'eligible'); assert.ok(!pg.preferred.includes('BPALM') && !pg.preferred.includes('ORAL9'));
  const bf = rec(A(60, { sex: 'F', ageYears: 30, breastfeeding: true }), { dst: MDR, ...full }); assert.equal(opt(bf, 'ORAL9').status, 'excluded'); assert.equal(crit(opt(bf, 'ORAL9'), 'pregnancy').result, 'fail');
  // 兒童：空洞或兩側病變、淋巴結核以外之肺外 → 排除
  assert.equal(opt(rec(child(8, 25, { renal: 'normal' }), { dst: MDR, ...full }), 'ORAL9').status, 'eligible');
  assert.equal(opt(rec(child(8, 25, { renal: 'normal' }), { dst: MDR, ...full, cavity: true }), 'ORAL9').status, 'excluded');
  assert.equal(opt(rec(child(8, 25, { renal: 'normal' }), { dst: MDR, ...full, site: 'pleural' }), 'ORAL9').status, 'excluded');
  assert.equal(opt(rec(child(8, 25, { renal: 'normal' }), { dst: MDR, ...full, site: 'lymph' }), 'ORAL9').status, 'eligible');
  // WHO：inhA 與 katG 同時突變；LZD 替換之血球門檻；BDQ／LZD 抗藥
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, inhMutation: 'both' }), 'ORAL9').status, 'excluded');
  assert.equal(crit(opt(rec(A(60), { dst: MDR, ...full, inhMutation: 'inhA' }), 'ORAL9'), 'inh_mutation').result, 'caution');
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, labs: { ...full.labs, plt: 140 } }), 'ORAL9_LZD').status, 'excluded');
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, labs: { ...full.labs, plt: 140 } }), 'ORAL9').status, 'eligible');
  assert.equal(opt(rec(A(60), { dst: { ...MDR, lzd: 'R' }, ...full }), 'ORAL9').status, 'excluded'); // WHO：BDQ 或 LZD 抗藥者不適用任何短程處方
  assert.equal(opt(rec(A(60), { dst: { ...MDR, emb: 'R' }, ...full }), 'ORAL9').status, 'needs_info'); // EMB 抗藥：兩來源寫法不同
  // 組成：加強期 7 藥（FQ 擇一）、持續期 4 藥；BDQ 至第 26 週
  const o = opt(ok, 'ORAL9');
  assert.deepEqual(o.phases[0].drugs.map((l) => l.drug), ['BDQ', 'LFX', 'MFX', 'CFZ', 'PZA', 'EMB', 'INH', 'PTO']);
  assert.deepEqual(o.phases[1].drugs.map((l) => l.drug), ['LFX', 'MFX', 'CFZ', 'PZA', 'EMB']);
  assert.deepEqual(o.phases[0].weeks, { min: 17, max: 26 }); assert.deepEqual(o.totalWeeks, { min: 39, max: 48 });
  assert.equal(line(o, 'LFX').role, 'choice'); assert.equal(line(o, 'BDQ').schedule[1].weeks[1], 26);
  const ol = opt(ok, 'ORAL9_LZD'); assert.ok(!ol.phases[0].drugs.some((l) => l.drug === 'PTO')); assert.deepEqual(line(ol, 'LZD').weeks, [1, 9]); assert.equal(line(ol, 'LZD').doseMg, 600);
});

test('DR 資格：WHO 處方（BDLLfxC 三種變體、修改版 9 個月）、STREAM、僅供參考、長程', () => {
  const v = (fq, extra = {}) => opt(rec(A(60), { dst: { rmp: 'R', fq }, ...full, ...extra }), 'BDLLFXC');
  assert.equal(v('U').variant, 'BDLLfxC'); assert.deepEqual(lines(v('U')).map((l) => l.drug), ['BDQ', 'DLM', 'LZD', 'LFX', 'CFZ']);
  assert.equal(v('S').variant, 'BDLLfx'); assert.deepEqual(lines(v('S')).map((l) => l.drug), ['BDQ', 'DLM', 'LZD', 'LFX']);
  assert.equal(v('R').variant, 'BDLC'); assert.deepEqual(lines(v('R')).map((l) => l.drug), ['BDQ', 'DLM', 'LZD', 'CFZ']); assert.equal(v('R').status, 'eligible');
  assert.equal(v('R', { cavity: true, smearGrade: '2+' }).status, 'excluded'); // 重症 pre-XDR 不可用 BDLC
  assert.equal(opt(rec(A(60), { dst: { rmp: 'R', fq: 'R' } }), 'BDLLFXC').status, 'needs_info');
  assert.equal(v('S', { priorFailure: true }).status, 'excluded'); assert.equal(v('S', { site: 'pericardial' }).status, 'needs_info'); assert.equal(v('S', { site: 'cns' }).status, 'excluded');
  assert.equal(opt(rec(A(60), { dst: { rmp: 'R', fq: 'S', cfz: 'R' }, ...full }), 'BDLLFXC').status, 'excluded');
  assert.equal(opt(rec(A(60, { sex: 'F', ageYears: 30, pregnant: true }), { dst: MDR, ...full }), 'BDLLFXC').status, 'eligible');
  for (const o of [v('U'), opt(rec(A(60), { dst: MDR, ...full }), 'BLMZ')]) { assert.equal(o.source, 'WHO'); assert.match(o.sourceNote, /WHO|補充/); }
  // 修改版 9 個月：FQ 必須為 S
  for (const id of ['BLMZ', 'BLLFXCZ', 'BDLLFXZ']) {
    assert.equal(opt(rec(A(60), { dst: MDR, ...full }), id).status, 'eligible', id); assert.equal(opt(rec(A(60), { dst: { rmp: 'R' }, ...full }), id).status, 'needs_info', id);
    assert.equal(opt(rec(A(60), { dst: { rmp: 'R', fq: 'R' }, ...full }), id).status, 'excluded', id);
    assert.equal(opt(rec(A(60), { dst: MDR, ...full, cavity: true, bilateralCavities: true }), id).status, 'eligible', id); // 廣泛肺結核亦可
  }
  // STREAM：<14、懷孕／哺乳、嚴重肺外、pre-XDR 排除；即使適用亦不列入建議順序
  const st = rec(A(60), { dst: MDR, ...full });
  assert.equal(opt(st, 'STREAM_ORAL').status, 'eligible'); assert.equal(opt(st, 'STREAM_ORAL').research, true); assert.ok(!st.preferred.includes('STREAM_ORAL') && !st.preferred.includes('STREAM_CONTROL'));
  assert.equal(opt(rec(child(13, 40, { renal: 'normal' }), { dst: MDR, ...full }), 'STREAM_ORAL').status, 'excluded');
  assert.equal(opt(rec(A(60, { sex: 'F', ageYears: 30, breastfeeding: true }), { dst: MDR, ...full }), 'STREAM_CONTROL').status, 'excluded');
  assert.equal(opt(rec(A(60), { dst: MDR, ...full, site: 'miliary' }), 'STREAM_ORAL').status, 'excluded'); assert.equal(opt(rec(A(60), { dst: MDR, ...full, site: 'pericardial' }), 'STREAM_ORAL').status, 'needs_info');
  assert.equal(opt(rec(A(60), { dst: { rmp: 'R', fq: 'R' }, ...full }), 'STREAM_CONTROL').status, 'excluded');
  assert.equal(opt(rec(A(60, { conditions: { hearingImpairment: true } }), { dst: MDR, ...full }), 'STREAM_CONTROL').status, 'excluded');
  // 僅供參考
  for (const id of ['STREAM_6M', 'NEXT', 'INDIA_PREXDR']) { const o = opt(st, id); assert.equal(o.status, 'reference_only'); assert.ok(o.referenceReason.length > 5); assert.ok(!st.preferred.includes(id)); }
  for (const id of ['NEXT', 'INDIA_PREXDR']) assert.ok(lines(opt(st, id)).every((l) => l.doseMg == null && l.noDoseReason));
  // 長程：一律適用（包括所有排除短程處方之情形）
  for (const [p, dr] of [[A(60), { dst: MDR, site: 'cns' }], [child(2, 11, { renal: 'normal' }), { dst: { rmp: 'R', fq: 'R' } }], [A(60, { sex: 'F', ageYears: 30, pregnant: true, renal: 'hemodialysis' }), { dst: { rmp: 'R', fq: 'R', bdq: 'R', lzd: 'R' }, site: 'miliary' }]]) {
    const r = rec(p, dr); assert.equal(opt(r, 'LONG').status, 'eligible'); assert.ok(r.preferred.includes('LONG'));
  }
  const cns = rec(A(60), { dst: MDR, site: 'cns' }); assert.deepEqual(cns.preferred, ['LONG']); assert.ok(cns.alerts.some((a) => a.code === 'DR_NO_SHORT_REGIMEN'));
});

test('DR 腎功能不全不改變任何處方之適用狀態', () => {
  for (const dr of [{ dst: MDR, ...full }, { dst: { rmp: 'R', fq: 'R' }, ...full }, { dst: { rmp: 'R' } }, { dst: MDR, ...full, site: 'cns' }]) {
    const base = rec(A(60), dr);
    for (const renal of ['ccr_lt30', 'hemodialysis', 'unknown']) {
      const r = rec(A(60, { renal }), dr);
      for (const o of base.options) assert.equal(opt(r, o.id).status, o.status, `${o.id} ${renal}`);
      assert.deepEqual(r.preferred, base.preferred);
    }
  }
});

test('DR 劑量：表 12-2（BPaLM／BPaL 固定劑量）與 bedaquiline 兩種給藥方式', () => {
  for (const w of [30, 45.9, 46, 60, 90, 120]) {
    const o = opt(rec(A(w), { dst: MDR, ...full }), 'BPALM');
    const b = line(o, 'BDQ');
    assert.equal(b.doseMg, 400); assert.deepEqual(b.schedule.map((s) => [s.weeks, s.doseMg, s.frequency]), [[[1, 2], 400, 'daily'], [[3, 26], 200, 'tiw']]);
    const dly = b.alt.find((a) => a.schedule); assert.deepEqual(dly.schedule.map((s) => [s.weeks, s.doseMg, s.frequency]), [[[1, 8], 200, 'daily'], [[9, 26], 100, 'daily']]);
    assert.equal(line(o, 'Pa').doseMg, 200); assert.equal(line(o, 'Pa').frequency, 'daily'); assert.equal(line(o, 'LZD').doseMg, 600); assert.equal(line(o, 'MFX').doseMg, 400);
    for (const l of lines(o)) { assert.equal(l.basis.source, 'TW'); assert.equal(l.basis.cite.ref, '表 12-2'); assert.equal(l.needsCompounding, false); }
    assert.equal(line(o, 'Pa').availability.status, 'project_import'); assert.equal(line(o, 'BDQ').availability.tmtcOnly, true);
    // 體重偏低：WHO 分級值不同 → 並列並警示
    if (w < 46) assert.ok(line(o, 'LZD').warnings.some((x) => x.code === 'DR_DOSE_SOURCES_DIFFER') && line(o, 'LZD').alt.some((a) => a.source === 'WHO' && a.doseMg === (w < 36 ? 300 : 450)));
  }
  const o = opt(rec(A(60), { dst: MDR, ...full }), 'BPALM');
  assert.deepEqual(o.totalWeeks, { min: 26, max: 26 }); assert.equal(o.extension, null);
  const bl = opt(rec(A(60), { dst: { rmp: 'R', fq: 'R' }, ...full }), 'BPAL'); assert.deepEqual(bl.totalWeeks, { min: 26, max: 39 }); assert.deepEqual(lines(bl).map((l) => l.drug), ['BDQ', 'Pa', 'LZD']);
  const blc = opt(rec(A(60), { dst: { rmp: 'R', fq: 'R' }, ...full, cavity: true, smearGrade: '2+' }), 'BPALC'); assert.equal(line(blc, 'CFZ').doseMg, 100); assert.equal(line(blc, 'CFZ').basis.source, 'WHO');
});

test('DR 劑量：WHO Annex 4 體重分級之每一個邊界（成人；9 個月全口服處方）', () => {
  // [體重, LFX, PZA, EMB, INH, PTO]：取自 HB25 Annex 4（LFX 500 mg、PZA 500 mg、EMB 400 mg、INH 100/300 mg、Eto/Pto 250 mg 列）
  const T = [
    [30, 750, 1250, 800, 400, 500], [35.9, 750, 1250, 800, 400, 500], [36, 750, 1500, 800, 450, 500], [45.9, 750, 1500, 800, 450, 500],
    [46, 1000, 1500, 1200, 600, 750], [55.9, 1000, 1500, 1200, 600, 750], [56, 1000, 1500, 1200, 600, 750], [69.9, 1000, 1500, 1200, 600, 750],
    [70, 1000, 2000, 1200, 600, 1000], [95, 1000, 2000, 1200, 600, 1000],
  ];
  for (const [w, lfx, pza, emb, inh, pto] of T) {
    const o = opt(rec(A(w), { dst: MDR, ...full }), 'ORAL9');
    assert.equal(line(o, 'LFX').doseMg, lfx, `LFX ${w}`); assert.equal(line(o, 'PZA').doseMg, pza, `PZA ${w}`); assert.equal(line(o, 'EMB').doseMg, emb, `EMB ${w}`);
    assert.equal(line(o, 'INH').doseMg, inh, `INH ${w}`); assert.equal(line(o, 'PTO').doseMg, pto, `PTO ${w}`);
    assert.equal(line(o, 'MFX').doseMg, 400); assert.equal(line(o, 'CFZ').doseMg, 100); assert.equal(line(o, 'BDQ').doseMg, 400);
    for (const d of ['LFX', 'PZA', 'EMB', 'INH', 'PTO']) { assert.equal(line(o, d).basis.source, d === 'EMB' && w >= 70 ? 'TW' : 'WHO'); assert.equal(line(o, d).frequency, 'daily'); }
    // 持續期同劑量
    assert.equal(line(o, 'LFX', 1).doseMg, lfx); assert.equal(line(o, 'PZA', 1).doseMg, pza);
  }
  // EMB ≥70 kg：WHO 1600 mg 超過表 12-1 上限 1200 mg → 取上限，WHO 數值列為另一來源
  const e = line(opt(rec(A(75), { dst: MDR, ...full }), 'ORAL9'), 'EMB');
  assert.equal(e.doseMg, 1200); assert.equal(e.basis.source, 'TW'); assert.ok(e.alt.some((a) => a.source === 'WHO' && a.doseMg === 1600)); assert.ok(e.warnings.some((x) => x.code === 'DR_DOSE_SOURCES_DIFFER'));
  // MFX：400 mg，並列高劑量（各來源不一致）
  const m = line(opt(rec(A(60), { dst: MDR, ...full }), 'ORAL9'), 'MFX'); assert.ok(m.warnings.some((x) => x.code === 'DR_MFX_DOSE_SOURCES')); assert.ok(m.alt.some((a) => a.source === 'WHO' && a.doseMg === 800));
  // 個人化長程處方：CS／TRD（250 mg 列）、Group C 候選
  for (const [w, cs] of [[30, 500], [45.9, 500], [46, 750], [70, 750]]) { const o = opt(rec(A(w), { dst: MDR, ...full }), 'LONG'); assert.equal(line(o, 'CS').doseMg, cs, `CS ${w}`); assert.equal(line(o, 'TRD').doseMg, cs); }
});

test('DR 劑量：修改版 9 個月之 linezolid、BDLLfxC 之 delamanid（成人）', () => {
  const b = opt(rec(A(60), { dst: MDR, ...full }), 'BLMZ'); const lz = line(b, 'LZD');
  assert.deepEqual(lz.schedule.map((s) => [s.weeks, s.doseMg, s.frequency]), [[[1, 16], 600, 'daily'], [[17, 39], 300, 'daily']]);
  assert.ok(lz.alt.some((a) => a.doseMg === 600 && a.frequency === 'tiw' && a.fromWeek === 17)); assert.equal(line(b, 'PZA').doseMg, 1500); assert.equal(line(b, 'BDQ').schedule[1].weeks[1], 39);
  const d = line(opt(rec(A(60), { dst: MDR, ...full }), 'BDLLFXC'), 'DLM');
  assert.deepEqual(d.schedule.map((s) => [s.weeks, s.doseMg, s.frequency]), [[[1, 8], 100, 'bid'], [[9, 24], 200, 'daily']]); assert.ok(d.alt.some((a) => a.source === 'WHO' && a.doseMg === 100 && a.frequency === 'bid'));
  const d40 = line(opt(rec(A(40), { dst: MDR, ...full }), 'BDLLFXC'), 'DLM'); assert.equal(d40.doseMg, 50); assert.equal(d40.frequency, 'bid'); assert.equal(d40.schedule, null);
});

test('DR 劑量：STREAM 劑量表（<33／33–50／>50 kg）與 6 個月處方之重疊邊界', () => {
  // [體重, MFX, LFX, CFZ, PZA, EMB, INH, PTO]：第十二章 STREAM 對照處方／全口服處方劑量表
  const T = [[32.9, 400, 750, 50, 1000, 800, 300, 250], [33, 600, 750, 100, 1500, 800, 400, 500], [50, 600, 750, 100, 1500, 800, 400, 500], [50.1, 800, 1000, 100, 2000, 1200, 600, 750], [80, 800, 1000, 100, 2000, 1200, 600, 750]];
  for (const [w, mfx, lfx, cfz, pza, emb, inh, pto] of T) {
    const r = rec(A(w), { dst: MDR, ...full });
    const c = opt(r, 'STREAM_CONTROL'), o = opt(r, 'STREAM_ORAL');
    assert.equal(line(c, 'MFX').doseMg, mfx, `MFX ${w}`);
    for (const x of [c, o]) { assert.equal(line(x, 'LFX').doseMg, lfx, `LFX ${w}`); assert.equal(line(x, 'CFZ').doseMg, cfz); assert.equal(line(x, 'PZA').doseMg, pza); assert.equal(line(x, 'EMB').doseMg, emb); assert.equal(line(x, 'INH').doseMg, inh); assert.equal(line(x, 'PTO').doseMg, pto); }
    assert.equal(line(o, 'BDQ').doseMg, 400); assert.equal(line(o, 'BDQ').schedule[1].doseMg, 200);
    assert.ok(!c.phases[1].drugs.some((l) => ['KM', 'INH', 'PTO'].includes(l.drug))); assert.ok(!o.phases[1].drugs.some((l) => ['INH', 'PTO'].includes(l.drug))); assert.ok(o.phases[1].drugs.some((l) => l.drug === 'BDQ'));
    const km = line(c, 'KM'); assert.equal(km.doseMg, Math.min(Math.floor(15 * w / 50 + 1e-9) * 50, 1000)); // 15 mg/kg，上限 1 g
    if (w < 50) assert.ok(km.alt.some((a) => a.doseMg === Math.min(Math.floor(10 * w / 50 + 1e-9) * 50, 750)));
  }
  assert.equal(line(opt(rec(A(70), { dst: MDR, ...full }), 'STREAM_CONTROL'), 'KM').doseMg, 1000);
  // 6 個月處方：五欄（<33／33–40／40–50／50–60／>60）；40、50 kg 兩欄重疊 → 數值不同者不擇一
  const S = [[32, 750, 50, 1000], [33, 750, 100, 1500], [39.9, 750, 100, 1500], [45, 750, 100, 1500], [50.1, 1000, 100, 2000], [60, 1000, 100, 2000], [61, 1000, 100, 2000]];
  for (const [w, lfx, cfz, pza] of S) { const o = opt(rec(A(w), { dst: MDR, ...full }), 'STREAM_6M'); assert.equal(o.status, 'reference_only'); assert.equal(line(o, 'LFX').doseMg, lfx, `6m LFX ${w}`); assert.equal(line(o, 'CFZ').doseMg, cfz); assert.equal(line(o, 'PZA').doseMg, pza); }
  const e40 = opt(rec(A(40), { dst: MDR, ...full }), 'STREAM_6M'); assert.equal(line(e40, 'LFX').doseMg, 750); assert.equal(line(e40, 'PZA').doseMg, 1500); // 兩欄數值相同
  const e50 = opt(rec(A(50), { dst: MDR, ...full }), 'STREAM_6M');
  assert.equal(line(e50, 'LFX').doseMg, null); assert.deepEqual(line(e50, 'LFX').alt.map((a) => a.doseMg), [750, 1000]); assert.equal(line(e50, 'PZA').doseMg, null); assert.deepEqual(line(e50, 'PZA').alt.map((a) => a.doseMg), [1500, 2000]); assert.equal(line(e50, 'CFZ').doseMg, 100);
  // 無法判定歸屬之列：INH 與 KM 不輸出給藥方式，並說明原因與原表數值
  for (const w of [32, 45, 70]) { const o = opt(rec(A(w), { dst: MDR, ...full }), 'STREAM_6M'); for (const d of ['INH', 'KM']) { const l = line(o, d); assert.equal(l.doseMg, null); assert.equal(l.schedule, null); assert.match(l.noDoseReason, /無法判定/); } assert.match(line(o, 'INH').noDoseReason, /400 mg.*500 mg.*600 mg.*800 mg.*900 mg/); }
});

test('DR 劑量：個人化長程處方（表 12-1 成人固定劑量、針劑、Group C 候選不放入 phases）', () => {
  const r = rec(A(60), { dst: { ...MDR, amk: 'S', pza: 'S' }, ...full }); const o = opt(r, 'LONG');
  assert.deepEqual(o.phases[0].drugs.map((l) => l.drug), ['LFX', 'MFX', 'BDQ', 'LZD', 'CFZ', 'CS', 'TRD']);
  assert.deepEqual(o.totalWeeks, { min: 78, max: 87 });
  assert.equal(line(o, 'LZD').doseMg, 600); assert.equal(line(o, 'CFZ').doseMg, 100); assert.equal(line(o, 'MFX').doseMg, 400); assert.equal(line(o, 'BDQ').schedule[1].weeks[1], 26);
  for (const d of ['LZD', 'CFZ', 'MFX', 'BDQ']) assert.equal(line(o, d).basis.source, 'TW');
  assert.equal(o.build.effectiveCount, 5); assert.equal(o.build.needFromC, 0); assert.equal(o.build.needFromCWho, 0); assert.equal(o.build.expertSelect, false);
  assert.deepEqual(o.build.groupC.flatMap((s) => s.drugs), ['EMB', 'DLM', 'PZA', 'IPM', 'MPM', 'AMK', 'SM', 'PTO', 'PAS']); // 表列順序
  const c = (d) => cLine(o, d).doseLine;
  assert.equal(c('DLM').doseMg, 100); assert.equal(c('DLM').frequency, 'bid'); assert.equal(c('DLM').dailyMg, 200);
  assert.equal(c('IPM').doseMg, 1000); assert.equal(c('IPM').frequency, 'q12h'); assert.equal(c('MPM').doseMg, 1000); assert.equal(c('MPM').frequency, 'q8h'); assert.ok(c('MPM').alt.some((a) => a.doseMg === 2000 && a.frequency === 'q12h'));
  assert.equal(c('MPM').adjunct.drug, 'AMX_CLV'); assert.ok(c('MPM').warnings.some((w) => w.code === 'DR_CARBAPENEM_CLAV'));
  assert.equal(c('PAS').doseMg, 4000); assert.equal(c('PAS').frequency, 'bid'); assert.equal(c('PAS').availability.status, 'uncertain');
  assert.equal(c('AMK').doseMg, 900); assert.equal(c('SM').doseMg, 900); // 15 mg/kg × 60
  assert.equal(cLine(o, 'AMK').effective, true); assert.equal(cLine(o, 'SM').effective, false); // SM 無藥敏 S：不計
  assert.ok(lines(o).filter((l) => ['CS', 'TRD'].includes(l.drug)).every((l) => l.warnings.some((w) => w.code === 'DR_B6')));
  // 針劑：15 mg/kg 以 50 mg 向下取整、上限 1 g；>60 歲或 <50 kg 採 10 mg/kg（上限 750）並列 15 mg/kg
  const ag = (w, age = 40) => cLine(opt(rec(A(w, { ageYears: age }), { dst: { ...MDR, amk: 'S' }, ...full }), 'LONG'), 'AMK').doseLine;
  assert.equal(ag(50).doseMg, 750); assert.equal(ag(55).doseMg, 800); assert.equal(ag(66).doseMg, 950); assert.equal(ag(67).doseMg, 1000); assert.equal(ag(90).doseMg, 1000);
  assert.equal(ag(49).doseMg, 450); assert.ok(ag(49).alt.some((a) => a.doseMg === 700)); assert.equal(ag(60, 61).doseMg, 600); assert.ok(ag(60, 61).alt.some((a) => a.doseMg === 900)); assert.equal(ag(90, 70).doseMg, 750);
  assert.equal(ag(60, 60).doseMg, 900); // 恰 60 歲不屬「大於 60 歲」
  // 聽神經障礙：不輸出針劑劑量
  const hi = opt(rec(A(60, { conditions: { hearingImpairment: true } }), { dst: MDR, ...full }), 'LONG'); assert.equal(cLine(hi, 'AMK').usable, false); assert.equal(cLine(hi, 'AMK').doseLine, null);
  // 精神疾病：CS／TRD 不可用 → Group B 僅 CFZ
  const ps = opt(rec(A(60, { conditions: { psychiatric: true } }), { dst: MDR, ...full }), 'LONG'); assert.ok(!lines(ps).slice(0, ps.phases[0].drugs.length).some((l) => ['CS', 'TRD'].includes(l.drug))); assert.equal(ps.build.effectiveCount, 4);
});

test('DR 長程處方：有效藥計數、Group C 需求（台灣算法與 WHO 算法並列）、XDR', () => {
  const b = (dst, extra = {}, p = A(60)) => opt(rec(p, { dst: { rmp: 'R', ...dst }, ...full, ...extra }), 'LONG');
  let o = b({ fq: 'R' }); assert.equal(o.build.effectiveCount, 4); assert.equal(o.build.needFromC, 0); assert.ok(!o.phases[0].drugs.some((l) => ['LFX', 'MFX'].includes(l.drug)));
  o = b({ fq: 'R', bdq: 'R', cfz: 'S' }); assert.equal(o.build.effectiveCount, 3); assert.equal(o.build.needFromC, 1); assert.equal(o.build.needFromCWho, 1); assert.equal(o.build.expertSelect, true);
  assert.equal(o.totalWeeks, null); assert.ok(o.alerts.some((a) => a.code === 'DR_XDR_EXPERT')); assert.ok(o.alerts.some((a) => a.code === 'DR_LONG_NEED_GROUP_C' && a.level === 'danger'));
  assert.ok(!o.phases[0].drugs.some((l) => D.DR_DRUGS[l.drug].group === 'C'), 'Group C 不自動放入處方'); assert.ok(o.build.groupC.every((s) => s.items.every((i) => !o.build.autoSelected.includes(i.drug))));
  o = b({ fq: 'R', bdq: 'R', lzd: 'R', cfz: 'S' }); assert.equal(o.build.effectiveCount, 2); assert.equal(o.build.needFromC, 2); assert.equal(o.build.needFromCWho, 3); // 兩來源算法不同
  o = b({ fq: 'R', bdq: 'R' }); assert.equal(o.build.effectiveCount, 2); assert.equal(o.build.groupB[0].items[0].state, 'uncertain'); // BDQ 抗藥而 CFZ 藥敏未知：CFZ 效力不確定
  o = b({ fq: 'R', lzd: 'R', cfz: 'R' }); assert.equal(o.build.effectiveCount, 1); // BDQ 因 CFZ 抗藥而效力不確定
  assert.equal(o.build.groupA.find((s) => s.label === 'bedaquiline').items[0].state, 'uncertain'); assert.ok(o.phases[0].drugs.find((l) => l.drug === 'BDQ').warnings.some((w) => w.code === 'DR_EFFICACY_UNCERTAIN'));
  // 用藥史而藥敏未知：不計；藥敏 S：計
  assert.equal(b({ fq: 'S' }, { priorExposure: { BDQ: true } }).build.effectiveCount, 4); assert.equal(b({ fq: 'S', bdq: 'S' }, { priorExposure: { BDQ: true } }).build.effectiveCount, 5);
  // 無法使用、LZD 避免條件
  assert.equal(b({ fq: 'S' }, { intolerant: ['LZD', 'CFZ'] }).build.effectiveCount, 3); assert.equal(b({ fq: 'S' }, { labs: { ...full.labs, hb: 7 } }).build.effectiveCount, 4);
  // 懷孕：PTO、針劑、PAS 不可用
  o = b({ fq: 'S' }, {}, A(60, { sex: 'F', ageYears: 30, pregnant: true })); for (const d of ['PTO', 'AMK', 'SM', 'PAS']) assert.equal(cLine(o, d).usable, false, d); assert.equal(crit(o, 'pregnancy').result, 'caution');
  // 中樞神經結核：EMB、PAS 不計為有效藥；inhA：PTO 不計；PZA 無藥敏 S 不計
  o = b({ fq: 'S' }, { site: 'cns', inhMutation: 'inhA' }); for (const d of ['EMB', 'PAS', 'PTO', 'PZA']) assert.equal(cLine(o, d).effective, false, d);
  assert.equal(cLine(b({ fq: 'S', pza: 'S' }), 'PZA').effective, true);
  // 兒童：表 13-1 之建議與第十三章療程
  o = b({ fq: 'R' }, {}, child(4, 16, { renal: 'normal' })); assert.match(o.build.childGuidance.text, /3 歲至 6 歲，對 fluoroquinolone 藥物抗藥/); assert.ok(o.alerts.some((a) => a.code === 'DR_CHILD_LONG'));
  assert.match(b({ fq: 'S' }, {}, child(2, 11, { renal: 'normal' })).build.childGuidance.text, /3 歲以下，對 fluoroquinolone 藥物敏感/); assert.match(b({ fq: 'S' }, {}, child(10, 30, { renal: 'normal' })).build.childGuidance.text, /6 歲及以上/);
  // 有短程處方可用時：WHO 建議優先短程（僅提醒）
  const r = rec(A(60), { dst: MDR, ...full }); assert.equal(crit(opt(r, 'LONG'), 'shorter_available').result, 'caution'); assert.equal(r.preferred[r.preferred.length - 1], 'LONG');
});

test('DR 兒童：年齡 × 體重（WHO Annex 4）；台灣規格湊不出者標示需調配；未滿 3 kg 不輸出', () => {
  // bedaquiline 依年齡與體重：[年齡, 體重, loading, 維持]
  const B = [[0.1, 4, 30, 10], [0.4, 4, 60, 20], [0.4, 6, 60, 20], [0.4, 8, 60, 20], [0.6, 8, 80, 40], [0.4, 11, 60, 20], [2, 11, 120, 60], [5, 18, 200, 100], [7, 25, 200, 100], [10, 30, 400, 200], [13, 45, 400, 200]];
  for (const [age, w, load, maint] of B) {
    const l = line(opt(rec(child(age, w, { renal: 'normal' }), { dst: MDR, ...mild }), 'ORAL9'), 'BDQ');
    assert.equal(l.schedule[0].doseMg, load, `BDQ ${age}y ${w}kg`); assert.equal(l.schedule[1].doseMg, maint); assert.equal(l.schedule[1].frequency, 'tiw'); assert.equal(l.basis.source, 'WHO');
    assert.equal(l.warnings.some((x) => x.code === 'DR_BDQ_UNDER6'), age < 6);
  }
  // 16–<24 kg：LZD 300、LFX 300、PZA 750、CS 500、DLM 早 50 晚 25、CFZ 100 mg 每週 3 次
  const k = rec(child(5, 18, { renal: 'normal' }), { dst: { rmp: 'R', fq: 'S' }, ...mild });
  const bd = opt(k, 'BDLLFXC'); assert.equal(line(bd, 'LZD').doseMg, 300); assert.equal(line(bd, 'LFX').doseMg, 300);
  assert.deepEqual(line(bd, 'DLM').split, { amMg: 50, pmMg: 25 }); assert.equal(line(bd, 'DLM').dailyMg, 75); assert.ok(line(bd, 'DLM').warnings.some((x) => x.code === 'DR_DLM_HALF'));
  const lg = opt(k, 'LONG'); assert.equal(line(lg, 'CS').doseMg, 500); assert.equal(line(lg, 'CFZ').doseMg, 100); assert.equal(line(lg, 'CFZ').frequency, 'tiw');
  assert.equal(line(opt(k, 'ORAL9'), 'PZA').doseMg, 750); assert.ok(lines(lg).every((l) => l.alt.some((a) => a.cite.ref === '表 13-2') || l.doseMg == null), '兒童之台灣比對基準為表 13-2');
  // 10–<16 kg：EMB 240 mg（400 mg 錠取 6 mL）→ 台灣規格湊不出
  const e = line(opt(rec(child(2, 11, { renal: 'normal' }), { dst: MDR, ...mild }), 'ORAL9'), 'EMB'); assert.equal(e.doseMg, 240); assert.equal(e.needsCompounding, true); assert.equal(e.tablets, null); assert.ok(e.warnings.some((x) => x.code === 'DR_NEEDS_COMPOUNDING'));
  // 兒童 LFX：WHO 分級值超過表 13-2 上限 750 mg 時取上限
  const l40 = line(opt(rec(child(13, 47, { renal: 'normal' }), { dst: MDR, ...mild }), 'ORAL9'), 'LFX'); assert.equal(l40.doseMg, 750); assert.ok(l40.alt.some((a) => a.source === 'WHO' && a.doseMg === 1000));
  // 兒童針劑與未滿 15 歲之 imipenem：不輸出單一劑量
  const c = opt(rec(child(8, 25, { renal: 'normal' }), { dst: { rmp: 'R', fq: 'R', amk: 'S' }, ...mild }), 'LONG');
  assert.equal(cLine(c, 'AMK').doseLine.doseMg, null); assert.match(cLine(c, 'AMK').doseLine.noDoseReason, /15-20 mg\/kg/); assert.equal(cLine(c, 'IPM').usable, false); assert.equal(cLine(c, 'MPM').doseLine.doseMg, 550); assert.equal(cLine(c, 'MPM').doseLine.frequency, 'tid');
  // 未滿 3 歲之 delamanid 加註
  assert.ok(line(opt(rec(child(2, 11, { renal: 'normal' }), { dst: { rmp: 'R' }, ...mild }), 'BDLLFXC'), 'DLM').warnings.some((x) => x.code === 'DR_DLM_UNDER3'));
  // 未滿 3 kg：所有處方皆不輸出劑量
  const tiny = rec(child(0.05, 2.5, { renal: 'normal' }), { dst: MDR, ...mild }); assert.ok(tiny.alerts.some((a) => a.code === 'DR_UNDER_3KG'));
  for (const o of tiny.options) for (const l of lines(o)) assert.equal(l.doseMg, null, `${o.id} ${l.drug}`);
});

test('DR 腎功能不全之劑量：表 12-1 註 a；其餘引 WHO 原文而不自行計算', () => {
  for (const renal of ['ccr_lt30', 'hemodialysis']) {
    const r = rec(A(60, { renal }), { dst: { ...MDR, amk: 'S', pza: 'S' }, ...full }); const o = opt(r, 'LONG');
    const lf = line(o, 'LFX'); assert.equal(lf.doseMg, 1000); assert.equal(lf.frequency, 'tiw'); assert.equal(lf.renal.adjusted, true); assert.equal(lf.renal.source, 'TW');
    assert.equal(line(o, 'MFX').frequency, 'daily'); assert.equal(line(o, 'MFX').renal.adjusted, false);
    for (const d of ['CS', 'TRD']) { assert.equal(line(o, d).doseMg, 250); assert.equal(line(o, d).frequency, 'daily'); assert.ok(line(o, d).alt.some((a) => a.doseMg === 500 && a.frequency === 'tiw')); }
    const e = cLine(o, 'EMB').doseLine; assert.equal(e.doseMg, 1200); assert.equal(e.frequency, 'tiw');
    const z = cLine(o, 'PZA').doseLine; assert.equal(z.doseMg, 1500); assert.equal(z.frequency, 'tiw'); // 25 mg/kg × 60
    for (const d of ['IPM', 'MPM']) { const c = cLine(o, d).doseLine; assert.equal(c.doseMg, null); assert.equal(c.frequency, 'q12h'); assert.match(c.doseText, /500–750 mg/); }
    for (const d of ['AMK', 'SM']) { assert.equal(cLine(o, d).usable, false); assert.equal(cLine(o, d).doseLine, null); }
    for (const d of ['BDQ', 'LZD', 'CFZ']) { assert.equal(line(o, d).renal.adjusted, false); assert.equal(line(o, d).renal.source, 'WHO'); assert.equal(line(o, d).doseMg, renal ? line(opt(rec(A(60), { dst: MDR, ...full }), 'LONG'), d).doseMg : 0); }
    assert.match(cLine(o, 'DLM').doseLine.renal.text, /重度腎功能不全無資料/); assert.equal(cLine(o, 'DLM').effective, false);
    // BPaLM：Pa 引台灣原文、不調整
    const pa = line(opt(r, 'BPALM'), 'Pa'); assert.equal(pa.doseMg, 200); assert.match(pa.renal.text, /無足夠資訊/); assert.ok(pa.warnings.some((w) => w.code === 'DR_RENAL_CAUTION'));
    // STREAM 對照處方之 KM：不輸出劑量，另列第六章之替代給法
    const km = line(opt(r, 'STREAM_CONTROL'), 'KM'); assert.equal(km.doseMg, null); assert.ok(km.alt.some((a) => a.frequency === 'biw_tiw')); assert.ok(km.warnings.some((w) => w.code === 'DR_AG_RENAL_AVOID' && w.level === 'danger'));
  }
  // PZA 25 mg/kg：以半顆（250 mg）向下取整，上限 2000
  const pz = (w) => cLine(opt(rec(A(w, { renal: 'ccr_lt30' }), { dst: MDR, ...full }), 'LONG'), 'PZA').doseLine.doseMg;
  assert.equal(pz(45), 1000); assert.equal(pz(50), 1250); assert.equal(pz(72), 1750); assert.equal(pz(80), 2000); assert.equal(pz(100), 2000);
  // LFX：劑量落在 750–1000 mg 每週 3 次
  for (const w of [30, 40, 50, 90]) { const l = line(opt(rec(A(w, { renal: 'ccr_lt30' }), { dst: MDR, ...full }), 'LONG'), 'LFX'); assert.ok(l.doseMg >= 750 && l.doseMg <= 1000); assert.equal(l.frequency, 'tiw'); }
  // 兒童腎功能不全：不自行計算
  const kid = opt(rec(child(8, 25, { renal: 'ccr_lt30' }), { dst: MDR, ...mild }), 'ORAL9');
  for (const d of ['LFX', 'PZA', 'EMB']) { assert.equal(line(kid, d).doseMg, null); assert.ok(line(kid, d).warnings.some((w) => w.code === 'DR_RENAL_CHILD')); }
  // 腎功能未知：提醒
  assert.ok(opt(rec(A(60, { renal: 'unknown' }), { dst: MDR, ...full }), 'ORAL9').alerts.some((a) => a.code === 'DR_RENAL_UNKNOWN'));
});

test('DR 懷孕與哺乳：逐藥標示（台灣有載者用台灣；未載者引 WHO）', () => {
  const p = A(60, { sex: 'F', ageYears: 30, pregnant: true });
  const r = rec(p, { dst: { ...MDR, amk: 'S' }, ...full }); const o = opt(r, 'ORAL9_LZD');
  assert.ok(line(o, 'BDQ').warnings.some((w) => w.code === 'DR_PREGNANCY_WHO' && w.source === 'WHO')); assert.ok(line(o, 'LZD').warnings.some((w) => w.code === 'DR_PREGNANCY_WHO'));
  const lg = opt(r, 'LONG'); assert.ok(line(lg, 'CS').warnings.some((w) => w.code === 'DR_PREGNANCY_TW' && w.source === 'TW'));
  for (const id of r.preferred) for (const l of opt(r, id).phases.flatMap((ph) => ph.drugs)) assert.ok(!['Pa', 'PTO', 'AMK', 'SM', 'KM', 'PAS'].includes(l.drug) || l.doseMg == null, `${id} ${l.drug}`);
  const bf = rec(A(60, { sex: 'F', ageYears: 30, breastfeeding: true }), { dst: MDR, ...full });
  assert.ok(line(opt(bf, 'ORAL9_LZD'), 'LFX').warnings.some((w) => w.code === 'DR_LACTATION_TW')); assert.equal(opt(bf, 'BPALM').status, 'excluded');
});

test('DR 交互作用、QT、可得性與監測', () => {
  const o = (comeds, p = A(60)) => opt(rec(p, { dst: MDR, ...full, comeds }), 'BPALM');
  assert.ok(o({ efavirenz: true }).alerts.some((a) => a.code === 'DR_BDQ_INDUCER' && a.level === 'danger')); assert.ok(o({ cyp3aInducer: true }).alerts.some((a) => a.code === 'DR_BDQ_INDUCER'));
  assert.ok(o({ azole: true }).alerts.some((a) => a.code === 'DR_BDQ_INHIBITOR')); assert.ok(o({ ritonavirOrCobi: true }).alerts.some((a) => a.code === 'DR_BDQ_INHIBITOR'));
  assert.ok(o({ ssriOrMaoi: true }).alerts.some((a) => a.code === 'DR_LZD_SEROTONIN' && a.level === 'danger'));
  assert.ok(o({}, A(60, { hiv: { positive: true, art: 'efv' } })).alerts.some((a) => a.code === 'DR_BDQ_INDUCER')); // 由 ART 推得
  assert.ok(o({}, A(60, { hiv: { positive: true, art: 'dtg' } })).alerts.some((a) => a.code === 'DR_HIV'));
  const b = o({}); assert.ok(b.alerts.some((a) => a.code === 'DR_QT_MONITOR' && a.level === 'warning')); assert.ok(b.alerts.some((a) => a.code === 'DR_PROJECT_IMPORT'));
  assert.deepEqual(b.availability.projectImport, ['Pa']); assert.equal(b.availability.tmtcOnly, true); assert.ok(b.monitoring.length >= 4 && b.monitoring.every((m) => m.cite && m.schedule)); assert.ok(b.modifications.length >= 3);
  assert.ok(opt(rec(A(60), { dst: MDR, ...full, labs: { ...full.labs, altUln: 4 } }), 'BPALM').alerts.some((a) => a.code === 'DR_HEPATIC'));
  // 藥物清單與別名
  assert.deepEqual(E.DR_DRUG_CODES, ['BDQ', 'Pa', 'LZD', 'MFX', 'LFX', 'CFZ', 'CS', 'TRD', 'DLM', 'EMB', 'PZA', 'INH', 'PTO', 'AMK', 'SM', 'KM', 'IPM', 'MPM', 'AMX_CLV', 'PAS']);
  for (const [a, c] of [['PA', 'Pa'], ['pa', 'Pa'], ['TBN', 'PTO'], ['ETO', 'PTO'], ['eto', 'PTO'], ['AM', 'AMK'], ['Hh', 'INH'], ['bdq', 'BDQ'], ['amx_clv', 'AMX_CLV'], ['AMXCLV', 'AMX_CLV']]) assert.equal(E.normalizeDrDrugCode(a), c, a);
  for (const x of ['', 'XYZ', null, undefined, 5, {}, 'constructor', '__proto__', 'toString']) assert.equal(E.normalizeDrDrugCode(x), null);
  assert.ok(rec(A(60), { dst: MDR, intolerant: ['ETO'] }).alerts.some((a) => a.code === 'DR_ETO_AS_PTO'));
  for (const d of E.DR_DRUG_LIST) assert.ok(d.name && d.groupLabel && E.DR_AVAIL_LABEL[d.availability]);
  assert.equal(E.DR_REGIMEN_LIST.length, 15);
});

/* ------------------------------------------------------------------ */
const rxFrom = (o, { week, pick = {} } = {}) => {
  const out = [];
  for (const ph of o.phases.slice(0, 1)) for (const l of ph.drugs) {
    if (l.choiceGroup === 'FQ' && out.some((x) => ['LFX', 'MFX'].includes(x.drug))) continue;
    if (l.choiceGroup && l.choiceGroup !== 'FQ' && l.drug === 'TRD') continue;
    if (l.doseMg == null) continue;
    const seg = l.schedule && week != null ? l.schedule.find((s) => week >= s.weeks[0] && week <= s.weeks[1]) : null;
    out.push({ drug: l.drug, doseMg: seg ? seg.doseMg : l.doseMg, frequency: seg ? seg.frequency : l.frequency, ...(pick[l.drug] || {}) });
  }
  return out;
};

test('DR 檢核：本工具建議之處方自我檢核不得為不符合（各處方 × 體重 × 週次）', () => {
  for (const w of [30, 40, 50, 60, 75]) for (const dst of [MDR, { rmp: 'R', fq: 'R' }]) for (const renal of ['normal', 'ccr_lt30']) {
    const p = A(w, { renal }), dr = { dst, ...full, cavity: true, smearGrade: '2+' }, r = rec(p, dr);
    for (const o of r.options.filter((x) => x.status === 'eligible' && x.id !== 'LONG')) for (const week of [1, 5]) {
      if (o.phases[0].drugs.some((l) => l.doseMg == null)) continue; // 本工具未輸出劑量之藥物（例如腎功能不全之針劑）無從自我檢核
      const items = rxFrom(o, { week }); if (!items.length) continue;
      const a = aud(p, dr, { regimenId: o.id, items, weekOfTreatment: week, plannedTotalWeeks: o.totalWeeks.min });
      assert.equal(a.ok, true); assert.ok(a.verdict !== 'fail' || a.findings.filter((f) => f.level === 'danger').every((f) => /AG_RENAL|QTC/.test(f.code)), `${o.id} ${w}kg wk${week} ${renal}: ${a.findings.filter((f) => f.level === 'danger').map((f) => f.code + ' ' + f.title).join(' | ')}`);
      assert.equal(a.matchedRegimen.id, o.id); assert.match(a.verdictQualifier, /抗藥性結核病處方應由 TMTC 團隊決定；本結果僅為逐項比對/);
    }
  }
});

test('DR 檢核：辨識處方、組成、抗藥與排除條件', () => {
  const dr = { dst: MDR, ...full }, p = A(60);
  const bpalm = (x = {}, wk = 4) => ({ regimenId: 'auto', weekOfTreatment: wk, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { code: 'PA', doseMg: 200 }, { drug: 'LZD', doseMg: 600 }, { drug: 'MFX', doseMg: 400 }], ...x });
  let a = aud(p, dr, bpalm());
  assert.equal(a.matchedRegimen.id, 'BPALM'); assert.equal(a.matchedRegimen.confidence, 'exact'); assert.notEqual(a.verdict, 'fail'); assert.equal(a.classification, 'MDR-TB');
  assert.ok(a.comparison.every((c) => c.result === 'ok')); assert.ok(codes(a).includes('DR_AUD_TMTC_ONLY')); assert.equal(a.alerts[0].code, 'DR_TMTC_REQUIRED');
  assert.ok(!a.findings.some((f) => f.level === 'success')); assert.equal(a.verdictLabel, E.DR_VERDICT_LABEL[a.verdict]);
  // 缺藥、多藥
  a = aud(p, dr, { regimenId: 'BPALM', weekOfTreatment: 4, items: bpalm().items.slice(0, 3) }); assert.equal(a.verdict, 'fail'); assert.equal(finding(a, 'DR_AUD_MISSING_DRUG').drug, 'MFX');
  a = aud(p, dr, { regimenId: 'BPALM', weekOfTreatment: 4, items: [...bpalm().items, { drug: 'CFZ', doseMg: 100 }] }); assert.equal(finding(a, 'DR_AUD_EXTRA_DRUG').drug, 'CFZ');
  a = aud(p, dr, { regimenId: 'BPALM', weekOfTreatment: 4, items: bpalm().items.filter((x) => x.drug !== 'LZD') }); assert.equal(finding(a, 'DR_AUD_MISSING_DRUG').level, 'danger');
  a = aud(p, dr, { regimenId: 'BPALM', weekOfTreatment: 20, items: bpalm().items.filter((x) => x.drug !== 'LZD') }); assert.equal(finding(a, 'DR_AUD_MISSING_DRUG').level, 'warning'); // 第 9 週後：非絕對
  // 抗藥、無法使用
  a = aud(p, { dst: { ...MDR, fq: 'R' }, ...full }, bpalm()); assert.equal(a.verdict, 'fail'); assert.ok(codes(a).includes('DR_AUD_RESISTANT_DRUG')); assert.ok(codes(a).includes('DR_AUD_REGIMEN_EXCLUDED'));
  a = aud(p, { dst: MDR, ...full, intolerant: ['LZD'] }, bpalm()); assert.ok(codes(a).includes('DR_AUD_INTOLERANT_DRUG'));
  // Pa 用於懷孕、<14 歲
  a = aud(A(60, { sex: 'F', ageYears: 30, pregnant: true }), dr, bpalm()); assert.ok(codes(a).includes('DR_AUD_PA_PREGNANCY')); assert.equal(a.verdict, 'fail');
  a = aud(child(12, 40, { renal: 'normal' }), dr, bpalm()); assert.ok(codes(a).includes('DR_AUD_PA_UNDER14'));
  // 嚴重肺外結核使用 BPaLM
  a = aud(p, { ...dr, site: 'cns' }, bpalm()); assert.ok(a.findings.some((f) => f.code === 'DR_AUD_REGIMEN_EXCLUDED' && /非嚴重肺外結核/.test(f.title)));
  // ORAL9：加強期與持續期；兩種 FQ；缺 FQ；ETO 輸入
  const o9 = (wk, items) => aud(p, dr, { regimenId: 'ORAL9', weekOfTreatment: wk, items });
  const base = [{ drug: 'LFX', doseMg: 1000 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'PZA', doseMg: 1500 }, { drug: 'EMB', doseMg: 1200 }];
  const int = [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, ...base, { drug: 'INH', doseMg: 600 }, { drug: 'ETO', doseMg: 750 }];
  a = o9(6, int); assert.notEqual(a.verdict, 'fail'); assert.ok(codes(a).includes('DR_AUD_ETO')); assert.ok(a.comparison.some((c) => c.drug === 'PTO'));
  a = o9(30, [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, ...base]); assert.notEqual(a.verdict, 'fail'); assert.ok(codes(a).includes('DR_AUD_BDQ_BEYOND'));
  a = o9(30, base); assert.notEqual(a.verdict, 'fail'); a = o9(20, base); assert.equal(a.verdict, 'fail'); assert.equal(finding(a, 'DR_AUD_MISSING_DRUG').drug, 'BDQ'); assert.ok(codes(a).includes('DR_AUD_PHASE_AMBIGUOUS'));
  a = o9(6, int.filter((x) => x.drug !== 'LFX')); assert.ok(codes(a).includes('DR_AUD_MISSING_FQ')); a = o9(6, [...int, { drug: 'MFX', doseMg: 400 }]); assert.ok(codes(a).includes('DR_AUD_TWO_FQ'));
  a = aud(p, dr, { regimenId: 'auto', weekOfTreatment: 6, items: int }); assert.equal(a.matchedRegimen.id, 'ORAL9'); assert.equal(a.matchedRegimen.confidence, 'exact');
  // 無法辨識 → 個人化處方逐藥檢核
  a = aud(p, dr, { regimenId: 'auto', weekOfTreatment: 4, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LZD', doseMg: 600 }, { drug: 'CS', doseMg: 750 }] });
  assert.equal(a.matchedRegimen.id, 'LONG'); assert.equal(a.matchedRegimen.confidence, 'none'); assert.ok(codes(a).includes('DR_AUD_UNMATCHED')); assert.equal(a.effectiveDrugCount, 3); assert.equal(finding(a, 'DR_AUD_TOO_FEW_EFFECTIVE').level, 'danger'); assert.ok(codes(a).includes('DR_AUD_GROUP_A_UNUSED'));
  // 僅供參考之處方
  a = aud(p, dr, { regimenId: 'NEXT', items: [{ drug: 'BDQ', doseMg: 400 }, { drug: 'LFX', doseMg: 1000 }, { drug: 'LZD', doseMg: 600 }, { drug: 'PZA', doseMg: 1500 }, { drug: 'TRD', doseMg: 750 }] }); assert.ok(codes(a).includes('DR_AUD_REFERENCE_ONLY'));
  a = aud(p, dr, { regimenId: 'STREAM_6M', weekOfTreatment: 3, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LFX', doseMg: 1000 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'PZA', doseMg: 2000 }, { drug: 'INH', doseMg: 800 }, { drug: 'KM', doseMg: 900 }] });
  assert.ok(codes(a).includes('DR_AUD_REFERENCE_ONLY')); assert.ok(a.findings.some((f) => f.code === 'DR_AUD_NO_REFERENCE_DOSE' && f.drug === 'INH'));
  // 未提供治療週次
  a = aud(p, dr, bpalm({ weekOfTreatment: undefined })); assert.ok(codes(a).includes('DR_AUD_NO_WEEK')); assert.ok(codes(a).includes('DR_AUD_BDQ_STAGE_UNKNOWN'));
});

test('DR 檢核：bedaquiline 給藥階段（含每日方案第 9 週後仍 200 mg 為不符）', () => {
  const dr = { dst: MDR, ...full }, p = A(60);
  const run = (bdq, wk, scheme) => aud(p, dr, { regimenId: 'BPALM', weekOfTreatment: wk, bdqScheme: scheme, items: [bdq, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: 600 }, { drug: 'MFX', doseMg: 400 }] });
  const bd = (a) => a.findings.filter((f) => f.drug === 'BDQ' && f.ruleId === 'DR-AUD-BDQ');
  assert.deepEqual(bd(run({ drug: 'BDQ', doseMg: 400, frequency: 'daily' }, 1)), []); assert.deepEqual(bd(run({ drug: 'BDQ', doseMg: 400, frequency: 'daily' }, 2)), []);
  assert.deepEqual(bd(run({ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, 3)), []); assert.deepEqual(bd(run({ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, 26)), []);
  let a = run({ drug: 'BDQ', doseMg: 400, frequency: 'daily' }, 3); assert.equal(bd(a)[0].code, 'DR_AUD_BDQ_LOADING_PROLONGED'); assert.equal(bd(a)[0].level, 'danger'); assert.equal(a.verdict, 'fail');
  a = run({ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, 1); assert.equal(bd(a)[0].code, 'DR_AUD_BDQ_MISMATCH'); assert.equal(bd(a)[0].level, 'warning');
  // 每日方案：200 mg × 8 週，之後 100 mg
  assert.deepEqual(bd(run({ drug: 'BDQ', doseMg: 200, frequency: 'daily' }, 5)), []); assert.deepEqual(bd(run({ drug: 'BDQ', doseMg: 200, frequency: 'daily' }, 8)), []); assert.deepEqual(bd(run({ drug: 'BDQ', doseMg: 100, frequency: 'daily' }, 9)), []);
  a = run({ drug: 'BDQ', doseMg: 200, frequency: 'daily' }, 9); assert.equal(bd(a)[0].code, 'DR_AUD_BDQ_LOADING_PROLONGED'); assert.equal(a.verdict, 'fail');
  a = run({ drug: 'BDQ', doseMg: 200, frequency: 'daily' }, 10); assert.equal(bd(a)[0].level, 'danger'); assert.match(bd(a)[0].detail, /100 mg/);
  a = run({ drug: 'BDQ', doseMg: 200, frequency: 'daily' }, 10, 'loading_tiw'); assert.equal(bd(a)[0].level, 'danger');
  a = run({ drug: 'BDQ', doseMg: 100, frequency: 'daily' }, 5, 'daily'); assert.equal(bd(a)[0].level, 'warning');
  a = run({ drug: 'BDQ', doseMg: 600, frequency: 'daily' }, 1); assert.equal(finding(a, 'DR_AUD_BDQ_ABOVE_MAX').level, 'danger');
  a = run({ drug: 'BDQ', doseMg: 300, frequency: 'tiw' }, 12); assert.equal(bd(a)[0].level, 'danger');
});

test('DR 檢核：linezolid、各來源上限不同之劑量（僅超過最高者才為不符）、頻率、腎功能、療程', () => {
  const dr = { dst: MDR, ...full }, p = A(60);
  const lz = (mg, wk, reg = 'BPALM') => aud(p, dr, { regimenId: reg, weekOfTreatment: wk, items: [{ drug: 'BDQ', doseMg: wk <= 2 ? 400 : 200, frequency: wk <= 2 ? 'daily' : 'tiw' }, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: mg }, { drug: 'MFX', doseMg: 400 }] });
  const L = (a) => a.findings.filter((f) => f.drug === 'LZD' && f.ruleId === 'DR-AUD-LZD');
  assert.deepEqual(L(lz(600, 4)), []); assert.equal(L(lz(300, 12))[0].level, 'info'); assert.equal(L(lz(300, 4))[0].level, 'warning'); assert.equal(L(lz(300, 9))[0].level, 'warning'); assert.equal(L(lz(300, 10))[0].level, 'info');
  assert.equal(L(lz(1200, 4))[0].level, 'warning'); assert.equal(L(lz(1800, 4))[0].level, 'danger'); assert.equal(L(lz(450, 4))[0].code, 'DR_AUD_LZD_OTHER');
  // 各來源上限：EMB 1600（WHO／第六章）vs 1200（表 12-1）；MFX 800 vs 400；LFX 1000 vs 1500
  const lg = (items, pt = A(75), wk = 30) => aud(pt, dr, { regimenId: 'LONG', weekOfTreatment: wk, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LZD', doseMg: 600 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'CS', doseMg: 750 }, ...items] });
  const f = (a, drug) => a.findings.filter((x) => x.drug === drug && ['DR-AUD-DOSE', 'DR-AUD-FREQ', 'DR-AUD-RENAL'].includes(x.ruleId));
  assert.deepEqual(f(lg([{ drug: 'EMB', doseMg: 1200 }]), 'EMB'), []);
  let a = lg([{ drug: 'EMB', doseMg: 1600 }]); assert.equal(f(a, 'EMB')[0].level, 'warning'); assert.equal(f(a, 'EMB')[0].code, 'DR_AUD_DOSE_ABOVE_PRIMARY_MAX'); assert.match(f(a, 'EMB')[0].detail, /1200 mg.*1600 mg/);
  a = lg([{ drug: 'EMB', doseMg: 2000 }]); assert.equal(f(a, 'EMB')[0].level, 'danger'); assert.equal(f(a, 'EMB')[0].code, 'DR_AUD_DOSE_ABOVE_MAX');
  assert.deepEqual(f(lg([{ drug: 'MFX', doseMg: 400 }]), 'MFX'), []); assert.equal(f(lg([{ drug: 'MFX', doseMg: 800 }]), 'MFX')[0].level, 'warning'); assert.equal(f(lg([{ drug: 'MFX', doseMg: 1200 }]), 'MFX')[0].level, 'danger');
  assert.deepEqual(f(lg([{ drug: 'LFX', doseMg: 1000 }]), 'LFX'), []); assert.deepEqual(f(lg([{ drug: 'LFX', doseMg: 750 }]), 'LFX').filter((x) => x.level !== 'info'), []);
  assert.equal(f(lg([{ drug: 'LFX', doseMg: 1500 }]), 'LFX')[0].level, 'warning'); assert.equal(f(lg([{ drug: 'LFX', doseMg: 1750 }]), 'LFX')[0].level, 'danger'); assert.equal(f(lg([{ drug: 'LFX', doseMg: 250 }]), 'LFX')[0].code, 'DR_AUD_DOSE_LOW');
  assert.equal(f(lg([{ drug: 'PZA', doseMg: 2500 }]), 'PZA')[0].level, 'danger'); assert.equal(f(lg([{ drug: 'LFX', doseMg: 1000, frequency: 'tiw' }]), 'LFX')[0].code, 'DR_AUD_DOSE_LOW');
  // 腎功能不全未調整
  const rp = A(60, { renal: 'ccr_lt30' });
  a = lg([{ drug: 'LFX', doseMg: 1000 }], rp); assert.equal(f(a, 'LFX')[0].code, 'DR_AUD_RENAL_NOT_ADJUSTED'); assert.equal(a.verdict, 'fail'); assert.equal(f(a, 'CS')[0].code, 'DR_AUD_RENAL_NOT_ADJUSTED');
  a = aud(rp, dr, { regimenId: 'LONG', weekOfTreatment: 30, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LZD', doseMg: 600 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'CS', doseMg: 500, frequency: 'tiw' }, { drug: 'LFX', doseMg: 750, frequency: 'tiw' }, { drug: 'PZA', doseMg: 1500, frequency: 'tiw' }, { drug: 'EMB', doseMg: 1200, frequency: 'tiw' }] });
  assert.ok(!a.findings.some((x) => x.ruleId === 'DR-AUD-RENAL'), a.findings.filter((x) => x.ruleId === 'DR-AUD-RENAL').map((x) => x.title).join());
  a = lg([{ drug: 'AMK', doseMg: 750 }], rp); assert.ok(codes(a).includes('DR_AUD_AG_RENAL'));
  a = lg([{ drug: 'MPM', doseMg: 1000, frequency: 'q8h' }], rp); assert.equal(f(a, 'MPM')[0].code, 'DR_AUD_RENAL_NOT_ADJUSTED'); assert.deepEqual(f(lg([{ drug: 'MPM', doseMg: 750, frequency: 'q12h' }, { drug: 'AMX_CLV', doseMg: 1000, frequency: 'bid' }], rp), 'MPM'), []);
  // carbapenem 未合併 clavulanate
  a = lg([{ drug: 'MPM', doseMg: 1000, frequency: 'q8h' }]); assert.equal(finding(a, 'DR_AUD_NO_CLAVULANATE').level, 'danger'); a = lg([{ drug: 'IPM', doseMg: 1000, frequency: 'q12h' }]); assert.equal(finding(a, 'DR_AUD_NO_CLAVULANATE').level, 'warning');
  assert.ok(!codes(lg([{ drug: 'MPM', doseMg: 1000, frequency: 'q8h' }, { drug: 'AMX_CLV', doseMg: 1000, frequency: 'tid' }])).includes('DR_AUD_NO_CLAVULANATE'));
  // 個人化處方之禁忌與其他
  a = lg([{ drug: 'KM', doseMg: 750 }]); assert.ok(codes(a).includes('DR_AUD_KM')); a = lg([{ drug: 'Pa', doseMg: 200 }]); assert.ok(codes(a).includes('DR_AUD_PA_OUTSIDE_BPAL'));
  a = lg([], A(60, { conditions: { epilepsy: true } })); assert.ok(codes(a).includes('DR_AUD_CS_CONTRA'));
  a = lg([{ drug: 'AMK', doseMg: 750 }, { drug: 'PTO', doseMg: 750 }, { drug: 'PAS', doseMg: 4000, frequency: 'bid' }], A(60, { sex: 'F', ageYears: 30, pregnant: true })); for (const c of ['DR_AUD_AG_PREGNANCY', 'DR_AUD_PTO_PREGNANCY', 'DR_AUD_PAS_PREGNANCY']) assert.ok(codes(a).includes(c), c);
  a = lg([{ drug: 'AMK', doseMg: 750 }], A(60, { conditions: { hearingImpairment: true } })); assert.ok(codes(a).includes('DR_AUD_AG_CONTRA'));
  a = aud(p, { dst: { rmp: 'R', fq: 'R', bdq: 'R', cfz: 'S' }, ...full }, { regimenId: 'LONG', items: [{ drug: 'LZD', doseMg: 600 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'CS', doseMg: 750 }, { drug: 'DLM', doseMg: 100, frequency: 'bid' }] }); assert.ok(codes(a).includes('DR_AUD_XDR')); assert.equal(a.effectiveDrugCount, 4);
  // 療程長度
  const dur = (reg, wks) => aud(p, reg === 'LONG' ? dr : dr, { regimenId: reg, weekOfTreatment: 4, plannedTotalWeeks: wks, items: reg === 'LONG' ? [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LZD', doseMg: 600 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'CS', doseMg: 750 }, { drug: 'LFX', doseMg: 1000 }] : [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: 600 }, { drug: 'MFX', doseMg: 400 }] });
  assert.equal(finding(dur('BPALM', 20), 'DR_AUD_DURATION_SHORT').level, 'danger'); assert.equal(finding(dur('BPALM', 30), 'DR_AUD_DURATION_LONG').level, 'warning'); assert.ok(!dur('BPALM', 26).findings.some((x) => x.ruleId === 'DR-AUD-DURATION'));
  assert.equal(finding(dur('LONG', 52), 'DR_AUD_DURATION_SHORT').level, 'danger'); assert.ok(!dur('LONG', 80).findings.some((x) => x.ruleId === 'DR-AUD-DURATION'));
  // 交互作用與 QT 於檢核中亦列出；事件併入
  a = aud(p, { ...dr, comeds: { ssriOrMaoi: true, efavirenz: true }, labs: { ...full.labs, qtcMs: 520 } }, { regimenId: 'BPALM', weekOfTreatment: 4, events: [{ type: 'lzd_permanent_stop', week: 5 }], items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: 600 }, { drug: 'MFX', doseMg: 400 }] });
  for (const c of ['DR_AUD_LZD_SEROTONIN', 'DR_AUD_BDQ_INDUCER', 'DR_AUD_QTC_OVER_500']) assert.equal(finding(a, c).level, 'danger', c); assert.equal(a.eventResults[0].outcome, 'stop_regimen');
});

/* ------------------------------------------------------------------ */
test('DR 療程事件：有明文者依條文；無明文者一律「指引未規定」；條文衝突者交專家並列出兩者', () => {
  const dr = { dst: MDR, ...full }, p = A(60);
  const ev = (regimenId, type, x = {}, d = dr, pt = p) => evt(pt, d, { regimenId, type, ...x });
  // bedaquiline 中斷（9 個月全口服處方）
  for (const [days, out] of [[1, 'continue'], [13, 'continue'], [14, 'not_covered'], [15, 'modify'], [55, 'modify'], [56, 'not_covered'], [57, 'stop_regimen'], [200, 'stop_regimen']]) assert.equal(ev('ORAL9', 'bdq_interruption', { days }).outcome, out, `${days} 天`);
  assert.equal(ev('ORAL9', 'bdq_interruption', { days: 5, duringLoading: true }).outcome, 'not_covered'); assert.equal(ev('ORAL9_LZD', 'bdq_interruption', { days: 20 }).outcome, 'modify');
  for (const id of ['BPALM', 'BPAL', 'BDLLFXC', 'BLMZ', 'LONG', 'STREAM_ORAL']) assert.equal(ev(id, 'bdq_interruption', { days: 20 }).outcome, 'not_covered', id); // 規則僅寫於 9 個月處方
  assert.equal(ev('STREAM_CONTROL', 'bdq_interruption', { days: 20 }).outcome, 'not_covered');
  // linezolid 前 9 週永久停用
  for (const id of ['BPALM', 'BPAL']) { assert.equal(ev(id, 'lzd_permanent_stop', { week: 1 }).outcome, 'stop_regimen'); assert.equal(ev(id, 'lzd_permanent_stop', { week: 9 }).outcome, 'stop_regimen'); assert.equal(ev(id, 'lzd_permanent_stop', { week: 10 }).outcome, 'needs_expert'); assert.equal(ev(id, 'lzd_permanent_stop', { week: 19 }).outcome, 'modify'); assert.equal(ev(id, 'lzd_permanent_stop', { week: 19 }).source, 'WHO'); }
  assert.equal(ev('BPALM', 'lzd_permanent_stop', { week: 5 }).source, 'TW'); assert.equal(ev('ORAL9', 'lzd_permanent_stop', { week: 5 }).outcome, 'not_covered');
  assert.equal(ev('ORAL9_LZD', 'lzd_permanent_stop', { week: 5 }).outcome, 'stop_regimen'); assert.equal(ev('BDLLFXC', 'lzd_permanent_stop', { week: 5 }).outcome, 'stop_regimen'); assert.equal(ev('BDLLFXC', 'lzd_permanent_stop', { week: 12 }).outcome, 'modify');
  assert.equal(ev('BLMZ', 'lzd_permanent_stop', { week: 12 }).outcome, 'needs_expert'); assert.equal(ev('BLMZ', 'lzd_permanent_stop', { week: 20 }).outcome, 'modify'); assert.equal(ev('LONG', 'lzd_permanent_stop', { week: 12 }).outcome, 'needs_expert'); assert.equal(ev('BPALC', 'lzd_permanent_stop', { week: 5 }).outcome, 'needs_expert');
  // linezolid 減量
  assert.equal(ev('BPALM', 'lzd_dose_reduction', { week: 12, doseMg: 300 }).outcome, 'modify'); assert.equal(ev('BPALM', 'lzd_dose_reduction', { week: 5, doseMg: 300 }).outcome, 'needs_expert'); assert.equal(ev('BPALM', 'lzd_dose_reduction', { week: 12, doseMg: 450 }).outcome, 'not_covered');
  assert.equal(ev('ORAL9_LZD', 'lzd_dose_reduction', { week: 3, doseMg: 300 }).outcome, 'stop_regimen'); assert.equal(ev('LONG', 'lzd_dose_reduction', { week: 30, doseMg: 300 }).outcome, 'modify'); assert.equal(ev('BLMZ', 'lzd_dose_reduction', { week: 10, doseMg: 300 }).outcome, 'modify'); assert.equal(ev('BDLLFXC', 'lzd_dose_reduction', { week: 10, doseMg: 300 }).outcome, 'needs_expert');
  // FQ 抗藥、MFX 無法使用
  let e = ev('BPALM', 'fq_resistance_found'); assert.equal(e.outcome, 'modify'); assert.match(e.title, /BPaL/); assert.equal(e.ruleId, 'DR-EVT-FQ'); assert.equal(ev('BPALM', 'mfx_intolerant').outcome, 'modify');
  assert.equal(ev('BPAL', 'fq_resistance_found').outcome, 'continue'); for (const id of ['ORAL9', 'ORAL9_LZD', 'STREAM_ORAL', 'BLMZ']) assert.equal(ev(id, 'fq_resistance_found').outcome, 'stop_regimen', id);
  assert.equal(ev('BDLLFXC', 'fq_resistance_found').outcome, 'modify'); assert.equal(ev('BDLLFXC', 'fq_resistance_found', {}, { ...dr, cavity: true, smearGrade: '2+' }).outcome, 'stop_regimen'); assert.equal(ev('BDLLFXC', 'fq_resistance_found', {}, { dst: MDR }).outcome, 'needs_expert');
  assert.equal(ev('LONG', 'fq_resistance_found').outcome, 'needs_expert'); assert.equal(ev('ORAL9', 'mfx_intolerant').outcome, 'modify'); assert.equal(ev('BLLFXCZ', 'mfx_intolerant').outcome, 'not_covered'); assert.equal(ev('NEXT', 'fq_resistance_found').outcome, 'not_covered');
  // 痰塗片
  assert.equal(ev('ORAL9', 'smear_positive', { month: 4 }).outcome, 'modify'); assert.equal(ev('ORAL9', 'smear_positive', { month: 3 }).outcome, 'not_covered'); assert.equal(ev('ORAL9', 'smear_positive', { month: 7 }).outcome, 'not_covered');
  assert.equal(ev('STREAM_ORAL', 'smear_positive', { month: 4 }).outcome, 'modify'); assert.equal(ev('STREAM_ORAL', 'smear_positive', { month: 4 }).ruleId, 'DR-EVT-STREAM-EXT'); assert.equal(ev('BPALM', 'smear_positive', { month: 4 }).outcome, 'not_covered');
  // 痰培養：BPaL 第 4–6 個月兩處條文衝突
  for (const m of [4, 5, 6]) { e = ev('BPAL', 'culture_positive', { month: m }, { dst: { rmp: 'R', fq: 'R' }, ...full }); assert.equal(e.outcome, 'needs_expert'); assert.match(e.detail, /延長療程至 9 個月/); assert.match(e.detail, /治療失敗/); assert.equal(e.ruleId, 'DR-EVT-BPAL-EXT'); }
  assert.equal(ev('BPAL', 'culture_positive', { month: 7 }).outcome, 'stop_regimen'); assert.equal(ev('BPAL', 'culture_positive', { month: 3 }).outcome, 'not_covered');
  assert.equal(ev('BPALM', 'culture_positive', { month: 4 }).outcome, 'stop_regimen'); assert.equal(ev('BPALM', 'culture_positive', { month: 3 }).outcome, 'not_covered');
  assert.equal(ev('ORAL9', 'culture_positive', { month: 5 }).outcome, 'not_covered'); assert.equal(ev('ORAL9', 'culture_positive', { month: 6 }).outcome, 'stop_regimen'); assert.equal(ev('ORAL9', 'culture_positive', { month: 8 }).outcome, 'stop_regimen');
  assert.equal(ev('BDLLFXC', 'culture_positive', { month: 4 }).outcome, 'modify'); assert.equal(ev('BLMZ', 'culture_positive', { month: 6 }).outcome, 'needs_expert'); assert.equal(ev('LONG', 'culture_positive', { month: 8 }).outcome, 'not_covered'); assert.equal(ev('INDIA_PREXDR', 'culture_positive', { month: 4 }).outcome, 'modify');
  // 漏服
  for (const [d, out] of [[3, 'continue'], [7, 'continue'], [8, 'modify'], [14, 'modify'], [15, 'needs_expert']]) assert.equal(ev('BPALM', 'missed_doses', { days: d }).outcome, out, `BPaLM ${d}`);
  for (const [d, out] of [[6, 'continue'], [7, 'not_covered'], [8, 'modify'], [27, 'modify'], [28, 'stop_regimen']]) assert.equal(ev('BDLLFXC', 'missed_doses', { days: d }).outcome, out, `BDL ${d}`);
  assert.equal(ev('BLMZ', 'missed_doses', { days: 10 }).outcome, 'modify'); for (const id of ['ORAL9', 'LONG', 'STREAM_ORAL']) assert.equal(ev(id, 'missed_doses', { days: 10 }).outcome, 'not_covered', id); // 台灣指引未載
  // 藥物永久停用、新增抗藥
  assert.equal(ev('BPALM', 'drug_permanent_stop', { drug: 'BDQ' }).outcome, 'stop_regimen'); assert.equal(ev('BPALM', 'drug_permanent_stop', { drug: 'MFX' }).outcome, 'modify'); assert.equal(ev('BPALM', 'drug_permanent_stop', { drug: 'LZD' }).outcome, 'needs_expert');
  assert.equal(ev('BPALM', 'drug_permanent_stop', { drug: 'CS' }).outcome, 'not_covered'); assert.equal(ev('ORAL9', 'drug_permanent_stop', { drug: 'CFZ' }).outcome, 'stop_regimen'); assert.equal(ev('ORAL9', 'drug_permanent_stop', { drug: 'EMB' }).outcome, 'needs_expert');
  assert.equal(ev('BLMZ', 'drug_permanent_stop', { drug: 'PZA' }).outcome, 'modify'); assert.equal(ev('BLMZ', 'drug_permanent_stop', { drug: 'BDQ' }).outcome, 'stop_regimen'); assert.equal(ev('BDLLFXC', 'drug_permanent_stop', { drug: 'LFX' }, { dst: { rmp: 'R' }, ...full }).outcome, 'modify'); assert.equal(ev('BDLLFXC', 'drug_permanent_stop', { drug: 'DLM' }).outcome, 'stop_regimen');
  assert.equal(ev('LONG', 'drug_permanent_stop', { drug: 'CFZ' }).outcome, 'needs_expert'); assert.equal(ev('STREAM_CONTROL', 'drug_permanent_stop', { drug: 'KM' }).outcome, 'stop_regimen');
  assert.equal(ev('BPALM', 'new_resistance', { drug: 'BDQ' }).outcome, 'stop_regimen'); assert.equal(ev('BPALM', 'new_resistance', { drug: 'MFX' }).outcome, 'modify'); assert.equal(ev('ORAL9', 'new_resistance', { drug: 'CFZ' }).outcome, 'stop_regimen'); assert.equal(ev('ORAL9', 'new_resistance', { drug: 'PZA' }).outcome, 'needs_expert');
  assert.equal(ev('BLMZ', 'new_resistance', { drug: 'PZA' }).outcome, 'modify'); assert.equal(ev('BLMZ', 'new_resistance', { drug: 'LZD' }).outcome, 'stop_regimen'); assert.equal(ev('LONG', 'new_resistance', { drug: 'LZD' }).outcome, 'needs_expert'); assert.equal(ev('BPALM', 'new_resistance', { drug: 'EMB' }).outcome, 'not_covered');
  // 懷孕
  for (const id of ['BPALM', 'BPAL', 'BPALC', 'STREAM_ORAL']) assert.equal(ev(id, 'pregnancy').outcome, 'stop_regimen', id);
  assert.equal(ev('ORAL9', 'pregnancy').outcome, 'modify'); assert.equal(ev('ORAL9_LZD', 'pregnancy').outcome, 'continue'); assert.equal(ev('LONG', 'pregnancy').outcome, 'modify'); assert.equal(ev('BLMZ', 'pregnancy').outcome, 'continue'); assert.equal(ev('NEXT', 'pregnancy').outcome, 'not_covered');
  // 共通欄位
  for (const type of E.DR_EVENT_TYPES) for (const id of D.DR_REGIMEN_ORDER) {
    e = ev(id, type, { days: 20, week: 12, month: 5, doseMg: 300, drug: 'CFZ' });
    assert.ok(['continue', 'modify', 'stop_regimen', 'needs_expert', 'not_covered'].includes(e.outcome)); assert.ok(e.title && e.detail && Array.isArray(e.actions) && e.actions.length && e.cite && E.RULES[e.ruleId]);
    assert.equal(e.outcomeLabel, E.DR_OUTCOME_LABEL[e.outcome]); if (e.outcome === 'not_covered') assert.equal(e.ruleId, 'DR-EVT-NONE');
    assert.ok(!e.alerts.some((a) => a.level === 'success')); if (e.outcome === 'continue') assert.ok(!e.alerts.some((a) => a.level === 'danger'));
  }
});

/* ------------------------------------------------------------------ */
test('DR 隨機輸入之不變量（處方建議、檢核、事件）', () => {
  const rnd = mulberry32(20261225), pick = (a) => a[Math.floor(rnd() * a.length)], tri = () => pick([true, false, undefined]);
  const sites = Object.keys(E.DR_SITE_LABEL);
  const CAP = (cx, l) => { // 各來源上限之最高者（每日量）：絕不超過
    const w = cx.weightKg, adultP = cx.ageYears >= 18; const who = D.WHO_ANNEX1[l.drug];
    const t = (adultP ? D.TW_TABLE_12_1 : D.TW_TABLE_13_2).find((x) => x.drug === (adultP && l.drug === 'TRD' ? 'CS' : adultP && l.drug === 'SM' ? 'AMK' : l.drug));
    return Math.max(who ? who.maxMg : 0, t ? t.maxMg * (t.perDose ? D.DR_FREQ[t.frequency].perDay : (l.drug === 'IPM' || l.drug === 'MPM') && adultP ? 2 : 1) : 0, l.drug === 'KM' ? 1000 : 0, l.drug === 'INH' ? 900 : 0, w * 0 );
  };
  for (let i = 0; i < 700; i += 1) {
    const age = pick([0.2, 0.5, 1, 2, 4, 5, 7, 10, 13, 14, 14.5, 16, 17, 18, 30, 45, 60, 61, 80]);
    const w = age < 1 ? pick([2.5, 3, 4, 6, 8]) : age < 6 ? pick([9, 12, 15.9, 16, 22]) : age < 14 ? pick([18, 24, 30, 36, 45]) : pick([28, 33, 40, 46, 50, 55, 60, 69.9, 70, 90]);
    const p = { ageYears: age, weightKg: w, weightConfirmed: true, sex: pick(['M', 'F']), renal: pick(['normal', 'normal', 'normal', 'hemodialysis', 'ccr_lt30', 'unknown']), heightCm: rnd() < 0.5 ? undefined : pick([60, 110, 150, 170, 185]) };
    if (p.sex === 'F' && age >= 14 && age < 50) { if (rnd() < 0.2) p.pregnant = true; else if (rnd() < 0.15) p.breastfeeding = true; }
    if (rnd() < 0.15) p.hiv = { positive: true, art: pick(['efv', 'dtg', 'pi_ritonavir']), cd4: pick([50, 300]) };
    if (rnd() < 0.25) p.conditions = pick([{ psychiatric: true }, { hearingImpairment: true }, { chronicLiverDisease: true }, { myastheniaGravis: true }, { epilepsy: true }, { alcoholism: true }]);
    const dst = { rmp: 'R' }; for (const k of D.DR_DST_KEYS.slice(1)) if (rnd() < 0.35) dst[k] = pick(['R', 'S', 'S', 'U']);
    const dr = { dst, site: pick([...sites, 'pulmonary', 'pulmonary', 'pulmonary']), cavity: tri(), extensive: tri(), smearGrade: pick(E.DR_SMEAR_GRADES), inhMutation: pick(['inhA', 'katG', 'both', 'none', 'unknown']), priorFailure: tri() };
    dr.bilateralCavities = dr.cavity === false ? pick([false, undefined]) : tri();
    if (rnd() < 0.4) { dr.priorExposure = {}; for (const k of ['BDQ', 'LZD', 'Pa', 'DLM', 'CFZ', 'fq', 'PTO']) if (rnd() < 0.3) dr.priorExposure[k] = rnd() < 0.5; }
    if (rnd() < 0.3) dr.intolerant = [pick(D.DR_DRUG_CODES), pick(D.DR_DRUG_CODES)];
    if (rnd() < 0.6) dr.labs = { hb: pick([7, 9, 13, undefined]), plt: pick([60, 120, 250, undefined]), anc: pick([500, 2000, undefined]), qtcMs: pick([420, 510, undefined]), altUln: pick([1, 4, undefined]) };
    if (rnd() < 0.5) dr.neuropathyGrade = pick([0, 1, 3]); if (rnd() < 0.2) dr.cardiacRisk = true;
    if (rnd() < 0.3) dr.comeds = { [pick(['efavirenz', 'ritonavirOrCobi', 'azole', 'ssriOrMaoi', 'otherQtDrugs', 'cyp3aInducer'])]: true };
    const tag = JSON.stringify({ p, dr });
    const r = rec(p, dr);
    assert.equal(r.ok, true, tag); assert.ok(r.options.length === 15 && r.preferred.every((id) => opt(r, id).status === 'eligible' && !opt(r, id).research), tag);
    const intol = new Set((dr.intolerant || []).map(E.normalizeDrDrugCode));
    for (const o of r.options) {
      assert.ok(E.DR_STATUS_LABEL[o.status] && o.source && o.sourceNote && Array.isArray(o.criteria) && o.criteria.length, `${o.id} ${tag}`);
      for (const c of o.criteria) { assert.ok(['pass', 'fail', 'unknown', 'caution'].includes(c.result) && c.detail && c.cite && c.cite.ref && E.RULES[c.ruleId] && ['TW', 'WHO', 'TOOL'].includes(c.source), `${o.id}.${c.id} ${tag}`); }
      if (o.criteria.some((c) => c.result === 'fail')) assert.ok(['excluded', 'reference_only'].includes(o.status), `${o.id} ${tag}`);
      if (o.status === 'eligible') assert.ok(!o.criteria.some((c) => c.result === 'fail' || (c.result === 'unknown' && c.required)), `${o.id} ${tag}`);
      if (o.source === 'WHO') assert.match(o.sourceNote, /WHO/);
      for (const l of lines(o)) {
        const where = `${o.id} ${l.drug} ${tag}`;
        assert.ok(l.name && l.role && l.doseText && l.basis && l.basis.cite && l.basis.cite.ref && ['TW', 'WHO', 'TOOL'].includes(l.basis.source) && l.availability && E.DR_AVAIL_LABEL[l.availability.status], where);
        const k = D.DR_DRUGS[l.drug].dstKey;
        if (k && dst[k] === 'R') assert.equal(l.doseMg, null, `抗藥之藥物不得有劑量 ${where}`);
        if (intol.has(l.drug)) assert.equal(l.doseMg, null, `無法使用之藥物不得有劑量 ${where}`);
        if (o.status === 'excluded') assert.equal(l.doseMg, null, `不適用之處方不得有劑量 ${where}`);
        if (w < 3) assert.equal(l.doseMg, null, where);
        if (l.doseMg != null) {
          assert.ok(l.doseMg > 0 && l.frequency && D.DR_FREQ[l.frequency], where);
          const perDay = l.split ? l.dailyMg : l.doseMg * D.DR_FREQ[l.frequency].perDay; const cap = CAP(p, l);
          assert.ok(cap > 0 && perDay <= cap + 1e-9, `每日 ${perDay} mg 超過上限 ${cap} ${where}`);
          for (const s of l.schedule || []) assert.ok(s.doseMg * D.DR_FREQ[s.frequency].perDay <= cap + 1e-9, where);
          if (!D.DR_DRUGS[l.drug].injectable) assert.ok(l.needsCompounding === !l.tablets, where);
          if (l.tablets && !l.split && !l.tablets.parts && !l.schedule) assert.ok(Math.abs(l.tablets.strengthMg * l.tablets.count - l.doseMg) < 1e-9 && D.DR_AVAILABILITY[l.drug].strengths.includes(l.tablets.strengthMg), where);
          if (l.tablets && !Number.isInteger(l.tablets.count)) assert.ok(D.DR_DRUGS[l.drug].halfOk, `不可剝半 ${where}`);
        } else assert.ok(l.noDoseReason, where);
        for (const a of l.alt) assert.ok(a.source && a.cite && a.note, where);
        if (D.DR_DRUGS[l.drug].aminoglycoside && (p.pregnant || p.renal === 'ccr_lt30' || p.renal === 'hemodialysis')) assert.equal(l.doseMg, null, where);
      }
      // 懷孕、哺乳、未滿 14 歲：含 Pa 之處方不得為適用
      if ((p.pregnant || p.breastfeeding || age < 14) && lines(o).some((l) => l.drug === 'Pa')) assert.notEqual(o.status, 'eligible', `${o.id} ${tag}`);
      if (o.id === 'LONG') { assert.equal(o.status, 'eligible'); assert.ok(o.build.needFromC === Math.max(0, 4 - o.build.effectiveCount) && (o.build.needFromC === 0 || o.build.expertSelect), tag); assert.ok(o.phases[0].drugs.every((l) => ['A', 'B'].includes(D.DR_DRUGS[l.drug].group)), tag); }
      if (o.alerts.some((a) => a.level === 'danger')) assert.ok(!o.alerts.some((a) => a.level === 'success'));
    }
    // 檢核：以某一處方之劑量（部分擾動）送審
    const o = pick(r.options); const items = [];
    for (const l of o.phases[0].drugs) { if (rnd() < 0.1 || items.some((x) => x.drug === l.drug)) continue; let mg = l.doseMg || pick([100, 300, 600]); let f = l.frequency || 'daily'; if (rnd() < 0.2) mg *= pick([0.5, 2, 3]); if (rnd() < 0.1) f = pick(['daily', 'tiw', 'bid']); items.push({ drug: l.drug, doseMg: mg, frequency: f, ...(f === 'am_pm' ? { pmDoseMg: l.split ? l.split.pmMg : mg } : {}) }); }
    if (rnd() < 0.2) { const x = pick([...D.DR_DRUG_CODES, 'ETO']); if (!items.some((y) => y.drug === E.normalizeDrDrugCode(x))) items.push({ drug: x, doseMg: pick([250, 500, 1000]), frequency: 'daily' }); }
    if (items.length) {
      const a = aud(p, dr, { regimenId: pick(['auto', 'auto', o.id]), items, weekOfTreatment: pick([undefined, 1, 3, 9, 10, 20, 30, 60]), plannedTotalWeeks: pick([undefined, 20, 26, 39, 80, 120]), bdqScheme: pick([undefined, 'daily', 'loading_tiw']) });
      assert.equal(a.ok, true, tag); assert.equal(a.verdict, a.findings.some((f) => f.level === 'danger') ? 'fail' : a.findings.some((f) => f.level === 'warning') ? 'caution' : 'pass');
      assert.match(a.verdictQualifier, /抗藥性結核病處方應由 TMTC 團隊決定；本結果僅為逐項比對/); assert.equal(a.comparison.length, items.length);
      for (const it of items) { const c = E.normalizeDrDrugCode(it.drug), k = D.DR_DRUGS[c].dstKey; if ((k && dst[k] === 'R') || intol.has(c)) assert.equal(a.verdict, 'fail', `抗藥或無法使用之藥物須判為不符 ${tag}`); }
      if ((p.pregnant || p.breastfeeding || age < 14) && items.some((x) => x.drug === 'Pa')) assert.equal(a.verdict, 'fail', tag);
    }
    evt(p, dr, { regimenId: pick(D.DR_REGIMEN_ORDER), type: pick(E.DR_EVENT_TYPES), days: pick([3, 10, 14, 20, 56, 70]), week: pick([4, 9, 12, 20]), month: pick([2, 4, 5, 6, 7]), doseMg: pick([300, 450]), drug: pick(D.DR_DRUG_CODES), duringLoading: pick([undefined, true, false]) });
  }
});

test('DR 驗收後修正：同類藥物、哺乳、影像未提供、標準處方之 QT 提醒、藥物中斷事件', () => {
  const dr = { dst: MDR, ...full }, p = A(60);
  // 1. cycloserine／terizidone 為表 12-1 之同一項：其一無法使用即兩者皆不可用、不計為有效藥
  for (const x of ['CS', 'TRD']) {
    const o = opt(rec(p, { dst: { rmp: 'R', fq: 'R' }, ...full, intolerant: [x] }), 'LONG');
    assert.equal(o.build.effectiveCount, 3, x); assert.equal(o.build.needFromC, 1); assert.equal(o.build.expertSelect, true);
    assert.ok(!o.phases[0].drugs.some((l) => ['CS', 'TRD'].includes(l.drug)), x);
    for (const it of o.build.groupB.flatMap((g) => g.items).filter((i) => ['CS', 'TRD'].includes(i.drug))) { assert.equal(it.usable, false); assert.equal(it.effective, false); }
    const a = aud(p, { ...dr, intolerant: [x] }, { regimenId: 'LONG', items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LZD', doseMg: 600 }, { drug: 'LFX', doseMg: 1000 }, { drug: x === 'CS' ? 'TRD' : 'CS', doseMg: 750 }] });
    assert.equal(a.verdict, 'fail'); assert.match(finding(a, 'DR_AUD_INTOLERANT_DRUG').detail, /同一項/);
  }
  assert.equal(opt(rec(p, { dst: { rmp: 'R', fq: 'R', cs: 'R' }, ...full }), 'LONG').build.effectiveCount, 3); // 藥敏抗藥亦同
  assert.equal(opt(rec(p, { dst: { rmp: 'R', fq: 'S' }, ...full, intolerant: ['CS']}), 'LONG').build.effectiveCount, 4);
  // 2. 哺乳：9 個月全口服處方僅 LZD 替換之變體適用（WHO；排除條件取聯集）
  const bf = rec(A(60, { sex: 'F', ageYears: 30, breastfeeding: true }), dr);
  assert.equal(opt(bf, 'ORAL9').status, 'excluded'); const c = crit(opt(bf, 'ORAL9'), 'pregnancy'); assert.equal(c.result, 'fail'); assert.equal(c.source, 'WHO'); assert.equal(c.cite.quote, 'Only Lzd variation');
  assert.equal(opt(bf, 'ORAL9_LZD').status, 'eligible'); assert.ok(!bf.preferred.includes('ORAL9') && bf.preferred.includes('ORAL9_LZD'));
  assert.ok(lines(opt(bf, 'ORAL9')).every((l) => l.doseMg == null));
  // 3. 影像（空洞）資料未提供：嚴重肺結核為 9 個月全口服處方之排除條件 → 需補資料；BPaLM 不受影響
  for (const x of [{ cavity: undefined, bilateralCavities: undefined }, { cavity: true, bilateralCavities: undefined }]) {
    const r = rec(p, { ...dr, ...x });
    for (const id of ['ORAL9', 'ORAL9_LZD']) { assert.equal(opt(r, id).status, 'needs_info', id); assert.equal(crit(opt(r, id), 'severe_ptb').result, 'unknown'); assert.equal(crit(opt(r, id), 'severe_ptb').required, true); }
    assert.equal(opt(r, 'BPALM').status, 'eligible'); assert.equal(opt(r, 'BLMZ').status, 'eligible'); assert.ok(!r.preferred.includes('ORAL9'));
  }
  assert.equal(opt(rec(p, { ...dr, cavity: false, bilateralCavities: undefined }), 'ORAL9').status, 'eligible'); // 無空洞即可判定
  // 4. 檢核：正確之標準處方，其組成本身之延長 QT 藥物僅為提醒 → 符合；另有風險時才列為需注意
  const rx = { regimenId: 'auto', weekOfTreatment: 4, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: 600 }, { drug: 'MFX', doseMg: 400 }] };
  let a = aud(p, dr, rx); assert.equal(a.verdict, 'pass'); assert.equal(finding(a, 'DR_AUD_QT_MONITOR').level, 'info');
  for (const extra of [{ cardiacRisk: true }, { comeds: { otherQtDrugs: true } }]) { a = aud(p, { ...dr, ...extra }, rx); assert.equal(finding(a, 'DR_AUD_QT_MONITOR').level, 'warning', JSON.stringify(extra)); assert.equal(a.verdict, 'caution'); }
  a = aud(p, { ...dr, labs: { ...full.labs, qtcMs: 510 } }, rx); assert.equal(a.verdict, 'fail'); assert.equal(finding(a, 'DR_AUD_QT_MONITOR').level, 'warning');
  a = aud(p, dr, { ...rx, regimenId: 'BPALM', items: [...rx.items, { drug: 'CFZ', doseMg: 100 }] }); assert.equal(finding(a, 'DR_AUD_QT_MONITOR').level, 'warning'); // 處方外之延長 QT 藥物
  a = aud(p, dr, { regimenId: 'LONG', weekOfTreatment: 4, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LZD', doseMg: 600 }, { drug: 'LFX', doseMg: 1000 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'CS', doseMg: 750 }] }); assert.equal(finding(a, 'DR_AUD_QT_MONITOR').level, 'warning'); // 個人化處方
  // 5. 療程事件：藥物中斷、別名、未收載之事件類型
  const ev = (x) => evt(p, dr, x);
  for (const days of [5, 20, 60]) { const e1 = ev({ regimenId: 'ORAL9', type: 'drug_interruption', drug: 'BDQ', days }), e2 = ev({ regimenId: 'ORAL9', type: 'bdq_interruption', days }); assert.equal(e1.outcome, e2.outcome); assert.equal(e1.title, e2.title); assert.equal(e1.type, 'bdq_interruption'); }
  for (const [id, drug] of [['LONG', 'DLM'], ['BPALM', 'LZD'], ['ORAL9', 'CFZ']]) { const e = ev({ regimenId: id, type: 'drug_interruption', drug, days: 10 }); assert.equal(e.ok, true); assert.equal(e.outcome, 'not_covered'); assert.equal(e.ruleId, 'DR-EVT-NONE'); assert.match(e.detail, /未規定/); }
  assert.equal(E.drTbCourseEvent(p, dr, { regimenId: 'LONG', type: 'drug_interruption', drug: 'DLM' }).ok, false); assert.equal(E.drTbCourseEvent(p, dr, { regimenId: 'LONG', type: 'drug_interruption', days: 5 }).ok, false);
  const al = ev({ regimenId: 'BPALM', type: 'fq_resistance' }), fu = ev({ regimenId: 'BPALM', type: 'fq_resistance_found' }); assert.equal(al.outcome, fu.outcome); assert.equal(al.title, fu.title); assert.equal(al.type, 'fq_resistance_found');
  for (const t of ['hospitalised', 'toString', '__proto__', 'NaN']) { const e = ev({ regimenId: 'BPALM', type: t }); assert.equal(e.ok, true); assert.equal(e.outcome, 'not_covered'); assert.equal(e.ruleId, 'DR-EVT-NONE'); assert.equal(e.type, 'unknown'); }
  for (const t of [undefined, null, 5, '', '  ', {}]) assert.equal(E.drTbCourseEvent(p, dr, { regimenId: 'BPALM', type: t }).ok, false);
});

test('DR 逐格查核後修正（11 項）', () => {
  const dr = { dst: MDR, ...full }, p = A(60);
  // 1. linezolid：WHO Annex 1 每日上限 1.2 g；1200 mg 為需注意、超過 1200 mg 才為不符
  assert.equal(D.WHO_ANNEX1.LZD.maxMg, 1200); assert.equal(D.WHO_ANNEX1.LZD.cite.quote, 'Adults: 600 mg, once daily, upper daily dose is 1.2 g.');
  const lz = (mg) => aud(p, dr, { regimenId: 'BPALM', weekOfTreatment: 4, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: mg }, { drug: 'MFX', doseMg: 400 }] });
  let f = lz(1200).findings.find((x) => x.drug === 'LZD'); assert.equal(f.level, 'warning'); assert.match(f.detail, /1\.2 g/); assert.ok(!/上限為 600 mg/.test(f.detail));
  f = lz(1250).findings.find((x) => x.drug === 'LZD'); assert.equal(f.level, 'danger'); assert.match(f.detail, /1\.2 g/); assert.equal(lz(1250).verdict, 'fail'); assert.equal(lz(1200).verdict, 'caution');
  // 2. streptomycin 之腎功能不全替代給法：12–18 mg/kg（6.1.5），KM／AMK 為 12–15（6.2.2）
  const rl = opt(rec(A(60, { renal: 'ccr_lt30' }), { dst: { ...MDR, amk: 'S', sm: 'S' }, ...full }), 'STREAM_CONTROL');
  assert.match(line(rl, 'KM').alt.find((a) => a.frequency === 'biw_tiw').note, /12–15 mg\/kg.*720–900 mg/);
  assert.deepEqual(D.TW_CH6_ADULT.AG_RENAL_SM.mgPerKg, [12, 18]); assert.equal(D.TW_CH6_ADULT.AG_RENAL_SM.cite.ref, '6.1.5 2-5'); assert.deepEqual(D.TW_CH6_ADULT.AG_RENAL.mgPerKg, [12, 15]);
  let a = aud(A(60, { renal: 'ccr_lt30' }), dr, { regimenId: 'LONG', items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LZD', doseMg: 600 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'SM', doseMg: 750, frequency: 'tiw' }, { drug: 'AMK', doseMg: 750, frequency: 'tiw' }] });
  const ag = a.findings.filter((x) => x.code === 'DR_AUD_AG_RENAL'); assert.match(ag.find((x) => x.drug === 'SM').detail, /12-18/); assert.match(ag.find((x) => x.drug === 'AMK').detail, /12-15/);
  // 3. A18：「1215」為文字擷取之瑕疵
  const a18 = E.DR_LIMITATIONS.find((l) => l.code === 'A18'); assert.match(a18.statement, /文字擷取/); assert.ok(!/讀為/.test(a18.handling));
  // 4. 台灣指引對 INH／EMB／PZA 之懷孕與 INH 之腎功能有明文
  for (const d of ['INH', 'EMB', 'PZA']) { assert.equal(D.DR_PREGNANCY[d].tw.avoid, 'no'); assert.equal(D.DR_PREGNANCY[d].tw.cite.quote, '孕婦可以使用'); }
  const pg = opt(rec(A(60, { sex: 'F', ageYears: 30, pregnant: true }), dr), 'ORAL9_LZD');
  for (const d of ['INH', 'EMB', 'PZA']) { const w = line(pg, d).warnings.find((x) => x.code === 'DR_PREGNANCY_TW'); assert.ok(w, d); assert.equal(w.source, 'TW'); assert.equal(w.level, 'info'); assert.match(w.detail, /孕婦可以使用/); assert.ok(!line(pg, d).warnings.some((x) => x.code === 'DR_PREGNANCY_WHO')); }
  const ri = line(opt(rec(A(60, { renal: 'hemodialysis' }), dr), 'ORAL9'), 'INH'); assert.equal(ri.renal.source, 'TW'); assert.equal(ri.renal.adjusted, false); assert.match(ri.renal.text, /不需調整劑量/); assert.equal(ri.doseMg, 600);
  // 5. BMI 以未四捨五入之值與 17 比較：46.2 kg／165 cm＝16.97
  const b = rec(A(46.2, { heightCm: 165 }), dr); assert.equal(b.bmi, 17); assert.equal(opt(b, 'BPALM').status, 'excluded'); assert.equal(crit(opt(b, 'BPALM'), 'lzd_avoid').result, 'fail'); assert.match(crit(opt(b, 'BPALM'), 'lzd_avoid').detail, /16\.97/);
  assert.equal(opt(rec(A(46.3, { heightCm: 165 }), dr), 'BPALM').status, 'eligible'); // 17.006
  assert.equal(cLine(opt(b, 'LONG'), 'EMB') && opt(b, 'LONG').build.groupA.flatMap((g) => g.items).find((i) => i.drug === 'LZD').usable, false);
  // 6. 引文與頁碼
  assert.match(D.DR_REGIMENS.BPALC.cite.quote, /\(see remarks\) rather than the BPaL regimen \(NEW\)\.$/); assert.ok(!/600 mg/.test(D.DR_REGIMENS.BDLLFXC.cite.quote)); assert.match(D.DR_REGIMENS.BDLLFXC.cite.quote, /\(UPDATED\)\.$/);
  let e = evt(p, dr, { regimenId: 'BPALM', type: 'lzd_permanent_stop', week: 12 }); assert.equal(e.cite.ref, 'Table 2.4.2（p. 83）'); assert.match(e.detail, /GL26 p\. 91/);
  // 7. BPaLM／BPaL 漏服：並列 GL26 p. 91 之寫法
  for (const days of [3, 10, 20]) { e = evt(p, dr, { regimenId: 'BPALM', type: 'missed_doses', days }); assert.match(e.detail, /p\. 91/); assert.match(e.detail, /兩處不一致/); assert.equal(e.alsoCite.doc, 'GL26'); }
  e = evt(p, dr, { regimenId: 'BPALM', type: 'missed_doses', days: 3 }); assert.equal(e.outcome, 'continue'); assert.ok(e.actions.some((x) => /專家/.test(x)));
  assert.ok(E.DR_LIMITATIONS.some((l) => l.code === 'V1')); assert.ok(!('alsoCite' in evt(p, dr, { regimenId: 'BDLLFXC', type: 'missed_doses', days: 10 })));
  // 8. WHO Annex 4 註 e：16–<24 kg 之 linezolid 替代取量；重症定義之分子檢測等同結果列入限制
  const kd = { dst: { rmp: 'R', fq: 'S' }, ...mild };
  for (const w of [16, 23.9]) { const l = line(opt(rec(child(5, w, { renal: 'normal' }), kd), 'BDLLFXC'), 'LZD'); assert.equal(l.doseMg, 300); const al = l.alt.find((x) => x.doseMg === 240); assert.ok(al && al.source === 'WHO' && /註 e/.test(al.note)); assert.ok(l.warnings.some((x) => x.code === 'DR_LZD_FOOTNOTE_E')); }
  for (const [age, w] of [[3, 15.9], [8, 24]]) assert.ok(!line(opt(rec(child(age, w, { renal: 'normal' }), kd), 'BDLLFXC'), 'LZD').alt.some((x) => x.doseMg === 240));
  assert.ok(E.DR_LIMITATIONS.some((l) => l.code === 'V2' && /molecular/.test(l.statement))); assert.ok(rec(p, dr).limitations.includes('V2'));
  // 9. 14 歲以上而未滿 30 kg：含 pretomanid 之處方加註（不排除）
  const lt = rec(child(15, 24, { renal: 'normal' }), dr), ob = opt(lt, 'BPALM');
  assert.equal(ob.status, 'eligible'); assert.equal(crit(ob, 'pa_weight').result, 'caution'); assert.equal(crit(ob, 'pa_weight').source, 'WHO'); assert.equal(ob.alerts.find((x) => x.code === 'DR_PA_UNDER_30KG').level, 'warning'); assert.ok(lt.limitations.includes('V3'));
  assert.ok(!crit(opt(rec(child(15, 30, { renal: 'normal' }), dr), 'BPALM'), 'pa_weight')); assert.ok(!crit(opt(lt, 'ORAL9'), 'pa_weight'));
  assert.equal(crit(opt(rec(child(15, 29.9, { renal: 'normal' }), { dst: { rmp: 'R', fq: 'R' }, ...full }), 'BPAL'), 'pa_weight').result, 'caution');
  a = aud(child(15, 24, { renal: 'normal' }), dr, { regimenId: 'BPALM', weekOfTreatment: 4, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: 600 }, { drug: 'MFX', doseMg: 400 }] }); assert.equal(finding(a, 'DR_AUD_PA_UNDER_30KG').level, 'warning');
  // 10. delamanid 早 50 mg、晚 25 mg：頻率代碼 am_pm，每日總量 75 mg；檢核以每日總量比對
  const kid = child(5, 18, { renal: 'normal' }), dl = line(opt(rec(kid, kd), 'BDLLFXC'), 'DLM');
  assert.equal(dl.frequency, 'am_pm'); assert.equal(dl.frequencyLabel, '早晚各 1 次（劑量不同）'); assert.equal(E.DR_FREQ_LABEL.am_pm, dl.frequencyLabel); assert.equal(dl.doseMg, 50); assert.deepEqual(dl.split, { amMg: 50, pmMg: 25 }); assert.equal(dl.dailyMg, 75); assert.match(dl.doseText, /早 50 mg、晚 25 mg（每日共 75 mg）/);
  assert.equal(line(opt(rec(child(8, 29.9, { renal: 'normal' }), kd), 'BDLLFXC'), 'DLM').frequency, 'am_pm'); assert.equal(line(opt(rec(child(9, 30, { renal: 'normal' }), kd), 'BDLLFXC'), 'DLM').frequency, 'bid');
  const drx = (item) => { const r = aud(kid, kd, { regimenId: 'LONG', items: [{ drug: 'BDQ', doseMg: 100, frequency: 'tiw' }, { drug: 'LZD', doseMg: 300 }, { drug: 'LFX', doseMg: 300 }, { drug: 'CFZ', doseMg: 100, frequency: 'tiw' }, item] }); return { r, c: r.comparison.find((x) => x.drug === 'DLM'), f: r.findings.filter((x) => x.drug === 'DLM' && x.ruleId === 'DR-AUD-DOSE') }; };
  let d1 = drx({ drug: 'DLM', doseMg: 50, pmDoseMg: 25, frequency: 'am_pm' }); assert.deepEqual(d1.f, []); assert.match(d1.c.prescribed, /早 50 mg、晚 25 mg（每日共 75 mg）/);
  d1 = drx({ drug: 'DLM', doseMg: 75, frequency: 'daily' }); assert.deepEqual(d1.f, []);
  d1 = drx({ drug: 'DLM', doseMg: 50, frequency: 'bid' }); assert.equal(d1.f[0].code, 'DR_AUD_DOSE_HIGH'); assert.equal(d1.f[0].level, 'warning'); // 每日 100 mg：高於此體重分級之 75 mg，但未超過表 13-2 之每日上限
  d1 = drx({ drug: 'DLM', doseMg: 25, pmDoseMg: 25, frequency: 'am_pm' }); assert.equal(d1.f[0].code, 'DR_AUD_DOSE_LOW');
  assert.equal(E.auditDrTbPrescription(kid, kd, { items: [{ drug: 'DLM', doseMg: 50, frequency: 'am_pm' }] }).ok, false);
  // 11. 表 13-2 之範圍文字不出現「690–690」；輸出值高於 mg/kg 上緣時明示
  const lf = line(opt(rec(child(13, 46, { renal: 'normal' }), { dst: MDR, ...mild }), 'ORAL9'), 'LFX');
  assert.equal(lf.doseMg, 750); assert.ok(!/(\d+)–\1 mg/.test(JSON.stringify(lf))); const cw = lf.warnings.filter((x) => x.code === 'DR_DOSE_SOURCES_DIFFER'); assert.ok(cw.some((x) => /高於同表以 mg\/kg 計算之上緣/.test(x.detail) && /690 mg/.test(x.detail)));
});

test('DR 可得性、ATS 補充參考、畫面所需匯出、限制文件', async () => {
  const dr = { dst: MDR, ...full }, p = A(60);
  // A. 可得性：PAS、藥證狀態、專案進口之取得管道、clofazimine 軟膠囊
  const AV = E.DR_AVAILABILITY;
  assert.equal(AV.PAS.status, 'uncertain'); assert.match(AV.PAS.note, /表 6-5 仍列/); assert.match(AV.PAS.note, /2026-12-14/); assert.match(AV.PAS.access, /確認是否仍可供應/); assert.equal(AV.PAS.cdc.date, '2026-12-14');
  // 藥證狀態由食藥署許可證資料集推得：licensed＝有未註銷之許可證；project_import／none＝無
  const LC = E.DR_LICENCES, DS = E.DR_LICENCE_DATASET; assert.equal(DS.fileDate, '2026-12-22'); assert.match(DS.url, /^https:\/\/data\.fda\.gov\.tw\//);
  assert.deepEqual(Object.keys(LC).sort(), Object.keys(AV).sort());
  for (const [d, a] of Object.entries(AV)) {
    const act = LC[d].active; assert.deepEqual([...a.licenceNos], act.map((x) => x.licenceNo), d); assert.ok(a.licenceSummary.includes(DS.fileDate), d);
    assert.equal(a.licence, act.length ? 'licensed' : a.status === 'project_import' ? 'project_import' : 'none', d);
    for (const x of act) { assert.match(x.licenceNo, /字第\d{6}號$/, d); assert.ok(x.nameZh && x.form && x.holder && /^\d{4}-\d{2}-\d{2}$/.test(x.validUntil), x.licenceNo); assert.equal(x.expired, x.validUntil < DS.fileDate); if (x.expired) assert.ok(a.licenceSummary.includes(x.licenceNo), `${d} 過期未註銷者須列出`); }
    if (!act.length) { assert.match(a.licenceSummary, /無未註銷之許可證/); assert.equal(LC[d].cancelled.length, Math.min(5, LC[d].cancelledCount)); } else assert.equal(LC[d].cancelled.length, 0);
  }
  for (const d of ['BDQ', 'LFX', 'MFX', 'CS', 'LZD', 'AMK', 'SM', 'MPM', 'IPM', 'AMX_CLV', 'EMB', 'PZA', 'INH', 'KM', 'PTO', 'PAS']) assert.equal(AV[d].licence, 'licensed', d);
  for (const d of ['DLM', 'Pa', 'CFZ', 'TRD']) { assert.equal(AV[d].licence, 'project_import', d); assert.equal(AV[d].status, 'project_import'); }
  assert.equal(AV.ETO.licence, 'none'); assert.equal(LC.DLM.cancelledCount, 0); assert.equal(LC.Pa.cancelledCount, 0);
  assert.deepEqual(LC.BDQ.active.map((x) => x.strengthText).sort(), ['100 mg', '20 mg']); assert.ok(LC.LFX.active.some((x) => x.strengthText === '750 mg' && !x.expired)); assert.ok(LC.LZD.active.every((x) => x.strengthText === '600 mg' && !x.tbIndication));
  for (const d of ['KM', 'PTO']) { assert.equal(AV[d].status, 'project_import'); assert.match(AV[d].note, /不作推論/); assert.match(AV[d].access, /須依實際產品/); }
  assert.ok(LC.PTO.active.some((x) => x.licenceNo === '衛署藥製字第047909號' && x.expired)); assert.match(AV.PAS.note, /500 mg 膜衣錠與顆粒劑/); assert.ok(LC.PAS.active.every((x) => x.strengthText == null || x.strengthText === '500 mg'));
  assert.deepEqual(Object.fromEntries(Object.entries(LC).map(([d, v]) => [d, v.active.filter((x) => x.expired).length]).filter(([, n]) => n)), { LFX: 3, PAS: 2, PTO: 1, IPM: 1, AMX_CLV: 1 }, '限制 AV-2 所述之逾期未註銷張數須與資料一致');
  assert.deepEqual(Object.keys(LC).filter((d) => LC[d].active.length && !LC[d].active.some((x) => x.tbIndication)).sort(), ['AMK', 'AMX_CLV', 'IPM', 'LFX', 'LZD', 'MFX', 'MPM']); assert.equal(LC.KM.active.length, 11);
  // 健保品項（僅供參考）：nhi 物件由 drtb-nhi.js 推得，不影響可得性狀態
  const NH = E.DR_NHI, ND = E.DR_NHI_DATASET; assert.equal(ND.rId, 'A21030000I-E41001-001'); assert.deepEqual(Object.keys(NH).sort(), Object.keys(AV).sort()); assert.match(E.DR_NHI_CAVEAT, /不代表可依健保給付用於結核病/); assert.match(E.DR_NHI_CAVEAT, /內容未查證/);
  for (const [d, a] of Object.entries(AV)) {
    const n = a.nhi, it = NH[d].items; assert.equal(n.listed, it.length > 0, d); assert.equal(n.itemCount, it.length); assert.equal(n.zeroPriceCount, NH[d].zeroPriceCount); assert.ok(n.summary.includes(ND.asOf), d);
    assert.equal(n.strengths.reduce((t, g) => t + g.count, 0), it.length, d); for (const g of n.strengths) assert.ok(g.min > 0 && g.min <= g.max, d);
    assert.deepEqual([...n.chapters].sort(), [...new Set(it.flatMap((x) => x.chapters))].sort(), d); if (n.chapters.length) assert.match(n.summary, /條文內容未查證/, d);
    for (const x of it) { assert.ok(x.price > 0 && x.code && x.ingredient && x.form && x.validFrom <= ND.asOf && (x.validTo == null || x.validTo >= ND.asOf), x.code); assert.ok(E.DR_NHI_LICENCE_STATE_LABEL[x.licenceState], x.code); if (x.licenceState === 'active' || x.licenceState === 'expired') assert.ok(LC[d].active.some((l) => l.licenceNo === x.licenceNo && l.expired === (x.licenceState === 'expired')), x.code); }
    assert.deepEqual(n.flaggedItems.map((x) => x.code), it.filter((x) => x.licenceState !== 'active').map((x) => x.code), d); for (const no of n.licensedNotListed) assert.ok(a.licenceNos.includes(no), d);
    if (n.zeroPriceCount) assert.match(n.summary, /現行支付價為 0 之品項 \d+ 項（資料集未說明其意義/, d);
  }
  assert.deepEqual(Object.keys(AV).filter((d) => !AV[d].nhi.listed).sort(), ['BDQ', 'CFZ', 'DLM', 'ETO', 'Pa', 'TRD'], '限制 AV-15 所述須與資料一致');
  assert.equal(AV.BDQ.nhi.licensedNotListed.length, 2); assert.equal(AV.BDQ.status, 'public'); assert.equal(NH.CFZ.zeroPriceCount, 1); assert.equal(NH.TRD.zeroPriceCount, 1);
  assert.deepEqual(AV.LZD.nhi.flaggedItems.map((x) => x.licenceState), ['no_licence_id', 'no_licence_id', 'no_licence_id']); assert.equal(AV.LZD.nhi.itemCount, 5); assert.deepEqual([...AV.LZD.nhi.chapters], ['10.1.', '10.8.3.']);
  assert.equal(AV.PTO.nhi.itemCount, 2); assert.deepEqual(AV.PTO.nhi.flaggedItems.map((x) => x.licenceState), ['expired']); assert.equal(AV.PAS.nhi.itemCount, 2); assert.ok(NH.PAS.items.every((x) => /500 MG/.test(x.ingredient)));
  assert.ok(E.DR_LIMITATIONS.some((l) => l.code === 'AV-15')); assert.equal(line(opt(rec(A(60), dr), 'BPALM'), 'LZD').availability.nhi.itemCount, 5);
  for (const c of ['AV-13', 'AV-14']) assert.ok(E.DR_LIMITATIONS.some((l) => l.code === c), c);
  assert.match(E.DR_LIMITATIONS.find((l) => l.code === 'U1').statement, /Empty reply from server/);
  assert.equal(line(opt(rec(A(60), dr), 'BPALM'), 'BDQ').availability.licenceNos.length, 2);
  for (const [d, a] of Object.entries(AV)) { assert.ok(E.DR_LICENCE_LABEL[a.licence], d); if (a.status === 'project_import' || a.status === 'not_in_taiwan') { assert.match(a.access, /衛生福利部結核病防治費用補助要點/, d); assert.match(a.access, /藥害救濟法第 3 條第 2 款/, d); } if (a.cdc) assert.ok(/^https:\/\/www\.cdc\.gov\.tw\//.test(a.cdc.url) && a.cdc.quote && a.cdc.doc, d); }
  assert.match(E.DR_ACCESS_ROUTES.hospital, /藥事法第 48 條之 2/); assert.match(E.DR_ACCESS_ROUTES.hospital, /條文原文未能查證/); assert.match(E.DR_ACCESS_ROUTES.consent, /指領有主管機關核發藥物許可證，依法製造、輸入或販賣之藥物/);
  assert.match(AV.DLM.note, /錠劑/); assert.match(AV.CFZ.note, /軟膠囊/); assert.equal(D.DR_DRUGS.CFZ.halfOk, false);
  assert.match(E.DR_LIMITATIONS.find((l) => l.code === 'A18').statement, /amikacin 250 mg 本身是疾管署實際管理之品項/);
  // 任何劑量行皆不得要求非整顆之 clofazimine；湊不出者標示並說明軟膠囊無法分割
  for (const [pt, d2] of [[A(60), dr], [A(31), dr], [child(1, 8, { renal: 'normal' }), { dst: MDR, ...mild }], [child(4, 14, { renal: 'normal' }), { dst: MDR, ...mild }], [child(7, 22, { renal: 'normal' }), { dst: MDR, ...mild }], [child(10, 28, { renal: 'normal' }), { dst: MDR, ...mild }]]) {
    for (const o of rec(pt, d2).options) for (const l of lines(o).filter((x) => x.drug === 'CFZ' && x.doseMg != null)) {
      if (l.tablets) assert.ok(Number.isInteger(l.tablets.count), `${o.id} ${l.doseText}`); else { assert.equal(l.needsCompounding, true); assert.match(l.warnings.find((w) => w.code === 'DR_NEEDS_COMPOUNDING').detail, /軟膠囊，無法剝半、分割或取量/); }
      assert.equal(l.availability.licence, 'project_import'); assert.ok(l.availability.licenceLabel && l.availability.product && l.availability.cdc);
    }
  }
  assert.equal(line(opt(rec(A(31), dr), 'STREAM_ORAL'), 'CFZ').needsCompounding, true);
  // B. ATS 為第三層補充參考：只加註，不改變劑量、療程與適用狀態
  const r = rec(p, dr), bm = opt(r, 'BPALM'), lg = opt(r, 'LONG');
  assert.ok(bm.atsNotes.length >= 6); for (const n of [...bm.atsNotes, ...lg.atsNotes]) { assert.equal(n.source, 'ATS'); assert.equal(n.cite.source, 'ATS'); assert.ok(n.cite.external && n.cite.label && n.cite.quote); assert.match(n.detail, /補充參考（ATS\/CDC\/ERS\/IDSA 2025／2019），台灣指引未收載/); assert.equal(E.RULES[n.ruleId].source, 'ATS'); }
  const ar = bm.alerts.find((x) => x.code === 'DR_ATS_REFERENCE'); assert.equal(ar.level, 'info'); assert.equal(ar.source, 'ATS'); assert.match(ar.title, /補充參考/);
  assert.ok(bm.atsNotes.some((n) => n.id === 'ats_extension' && /39 週/.test(n.title))); assert.deepEqual(bm.totalWeeks, { min: 26, max: 26 }); assert.equal(bm.extension, null); assert.equal(bm.status, 'eligible');
  assert.equal(finding(aud(p, dr, { regimenId: 'BPALM', weekOfTreatment: 4, plannedTotalWeeks: 39, items: [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'Pa', doseMg: 200 }, { drug: 'LZD', doseMg: 600 }, { drug: 'MFX', doseMg: 400 }] }), 'DR_AUD_DURATION_LONG').level, 'warning');
  for (const id of ['BPALC', 'ORAL9', 'BDLLFXC', 'STREAM_ORAL']) assert.ok(!('atsNotes' in opt(r, id)), id);
  assert.ok(opt(rec(p, { dst: { rmp: 'R', fq: 'R' }, ...full }), 'BPAL').atsNotes.some((n) => n.id === 'ats_ecg_bpal'));
  for (const [dst, eff] of [[MDR, 5], [{ rmp: 'R', fq: 'R' }, 4], [{ rmp: 'R', fq: 'R', bdq: 'R', cfz: 'S' }, 3]]) { const b = opt(rec(p, { dst, ...full }), 'LONG').build; assert.equal(b.effectiveCount, eff); assert.equal(b.needFromCAts, 5 - eff); assert.equal(b.needFromC, Math.max(0, 4 - eff)); assert.equal(b.expertSelect, b.needFromC > 0 || eff === 3); }
  const base = [{ drug: 'BDQ', doseMg: 200, frequency: 'tiw' }, { drug: 'LZD', doseMg: 600 }, { drug: 'CFZ', doseMg: 100 }, { drug: 'CS', doseMg: 750 }];
  let a = aud(A(75), dr, { regimenId: 'LONG', weekOfTreatment: 30, items: [...base, { drug: 'LFX', doseMg: 1250 }] }); let f = a.findings.find((x) => x.drug === 'LFX' && x.ruleId === 'DR-AUD-DOSE');
  assert.equal(f.level, 'warning'); assert.match(f.detail, /ATS 2019 Table 9（補充參考） 1250 mg/); assert.ok(a.trace.some((t) => t.ruleId === 'DR-ATS-DOSE' && t.source === 'ATS'));
  assert.equal(aud(A(75), dr, { regimenId: 'LONG', weekOfTreatment: 30, items: [...base, { drug: 'LFX', doseMg: 1750 }] }).findings.find((x) => x.drug === 'LFX' && x.ruleId === 'DR-AUD-DOSE').level, 'danger');
  assert.equal(line(lg, 'LFX').doseMg, 1000); assert.equal(line(lg, 'LFX').basis.source, 'WHO');
  for (const c of ['C8', 'C9', 'C10', 'C11', 'D2', 'D7', 'U1', 'AV-12']) assert.ok(E.DR_LIMITATIONS.some((l) => l.code === c), c);
  assert.match(E.DR_LIMITATIONS.find((l) => l.code === 'U1').statement, /健保[\s\S]*藥事法第 48 條之 2[\s\S]*BPaLC/);
  for (const l of E.DR_LIMITATIONS) assert.ok(E.DR_LIMITATION_CATEGORIES.some((c) => c.id === l.category), l.code);
  // C. 療程事件與畫面所需之匯出
  for (const id of D.DR_REGIMEN_ORDER) for (const type of E.DR_EVENT_TYPES) for (const week of [5, 12, 20]) {
    const e = evt(p, dr, { regimenId: id, type, days: 20, week, month: 5, doseMg: 300, drug: 'LZD' });
    assert.equal(e.source, e.cite.source, `${id} ${type} 第 ${week} 週：來源與引用須一致`); assert.equal(E.RULES[e.ruleId].source, e.source);
  }
  let e = evt(p, dr, { regimenId: 'BPALM', type: 'lzd_dose_reduction', week: 12, doseMg: 300 }); assert.equal(e.source, 'WHO'); assert.equal(e.cite.source, 'WHO'); assert.equal(e.alsoCite.source, 'TW');
  for (const [id, week] of [['BPALM', 5], ['BPALM', 12], ['BPAL', 19], ['BLMZ', 20], ['ORAL9_LZD', 5]]) { const d1 = evt(p, dr, { regimenId: id, type: 'drug_permanent_stop', drug: 'LZD', week }), d2 = evt(p, dr, { regimenId: id, type: 'lzd_permanent_stop', week }); assert.equal(d1.outcome, d2.outcome, `${id} ${week}`); assert.equal(d1.title, d2.title); assert.equal(d1.type, 'lzd_permanent_stop'); }
  assert.equal(evt(p, dr, { regimenId: 'BPALM', type: 'drug_permanent_stop', drug: 'LZD' }).outcome, 'needs_expert'); assert.equal(E.drTbCourseEvent(p, dr, { regimenId: 'BPALM', type: 'drug_permanent_stop', drug: 'LZD', week: 0 }).ok, false);
  assert.equal(evt(p, dr, { regimenId: 'BPALM', type: 'drug_permanent_stop', drug: 'MFX', week: 5 }).outcome, 'modify');
  assert.deepEqual(Object.keys(E.DR_EVENT_TYPE_LABELS).sort(), [...E.DR_EVENT_TYPES].sort());
  for (const [t, spec] of Object.entries(E.DR_EVENT_TYPE_LABELS)) { assert.ok(spec.label, t); for (const prm of spec.params) { assert.ok(prm.key && prm.label && ['number', 'boolean', 'drug'].includes(prm.type)); if (prm.type === 'number') { assert.equal(E.drTbCourseEvent(p, dr, { regimenId: 'ORAL9', type: t, days: 20, week: 12, month: 5, doseMg: 300, drug: 'LZD', [prm.key]: prm.max + 1 }).ok, false, `${t}.${prm.key}`); assert.equal(E.drTbCourseEvent(p, dr, { regimenId: 'ORAL9', type: t, days: 20, week: 12, month: 5, doseMg: 300, drug: 'LZD', [prm.key]: prm.min }).ok, true); } } }
  assert.ok(E.DR_TMTC_NOTE.length > 20 && r.tmtc.note === E.DR_TMTC_NOTE); assert.deepEqual(Object.keys(E.DR_COMED_LABELS), ['efavirenz', 'ritonavirOrCobi', 'azole', 'ssriOrMaoi', 'otherQtDrugs', 'cyp3aInducer']);
  for (const [k, b] of Object.entries(E.DR_INPUT_BOUNDS.labs)) { assert.equal(E.recommendDrTb(p, { dst: MDR, labs: { [k]: b.max + 1 } }).ok, false, k); assert.equal(E.recommendDrTb(p, { dst: MDR, labs: { [k]: b.max } }).ok, true, k); assert.equal(E.recommendDrTb(p, { dst: MDR, labs: { [k]: b.min } }).ok, true, k); }
  assert.equal(E.recommendDrTb(A(60, { heightCm: E.DR_INPUT_BOUNDS.heightCm.max + 1 }), { dst: MDR }).ok, false);
  for (const x of E.DR_PRIOR_EXPOSURE_DRUGS) assert.equal(E.recommendDrTb(p, { dst: MDR, priorExposure: { [x.key]: true } }).ok, true, x.key);
  // 引用物件：非台灣指引者帶 external＋label，本工具慣例帶 tool＋label，台灣指引兩者皆無
  let nCite = 0; const seen = new Set();
  const walk = (o) => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (typeof o.source === 'string' && typeof o.ref === 'string' && typeof o.chapter === 'string' && !('ruleId' in o)) { nCite += 1; if (o.source === 'TW') assert.ok(!o.external && !o.tool, JSON.stringify(o)); else if (o.source === 'TOOL') assert.ok(o.tool === true && /^本工具慣例/.test(o.label), JSON.stringify(o)); else assert.ok(o.external === true && o.label && !/^指引/.test(o.label), JSON.stringify(o)); if (o.quote) assert.equal(o.text, o.quote); } for (const v of Object.values(o)) walk(v); };
  walk(r); walk(a); walk(e); walk({ ...D }); assert.ok(nCite > 100, String(nCite));
  // D. 限制文件與產生器同步
  const { renderLimitations, LIMITATIONS_FILE } = await import('../../tools/gen-drtb-limitations.mjs'); const fs = await import('node:fs');
  const text = renderLimitations(); assert.equal(fs.readFileSync(LIMITATIONS_FILE, 'utf8'), text, 'docs/mdr/LIMITATIONS.md 過期：請執行 node tools/gen-drtb-limitations.mjs');
  for (const h of ['指引內部不一致', '指引未規定', '台灣與 WHO、ATS 的差異', '藥品可得性與取得管道', '本工具的取捨與未實作', '尚未查證']) assert.ok(text.includes(`## ${h}`), h);
  assert.match(text, /本工具無法保證內容正確/); assert.match(text, /專科醫師覆核/); for (const l of E.DR_LIMITATIONS) assert.ok(text.includes(`| ${l.code} |`), l.code);
});

test('DR 資料檔：逐字引句、限制清單、可得性與既有 RR 轉介結果之旗標', () => {
  { const seen = new Set(); let n = 0; const walk = (o) => { if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o); if (o.source === 'TW' && typeof o.quote === 'string') { n += 1; assert.equal(matchQuote(o.quote, corpus).level, 'quote', o.quote); } for (const v of Object.values(o)) walk(v); }; walk({ ...D }); assert.ok(n > 60); }
  for (const l of E.DR_LIMITATIONS) assert.ok(l.code && l.topic && l.statement && l.handling, l.code);
  assert.equal(new Set(E.DR_LIMITATIONS.map((l) => l.code)).size, E.DR_LIMITATIONS.length);
  for (const c of D.DR_DRUG_CODES) { const a = D.DR_AVAILABILITY[c]; assert.ok(a && E.DR_AVAIL_LABEL[a.status] && a.note && a.cite, c); if (a.status === 'uncertain' || a.status === 'not_in_taiwan') assert.ok(a.access, `${c} 須提供取得管道`); }
  assert.equal(D.DR_AVAILABILITY.ETO.status, 'not_in_taiwan'); assert.ok(D.DR_AVAILABILITY.ETO.access);
  for (const id of D.DR_REGIMEN_ORDER) { const r = D.DR_REGIMENS[id]; assert.ok(E.RULES[r.ruleId] && r.cite && r.sourceNote, id); assert.equal(E.RULES[r.ruleId].source, r.source === 'WHO' ? 'WHO' : 'TW'); }
  // WHO Annex 4：每列 11 個體重分級
  assert.equal(D.WHO_A42_BANDS.length, 11); for (const row of D.WHO_A42) assert.equal(row.cells.length, 11, row.id);
  // 既有之活動性結核病處方建議：RMP 抗藥之轉介結果新增旗標，其餘不變
  const tb = E.recommendTbRegimen(adult(60), { dst: { rmp: 'R' } }); assert.equal(tb.referral, true); assert.equal(tb.drtbAvailable, true);
  assert.ok(!('drtbAvailable' in E.recommendTbRegimen(adult(60), {})));
});

test('DR 規則目錄：每一條抗藥性結核病規則皆被本檔之測試觸發；WHO 規則皆標示補充', () => {
  const all = E.RULE_LIST.filter((r) => r.domain === 'drtb');
  assert.ok(all.length >= 80);
  for (const r of all) { assert.match(r.id, /^DR-[A-Z0-9-]+$/); if (r.source === 'WHO') assert.ok(r.title.includes('補充'), r.id); if (r.source === 'TW') assert.ok(['第十二章', '第十三章', '第六章', '第四章'].includes(r.cite.chapter), `${r.id} ${r.cite.chapter}`); }
  const missing = all.map((r) => r.id).filter((id) => !fired.has(id));
  assert.deepEqual(missing, [], `未被觸發之規則：${missing.join(', ')}`);
  assert.deepEqual(E.RULE_CHANGELOG[0].added.slice().sort(), all.map((r) => r.id).sort());
});
