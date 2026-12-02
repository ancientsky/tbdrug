// 共用工具：日期（UTC）、數值、警示、決策軌跡（trace）、病人資料正規化
// 純函式、無 DOM、瀏覽器與 Node 皆可執行。
import { RULES, ALERT_RULE } from './rules.js';
import { table, lookup } from './drugs.js';
export { table, lookup };
/** 將使用者輸入安全地放入訊息：非字串或過長者以占位文字取代 */
export function echo(x) {
  if (typeof x === 'string' && x.length > 0 && x.length <= 40 && !/undefined|NaN|null|\[object|function |Infinity/.test(x)) return x;
  if (typeof x === 'number' && Number.isFinite(x)) return String(x);
  return '（無效輸入）';
}

export const GUIDELINE = Object.freeze({
  id: 'TW-TB-7',
  name: '結核病診治指引（第七版）',
  publisher: '衛生福利部疾病管制署',
  note: '第十二章為 2024/10/18 修訂版',
});

/* ---------- 日期（一律 ISO YYYY-MM-DD，UTC 計算） ---------- */
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isIsoDate(s) {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
export function toEpochDay(iso) {
  const m = typeof iso === 'string' ? ISO_RE.exec(iso) : null;
  if (!m) return NaN;
  return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000);
}
export function fromEpochDay(n) {
  return Number.isFinite(n) && Math.abs(n) < 5e6 ? new Date(n * 86400000).toISOString().slice(0, 10) : null;
}
/** 無效輸入回傳 null（不丟例外） */
export function addDays(iso, n) { return isIsoDate(iso) && Number.isFinite(n) && Math.abs(n) < 4e6 ? fromEpochDay(toEpochDay(iso) + Math.round(n)) : null; }
/** b − a（天）；無效輸入回傳 NaN */
export function diffDays(a, b) { return toEpochDay(b) - toEpochDay(a); }
/** 0=週日 … 6=週六；無效輸入回傳 NaN */
export function weekday(iso) { const e = toEpochDay(iso); return Number.isFinite(e) ? ((e % 7) + 11) % 7 : NaN; }
/** 加上曆月（非 30 天）；月底溢位時取該月最後一天。無效輸入回傳 null */
export function addMonths(iso, n) {
  if (!isIsoDate(iso) || !Number.isInteger(n) || Math.abs(n) > 12000) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  const ny = Math.floor(t / 12), nm = t % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ny, nm, Math.min(d, last))).toISOString().slice(0, 10);
}
export const DAYS_PER_MONTH = 30; // 指引 4.2：1 個月以 30 天計算

/* ---------- 數值 ---------- */
export const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
export const round1 = (x) => Math.round(x * 10) / 10;
export const round2 = (x) => Math.round(x * 100) / 100;
export function roundToStep(x, step) { return Math.round(x / step + 1e-9) * step; }

/* ---------- 警示與引用 ---------- */
export function cite(chapter, ref, quote) {
  const c = { chapter, ref };
  if (quote) c.quote = quote;
  return c;
}
export function alert(level, code, title, detail, citation = null, source = 'TW', ruleId) {
  const rid = typeof ruleId === 'string' && Object.prototype.hasOwnProperty.call(RULES, ruleId) ? ruleId : (Object.prototype.hasOwnProperty.call(ALERT_RULE, code) ? ALERT_RULE[code] : null);
  return { level, code, title, detail, cite: citation, source, ruleId: rid };
}

/* ---------- 決策軌跡 ---------- */
/** 所有曾觸發的規則（供測試確認規則目錄皆可到達）。 */
export const firedRuleIds = new Set();
/**
 * 觸發一條規則並寫入 trace。ruleId 必須存在於 RULES，否則丟出錯誤（開發期錯誤）。
 */
export function fire(trace, ruleId, inputs = {}, outcome = '') {
  const r = Object.prototype.hasOwnProperty.call(RULES, ruleId) ? RULES[ruleId] : null;
  if (!r) throw new Error(`未登錄的規則：${ruleId}`);
  firedRuleIds.add(ruleId);
  trace.push({
    ruleId,
    title: r.title,
    when: r.condition,
    inputs,
    outcome: outcome || r.action,
    cite: r.cite,
    source: r.source,
  });
  return r;
}

/* ---------- 病人資料 ---------- */
const CONDITION_KEYS = [
  'diabetes', 'malnutrition', 'alcoholism', 'chronicLiverDisease', 'peripheralNeuropathy',
  'gout', 'visualImpairment', 'anticoagulant', 'transplant', 'epilepsy', 'psychiatric',
  'hearingImpairment', 'myastheniaGravis', 'uremia', 'methadone',
];
/**
 * 共用：依併用之 ART 決定可用之 rifamycin（表 9-1、表 9-2 註二、9.3.1）——處方建議（regimen.js）與重新給藥流程（adverse.js）皆以此為準。
 * @returns {{rmpAllowed:boolean, rfbAllowed:boolean}}
 */
export const CLASS_ONLY_ART = ['insti', 'nnrti', 'other', 'pi_or_cobi'];
export function rifamycinForArt(hiv) {
  if (!hiv || !hiv.positive) return { rmpAllowed: true, rfbAllowed: true, classOnly: false };
  const rmpNo = isBoostedArt(hiv.art) || artRifamycin(hiv.art, 'rmp').status === 'no';
  const rfbNo = artRifamycin(hiv.art, 'rfb').status === 'no';
  return { rmpAllowed: !rmpNo, rfbAllowed: !rfbNo, classOnly: CLASS_ONLY_ART.includes(hiv.art) };
}
/**
 * 共用：RMP 抗藥狀態（處方建議、審核、fqPrecondition 皆以此為準；不得另行比對 dst.rmp／rmpMolecular／rmpMolecularRecent）。
 *  'resistant'：任一檢測顯示抗藥且無敏感結果；'discordant'：同時有敏感與抗藥結果（臨床上比照抗藥處理）；
 *  'susceptible_confirmed'：傳統藥敏或分子檢測（含最新檢體）任一證實敏感且無抗藥結果；'unconfirmed'：皆無結果。
 */
export function rmpStatus(d) {
  if (!d || typeof d !== 'object') return 'unconfirmed';
  const v = [d.dst && d.dst.rmp === 'R' ? 'R' : d.dst && d.dst.rmp === 'S' ? 'S' : null, d.rmpMolecular === 'resistant' ? 'R' : d.rmpMolecular === 'sensitive' ? 'S' : null, d.rmpMolecularRecent === 'resistant' ? 'R' : d.rmpMolecularRecent === 'sensitive' ? 'S' : null];
  const r = v.includes('R'), sv = v.includes('S');
  return r && sv ? 'discordant' : r ? 'resistant' : sv ? 'susceptible_confirmed' : 'unconfirmed';
}
/** 共用：是否應比照 RMP 抗藥處理（抗藥或結果不一致） */
export const rmpResistant = (d) => ['resistant', 'discordant'].includes(rmpStatus(d));
/**
 * 共用：HIV 感染者之 ART × rifamycin（rifampin／rifabutin）決定與警示（表 9-1、表 9-2、9.3.1）。
 * 處方建議（regimen.js hivContext）、重新給藥（adverse.js）皆呼叫此函式；LTBI 之各處方判定（含 rifapentine）以同一張表 artRifamycin() 為準。
 * @param hiv patient.hiv  @param has {RMP?:boolean, RFB?:boolean} 目前所列之 rifamycin  @param opts {subject?:string}
 * @returns {{rmpAllowed, rfbAllowed, classOnly, items:Array<{ruleId, inputs, outcome, expertConsult, alert}>}}
 */
export function hivRifamycinAdvice(hiv, has = {}, opts = {}) {
  const base = rifamycinForArt(hiv), items = [];
  has = has && typeof has === 'object' ? has : {}; opts = opts && typeof opts === 'object' ? opts : {};
  if (!hiv || !hiv.positive) return { ...base, items };
  const art = hiv.art, hasRmp = !!has.RMP, hasRfb = !!has.RFB, subject = opts.subject || '下列處方';
  if (['rpv', 'dor', 'etr', 'bic', 'efv'].includes(art)) {
    const rm = artRifamycin(art, 'rmp'), rb = artRifamycin(art, 'rfb');
    const bad = rm.status === 'no';
    items.push({ ruleId: 'TB-HIV-ART-AGENT', inputs: { art, rifampin: rm.status, rifabutin: rb.status }, outcome: bad ? (hasRfb ? '不列 rifampin；依表 9-1 改為 rifabutin 為主之處方' : '不能/不建議與 rifampin 併用') : '表 9-1 未列：請與愛滋病專科確認', expertConsult: bad && hasRfb,
      alert: alert('warning', 'HIV_ART_AGENT', `${ART_LABEL[art]} 與 rifamycin 之交互作用`, `表 9-1——與 rifampin：${rm.note}。與 rifabutin：${rb.note}。${bad ? (hasRfb ? `因此本工具不列 rifampin，改列以 rifabutin 為主之處方（rifabutin 依體重分級劑量，成人 ≥46 kg 為 300 mg 每日 1 次）；ART 之劑量調整（如上）須由愛滋病專科醫師執行並追蹤病毒量。${art === 'etr' ? '若 etravirine 合併 darunavir/ritonavir，不應選用 rifabutin 治療結核病（表 9-1），請改與愛滋病專科檢視 ART。' : ''}` : `${subject}不含 rifamycin；日後如需加入，rifampin 不可與此 ART 併用。`) : '請與愛滋病專科醫師確認併用方式並追蹤病毒量。'}`, cite('第九章', '表 9-1')) });
  } else if (art === 'dtg' || art === 'ral') {
    items.push({ ruleId: 'TB-HIV-INSTI-DOUBLE', inputs: { art }, outcome: '併用 RMP：DTG 50 mg BID、RAL 800 mg BID', expertConsult: false,
      alert: alert('warning', 'HIV_INSTI', '嵌入酶抑制劑與 RMP 併用需加倍劑量', '表 9-2：併用 rifampin 時 DTG 建議劑量由 50 mg QD 改為 50 mg BID、RAL 由 400 mg BID 改為 800 mg BID；若改用 rifabutin 300 mg QD 則 DTG、RAL 皆不需調整劑量。ART 劑量之調整請由愛滋病專科醫師執行並追蹤病毒量。', cite('第九章', '9.3.1、表 9-2')) });
  }
  if (isBoostedArt(art) && hasRfb) {
    items.push({ ruleId: 'TB-HIV-ART-PI-RFB', inputs: { art }, outcome: '依 9.3.1 以 rifabutin（原劑量 1/2）取代 RMP，但表 9-1/9-2 註二不建議 DRV/c、EVG/c 與 rifabutin 併用：需與愛滋病專科討論', expertConsult: true,
      alert: alert('danger', 'HIV_PI', 'ritonavir/cobicistat 增強之 ART：指引前後不一致，處方需與愛滋病專科醫師共同決定',
    '第九章 9.3.1 內文：「必須使用以蛋白酶抑制劑為主的藥物組合時，此時 rifampin 必須隨同更換為 rifabutin」，且 rifabutin 劑量減為原劑量 1/2（150 mg 每日 1 次）。但表 9-1 與表 9-2 註二：「Rifabutin 和 cobicistat-boosted darunavir…rifabutin 濃度增加，但是 DRV/c 濃度下降，因此並不建議同時使用」，EVG/c 併用 rifabutin 亦「不建議同時使用」；表 9-1 註一並指出需合併 ritonavir 之蛋白酶抑制劑處方已不推薦。下列以 rifabutin 取代 RMP 之處方僅依 9.3.1 內文列出，不可視為標準處方；請優先與愛滋病專科醫師討論將 ART 轉換為嵌入酶抑制劑（DTG 50 mg BID 或 RAL 800 mg BID 併用 rifampin）。', cite('第九章', '9.3.1、表 9-1、表 9-2 註二')) });
  }
  if (base.classOnly && (hasRmp || hasRfb || opts.always)) {
    const note = { insti: '嵌入酶抑制劑中，DTG、RAL 可併用 rifampin（需加倍劑量）或 rifabutin（不需調整）；bictegravir 與 rifampin、rifabutin 皆不建議併用；EVG/c 不能併用 rifampin、亦不建議併用 rifabutin。', nnrti: '非核苷酸反轉錄酶抑制劑中，rilpivirine、doravirine、etravirine 皆不能／不建議與 rifampin 併用；併用 rifabutin 時 rilpivirine 需調整為 50 mg QD、doravirine 需調整為 100 mg 每日 2 次、etravirine 可維持 rifabutin 300 mg QD。', other: '本工具無法判定此 ART 與 rifampin、rifabutin 之交互作用。', pi_or_cobi: 'DRV/c、EVG/c 與 rifampin、rifabutin 皆不建議併用（表 9-1、表 9-2 註二）；需合併 ritonavir 之蛋白酶抑制劑依 9.3.1 改用 rifabutin 並減為 150 mg 每日 1 次（惟此類 ART 已不推薦，表 9-1 註一）。' }[art];
    const tail = opts.tail || `${subject}${hasRmp ? '含 rifampin' : '含 rifabutin'}，是否可用取決於實際使用之藥物；請輸入確切之 ART 藥物後重新產生建議，並與愛滋病專科醫師共同決定處方。未指定前本工具不允許將此處方排入行事曆。`;
    items.push({ ruleId: 'TB-HIV-ART-OTHER', inputs: { art }, outcome: '僅輸入 ART 類別：須指定藥物後才能確定 rifamycin 之選擇', expertConsult: true,
      alert: alert('danger', 'HIV_ART_UNSPECIFIED', '請指定抗愛滋病毒藥物：各藥物與 rifamycin 之相容性不同', `${note}${tail}`, cite('第九章', '9.3.1、表 9-1、表 9-2')) });
  }
  return { ...base, items };
}
/**
 * 共用：病人「確有使用」而會與 rifamycin 交互作用之併用藥物（4.2-5、4.2-6、10.2.4）。
 * 處方建議（TB、LTBI）、LTBI 排程守門與審核皆以此為準。
 * @returns {Array<{key:string, label:string, note:string}>}
 */
export function comedications(patient, ctx) {
  const c = (patient && patient.conditions) || {}, out = [];
  if (c.anticoagulant) out.push({ key: 'anticoagulant', label: '口服抗凝血劑（warfarin／NOAC）', note: 'RMP、rifapentine 會降低抗凝血劑之作用；rifabutin 影響較低。須通知開立抗凝血劑之醫師並追蹤凝血功能與血栓、出血風險。' });
  if (c.transplant) out.push({ key: 'transplant', label: '器官移植之抗排斥藥', note: 'rifamycin 類會降低抗排斥藥濃度：應依血清濃度調整劑量，並與器官移植專家、感染科及結核病專家共同討論。' });
  if (c.epilepsy) out.push({ key: 'antiepileptic', label: '抗癲癇藥（如 phenytoin）', note: 'RMP 及 RPT 活化 CYP450 會使 phenytoin 等抗癲癇藥濃度偏低；須監測藥物濃度與發作情形。' });
  if (c.methadone) out.push({ key: 'methadone', label: 'methadone', note: 'RMP 及 RPT 會使 methadone 濃度偏低而可能引發戒斷症狀；須與成癮治療醫師討論劑量調整。' });
  if (ctx && ctx.interactingDrugs) out.push({ key: 'other', label: '其他易與 rifamycin 交互作用之藥物', note: '如 coumadin、methadone、phenytoin 等：若併用藥療效不足可能危及生命時要格外謹慎。' });
  return out;
}
/** 共用：警示排序（danger → warning → info → success），原順序為次要鍵；深層之 alerts 陣列一併排序 */
const ALERT_ORDER = { danger: 0, warning: 1, info: 2, success: 3 };
export function sortAlerts(list) {
  if (!Array.isArray(list)) return list;
  const idx = new Map(list.map((a, k) => [a, k]));
  return list.sort((a, b) => ((ALERT_ORDER[a && a.level] ?? 9) - (ALERT_ORDER[b && b.level] ?? 9)) || (idx.get(a) - idx.get(b)));
}
export function sortAlertsDeep(o, depth = 0, seen = new Set()) {
  if (!o || typeof o !== 'object' || depth > 10 || seen.has(o)) return o;
  seen.add(o);
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (k === 'alerts' && Array.isArray(v)) sortAlerts(v);
    if (v && typeof v === 'object' && k !== 'trace') sortAlertsDeep(v, depth + 1, seen);
  }
  return o;
}
/** 輸入合理性檢核：成人（≥18 歲）體重下限（本工具之輸入防呆，非指引數值） */
export const ADULT_MIN_WEIGHT_KG = 15;
export const RENAL_VALUES = ['normal', 'ccr_lt30', 'hemodialysis', 'unknown'];
// 類別值（未指定個別藥物）：insti / nnrti / pi_or_cobi / other；個別藥物：dtg ral bic efv rpv dor etr、pi_ritonavir、drv_cobi、evg_cobi
export const ART_VALUES = ['none', 'insti', 'pi_or_cobi', 'pi_ritonavir', 'drv_cobi', 'evg_cobi', 'nnrti', 'other', 'dtg', 'ral', 'bic', 'efv', 'rpv', 'dor', 'etr'];
export const ART_LABEL = table({
  none: '未使用 ART', insti: '嵌入酶抑制劑（未指定藥物）', nnrti: 'NNRTI（未指定藥物）', pi_or_cobi: '蛋白酶抑制劑或含 cobicistat（未指定）', other: '其他/不明',
  dtg: 'dolutegravir (DTG)', ral: 'raltegravir (RAL)', bic: 'bictegravir (BIC)', efv: 'efavirenz (EFV)', rpv: 'rilpivirine (RPV)', dor: 'doravirine (DOR)', etr: 'etravirine (ETR)',
  pi_ritonavir: 'ritonavir 增強之蛋白酶抑制劑', drv_cobi: 'darunavir/cobicistat (DRV/c)', evg_cobi: 'elvitegravir/cobicistat (EVG/c)',
});
/**
 * 表 9-1／9.6：各 ART 與 rifamycin 之併用（'ok' 可併用；'adjust' 需調整劑量；'caution' 資料有限/需監測；'no' 不建議或不能併用；'unspecified' 類別內有可與不可者，須指定藥物；'unknown' 表 9-1 未列）
 * 鍵：rmp＝rifampin、rfb＝rifabutin、hp3＝3HP（每週 rifapentine 900 mg）、hp1＝1HP（每日 rifapentine 600 mg）
 */
export const ART_RIFAMYCIN = table({
  dtg: { rmp: ['adjust', 'DTG 由 50 mg QD 改為 50 mg BID'], rfb: ['ok', 'DTG 50 mg QD 併用 rifabutin 300 mg QD 不需調整'], hp3: ['ok', '3HP 併用 DTG 50 mg QD：DTG 濃度減少 29%，病毒量仍可維持檢測不到'], hp1: ['caution', '1HP 併用含雙倍劑量 DTG 之處方可維持病毒抑制；國內觀察研究 DTG 50 mg 亦可，惟仍待大型試驗驗證，需監測病毒量'] },
  ral: { rmp: ['adjust', 'RAL 由 400 mg BID 改為 800 mg BID'], rfb: ['ok', '不需調整劑量'], hp3: ['ok', 'RAL 400 mg BID 併用每週 rifapentine 900 mg 不需調整'], hp1: ['no', 'rifapentine 600 mg QD 使 RAL Cmin↓41%，不建議同時使用'] },
  bic: { rmp: ['no', 'BIC AUC↓75%，不建議同時使用'], rfb: ['no', 'BIC AUC↓38%，不建議同時使用'], hp3: ['caution', 'rifapentine 會顯著降低 BIC 濃度；國內觀察研究顯示已穩定控制者治療結束後病毒量未受影響，仍待驗證，需監測病毒量'], hp1: ['caution', 'rifapentine 會顯著降低 BIC 濃度；國內觀察研究顯示已穩定控制者治療結束後病毒量未受影響，仍待驗證，需監測病毒量'] },
  efv: { rmp: ['unknown', '表 9-1 未列（國內已無 efavirenz）'], rfb: ['unknown', '表 9-1 未列'], hp3: ['ok', '9.6：收納案例數不多之單組臨床試驗輔以藥物濃度監測，顯示 3HP 可以併用兩種核苷酸反轉錄酶抑制劑加上 EFV（600 mg）；表 9-1 註一：臺灣藥品市場已無 efavirenz'], hp1: ['ok', '9.6：根據藥物動力學研究和臨床觀察研究，1HP 可以併用兩種核苷酸反轉錄酶抑制劑加上 EFV（600 mg）；表 9-1 註一：臺灣藥品市場已無 efavirenz'] },
  rpv: { rmp: ['no', 'RPV AUC↓80%，兩者不能併用'], rfb: ['adjust', 'RPV 劑量由 25 mg QD 調整至 50 mg QD'], hp3: ['no', 'RPV 濃度↓，兩者不能併用'], hp1: ['no', 'RPV 濃度↓，兩者不能併用'] },
  dor: { rmp: ['no', 'DOR AUC↓88%，兩者不能併用'], rfb: ['adjust', 'DOR 由 100 mg QD 增加至 100 mg 每日 2 次；rifabutin 不需改變劑量'], hp3: ['no', 'DOR 濃度↓，兩者不能併用'], hp1: ['no', 'DOR 濃度↓，兩者不能併用'] },
  etr: { rmp: ['no', '可能大幅降低 ETR 濃度，不建議併用'], rfb: ['ok', '可維持 rifabutin 300 mg QD（若 ETR 合併 darunavir/ritonavir 則不應選用 rifabutin）'], hp3: ['no', '可能大幅降低 ETR 濃度，不建議同時使用'], hp1: ['no', '可能大幅降低 ETR 濃度，不建議同時使用'] },
  drv_cobi: { rmp: ['no', 'PI 濃度↓約 75%；所有蛋白酶抑制劑都不建議和 rifampin 併用'], rfb: ['no', 'rifabutin 濃度增加、DRV/c 濃度下降，不建議同時使用'], hp3: ['no', '預計會下降 DRV/c 濃度，不建議'], hp1: ['no', '預計會下降 DRV/c 濃度，不建議'] },
  evg_cobi: { rmp: ['no', '不能併用'], rfb: ['no', 'EVG AUC↓21%、Cmin↓67%，不建議同時使用'], hp3: ['no', '會降低 cobicistat 及 EVG 濃度，不建議同時使用'], hp1: ['no', '會降低 cobicistat 及 EVG 濃度，不建議同時使用'] },
  pi_ritonavir: { rmp: ['no', '所有蛋白酶抑制劑都不建議和 rifampin 併用'], rfb: ['caution', '9.3.1：rifabutin 減為 150 mg QD；惟表 9-1 註一：需合併 ritonavir 之蛋白酶抑制劑處方已不推薦'], hp3: ['no', '9.6/10.2.4：使用蛋白酶抑制劑者 rifapentine 會影響愛滋治療'], hp1: ['no', '9.6/10.2.4：使用蛋白酶抑制劑者 rifapentine 會影響愛滋治療'] },
  pi_or_cobi: { rmp: ['no', '所有蛋白酶抑制劑及 cobicistat 增強藥物都不建議和 rifampin 併用'], rfb: ['caution', '9.3.1 內文建議 rifabutin 150 mg QD，但表 9-1/9-2 註二不建議 DRV/c、EVG/c 與 rifabutin 併用'], hp3: ['no', '使用蛋白酶抑制劑/cobicistat 者不建議'], hp1: ['no', '使用蛋白酶抑制劑/cobicistat 者不建議'] },
  insti: { rmp: ['unspecified', 'DTG、RAL 可併用但需加倍劑量；BIC、EVG/c 不建議/不能併用'], rfb: ['unspecified', 'DTG、RAL 不需調整；BIC、EVG/c 不建議'], hp3: ['unspecified', 'DTG、RAL 可併用；BIC 資料有限；EVG/c 不建議'], hp1: ['unspecified', 'RAL、EVG/c 不建議；DTG、BIC 資料有限'] },
  nnrti: { rmp: ['unspecified', 'RPV、DOR、ETR 皆不能/不建議與 rifampin 併用'], rfb: ['unspecified', 'RPV、DOR 需調整劑量；ETR 可併用'], hp3: ['unspecified', 'RPV、DOR、ETR 不能/不建議；EFV（600 mg）依 9.6 所引小型研究可併用（國內已無此藥）'], hp1: ['unspecified', 'RPV、DOR、ETR 不能/不建議；EFV（600 mg）依 9.6 所引研究可併用（國內已無此藥）'] },
  other: { rmp: ['unspecified', '請指定 ART 藥物並查表 9-1'], rfb: ['unspecified', '請指定 ART 藥物並查表 9-1'], hp3: ['unspecified', '請指定 ART 藥物並查表 9-1'], hp1: ['unspecified', '請指定 ART 藥物並查表 9-1'] },
});
/** 查詢 ART 與 rifamycin 併用：回傳 {status, note}；art 為 'none' 或 HIV 陰性時 status='ok' */
export function artRifamycin(art, rif) {
  const row = lookup(ART_RIFAMYCIN, art);
  if (!row || typeof rif !== 'string' || !Object.prototype.hasOwnProperty.call(row, rif)) return { status: 'ok', note: '' };
  return { status: row[rif][0], note: row[rif][1] };
}
/** ritonavir 或 cobicistat 增強之 ART（強 CYP3A4 抑制劑）：'pi_or_cobi'（未細分）、'pi_ritonavir'、'drv_cobi'、'evg_cobi' */
export const BOOSTED_ART = ['pi_or_cobi', 'pi_ritonavir', 'drv_cobi', 'evg_cobi'];
export const isBoostedArt = (art) => BOOSTED_ART.includes(art);

/** m11：各年齡之體重合理範圍（公斤；本工具自訂之寬鬆門檻，僅用於攔截輸入錯誤，非指引內容） */
export function weightBoundsForAge(age) {
  // 僅設上限（下限不設：嚴重營養不良之兒童體重可能極低，由劑量計算之範圍警示處理）
  if (age < 1) return { min: 1, max: 20 };
  if (age < 2) return { min: 1, max: 25 };
  if (age < 5) return { min: 1, max: 40 };
  if (age < 10) return { min: 1, max: 80 };
  if (age < 15) return { min: 1, max: 150 };
  if (age < 18) return { min: 1, max: 250 };
  return { min: ADULT_MIN_WEIGHT_KG, max: 300 };
}
function err(field, message) { return { field, code: 'INVALID_INPUT', message }; }

/**
 * 驗證並正規化病人輸入。不丟例外；回傳 {ok, errors, patient}。
 */
export function normalizePatient(input) {
  const errors = [];
  const p = input && typeof input === 'object' ? input : {};
  // ageMonths＝「總月齡」。未提供 ageYears 時以 ageMonths/12 為年齡；兩者皆提供時，未滿 2 歲以 ageMonths 為準，且兩者必須一致（floor(ageMonths/12) === floor(ageYears)），否則拒絕。
  let age = p.ageYears;
  if (p.ageMonths != null) {
    if (!isNum(p.ageMonths) || p.ageMonths < 0 || p.ageMonths > 1440) errors.push(err('ageMonths', '月齡（總月數）需介於 0–1440'));
    else if (!isNum(age)) age = p.ageMonths / 12;
    else if (Math.floor(p.ageMonths / 12) !== Math.floor(age)) errors.push(err('ageMonths', `年齡（${age} 歲）與總月齡（${p.ageMonths} 個月）不一致；ageMonths 為出生至今之總月數`));
    else if (age < 2) age = p.ageMonths / 12;
  }
  if (!isNum(age)) errors.push(err('ageYears', '請輸入年齡（歲）'));
  else if (age < 0 || age > 120) errors.push(err('ageYears', '年齡需介於 0–120 歲'));
  const w = p.weightKg;
  if (!isNum(w)) errors.push(err('weightKg', '請輸入體重（公斤）；無體重無法計算劑量，需個別化評估'));
  else if (w < 1 || w > 300) errors.push(err('weightKg', '體重需介於 1–300 公斤'));
  else if (isNum(age) && age >= 18 && w < ADULT_MIN_WEIGHT_KG) errors.push(err('weightKg', `成人體重 ${w} 公斤不合理（低於 ${ADULT_MIN_WEIGHT_KG} 公斤）：請確認體重與年齡之輸入`));
  // m11：體重相對於年齡之合理性（本工具自訂之寬鬆上下限，非指引內容）——極端值須以 weightConfirmed:true 確認後才計算劑量
  let weightExtreme = null;
  if (isNum(age) && isNum(w) && w >= 1 && w <= 300 && !(age >= 18 && w < ADULT_MIN_WEIGHT_KG)) {
    const b = weightBoundsForAge(age);
    if (w < b.min || w > b.max) {
      weightExtreme = { min: b.min, max: b.max };
      if (p.weightConfirmed !== true) errors.push({ field: 'weightKg', code: 'NEEDS_CONFIRMATION', needsInput: 'weightConfirmed', message: `體重 ${w} 公斤對 ${ageLabel(age)}而言為極端值（本工具之合理範圍 ${b.min}–${b.max} 公斤，為工具自訂之提醒門檻）：請確認年齡與體重之輸入；若確實無誤，請勾選「體重已確認」後再計算` });
    }
  }
  const sex = p.sex === 'F' || p.sex === 'M' ? p.sex : null;
  if (p.sex != null && sex === null) errors.push(err('sex', "性別需為 'M' 或 'F'"));
  const renal = p.renal == null ? 'normal' : p.renal;
  if (!RENAL_VALUES.includes(renal)) errors.push(err('renal', `腎功能需為 ${RENAL_VALUES.join(' / ')}`));
  const hivIn = p.hiv && typeof p.hiv === 'object' ? p.hiv : {};
  const art = hivIn.art == null ? 'none' : hivIn.art;
  if (!ART_VALUES.includes(art)) errors.push(err('hiv.art', `ART 類別需為 ${ART_VALUES.join(' / ')}`));
  // 提供了 ART 藥物即表示為 HIV 感染者；若同時明確標示 HIV 陰性則為互相矛盾之輸入（不得默默忽略 ART）
  const artGiven = ART_VALUES.includes(art) && art !== 'none';
  if (artGiven && hivIn.positive === false) errors.push(err('hiv.positive', '已輸入抗愛滋病毒藥物，卻標示為非 HIV 感染者：請確認 HIV 狀態'));
  if (hivIn.positive === false && isNum(hivIn.cd4)) errors.push(err('hiv.positive', '已輸入 CD4，卻標示為非 HIV 感染者：請確認 HIV 狀態'));
  const hivPos = hivIn.positive === true || (artGiven && hivIn.positive == null);
  if (hivIn.cd4 != null && (!isNum(hivIn.cd4) || hivIn.cd4 < 0 || hivIn.cd4 > 5000)) errors.push(err('hiv.cd4', 'CD4 需介於 0–5000'));
  const pregnant = !!p.pregnant;
  const breastfeeding = !!p.breastfeeding;
  if (pregnant && sex === 'M') errors.push(err('pregnant', '男性不可勾選懷孕'));
  if (breastfeeding && sex === 'M') errors.push(err('breastfeeding', '男性不可勾選哺乳'));
  if (breastfeeding && isNum(age) && (age < 10 || age > 60)) errors.push(err('breastfeeding', '哺乳年齡不合理（需 10–60 歲）'));
  if (pregnant && breastfeeding) { /* 可同時存在（懷孕中仍哺乳）：不視為矛盾 */ }
  if (pregnant && isNum(age) && (age < 10 || age > 60)) errors.push(err('pregnant', '懷孕年齡不合理（需 10–60 歲）'));
  const cIn = p.conditions && typeof p.conditions === 'object' ? p.conditions : {};
  const conditions = {};
  for (const k of CONDITION_KEYS) conditions[k] = !!cIn[k];
  const patient = {
    ageYears: isNum(age) ? age : null,
    weightKg: isNum(w) ? w : null,
    sex,
    pregnant,
    breastfeeding,
    renal: RENAL_VALUES.includes(renal) ? renal : 'normal',
    hiv: { positive: hivPos || !!hivIn.positive, art: ART_VALUES.includes(art) ? art : 'none', cd4: isNum(hivIn.cd4) ? hivIn.cd4 : null, boosted: (hivPos || !!hivIn.positive) && BOOSTED_ART.includes(art), impliedByArt: artGiven && hivIn.positive == null },
    conditions,
    isChild: isNum(age) ? age < 18 : false, // 指引 8.1：兒童指未滿 18 歲
    renalImpaired: renal === 'ccr_lt30' || renal === 'hemodialysis',
    renalUnknown: renal === 'unknown',
    weightExtremeForAge: weightExtreme, weightConfirmed: p.weightConfirmed === true,
  };
  return { ok: errors.length === 0, errors, patient };
}

function failTrace(errors) { const t = []; fire(t, 'GEN-INVALID-INPUT', { fields: (Array.isArray(errors) ? errors : []).map((e) => (e && typeof e.field === 'string' ? e.field : '')).slice(0, 20) }, '輸入無效：不輸出結果'); return t; }
/** 臨床前提未滿足（非輸入格式錯誤）之拒絕：以專屬之標題與規則呈現，不稱為「輸入資料不完整或不合理」 */
export const PRECONDITION_TITLES = Object.freeze({
  REEVALUATION_AFTER_GAP_REQUIRED: '須先完成中斷後重新評估（身體檢查、臨床評估與 1 個月內胸部 X 光）',
  PRETREATMENT_CXR_REQUIRED: '開始服藥前須有 1 個月內之胸部 X 光並排除活動性結核病',
  NEEDS_CONFIRMATION: '請先確認體重與年齡無誤',
  INELIGIBLE_TARGET: '所選之處方不適用於此病人或指標個案之藥敏',
  NEEDS_INPUT: '尚缺必要之臨床資料',
  TB_SCHEDULE_INVALID: '連續中斷 2 個月以上（失落）：須先完成中斷評估並依再治原則處理',
  LTBI_SCHEDULE_INVALID: '無法於完治期限內完成：應重啟治療',
  LTBI_GATE_REQUIRED: '潛伏結核感染治療之排程須由處方建議產生（或明示手動模式）',
});
export function failure(errors, extra = {}) {
  const list = Array.isArray(errors) ? errors : [];
  const pre = list.length && list.every((e) => e && typeof e.code === 'string' && Object.prototype.hasOwnProperty.call(PRECONDITION_TITLES, e.code)) ? list[0].code : null;
  const trace = failTrace(list);
  if (pre) fire(trace, 'GEN-PRECONDITION', { codes: [...new Set(list.map((e) => e.code))] }, '臨床前提未滿足：不輸出結果');
  return {
    ok: false,
    errors,
    alerts: [pre
      ? alert('danger', 'PRECONDITION_NOT_MET', PRECONDITION_TITLES[pre], list.map((e) => e.message).join('；') + (/[。」]$/.test(String(list[list.length - 1].message)) ? '' : '。') + '未輸出排程、劑量或處方；請完成上述事項後再試。', null, 'TOOL', 'GEN-PRECONDITION')
      : alert('danger', 'INVALID_INPUT', '輸入資料不完整或不合理',
        list.map((e) => e.message).join('；') + '。未輸出任何劑量或處方，請修正後再試，或個別化評估。', null, 'TOOL')],
    trace,
    ...extra,
  };
}

export function fmtKg(w) { return `${round1(w)} kg`; }
export function ageLabel(age) {
  if (age < 2) return `${Math.round(age * 12)} 個月`;
  return `${Math.floor(age)} 歲`;
}
