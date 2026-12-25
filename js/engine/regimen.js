// 活動性結核病處方建議（第四、五、七、八、九、十二章）
import { LETTER_TO_DRUG, DRUGS } from './drugs.js';
import { calcDose, RENAL_ADJUSTED } from './dosing.js';
import { fdcOptions } from './fdc.js';
import { RULES } from './rules.js';
import { normalizePatient, failure, fire, alert, cite, DAYS_PER_MONTH, round1, isBoostedArt, artRifamycin, ART_LABEL, table, lookup, comedications, rifamycinForArt, hivRifamycinAdvice, rmpStatus, rmpResistant } from './util.js';

export const SITES = table({
  pulmonary: '肺結核', lymph: '結核性淋巴腺炎', pleural: '結核性肋膜炎', genitourinary: '生殖泌尿道結核',
  bone_joint: '骨/關節結核', cns: '中樞神經系統結核（含腦膜炎）', abdominal: '腹部結核',
  pericardial: '結核性心包膜炎', miliary: '粟粒性（散播性）結核', other_ep: '其他肺外結核',
});
export const HISTORIES = table({
  new: '新病人', relapse: '復發', after_ltfu: '失落再治', after_failure: '失敗再治',
  other_previously_treated: '其他曾接受治療', unknown: '治療史不明',
});
const RETREAT = ['relapse', 'after_ltfu', 'after_failure', 'other_previously_treated'];
const C4 = (ref, q) => cite('第四章', ref, q);
const C5 = (ref) => cite('第五章', ref);
const C12 = (ref) => cite('第十二章', ref);

export function normalizeDisease(input) {
  const d = input && typeof input === 'object' ? input : {};
  const errors = [];
  const history = d.history == null ? 'new' : d.history;
  if (!lookup(HISTORIES, history)) errors.push({ field: 'history', code: 'INVALID_INPUT', message: `治療史需為 ${Object.keys(HISTORIES).join(' / ')}` });
  const site = d.site == null ? 'pulmonary' : d.site;
  if (!lookup(SITES, site)) errors.push({ field: 'site', code: 'INVALID_INPUT', message: `部位需為 ${Object.keys(SITES).join(' / ')}` });
  const dstIn = d.dst && typeof d.dst === 'object' ? d.dst : {};
  const dst = {};
  for (const k of ['inh', 'rmp', 'emb', 'pza', 'fq', 'lzd', 'bdq']) {
    const v = dstIn[k] == null ? 'U' : dstIn[k];
    if (!['S', 'R', 'U'].includes(v)) errors.push({ field: `dst.${k}`, code: 'INVALID_INPUT', message: "藥敏結果需為 'S' / 'R' / 'U'" });
    dst[k] = ['S', 'R', 'U'].includes(v) ? v : 'U';
  }
  const rmpMolecular = d.rmpMolecular == null ? 'not_done' : d.rmpMolecular;
  const rmpMolecularRecent = d.rmpMolecularRecent == null ? 'not_done' : d.rmpMolecularRecent; // 「最新痰檢體」之快速分子檢測（治療中才得知 Hr-TB 時用以排除續發 RMP 抗藥；12.3.1(2)、13.3.1）
  if (!['not_done', 'sensitive', 'resistant'].includes(rmpMolecularRecent)) errors.push({ field: 'rmpMolecularRecent', code: 'INVALID_INPUT', message: '最新痰檢體之 rpoB 分子檢測需為 not_done / sensitive / resistant' });
  if (d.hrIdentifiedAfterStart && !(d.dst && typeof d.dst === 'object' && d.dst.inh === 'R')) errors.push({ field: 'hrIdentifiedAfterStart', code: 'INVALID_INPUT', message: d.dst && typeof d.dst === 'object' && d.dst.inh === 'S' ? '已標示「治療中才得知 INH 抗藥」，但 INH 藥敏輸入為敏感：兩者互相矛盾，請確認' : '已標示「治療中才得知 INH 抗藥」，但 INH 藥敏未輸入為抗藥：請將 INH 藥敏設為抗藥（R），或取消此標示' });
  if (!['not_done', 'sensitive', 'resistant'].includes(rmpMolecular)) errors.push({ field: 'rmpMolecular', code: 'INVALID_INPUT', message: 'rpoB 分子檢測需為 not_done / sensitive / resistant' });
  let intolerant = [];
  if (d.intolerant == null) intolerant = [];
  else if (typeof d.intolerant === 'string') intolerant = [...new Set(d.intolerant.toUpperCase().replace(/[\s,、+]/g, '').split(''))];
  else if (Array.isArray(d.intolerant)) intolerant = [...new Set(d.intolerant.map((x) => (typeof x === 'string' ? x.toUpperCase() : x)))];
  else { errors.push({ field: 'intolerant', code: 'INVALID_INPUT', message: "無法使用的藥物需為陣列，如 ['H','Z']" }); }
  if (intolerant.some((x) => !['H', 'R', 'E', 'Z', 'B'].includes(x))) {
    errors.push({ field: 'intolerant', code: 'INVALID_INPUT', message: "無法使用的藥物需為 'H','R','E','Z','B'（B=rifabutin）；含無法辨識之代碼" });
    intolerant = [];
  }
  return {
    ok: errors.length === 0, errors,
    disease: {
      history: lookup(HISTORIES, history) ? history : 'new', site: lookup(SITES, site) ? site : 'pulmonary', dst, rmpMolecular, rmpMolecularRecent: ['not_done', 'sensitive', 'resistant'].includes(rmpMolecularRecent) ? rmpMolecularRecent : 'not_done', intolerant,
      cavitaryOrExtensive: !!d.cavitaryOrExtensive,
      month2CulturePositive: d.month2CulturePositive === true,
      pzaFullIntensive: d.pzaFullIntensive !== false,
      severe: !!d.severe,
      smearPositive: !!d.smearPositive,
      hrIdentifiedAfterStart: !!d.hrIdentifiedAfterStart,
      hrHighRisk: !!d.hrHighRisk,
      bilateralCavities: !!d.bilateralCavities,
    },
  };
}

/* ---------------- 共用組件 ---------------- */
function drugLine(code, p, role = 'core', note = '', ctx = {}) {
  const dose = calcDose(code, p, ctx);
  dose.role = role;
  if (note) dose.roleNote = note;
  return dose;
}
function mkPhase(id, label, monthsMin, monthsMax, drugs, extra = {}) {
  return {
    id, label,
    months: { min: monthsMin, max: monthsMax },
    days: { min: monthsMin * DAYS_PER_MONTH, max: monthsMax * DAYS_PER_MONTH },
    doses: { min: monthsMin * DAYS_PER_MONTH, max: monthsMax * DAYS_PER_MONTH },
    drugs, choices: [], fdcOptions: [], ...extra,
  };
}
const letterOf = (code) => (code === 'LFX' || code === 'MFX' ? 'Q' : DRUGS[code].letter);
function codeOf(phases) {
  return phases.map((ph) => {
    const m = ph.months.min === ph.months.max ? `${ph.months.min}` : `${ph.months.min}–${ph.months.max}`;
    if (ph.pending) return `${m}（依藥敏與專家建議）`;
    const usable = (d) => !d.contraindicated && (d.role === 'core' || d.role === 'optional');
    const lim = ph.drugs.filter((d) => usable(d) && d.onlyFirstMonths);
    const core = ph.drugs.filter((d) => d.role === 'core' && usable(d) && !d.onlyFirstMonths).map((d) => letterOf(d.drug)).join('');
    const opt = ph.drugs.filter((d) => d.role === 'optional' && usable(d) && !d.onlyFirstMonths).map((d) => letterOf(d.drug)).join('');
    const ch = ph.choices.filter((c) => c.options.length).length ? '+' + ph.choices.filter((c) => c.options.length).map((c) => c.short).join('+') : '';
    const limTxt = lim.map((d) => `[${letterOf(d.drug)}≤${d.onlyFirstMonths}]`).join('');
    return `${m}${core}${opt ? `(${opt})` : ''}${limTxt}${ch}`;
  }).join(' / ');
}
function collect(result) {
  for (const ph of result.phases) {
    const all = [...ph.drugs, ...ph.choices.flatMap((c) => c.options)];
    for (const d of all) {
      result.trace.push(...d.trace);
      for (const a of d.alerts) if (!result.alerts.some((x) => x.code === a.code && x.title === a.title && x.level === a.level && x.detail === a.detail)) result.alerts.push(a); // 同代碼而等級或內容不同者（如各藥之 PEDS_RENAL）皆保留，不得因去重而遺失危險等級
    }
  }
}
function attachFdc(result, p) {
  for (const ph of result.phases) {
    const daily = ph.drugs.filter((d) => (d.role === 'core' || d.role === 'optional') && !d.contraindicated && ['INH', 'RMP', 'PZA', 'EMB'].includes(d.drug)).map((d) => d.drug);
    if (!(daily.includes('INH') && daily.includes('RMP'))) continue;
    const f = fdcOptions(p, daily, ph.embCtx || {});
    if (f.ok && f.options.length) {
      for (const o of f.options) o.complements = o.complements.map((c) => ph.drugs.find((x) => x.drug === c.drug && x.role !== 'omitted') || c); // 補充單方一律取自該階段之藥物列，避免兩者不一致
      ph.fdcOptions = f.options;
      fire(result.trace, 'TB-FDC', { phase: ph.id, drugs: daily }, `列出 ${f.options.length} 種複方選項（適用 ${f.options.filter((o) => o.suitable).length} 種）`);
      result.trace.push(...f.trace);
    }
  }
}

function monitoring(result, p, hasEmb, hasInjectable) {
  const m = [
    { when: '治療前', item: '確認細菌學證據、DST；評估營養、糖尿病、腎功能、病毒性肝炎、藥物交互作用；胸部 X 光', cite: C4('4.1') },
    { when: '治療前', item: 'HBsAg、anti-HCV；若病人未拒絕，同時檢測 HIV', cite: C5('5.1.2-4') },
    { when: '治療前及第 2、4、8 週', item: 'CBC/DC、AST、ALT、bilirubin、uric acid、BUN、creatinine（有肝炎/HIV 或基礎值異常者更密集）；治療前檢查飯前血糖或 HbA1c', cite: C5('5.1.2-5') },
    { when: '治療約 2 個月、5 個月及完治時', item: '痰塗片及分枝桿菌培養；塗片或培養陽性者每月追蹤至陰轉；滿 4 個月再驗痰以排除治療失敗', cite: C5('5.1.2-2') },
    { when: '治療前、治療後 1–2 個月及完治時', item: '胸部 X 光', cite: C5('5.1.2-3') },
    { when: '完治後', item: '第一年每半年追蹤一次，此後每年一次（胸部 X 光；有症狀時驗痰）', cite: C5('5.1.3') },
  ];
  if (hasEmb) m.push({ when: '使用 EMB 期間每月', item: '視力及辨色力檢查；視力改變立即回診', cite: C5('5.1.2-6') });
  if (hasInjectable) m.push({ when: '使用針劑期間', item: '追蹤聽力及平衡功能、腎功能', cite: C5('5.1.2-7') });
  if (p.conditions.diabetes) m.push({ when: '治療期間', item: '持續追蹤血糖控制並調整糖尿病用藥（RMP 會降低口服降血糖藥效果）', cite: C5('5.1.2-5') });
  result.monitoring = m;
  fire(result.trace, 'TB-MONITOR', { hasEmb, hasInjectable }, `列出 ${m.length} 項監測`);
}

/**
 * 共用（m3）：pyridoxine 之建議——依病人條件與「實際使用之藥物」計算（4.2-4、4.6.2、4.7；6.1.1 4-2；6.2.3 2-5；6.2.5 2-6）。
 * 處方建議（commonContext）、adjunctsFor()（依選擇重算）與審核（依所開處方）皆呼叫此函式。
 * @param p 正規化之病人  @param drugs Set<string>|string[] 實際使用之藥物代碼  @param csDoseMg cycloserine 每日劑量（如有）
 */
export function pyridoxineAdjunct(p, drugs, csDoseMg) {
  const set = drugs instanceof Set ? drugs : new Set(drugs || []);
  const has = (x) => set.has(x), c = p.conditions;
  const reasons = [];
  if (c.diabetes) reasons.push('糖尿病');
  if (p.renalImpaired || c.uremia) reasons.push(c.uremia ? '尿毒症/腎功能不全' : '腎功能不全');
  if (c.malnutrition) reasons.push('營養不良');
  if (c.chronicLiverDisease) reasons.push('慢性肝病');
  if (c.alcoholism) reasons.push('酗酒');
  if (p.hiv.positive) reasons.push('感染 HIV');
  if (c.peripheralNeuropathy) reasons.push('末梢神經炎');
  if (c.epilepsy) reasons.push('癲癇');
  if (p.pregnant) reasons.push('懷孕');
  if (p.breastfeeding) reasons.push('哺乳');
  if (has('CS')) reasons.push('使用 cycloserine');
  if (has('TBN')) reasons.push('使用 prothionamide');
  if (!(reasons.length && (has('INH') || has('CS') || has('TBN')))) return null;
  const strong = p.pregnant || p.renalImpaired || has('CS');
  // should：4.6.2（孕婦「應」）、4.7（腎功能不全「應加開」）、6.2.5 2-6（cycloserine「必須」）；recommended：6.2.3 2-5（prothionamide「建議同時補充」）、6.1.1 4-2（孕婦、糖尿病、尿毒症、癲癇、酗酒、營養不良「最好同時投予」）；其餘 4.2-4「可以考慮」
  const recommended = has('TBN') || c.diabetes || c.uremia || c.epilepsy || c.alcoholism || c.malnutrition;
  const strength = strong ? 'should' : recommended ? 'recommended' : 'consider';
  let dose = '50 mg/日';
  const parts = [];
  if (has('CS') && Number.isFinite(csDoseMg)) parts.push(`cycloserine ${csDoseMg} mg/日 → 每 250 mg 補充 50 mg＝${Math.round(csDoseMg / 250 * 50)} mg/日（6.2.5 2-6：必須補充）`);
  if (has('TBN')) parts.push(p.isChild ? `prothionamide：1–2 mg/kg/day（${Math.round(p.weightKg)}–${Math.round(2 * p.weightKg)} mg，通常 10–50 mg/day；6.2.3 2-5）` : 'prothionamide：成人 100 mg/day（6.2.3 2-5）');
  if (parts.length) dose = parts.join('；') + (has('INH') ? '；INH：50 mg/日（4.2-4）' : '');
  return { id: 'pyridoxine', name: 'pyridoxine（vitamin B6）', dose, strength, reasons, cite: C4('4.2-4、4.6.2、4.7；第六章 6.1.1 4-2、6.2.3 2-5、6.2.5 2-6') };
}
/**
 * m3：依實際之選擇（選擇性藥物、擇一藥物）重新計算輔助用藥；排程與畫面於使用者選定後呼叫。
 * @param regimen recommendTbRegimen() 之結果  @param selection {optional?, choices?}  @param patientInput 與產生 regimen 時相同之病人輸入
 * @returns {Array} adjuncts（pyridoxine 依選定藥物重算；其餘沿用 regimen.adjuncts）
 */
export function adjunctsFor(regimen, selection, patientInput) {
  if (!regimen || typeof regimen !== 'object' || !Array.isArray(regimen.phases)) return [];
  const base = Array.isArray(regimen.adjuncts) ? regimen.adjuncts : [];
  const n = normalizePatient(patientInput);
  if (!n.ok) return base.map((a) => ({ ...a }));
  const sel = selection && typeof selection === 'object' ? selection : {};
  const optFor = (phId) => { const o = sel.optional; const list = Array.isArray(o) ? o : (o && typeof o === 'object' && Array.isArray(o[phId]) ? o[phId] : []); return list.filter((x) => typeof x === 'string'); };
  const ch = sel.choices && typeof sel.choices === 'object' ? sel.choices : {};
  const used = new Set(); let cs = null;
  for (const ph of regimen.phases) {
    if (!ph || !Array.isArray(ph.drugs)) continue;
    const want = optFor(ph.id);
    for (const x of ph.drugs) if (x && !x.contraindicated && x.doseMg != null && x.gateKind !== 'precondition' && (x.role === 'core' || (x.role === 'optional' && want.includes(x.drug)))) { used.add(x.drug); if (x.drug === 'CS') cs = x.doseMg; }
    for (const c of Array.isArray(ph.choices) ? ph.choices : []) { const pk = (c.id && typeof ch[c.id] === 'string') ? ch[c.id] : (typeof ch[ph.id] === 'string' ? ch[ph.id] : null); const o = pk && Array.isArray(c.options) ? c.options.find((q) => q && q.drug === pk && !q.contraindicated) : null; if (o) { used.add(o.drug); if (o.drug === 'CS') cs = o.doseMg; } }
  }
  const b6 = pyridoxineAdjunct(n.patient, used, cs);
  return [...base.filter((a) => a && a.id !== 'pyridoxine').map((a) => ({ ...a })), ...(b6 ? [b6] : [])];
}
function commonContext(result, p, d, opts = {}) {
  const A = result.alerts, T = result.trace, c = p.conditions;
  const drugs = new Set(result.phases.flatMap((ph) => ph.drugs.filter((x) => !x.contraindicated && x.role !== 'omitted').map((x) => x.drug)));
  const has = (x) => drugs.has(x);
  const csLine = result.phases.flatMap((ph) => ph.drugs).find((x) => x.drug === 'CS' && x.role !== 'omitted' && x.doseMg != null);
  const b6 = pyridoxineAdjunct(p, drugs, csLine ? csLine.doseMg : null);
  if (b6) {
    fire(T, 'TB-B6', { reasons: b6.reasons, cs: !!csLine, tbn: has('TBN') }, `${b6.strength === 'should' ? '應' : b6.strength === 'recommended' ? '建議' : '可考慮'}給予 pyridoxine：${b6.dose}`);
    result.adjuncts.push(b6);
  }
  // m3：擇一／選擇性藥物（如兒童腦膜炎之 prothionamide）選定後，輔助用藥須以 adjunctsFor(regimen, selection, patient) 重新計算
  result.adjunctsDependOnSelection = result.phases.some((ph) => [...ph.drugs.filter((x) => x.role === 'optional'), ...ph.choices.flatMap((c) => c.options)].some((x) => ['TBN', 'CS', 'INH'].includes(x.drug) && !x.contraindicated));
  const fqUsed = result.phases.some((ph) => ph.drugs.some((x) => ['LFX', 'MFX'].includes(x.drug) && x.role !== 'omitted') || ph.choices.some((ch) => ch.options.some((o) => ['LFX', 'MFX'].includes(o.drug))));
  if (p.breastfeeding && fqUsed) {
    fire(T, 'TB-BREASTFEED-FQ', { breastfeeding: true }, '哺乳婦女除非必要不建議使用 fluoroquinolone');
    A.push(alert('warning', 'BREASTFEEDING_FQ', '哺乳婦女使用 fluoroquinolone', '6.2.1 3-3：哺乳婦女因考慮幼兒可能會有關節病變，除非必要否則不建議使用 levofloxacin/moxifloxacin；處方含 FQ 時請確認必要性並與病人討論哺乳方式。', cite('第六章', '6.2.1 3-3')));
  }
  if (p.pregnant) {
    fire(T, 'TB-PREG', { pregnant: true }, '孕婦可用 PZA；INH 併用 pyridoxine；避免 aminoglycosides、prothionamide');
    A.push(alert('info', 'PREGNANCY', '懷孕', '孕婦可以吃 PZA；服用 INH 時應同時開立 pyridoxine。避免 aminoglycosides 與 prothionamide。已確診者可考慮不照胸部 X 光（如需照須防護腹部），以查痰與症狀追蹤。', C4('4.6.2')));
  }
  if (p.breastfeeding) {
    fire(T, 'TB-BREASTFEED', { breastfeeding: true }, '服用一線藥可哺乳');
    A.push(alert('info', 'BREASTFEEDING', '哺乳', '吃著一線藥的婦女可以哺乳；母乳中藥物濃度低，不影響小孩健康，也不具治療效果。fluoroquinolone 除非必要不建議使用。', C4('4.6.2-4')));
  }
  if (p.sex === 'F' && !p.pregnant && p.ageYears >= 12 && p.ageYears <= 50 && (has('RMP') || has('RFB'))) {
    fire(T, 'TB-OCP', { sex: p.sex, ageYears: Math.floor(p.ageYears) }, '提醒避孕藥失效，改採其他避孕方式');
    A.push(alert('info', 'OCP', '生育年齡婦女', '開立 RMP 時提醒：口服避孕藥容易失敗，建議改採其他方法避孕；安排胸部 X 光前先確認是否懷孕。', C4('4.6.1')));
  }
  if (p.renalUnknown) {
    fire(T, 'TB-RENAL-UNKNOWN', { renal: p.renal }, '以腎功能正常之劑量輸出；須先確認 CCr');
    // n3（I4′）：處方含須依腎功能調整之藥物而腎功能不明 → 危險等級，排程前須確認已檢查腎功能（4.7）；所列為腎功能正常時之劑量
    const renalDrugs = [...new Set(result.phases.flatMap((ph) => [...ph.drugs, ...ph.choices.flatMap((ch) => ch.options)]).filter((x) => x.role !== 'omitted' && !x.contraindicated && x.doseMg != null && RENAL_ADJUSTED.includes(x.drug)).map((x) => x.drug))];
    result.renalAssumedNormal = renalDrugs.length > 0;
    A.push(alert(renalDrugs.length ? 'danger' : 'warning', 'RENAL_UNKNOWN', renalDrugs.length ? `腎功能不明：${renalDrugs.join('、')} 所列為「腎功能正常時之劑量」，排程前須先確認 CCr` : '腎功能不明：以下劑量以腎功能正常計算，請先確認 CCr', 'CCr <30 mL/min 或透析時，EMB、PZA、levofloxacin 須改為每週 3 次，針劑改每週 2–3 次，rifabutin 減半，cycloserine 減量，且不可使用含 PZA/EMB 之複方；INH 應加開 pyridoxine。治療前應檢查 BUN、creatinine（無法取得 CCr 時可用 eGFR 公式估算）。', C4('4.7；第五章 5.1.2-5')));
  }
  if (p.renalImpaired) {
    fire(T, 'TB-RENAL', { renal: p.renal }, 'INH、RMP 不變並加開 pyridoxine；EMB、PZA 劑量不變、每週 3 次；不開立含 PZA 複方');
    A.push(alert('warning', 'RENAL', '腎功能異常（CCr <30 mL/min 或透析）', 'INH 及 RMP 不須改變劑量和頻率，但應加開 pyridoxine；EMB 及 PZA 不須改變劑量，但頻率改每週 3 次。透析當天的藥於透析後吃。不應開立含 PZA 之複方（AKT-4、Rifater）。', C4('4.7')));
  }
  for (const cm of comedications(p, null).filter((q) => ['antiepileptic', 'methadone'].includes(q.key))) if (has('RMP') || has('RFB')) {
    fire(T, 'TB-COMEDICATION', { comedication: cm.key }, '提醒 rifamycin 與併用藥之交互作用');
    A.push(alert('warning', 'COMEDICATION', `併用${cm.label}`, cm.note, cite('第六章', '6.1.2；第十章 10.2.4')));
  }
  if (c.anticoagulant && (has('RMP') || has('RFB'))) {
    fire(T, 'TB-ANTICOAG', { anticoagulant: true }, '可考慮以 rifabutin 取代 RMP 並監測');
    A.push(alert('warning', 'ANTICOAGULANT', '使用口服抗凝血劑', 'RMP 會影響 warfarin 及 NOAC 之功能；rifabutin 對抗凝血劑代謝影響較低，可考慮以 rifabutin 取代，並持續觀察臨床反應，提醒病人與開立抗凝血劑之醫師注意血栓和出血風險。', C4('4.2-5-2')));
  }
  if (c.transplant) {
    fire(T, 'TB-TRANSPLANT', { transplant: true }, '不刻意避開 RMP/rifabutin；依抗排斥藥血中濃度調整；多專科討論');
    A.push(alert('warning', 'TRANSPLANT', '器官移植服用抗排斥藥', '建議不要刻意避開 RMP/rifabutin；可依抗排斥藥的血清濃度調整劑量，並與器官移植專家、感染科醫師及疾管署推薦之結核病專家共同討論處方。', C4('4.2-6')));
  }
  if (has('EMB') && (c.visualImpairment || p.ageYears >= 65 || p.renalImpaired)) {
    fire(T, 'TB-EMB-VISION-RISK', { visualImpairment: c.visualImpairment, ageYears: Math.floor(p.ageYears), renal: p.renal }, '視神經炎高風險：確定全敏感後可考慮停用 EMB，每月查視力');
    A.push(alert('warning', 'EMB_RISK', 'EMB 視神經炎風險較高', '老年（本工具以 ≥65 歲提示，指引未定義年齡）、腎功能不佳或既有視力問題者較易發生視神經炎；確定為藥物全敏感之結核病後，可考慮停止使用 EMB。使用期間每月檢查視力及辨色力。', C5('5.1.2-6')));
  }
  if (has('PZA') && c.gout) {
    fire(T, 'TB-GOUT', { gout: true }, '注意痛風發作；不可用 allopurinol 治療 PZA 造成之高尿酸');
    A.push(alert('warning', 'GOUT', '痛風/高尿酸病史', 'PZA 會造成高尿酸血症；痛風病人需注意發作或暫時停用 PZA。尿酸 >13 mg/dL 或症狀嚴重時停 PZA；不可使用 allopurinol（可考慮 benzbromarone）。', cite('第六章', '6.1.3 4-2')));
  }
  if (c.chronicLiverDisease || c.alcoholism) {
    fire(T, 'TB-LIVER', { chronicLiverDisease: c.chronicLiverDisease, alcoholism: c.alcoholism }, '肝炎高風險：更密集追蹤肝功能，避免飲酒');
    A.push(alert('warning', 'LIVER', '肝炎高風險', '有慢性肝病/病毒性肝炎/酗酒者治療中發生肝炎機會較高，返診與肝功能檢查應更密集；務必避免飲酒及自行服用其他藥物、補品。', C5('5.1.2-5、5.2.2-1')));
  }
  if (!opts.skipMonitoring) monitoring(result, p, has('EMB'), [...drugs].some((x) => DRUGS[x].injectable));
}

function hivContext(result, p, d) {
  if (!p.hiv.positive) return;
  const A = result.alerts, T = result.trace, cd4 = p.hiv.cd4, art = p.hiv.art;
  const hasRmp = result.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RMP' && x.role !== 'omitted'));
  const hasRfb = result.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RFB' && x.role !== 'omitted'));
  const hasRif = hasRmp || hasRfb;
  // M5：ART × rifamycin 之警示由共用函式 hivRifamycinAdvice() 產生（重新給藥流程亦同）
  for (const it of hivRifamycinAdvice(p.hiv, { RMP: hasRmp, RFB: hasRfb }).items) {
    if (it.ruleId === 'TB-HIV-ART-AGENT' && result.artReviewRequired) continue;
    if (it.alert.code === 'HIV_PI') continue; // 由 boostedAlert() 於換藥時加入
    if (it.expertConsult) result.expertConsult = true;
    fire(T, it.ruleId, it.inputs, it.outcome);
    A.push(it.alert);
  }
  let timing;
  const cns = d.site === 'cns';
  if (art !== 'none') timing = '已在服用 ART 者：應同時投予抗結核藥物與 ART。';
  else if (cns) timing = '合併結核性腦膜炎：抗結核治療後 2–8 週再加上 ART（CD4 <50 者在嚴密監控下可考慮第 2 週加上）。';
  else if (cd4 == null) timing = 'CD4 未輸入：CD4 <50 者 2 週內開始 ART；CD4 ≥50 者可於 2–4 週開始，間隔最好不超過 8–12 週。';
  else if (cd4 < 50) timing = 'CD4 <50 cells/μl 且無結核性腦膜炎：抗結核藥物開始後 2 週內開始 ART。';
  else timing = 'CD4 ≥50 cells/μl：可於抗結核藥物使用後 2–4 週開始 ART（體質耗弱、貧血、營養不良或全身性結核者建議 2–4 週）；若延後，兩類藥物開始間隔最好不超過 8–12 週。';
  fire(T, 'TB-HIV-ART-TIMING', { art, cd4, cns }, timing);
  A.push(alert('info', 'HIV_ART_TIMING', 'ART 開始時機', timing + ' 注意免疫重建症候群（IRIS）。', cite('第九章', '9.4')));
}

/* ---------------- 抗藥性 ---------------- */
function drReferral(p, d, T) {
  const rmpR = rmpResistant(d);
  const fqR = d.dst.fq === 'R';
  const xdr = fqR && (d.dst.lzd === 'R' || d.dst.bdq === 'R');
  const cls = xdr ? 'XDR-TB' : fqR ? 'pre-XDR-TB' : d.dst.inh === 'R' ? 'MDR-TB' : 'RR-TB';
  const result = blank('mdr_rr_referral');
  result.referral = true;
  result.drtbAvailable = true; // 抗藥性結核病處方與檢核模組（recommendDrTb）可用：供畫面導向
  result.classification = cls;
  result.title = `${cls}：轉介抗藥性結核病醫療照護體系（TMTC）`;
  result.regimenCode = '—（不自動設計處方）';
  result.summary = '對 rifampin 抗藥（含分子檢測 rpoB 突變）之結核病，比照多重抗藥性結核病處理；本工具不自動設計處方，請轉介 TMTC 團隊。以下僅列出指引第十二章之處方選項與排除條件供討論參考。';
  fire(result.trace, 'TB-RR-REFERRAL', { dstRmp: d.dst.rmp, rmpMolecular: d.rmpMolecular, dstInh: d.dst.inh }, `${cls}：轉介 TMTC`);
  if (d.dst.rmp === 'R' && (d.rmpMolecular === 'sensitive' || d.rmpMolecularRecent === 'sensitive')) {
    result.rmpDiscordant = true;
    result.alerts.push(alert('warning', 'RMP_DISCORDANT', 'RMP 傳統藥敏與分子檢測不一致', '傳統藥敏為 RMP 抗藥而分子檢測為敏感：兩者不一致時不可逕視為敏感（分子檢測僅涵蓋常見突變；亦可能為檢體或檢驗誤差）。本工具以抗藥處理，請複驗並與專家／TMTC 討論。', C12('12.3.1；第三章 3.3.5')));
  }
  if ((d.dst.rmp === 'S' && (d.rmpMolecular === 'resistant' || d.rmpMolecularRecent === 'resistant')) || (d.rmpMolecular === 'sensitive' && d.rmpMolecularRecent === 'resistant')) {
    result.rmpDiscordant = true;
    result.alerts.push(alert('warning', 'RMP_DISCORDANT', 'RMP 分子檢測與傳統藥敏不一致', '分子檢測為 RMP 抗藥而培養藥敏為敏感時，須考慮邊緣性 RMP 抗藥（borderline resistance），本工具以抗藥處理，請與專家討論。', C12('12.3.1')));
  }
  if (fqR && !xdr) fire(result.trace, 'TB-PREXDR', { fq: 'R' }, 'pre-XDR-TB：可考慮 BPaL 或個人化長程處方');
  if (xdr) fire(result.trace, 'TB-XDR', { fq: 'R', lzd: d.dst.lzd, bdq: d.dst.bdq }, 'XDR-TB：個人化處方，評估手術');
  result.alerts.push(alert('danger', 'DR_REFERRAL', `${cls}：請轉介 TMTC 團隊`,
    'RR/MDR-TB 不再建議以 18 個月一線藥治療；處方調整務必與疾管署推薦之專家共同討論，最好轉介至疾管署指定之抗藥性結核病醫療照護體系團隊。切勿僅加入單一藥物。', C12('12.3.2')));
  const child14 = p.ageYears < 14, preg = p.pregnant || p.breastfeeding;
  const sevEpBpal = ['miliary', 'cns', 'bone_joint'].includes(d.site);
  const sevEp9 = ['miliary', 'cns', 'bone_joint', 'pericardial'].includes(d.site);
  const ex = (conds) => conds.filter(([c]) => c).map(([, t]) => t);
  const o = [];
  const long = { id: 'long', name: '個人化長程處方', composition: 'Group A 三種（FQ、BDQ、LZD）+ 至少一種 Group B（CFZ 或 CS）；不足時由 Group B/C 補足至少 4 種有效藥', duration: '18–20 個月，或培養陰轉後 15–17 個月', excluded: [] };
  const nine = { id: '9m_oral', name: '9 個月標準化全口服處方', composition: '4–6 BDQ(6m)-FQ-CFZ-PZA-EMB-Hh-PTO / 5 FQ-CFZ-PZA-EMB（國內無 ETO，以 PTO 取代；孕婦以 2 個月 LZD 取代 ETO/PTO）', duration: '9–11 個月',
    excluded: ex([[fqR, '已知或懷疑對 FQ 抗藥'], [d.bilateralCavities, '嚴重肺結核（雙側空洞病灶）'], [sevEp9, '嚴重肺外結核（粟粒性、中樞神經、骨關節、心包膜）'], [p.isChild && child14 && d.site !== 'pulmonary' && d.site !== 'lymph', '14 歲以下兒童之淋巴結核以外肺外結核']]) };
  const bpalm = { id: 'bpalm', name: 'BPaLM', composition: '6 BDQ-Pa-LZD-MFX（BDQ 400 mg/day ×2 週→200 mg 每週 3 次；Pa 200 mg/day；LZD 600 mg/day；MFX 400 mg/day）', duration: '固定 6 個月',
    excluded: ex([[child14, '14 歲以下兒童'], [preg, '懷孕及哺乳婦女'], [sevEpBpal, '嚴重肺外結核（粟粒性、中樞神經、骨關節）'], [fqR, 'FQ 抗藥（改 BPaL）']]) };
  const bpal = { id: 'bpal', name: 'BPaL', composition: '6–9 BDQ-Pa-LZD（劑量同 BPaLM，不含 MFX）；可用於 pre-XDR-TB', duration: '6 個月；第 4–6 個月仍培養陽性可延長至 9 個月',
    excluded: ex([[child14, '14 歲以下兒童'], [preg, '懷孕及哺乳婦女'], [sevEpBpal, '嚴重肺外結核（粟粒性、中樞神經、骨關節）'], [xdr, 'LZD 或 BDQ 抗藥（XDR-TB）']]) };
  if (xdr) { nine.excluded.push('XDR-TB'); bpalm.excluded.push('XDR-TB'); }
  o.push(long, nine, bpalm, bpal);
  for (const x of o) x.applicable = x.excluded.length === 0;
  result.drOptions = o;
  result.drReference = { bpalDosing: '表 12-2：BDQ 400 mg qd ×2 週→200 mg tiw（或 200 mg qd ×8 週→100 mg qd）；pretomanid 200 mg qd；linezolid 600 mg qd；moxifloxacin 400 mg qd（僅 BPaLM）。', cite: C12('表 12-1、12-2、12-3') };
  if (p.hiv.positive) result.alerts.push(alert('info', 'DR_HIV', 'HIV 合併抗藥性結核', '處方無特別限制，但需注意交互作用（如 efavirenz 會降低 BDQ 濃度）；不論 CD4 高低皆建議儘早（以抗結核治療 2 週內為原則）開始 ART。', C12('12.3.5')));
  if (p.pregnant || p.breastfeeding) result.alerts.push(alert('warning', 'DR_PREG', '懷孕/哺乳合併抗藥性結核', '不建議 BPaLM/BPaL；若用 9 個月全口服或個人化長程處方，宜避免 ETO/PTO 和針劑。抗藥結核孕婦若病情允許可延至第二孕期再開始治療。', C12('12.3.5')));
  void T;
  return result;
}

function blank(category) {
  return {
    ok: true, category, title: '', summary: '', regimenCode: '', referral: false, expertConsult: false,
    phases: [], totalMonths: { min: 0, max: 0 }, adjuncts: [], alerts: [], monitoring: [], trace: [], errors: [],
  };
}
const INTOL_MAP = { H: 'INH', R: 'RMP', E: 'EMB', Z: 'PZA', B: 'RFB' };
function unusableReason(x, p, d, category) {
  for (const L of d.intolerant) if (INTOL_MAP[L] === x.drug) return '病人因不良反應無法使用';
  if (x.drug === 'RFB' && d.intolerant.includes('B')) return '病人因不良反應無法使用';
  const res = { INH: d.dst.inh, RMP: d.dst.rmp, EMB: d.dst.emb, PZA: d.dst.pza, LFX: d.dst.fq, MFX: d.dst.fq };
  if (res[x.drug] === 'R' && !(category === 'hr_tb' && x.drug === 'INH' && x.role === 'optional')) return '藥敏顯示抗藥';
  if (x.contraindicated) return '對此病人為禁忌或不建議';
  if (x.drug === 'EMB' && p.ageYears < 4 && category !== 'pediatric') return '未滿 4 歲不建議使用 EMB';
  return null;
}
/** 移除不可開立之藥物（不耐、抗藥、禁忌、未滿 4 歲之 EMB），並標示處方不完整 */
function sanitize(result, p, d) {
  const removed = [];
  for (const ph of result.phases) {
    for (const x of ph.drugs) {
      if (x.role === 'omitted') continue;
      if (x.keepDespiteResistance && x.drug === 'INH' && !d.intolerant.includes('H')) continue; // 13.3.1：兒童 Hr-TB 仍使用 INH
      const why = unusableReason(x, p, d, result.category);
      if (!why) continue;
      if (x.role === 'core') removed.push({ drug: x.drug, phase: ph.label, why });
      x.previousRole = x.role; x.role = 'omitted'; x.omittedReason = why; x.roleNote = why;
    }
    for (const c of ph.choices) {
      c.options = c.options.filter((o) => !unusableReason(o, p, d, result.category));
      if (!c.options.length) removed.push({ drug: c.label, phase: ph.label, why: '所列選項皆不可使用' });
    }
  }
  if (removed.length) {
    result.expertConsult = true; result.incomplete = true;
    result.removedDrugs = removed;
    const list = [...new Set(removed.map((r) => `${r.drug}（${r.why}）`))].join('、');
    fire(result.trace, 'TB-REGIMEN-INCOMPLETE', { removed: removed.map((r) => r.drug), intolerant: d.intolerant, dst: d.dst, pregnant: p.pregnant, ageYears: round1(p.ageYears) }, `自處方移除：${list}；需專家個別化`);
    result.alerts.push(alert('danger', 'REGIMEN_INCOMPLETE', '指引處方中有此病人不可使用的藥物：不可照表開立，需專家個別化',
      `下列藥物已自處方移除：${list}。${result.referenceCode ? `指引原列處方為 ${result.referenceCode}，無法照表使用；` : ''}剩餘藥物可能不足以構成有效處方，切勿直接套用，也不可只補上單一藥物；請與疾管署推薦之結核病專家討論或轉介（兒童請照會兒童感染科）。`, cite('第五章', '5.3.1；第四章 4.4-4')));
  }
}
/** 部位（7.9/表 7-1）、HIV（9.3.2）、4.2 之最短療程 */
function durationFloors(p, d, category) {
  const out = [];
  if (d.site === 'cns') out.push({ months: 12, maxMonths: 18, reason: '中樞神經系統結核：12–18 個月', cite: cite('第七章', '7.9、表 7-1') });
  if (d.site === 'bone_joint') out.push({ months: 9, maxMonths: 12, reason: '骨結核：9–12 個月', cite: cite('第七章', '7.9、表 7-1') });
  if (p.hiv.positive) out.push({ months: d.site === 'cns' ? 12 : 9, ...(p.isChild && d.site !== 'cns' ? { maxMonths: 12 } : {}), reason: p.isChild && d.site !== 'cns' ? 'HIV 感染兒童：9–12 個月（表 8-1）' : d.site === 'cns' ? 'HIV 感染合併神經系統結核：12 個月' : 'HIV 感染：9 個月', cite: cite('第九章', '9.3.2') });
  // m2：兒童嚴重肺外結核（粟粒性、腎結核等；表 8-1 註††）——藥物敏感時為 9–12 個月，Hr-TB／表 5-3 路徑亦不得短於此
  if (p.isChild && d.site !== 'cns' && d.site !== 'bone_joint' && (['miliary', 'genitourinary'].includes(d.site) || (d.severe && d.site !== 'pulmonary'))) out.push({ months: 9, maxMonths: 12, reason: '兒童嚴重肺外結核（粟粒性結核、腎結核等）：9–12 個月', cite: cite('第八章', '表 8-1') });
  if (category !== 'hr_tb') {
    if (d.cavitaryOrExtensive) out.push({ months: 9, reason: '胸部 X 光廣泛侵犯或開洞：持續期延長（總療程 9 個月）', cite: C4('4.2') });
    if (d.month2CulturePositive) out.push({ months: 9, reason: '第 2 個月痰培養仍陽性：持續期延長（總療程 9 個月）', cite: C4('4.2') });
    if (!d.pzaFullIntensive || d.dst.pza === 'R' || d.intolerant.includes('Z')) out.push({ months: 9, reason: '加強期未全程使用 PZA：總療程 9 個月', cite: C4('4.2') });
  }
  return out;
}
function sumMonths(result) {
  result.totalMonths = {
    min: result.phases.reduce((s, ph) => s + ph.months.min, 0),
    max: result.phases.reduce((s, ph) => s + ph.months.max, 0),
  };
}
function setMonths(ph, min, max) {
  ph.months = { min, max }; ph.days = { min: min * DAYS_PER_MONTH, max: max * DAYS_PER_MONTH }; ph.doses = { min: min * DAYS_PER_MONTH, max: max * DAYS_PER_MONTH };
}
function applyFloors(result, p, d) {
  const floors = result.category === 'pediatric' ? [] : durationFloors(p, d, result.category);
  const need = floors.reduce((m, f) => Math.max(m, f.months), 0);
  const needMax = floors.reduce((m, f) => Math.max(m, f.maxMonths || f.months), 0);
  result.durationFloor = { months: need, reasons: floors };
  if (!result.phases.length) return;
  sumMonths(result);
  if (['hr_tb', 'intolerance'].includes(result.category) && result.totalMonths.min < need) {
    const before = { ...result.totalMonths };
    const last = result.phases[result.phases.length - 1];
    const addMin = need - result.totalMonths.min;
    const newMin = last.months.min + addMin;
    const newMax = Math.max(last.months.max + Math.max(0, needMax - result.totalMonths.max), newMin);
    setMonths(last, newMin, newMax);
    last.extendedForFloor = true;
    sumMonths(result);
    result.expertConsult = true;
    const src = result.category === 'hr_tb' ? '第十二章 Hr-TB 處方' : '表 5-3 處方';
    fire(result.trace, 'TB-DURATION-FLOOR', { category: result.category, site: d.site, hiv: p.hiv.positive, tableMonths: before.min, floorMonths: need }, `療程由 ${before.min} 個月延長為至少 ${need} 個月；需專家確認`);
    result.alerts.push(alert('danger', 'DURATION_FLOOR', `療程不得短於 ${need} 個月：${src}未涵蓋此情境，需專家確認`,
      `${src}原為 ${before.min === before.max ? before.min : `${before.min}–${before.max}`} 個月，但此病人另適用下列最短療程：${floors.map((f) => `${f.reason}（${f.cite.chapter} ${f.cite.ref}）`).join('；')}。指引未說明兩者如何合併；本工具將最後一個階段延長，使總療程至少 ${need} 個月（此為工具之保守處理，非指引原文），確切處方與療程請與專家討論。`, floors[0].cite));
  }
}
function pedsEmbAfter2Months(result, p) {
  if (!p.isChild) return;
  result.phases.forEach((ph, i) => {
    const k = ph.drugs.findIndex((x) => x.drug === 'EMB');
    if (k < 0) return;
    const x = ph.drugs[k];
    if (i === 0 && ph.months.max <= 2) return;
    if (i === 0) { x.notes.push('兒童 EMB 使用超過 2 個月：第 3 個月起建議改為 15 mg/kg（表 8-2）。'); x.after2MonthsDoseMg = calcDose('EMB', p, { embMoreThan2Months: true }).doseMg;
      // M3：劑量期間（以本階段之治療日計）——排程、行事曆與 drugsDueOn 皆依此切換劑量
      if (x.doseMg != null && x.after2MonthsDoseMg != null && x.after2MonthsDoseMg !== x.doseMg) x.dosePeriods = [{ fromDay: 1, toDay: 2 * DAYS_PER_MONTH, doseMg: x.doseMg, note: '前 2 個月' }, { fromDay: 2 * DAYS_PER_MONTH + 1, toDay: null, doseMg: x.after2MonthsDoseMg, note: '第 3 個月起（表 8-2：使用超過 2 個月建議 15 mg/kg）' }];
      return; }
    if (x.targetMgPerKg === 15) return;
    const y = calcDose('EMB', p, { embMoreThan2Months: true });
    for (const key of ['role', 'roleNote', 'previousRole', 'omittedReason']) if (x[key] !== undefined) y[key] = x[key];
    ph.drugs[k] = y; ph.embCtx = { embMoreThan2Months: true };
  });
}
function injectableLimits(result) {
  for (const ph of result.phases) for (const c of ph.choices) for (const o of c.options) {
    if (!DRUGS[o.drug].injectable || o.doseMg == null) continue;
    const pm = o.frequency === 'daily' ? 30 : 30 * 2.5 / 7, m = o.onlyFirstMonths || c.months || ph.months.max;
    o.cumulativeDoseG = { min: round1(o.doseMg * pm * m / 1000), max: round1(o.doseMg * pm * m / 1000) }; o.maxMonthsWithin120g = Math.floor((120000 / (o.doseMg * pm)) * 10) / 10; o.durationLimited = true;
  }
  for (const ph of result.phases) for (const x of ph.drugs) {
    if (!DRUGS[x.drug].injectable || x.role === 'omitted' || x.doseMg == null) continue;
    const perMonth = x.frequency === 'daily' ? 30 : 30 * 2.5 / 7;
    const cap = Math.floor((120000 / (x.doseMg * perMonth)) * 10) / 10;
    x.maxMonthsWithin120g = cap;
    x.durationLimited = true;
    const tableMax = x.onlyFirstMonths ? Math.min(x.onlyFirstMonths, ph.months.max) : ph.months.max;
    const capped = tableMax > cap;
    if (capped) { x.tableMonths = tableMax; x.onlyFirstMonths = Math.max(1, Math.floor(cap)); }
    const mMax = x.onlyFirstMonths ? Math.min(x.onlyFirstMonths, ph.months.max) : ph.months.max;
    const mMin = Math.min(mMax, x.onlyFirstMonths ? Math.min(x.onlyFirstMonths, ph.months.min) : ph.months.min);
    x.cumulativeDoseG = { min: round1(x.doseMg * perMonth * mMin / 1000), max: round1(x.doseMg * perMonth * mMax / 1000) };
    x.notes.push(`針劑使用期間有限：依表 5-3 註，使用至影像改善或痰塗片陰轉（或已加上足夠有效藥物）即停止；累積總劑量建議不超過 120 g（以 ${x.doseMg} mg ${x.frequencyLabel}計最長約 ${cap} 個月）。`);
    ph.limitedDrugs = [...(ph.limitedDrugs || []), { drug: x.drug, maxMonths: mMax, reason: capped ? '累積劑量 120 g 上限' : '表列期間' }];
    fire(result.trace, 'TB-AG-CUMULATIVE', { drug: x.drug, doseMg: x.doseMg, frequency: x.frequency, tableMonths: tableMax, cappedMonths: capped ? mMax : null }, capped ? `表列 ${tableMax} 個月累積將超過 120 g：針劑期間上限設為 ${mMax} 個月（累積約 ${x.cumulativeDoseG.max} g）` : `累積約 ${x.cumulativeDoseG.max} g（≤120 g）`);
    if (capped) {
      x.roleNote = `${x.roleNote ? x.roleNote + '；' : ''}針劑最長 ${mMax} 個月（累積 ≤120 g），並於影像改善或痰塗片陰轉後停用`;
      result.expertConsult = true;
      if (!result.alerts.some((a) => a.code === 'AG_CUMULATIVE' && a.title.includes(x.name))) {
        result.alerts.push(alert('danger', 'AG_CUMULATIVE', `${x.name} 不可依表列 ${tableMax} 個月全程使用：累積劑量將超過 120 g`,
          `指引建議針劑累積總劑量不超過 120 g（耳毒性、腎毒性與累積劑量有關）。以 ${x.doseMg} mg ${x.frequencyLabel}計，表列 ${tableMax} 個月將達約 ${round1(x.doseMg * perMonth * tableMax / 1000)} g；本工具將針劑期間上限設為 ${mMax} 個月（約 ${x.cumulativeDoseG.max} g），實際應於影像改善或痰塗片陰轉後即停用，停用後之處方是否足夠請與專家討論；用藥期間每月追蹤聽力、平衡與腎功能。`, cite('第六章', '6.1.5 2-1、3-4；第五章 表 5-3 註')));
      }
    }
  }
}
/** boosted PI/cobicistat：任何路徑皆不得以 RMP 為處方藥（9.3.1、表 9-1） */
function boostedAlert(result, p) {
  result.expertConsult = true;
  if (result.alerts.some((a) => a.code === 'HIV_PI')) return;
  const it = hivRifamycinAdvice(p.hiv, { RFB: true }).items.find((x) => x.alert.code === 'HIV_PI'); // n2：警示由共用函式產生（重新給藥流程逐字相同）
  if (!it) return;
  fire(result.trace, it.ruleId, { ...it.inputs, category: result.category }, it.outcome);
  result.alerts.push(it.alert);
}
/** 表 9-1／9.3.1：併用之 ART 使 rifampin 不能／不建議使用（增強型 PI/cobicistat、RPV、DOR、ETR、BIC） */
const noRmp = (p) => !rifamycinForArt(p.hiv).rmpAllowed;
/** 表 9-1、表 9-2 註二：rifabutin 亦「不建議同時使用」（BIC、DRV/c、EVG/c） */
const noRfb = (p) => !rifamycinForArt(p.hiv).rfbAllowed;
/** 本工具絕不建議其審核會判為不符合之組合：ART 不可併用 rifampin 時一律不列 RMP，依表 9-1 改 rifabutin；rifabutin 亦不建議時不輸出處方 */
function boostedSwap(result, p) {
  if (!noRmp(p)) return;
  const boosted = isBoostedArt(p.hiv.art);
  let swapped = false;
  for (const ph of result.phases) ph.drugs.forEach((x, k) => {
    if (x.drug !== 'RMP' || x.role === 'omitted') return;
    const y = calcDose('RFB', p); y.role = x.role; y.replaced = 'RMP';
    y.roleNote = boosted ? '併用 ritonavir/cobicistat：rifampin 不可使用，依 9.3.1 改為 rifabutin（原劑量 1/2）' : `併用 ${ART_LABEL[p.hiv.art]}：表 9-1 列為不能／不建議與 rifampin 併用，改為 rifabutin（${artRifamycin(p.hiv.art, 'rfb').note}）`;
    ph.drugs[k] = y; swapped = true;
  });
  const hasRfb = result.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RFB' && x.role !== 'omitted'));
  if (swapped) result.rifamycinSwappedForArt = true;
  if (hasRfb && noRfb(p)) { result.artNoRifamycin = true; return; }
  if (boosted && (swapped || hasRfb)) boostedAlert(result, p);
}
/** 類固醇等依部位之輔助治療（表 7-1、7.9；8.4-5）：適用於所有輸出處方之類別 */
function siteAdjuncts(result, p, d) {
  // n4：類固醇等與處方組成無關之輔助治療，於所有結果型態（含轉介、待檢驗結果、須先檢視 ART）皆列出
  if (result.adjuncts.some((a) => a.id === 'steroid')) return;
  const T = result.trace;
  if (p.isChild) {
    const C8 = cite('第八章', '8.4-5');
    if (d.site === 'cns') { fire(T, 'TB-PEDS-STEROID', { site: d.site }, '建議使用類固醇'); result.adjuncts.push({ id: 'steroid', name: 'prednisolone（或等效類固醇）', dose: '1–2 mg/kg/day，使用 6–8 週', strength: 'should', reasons: ['結核性腦膜炎：建議使用（須已開始有效抗結核藥物）'], cite: C8 }); }
    else if (['pleural', 'pericardial', 'miliary'].includes(d.site)) { fire(T, 'TB-PEDS-STEROID', { site: d.site }, '可考慮使用類固醇'); result.adjuncts.push({ id: 'steroid', name: 'prednisolone（或等效類固醇）', dose: '1–2 mg/kg/day，使用 6–8 週', strength: 'consider', reasons: ['肋膜炎、心包膜炎、嚴重粟粒性結核、嚴重氣管內結核：考慮使用'], cite: C8 }); }
  } else if (d.site === 'cns') {
    fire(T, 'TB-EP-STEROID-CNS', { site: d.site }, '強烈建議併用類固醇');
    result.adjuncts.push({ id: 'steroid', name: '類固醇', dose: '指引未列成人劑量，請依專科建議', strength: 'should', reasons: ['中樞神經系統結核：強烈建議併用類固醇，早期使用可降低死亡率'], cite: cite('第七章', '表 7-1、7.9') });
  } else if (d.site === 'pericardial') {
    fire(T, 'TB-EP-STEROID-PERICARD', { site: d.site, hiv: p.hiv.positive }, '部分建議使用類固醇');
    result.adjuncts.push({ id: 'steroid', name: '類固醇', dose: '指引未列建議劑量（文獻：prednisolone 60 mg/day 起逐月減量共 3 個月）', strength: 'consider', reasons: ['結核性心包膜炎：部分建議使用（未合併愛滋病或愛滋病控制良好者）'], cite: cite('第七章', '表 7-1、7.9') });
  }
}
/** 移除藥物後有效藥物不足（本工具之安全慣例）：第一階段 <3 種或後續階段 <2 種核心藥物；或表 5-3 之列無法照表使用 → 不輸出處方 */
export const MIN_CORE_DRUGS = Object.freeze({ firstPhase: 3, laterPhase: 2 });
function insufficientAfterRemoval(result) {
  if (!result.incomplete || !result.phases.length) return null;
  const coreRemoved = (result.removedDrugs || []).length > 0;
  if (result.category === 'intolerance' && coreRemoved) return '表 5-3 所列處方含此病人不可使用之藥物，無法照表使用';
  for (let i = 0; i < result.phases.length; i++) {
    const ph = result.phases[i];
    if (ph.pending) continue;
    const n = ph.drugs.filter((x) => x.role === 'core' && !x.contraindicated).length;
    const need = i === 0 ? MIN_CORE_DRUGS.firstPhase : MIN_CORE_DRUGS.laterPhase;
    if (n < need) return `移除不可使用之藥物後，「${ph.label}」僅餘 ${n} 種核心藥物（本工具之安全慣例：第一階段至少 ${MIN_CORE_DRUGS.firstPhase} 種、後續階段至少 ${MIN_CORE_DRUGS.laterPhase} 種）`;
  }
  return null;
}
/**
 * 共用（M1）：某階段「目前實際可開立」之必要藥物數——禁忌、已移除及臨床前提未滿足（precondition 閘門）之藥物皆不計；必要之擇一藥物組有可用選項時計 1 種。
 * 處方建議（finalize）、排程守門與 fuzz 皆以此為準；審核對所開處方亦以 MIN_CORE_DRUGS 同一門檻計數。
 */
export function prescribableCoreCount(ph) {
  if (!ph || typeof ph !== 'object' || !Array.isArray(ph.drugs)) return 0;
  const choices = Array.isArray(ph.choices) ? ph.choices : [];
  const live = (x) => !x.contraindicated && x.gateKind !== 'precondition' && x.role !== 'omitted';
  return ph.drugs.filter((x) => x && x.role === 'core' && live(x)).length + choices.filter((c) => c && c.mandatory !== false && Array.isArray(c.options) && c.options.some((o) => o && live(o))).length;
}
export function minCoreDrugs(phaseIndex) { return phaseIndex === 0 ? MIN_CORE_DRUGS.firstPhase : MIN_CORE_DRUGS.laterPhase; }
function prescribableShortfall(result) {
  for (let i = 0; i < result.phases.length; i++) {
    const ph = result.phases[i];
    if (ph.pending) continue;
    const gatedCore = ph.drugs.filter((x) => x.role === 'core' && !x.contraindicated && x.gateKind === 'precondition').map((x) => x.name);
    if (!gatedCore.length) continue;
    const n = prescribableCoreCount(ph), need = minCoreDrugs(i);
    if (result.category === 'intolerance' && result.tableRow) return `表 5-3 該列處方之必要藥物含 ${gatedCore.join('、')}，而其使用前提（排除 RMP 抗藥）尚未滿足：扣除後「${ph.label}」僅餘 ${n} 種可開立之藥物，此列處方目前無法照表使用`;
    if (n < need) return `必要藥物 ${gatedCore.join('、')} 之使用前提（排除 RMP 抗藥）尚未滿足：扣除後「${ph.label}」僅餘 ${n} 種可開立之藥物（本工具之安全慣例：第一階段至少 ${MIN_CORE_DRUGS.firstPhase} 種、後續階段至少 ${MIN_CORE_DRUGS.laterPhase} 種）`;
  }
  return null;
}
/** M1：前提未滿足致可開立之藥物不足 → 不輸出可排程之處方（「待檢驗結果」）；保留指引原列處方作為參考（referencePhases，不含劑量） */
function toPendingPrecondition(result, why, fqPre, p, d) {
  const refCode = codeOf(result.phases);
  const referencePhases = result.phases.map((ph) => ({ id: ph.id, label: ph.label, months: { ...ph.months }, drugs: [...ph.drugs.filter((x) => x.role !== 'omitted' && !x.contraindicated).map((x) => ({ drug: x.drug, name: x.name, role: x.role, pendingPrecondition: x.gateKind === 'precondition' })), ...ph.choices.flatMap((c) => c.options.map((o) => ({ drug: o.drug, name: o.name, role: 'choice', pendingPrecondition: o.gateKind === 'precondition' })))] }));
  toReferral(result, why, p, d);
  result.alerts = result.alerts.filter((a) => a.code !== 'REGIMEN_NOT_APPLICABLE');
  const test = fqPre.kind === 'rmp_molecular_recent_sensitive' ? '以「最新的痰檢體」進行快速分子抗藥性檢測（rpoB），結果為 RMP 敏感' : fqPre.kind === 'rmp_molecular_sensitive' ? '快速分子檢測（GeneXpert／rpoB），結果為 RMP 敏感' : '快速分子抗藥性檢測（rpoB）或傳統藥敏，證實 RMP 敏感';
  result.referenceCode = refCode; result.referencePhases = referencePhases;
  result.pendingPrecondition = { kind: fqPre.kind, neededTest: test, message: fqPre.message, reason: why };
  result.regimenCode = '—（待檢驗結果，暫不輸出處方）';
  result.title = `${result.title.replace(/——無法輸出處方：需專家個別化$/, '')}——待排除 RMP 抗藥：暫不輸出可排程之處方`;
  result.summary = `${why}。需要之檢驗結果：${test}（請於藥敏資料中更新後重新產生建議）。取得結果前本工具不輸出處方與劑量，以免形成僅兩種藥物之治療或在 RMP 抗藥未排除時加入 fluoroquinolone；過渡期間之用藥請立即照會結核病專家${p.isChild ? '（兒童感染科）' : ''}決定（12.3.1(2)：建議同時照會專家，評估是否需要個人化的處方調整，以維持四種有效用藥）。指引原列之參考處方為 ${refCode}；若檢驗結果為 RMP 抗藥，依 RR/MDR-TB 轉介 TMTC。`;
  fire(result.trace, 'TB-PENDING-PRECONDITION', { category: result.category, referenceCode: refCode, precondition: fqPre.kind }, '不輸出可排程之處方：待檢驗結果；過渡期用藥須照會專家');
  result.alerts.push(alert('danger', 'REGIMEN_PENDING_PRECONDITION', '待排除 RMP 抗藥：暫不輸出可排程之處方，過渡期用藥請照會專家', result.summary, cite(p.isChild ? '第十三章' : '第十二章', p.isChild ? '13.3.1；第十二章 12.3.1' : '12.3.1；第五章 表 5-3')));
  void d;
}
/** n1：僅輸入抗愛滋病毒藥物之類別 → 待指定藥物；保留指引原列處方作為參考（不含劑量） */
function toPendingArt(result, p, d) {
  const refCode = codeOf(result.phases);
  const hasRmp = result.phases.some((ph) => ph.drugs.some((x) => x.drug === 'RMP' && x.role !== 'omitted'));
  const referencePhases = result.phases.map((ph) => ({ id: ph.id, label: ph.label, months: { ...ph.months }, drugs: [...ph.drugs.filter((x) => x.role !== 'omitted' && !x.contraindicated).map((x) => ({ drug: x.drug, name: x.name, role: x.role, pendingPrecondition: ['RMP', 'RFB'].includes(x.drug) })), ...ph.choices.flatMap((c) => c.options.map((o) => ({ drug: o.drug, name: o.name, role: 'choice', pendingPrecondition: false })))] }));
  const why = `僅輸入抗愛滋病毒藥物之類別（${ART_LABEL[p.hiv.art]}）：同類藥物與 rifampin、rifabutin 之相容性不同，無法決定 rifamycin`;
  toReferral(result, why, p, d);
  result.alerts = result.alerts.filter((a) => a.code !== 'REGIMEN_NOT_APPLICABLE');
  result.alerts = result.alerts.filter((x) => x.code !== 'HIV_PI'); // 未輸出以 rifabutin 取代之處方：不保留針對該處方之警示
  result.referenceCode = refCode; result.referencePhases = referencePhases; result.artSpecificationRequired = true;
  result.pendingPrecondition = { kind: 'art_agent_specified', neededTest: '輸入病人實際使用之抗愛滋病毒藥物（藥名）', message: why, reason: why };
  result.regimenCode = '—（待指定抗愛滋病毒藥物，暫不輸出處方）';
  result.title = `${result.title.replace(/——無法輸出處方：需專家個別化$/, '')}——待指定抗愛滋病毒藥物：暫不輸出可排程之處方`;
  result.summary = `${why}。請輸入確切之抗愛滋病毒藥物後重新產生建議；指定前本工具不輸出處方與劑量（此前提無法以確認略過）。結核病治療不應因此延誤：請立即與愛滋病專科醫師確認病人之 ART。未受此限制時之指引處方為 ${refCode}。`;
  for (const it of hivRifamycinAdvice(p.hiv, { RMP: hasRmp, RFB: !hasRmp }, { tail: '是否可用 rifampin 或 rifabutin 取決於實際使用之藥物；請輸入確切之抗愛滋病毒藥物後重新產生建議，並與愛滋病專科醫師共同決定處方。指定前本工具不輸出可排程之處方（此前提無法以確認略過）。' }).items) { if (it.alert.code === 'HIV_PI') continue; fire(result.trace, it.ruleId, it.inputs, it.outcome); result.alerts.push(it.alert); }
  void d;
}
function toReferral(result, why, p, d) {
  const ref = result.referenceCode || codeOfAll(result.phases);
  fire(result.trace, 'TB-REGIMEN-INSUFFICIENT', { category: result.category, removed: (result.removedDrugs || []).map((r) => r.drug), referenceCode: ref }, '不輸出處方與劑量：轉介專家/TMTC');
  result.referral = true; result.expertConsult = true;
  result.referenceCode = ref;
  result.insufficientReason = why;
  result.phases = [];
  result.regimenCode = '—（剩餘藥物不足，不輸出處方）';
  result.title = `${result.title}——無法輸出處方：需專家個別化`;
  result.summary = `${why}。指引原列處方為 ${ref}；本工具不輸出處方與劑量，以免形成單一或兩種藥物之無效治療。請與疾管署推薦之結核病專家討論或轉介專責醫院/TMTC${p.isChild ? '（兒童請照會兒童感染科）' : ''}；rifamycin 類無法使用時可考慮比照多重抗藥結核病處理。`;
  result.alerts = result.alerts.filter((a) => a.code !== 'REGIMEN_INCOMPLETE');
  result.alerts.push(alert('danger', 'REGIMEN_NOT_APPLICABLE', '指引處方無法套用於此病人：不輸出處方，請轉介專家', result.summary + `（不可使用之藥物：${[...new Set((result.removedDrugs || []).map((r) => `${r.drug}—${r.why}`))].join('、')}）`, cite('第五章', '5.3.1；第四章 4.4-4')));
  void d;
}
function codeOfAll(phases) { // 含已移除藥物之原始代碼（供 referenceCode）
  return phases.map((ph) => `${ph.months.min === ph.months.max ? ph.months.min : `${ph.months.min}–${ph.months.max}`}${ph.drugs.map((x) => letterOf(x.drug)).join('')}`).join('/');
}
function finalize(result, p, d, opts = {}) {
  boostedSwap(result, p);
  sanitize(result, p, d);
  let why = null;
  // C1：fluoroquinolone 之臨床前提——所有類別之每一條 FQ 藥物列／擇一選項，皆於此共同步驟套用同一判定。
  // M1：於充足性判定之前執行——前提未滿足之藥物，計算可開立之藥物數時視為不存在
  const fqPre = fqPrecondition(p, d);
  result.fqPrecondition = fqPre;
  let fqAny = false, fqCore = false;
  if (fqPre.required && !fqPre.satisfied) for (const ph of result.phases) for (const x of [...ph.drugs, ...ph.choices.flatMap((c) => c.options)]) {
    if (!['LFX', 'MFX'].includes(x.drug) || x.role === 'omitted' || x.contraindicated) continue;
    gateFq(x, fqPre.kind, fqPre.message); fqAny = true; if (x.role === 'core') fqCore = true;
  }
  if (result.artNoRifamycin && result.phases.length) { // 表 9-1：rifampin 與 rifabutin 皆不建議與此 ART 併用 → 不輸出處方，須先與愛滋病專科檢視 ART
    const art = p.hiv.art, rm = artRifamycin(art, 'rmp'), rb = artRifamycin(art, 'rfb');
    const refCode = codeOf(result.phases);
    why = `併用之抗愛滋病毒藥物（${ART_LABEL[art]}）與 rifampin、rifabutin 皆不建議併用（表 9-1）`;
    toReferral(result, why, p, d);
    result.alerts = result.alerts.filter((a) => a.code !== 'REGIMEN_NOT_APPLICABLE');
    result.referenceCode = refCode; result.artReviewRequired = true;
    result.regimenCode = '—（須先檢視 ART，不輸出處方）';
    result.title = `HIV 感染者使用 ${ART_LABEL[art]}：須先與愛滋病專科醫師檢視 ART，才能選擇含 rifamycin 之結核病處方`;
    result.summary = `表 9-1——與 rifampin：${rm.note}。與 rifabutin：${rb.note}。結核病治療原則上仍以含 rifampin 或 rifabutin 之處方為主（9.3.1），但此 ART 與兩者皆不建議併用；本工具不輸出處方。請與愛滋病專科醫師共同檢視並調整 ART（例如表 9-2 所列以 DTG 或 RAL 為主之組合）後，再依調整後之 ART 選擇結核病處方（未受此限制時之指引處方為 ${refCode}）。`;
    fire(result.trace, 'TB-HIV-ART-NO-RIFAMYCIN', { art, rifampin: rm.status, rifabutin: rb.status }, '不輸出處方：須先檢視 ART');
    result.alerts.push(alert('danger', 'HIV_ART_NO_RIFAMYCIN', `${ART_LABEL[art]} 與 rifampin、rifabutin 皆不建議併用：須先檢視 ART`, result.summary, cite('第九章', '9.3.1、表 9-1、表 9-2 註二')));
    opts = { ...opts, noFdc: true, skipMonitoring: true };
  }
  if (!why) why = insufficientAfterRemoval(result);
  // 必要之「擇一」藥物組已無任何可用選項（m2）
  if (!why && result.phases.some((ph) => ph.choices.some((c) => c.mandatory !== false && c.options.length === 0))) { why = '指引處方中必要之「擇一」藥物已無任何可用選項'; result.noChoiceAvailable = true; }
  // I1：不含 rifamycin（RMP 或 rifabutin）之處方，僅在其為表 5-3 之原列（未經移除藥物）時才輸出
  if (!why && result.phases.length) {
    const noRif = result.phases.some((ph) => !ph.pending && !ph.drugs.some((x) => ['RMP', 'RFB'].includes(x.drug) && x.role === 'core' && !x.contraindicated));
    if (noRif && !(result.category === 'intolerance' && result.tableRow && !result.incomplete)) why = '處方已不含 rifamycin 類（RMP 或 rifabutin），且非表 5-3 所列之處方：不含 rifamycin 之處方療程需 12–18 個月以上並需專家設計';
  }
  // n12：兩種藥物之表列處方（如無法使用 PZA 之 9HR(E)）另適用部位／HIV 之療程下限 → 指引未提供此組合，不以「延長之兩種藥物處方」代替：轉介專家
  if (!why && result.phases.length && ['hr_tb', 'intolerance'].includes(result.category)) {
    const fl = durationFloors(p, d, result.category), need = fl.reduce((m, f) => Math.max(m, f.months), 0);
    const tot = result.phases.reduce((t, ph) => t + ph.months.min, 0);
    if (tot < need && prescribableCoreCount(result.phases[0]) < MIN_CORE_DRUGS.firstPhase) { why = `指引所列處方（${codeOf(result.phases)}）僅含兩種必要藥物，而此病人另適用較長之療程下限（${fl.map((f) => f.reason).join('；')}）：指引未提供此組合之處方，本工具不以延長之兩種藥物處方代替`; result.twoDrugRowWithFloor = true; }
  }
  if (why && !result.artReviewRequired) { toReferral(result, why, p, d); opts = { ...opts, noFdc: true, skipMonitoring: true }; }
  // n1：僅輸入 ART 類別而處方含 rifamycin → 臨床前提（須指定藥物），比照 pendingPrecondition 不輸出可排程之處方
  else if (!why && result.phases.length && p.hiv.positive && rifamycinForArt(p.hiv).classOnly && result.phases.some((ph) => ph.drugs.some((x) => ['RMP', 'RFB'].includes(x.drug) && x.role !== 'omitted' && !x.contraindicated))) { toPendingArt(result, p, d); opts = { ...opts, noFdc: true, skipMonitoring: true }; }
  else if (!why && fqAny) { const short = prescribableShortfall(result); if (short) { toPendingPrecondition(result, short, fqPre, p, d); opts = { ...opts, noFdc: true, skipMonitoring: true }; } }
  applyFloors(result, p, d);
  pedsEmbAfter2Months(result, p);
  sumMonths(result);
  if (result.totalMonthsOverride) result.totalMonths = { ...result.totalMonthsOverride };
  injectableLimits(result);
  if (result.phases.length) result.regimenCode = codeOf(result.phases);
  siteAdjuncts(result, p, d);
  // 不在處方內之「無法使用」藥物：僅註記，不改變處方
  if (result.phases.length) {
    const used = new Set(result.phases.flatMap((ph) => ph.drugs.map((x) => x.drug)));
    const unused = d.intolerant.filter((L) => !used.has(INTOL_MAP[L]));
    if (unused.length) result.alerts.push(alert('info', 'INTOLERANCE_NOT_IN_REGIMEN', `已註記無法使用 ${unused.map((L) => INTOL_MAP[L]).join('、')}，但此藥不在建議處方內`, '處方不因此改變；日後如需調整處方（例如以 rifabutin 取代 RMP）時請避開。', null));
  }
  collect(result);
  if (!opts.noFdc) attachFdc(result, p);
  hivContext(result, p, d);
  commonContext(result, p, d, opts);
  const order = { danger: 0, warning: 1, info: 2, success: 3 };
  result.alerts.sort((a, b) => order[a.level] - order[b.level]);
  // I2：排程所需之資訊（何者不可直接排入行事曆）
  const EXPERT_GATES = ['REGIMEN_INCOMPLETE'];
  // 藥物本身帶有危險等級警示（如兒童腎功能不全之針劑、RMP 敏感性未確認之 FQ）者：標記 gatedBy，未經明確確認不得排入行事曆
  for (const ph of result.phases) for (const x of [...ph.drugs, ...ph.choices.flatMap((c) => c.options)]) {
    if (x.role === 'omitted' || x.contraindicated || x.gatedBy) continue;
    const g = (x.alerts || []).find((a) => a.level === 'danger');
    if (g) { x.gatedBy = g.code; x.gateKind = 'acknowledge'; }
  }
  if (result.phases.some((ph) => [...ph.drugs, ...ph.choices.flatMap((c) => c.options)].some((x) => ['LFX', 'MFX'].includes(x.drug) && x.role !== 'omitted' && !x.contraindicated))) {
    fire(result.trace, 'TB-FQ-ECG', {}, '含 FQ：心電圖／QTc 監測');
    result.alerts.push(alert('info', 'FQ_QT_MONITOR', '含 fluoroquinolone：監測心電圖（QTc）', 'Fluoroquinolone 可能造成 QT 間期延長（6.2.1 5-3），避免與其他延長 QT 之藥物併用；公費藥品使用說明：持續使用 fluoroquinolone 之個案至少每月追蹤一次心電圖直到停藥。', cite('第六章', '6.2.1 5-3、6-1；公費藥品使用說明')));
  }
  // C1：fluoroquinolone 之臨床前提——所有類別（Hr-TB、表 5-3、兒童、再治、ART 換藥…）之每一條 FQ 藥物列／擇一選項，皆於此共同步驟套用同一判定
  if (fqAny && result.phases.length) {
    const any = fqAny, anyCore = fqCore;
    // 處方之必要藥物含 FQ 而前提未滿足 → 危險警示；FQ 僅為選擇性者 → 警示（該藥仍不可排入）
    if (any && !result.alerts.some((a) => ['HR_RMP_UNKNOWN', 'HR_RECENT_MOLECULAR'].includes(a.code) && (a.level === 'danger' || !anyCore))) {
      fire(result.trace, 'TB-HR-RMP-UNKNOWN', { kind: fqPre.kind, category: result.category }, '未排除 RMP 抗藥：fluoroquinolone 不可使用');
      result.alerts.push(alert(anyCore ? 'danger' : 'warning', d.hrIdentifiedAfterStart ? 'HR_RECENT_MOLECULAR' : 'HR_RMP_UNKNOWN', d.hrIdentifiedAfterStart ? '請採集最新痰檢體進行快速分子檢測：排除續發 RMP 抗藥前不可加入 fluoroquinolone' : 'RMP 敏感性尚未確認：先排除 RMP 抗藥', `${fqPre.message}。若病人其實已為 MDR-TB，單獨加上 fluoroquinolone 很可能製造 pre-XDR-TB。`, cite(p.isChild ? '第十三章' : '第十二章', p.isChild ? '13.3.1' : '12.3.1')));
    }
  }
  // 閘門分兩類：(a) acknowledge——危險警示屬提醒性質，使用者確認已閱讀並處理後即可排入；(b) precondition——有臨床前提之禁止（RMP 抗藥未排除前不得加 FQ），
  // 須於輸入中滿足前提（dst.rmp='S' 或 rmpMolecular='sensitive'）才解除，確認警示或專家確認皆不能解除
  result.pendingDrugs = result.phases.flatMap((ph) => ph.drugs.filter((x) => x.gateKind === 'precondition' && x.role !== 'omitted' && !x.contraindicated).map((x) => ({ phaseId: ph.id, drug: x.drug, name: x.name, role: x.role, gatedBy: x.gatedBy, precondition: x.gatePrecondition, message: 'fluoroquinolone 待排除 RMP 抗藥後加入：請送驗快速分子抗藥性檢測，確認 RMP 敏感並更新藥敏資料後重新產生建議' })));
  if (result.pendingDrugs.length && !/待排除 RMP 抗藥後加入/.test(result.summary || '')) result.summary = `${result.summary || ''} fluoroquinolone 待排除 RMP 抗藥後加入：確認 RMP 敏感前，僅可使用其餘藥物（需照會專家維持足夠之有效用藥），不得將 fluoroquinolone 排入。`.trim();
  const needsExpertAck = result.expertConsult === true || result.phases.some((ph) => [...ph.drugs, ...ph.choices.flatMap((c) => c.options)].some((x) => x.individualize === true && x.role !== 'omitted' && !x.contraindicated && x.doseMg != null));
  if (needsExpertAck && result.phases.length && !result.alerts.some((a) => a.code === 'EXPERT_CONSULT_REQUIRED')) {
    fire(result.trace, 'TB-EXPERT-CONSULT', { expertConsult: result.expertConsult === true }, '需專家討論／個別化：排程前須確認');
    result.alerts.push(alert('warning', 'EXPERT_CONSULT_REQUIRED', '此處方需經結核病專家討論或含需個別化之劑量', `${result.expertConsult ? '此情境指引未完全涵蓋，或處方含本工具之推論／跨章節合併，須與結核病專家（兒童為兒童感染科）討論後使用。' : ''}${result.phases.some((ph) => ph.drugs.some((x) => x.individualize && x.role !== 'omitted')) ? '部分藥物之劑量需個別化（見各藥說明）。' : ''}排入行事曆前須明確確認已完成上述討論／確認。`, RULES['TB-EXPERT-CONSULT'].cite, 'TOOL'));
  }
  for (const ph of result.phases) ph.choices.forEach((c, k) => { if (typeof c.id !== 'string' || !c.id) c.id = `${ph.id}_choice${k + 1}`; });
  result.scheduling = {
    schedulable: result.phases.length > 0 && !result.referral,
    // I2′：凡帶有危險等級警示之處方，須逐一確認（selection.acknowledgedAlerts）或經專家確認後才可排程——通則，不列舉個別警示
    // 例外僅有一種：警示完全出自「已被本工具排除（禁忌／省略）而不在輸出處方內」之藥物列（例如孕婦之 streptomycin 已標示禁忌且不給藥）
    requiresAcknowledgement: (() => {
      const lines = result.phases.flatMap((ph) => [...ph.drugs, ...ph.choices.flatMap((c) => c.options)]);
      const off = (x) => x.role === 'omitted' || x.contraindicated === true || x.doseMg == null;
      const inactive = new Set(lines.filter(off).flatMap((x) => x.alerts || [])), active = new Set(lines.filter((x) => !off(x)).flatMap((x) => (x.alerts || []).filter((a) => a.level === 'danger').map((a) => a.code)));
      // F9：需專家討論（expertConsult）或含需個別化劑量之處方，另須明確確認 EXPERT_CONSULT_REQUIRED
      return [...new Set([...result.alerts.filter((a) => a.level === 'danger' && !(inactive.has(a) && !active.has(a.code))).map((a) => a.code), ...(needsExpertAck && result.phases.length ? ['EXPERT_CONSULT_REQUIRED'] : [])])];
    })(),
    hemodialysis: p.renal === 'hemodialysis',
    pendingDrugs: result.pendingDrugs,
    requiresChoice: result.phases.flatMap((ph) => ph.choices.filter((c) => c.options.length).map((c) => ({ phaseId: ph.id, choiceId: c.id, mandatory: c.mandatory !== false, label: c.label, options: c.options.filter((o) => !o.contraindicated && o.doseMg != null).map((o) => ({ drug: o.drug, gatedBy: o.gatedBy || null })) }))),
    optionalDrugs: result.phases.flatMap((ph) => ph.drugs.filter((x) => x.role === 'optional' && !x.contraindicated).map((x) => ({ phaseId: ph.id, drug: x.drug, gatedBy: x.gatedBy || null }))),
    gatedDrugs: result.phases.flatMap((ph) => ph.drugs.filter((x) => x.gatedBy && x.role !== 'omitted').map((x) => ({ phaseId: ph.id, drug: x.drug, role: x.role, gatedBy: x.gatedBy, gateKind: x.gateKind || 'acknowledge' }))),
    pendingPhases: result.phases.filter((ph) => ph.pending).map((ph) => ph.id),
    requiresExpertConfirmation: result.alerts.filter((a) => a.level === 'danger' && EXPERT_GATES.includes(a.code)).map((a) => a.code),
  };
  finalText(result);
  return result;
}

/**
 * M4：所有對使用者呈現之處方文字，一律於全部轉換（ART 換藥、移除不可使用藥物、療程下限…）完成後，由最終之藥物列在此一處產生。
 *  - prescriptionText：逐階段列出實際可開立之藥物（全名），不含任何已移除或被取代之藥物
 *  - title   ＝ 情境描述（situation）＋「｜處方 <regimenCode>」
 *  - summary ＝「處方：<prescriptionText>。」＋「【說明…】<background>」；background 為引述指引或情境之文字，可能提及未列入本處方之藥物
 *  - 階段名稱（label）不含藥物代碼；階段之 note 若提及非本階段之藥物則加上【說明】標記
 */
const TEXT_MARK = '【說明：指引原文或情境之一般敘述（可能提及未列入本處方之藥物；實際處方以上列為準）】';
function finalText(result) {
  result.situation = result.title;
  result.background = result.summary || '';
  if (result.referral || !result.phases.length) { result.prescriptionText = '本工具未輸出處方（需轉介或專家個別化）'; return; }
  const mm = (ph) => (ph.months.min === ph.months.max ? `${ph.months.min}` : `${ph.months.min}–${ph.months.max}`);
  const live = (x) => x.role !== 'omitted' && !x.contraindicated && x.doseMg != null;
  const parts = result.phases.map((ph) => {
    if (ph.pending) return `${ph.label}（藥物與長度待定）`;
    const core = ph.drugs.filter((x) => live(x) && x.role === 'core' && x.gateKind !== 'precondition').map((x) => x.name);
    const opt = ph.drugs.filter((x) => live(x) && x.role === 'optional' && x.gateKind !== 'precondition').map((x) => x.name);
    const pend = ph.drugs.filter((x) => live(x) && x.gateKind === 'precondition').map((x) => x.name);
    const ch = ph.choices.filter((c) => c.options.length).map((c) => `${c.options.map((o) => o.name).join(' 或 ')} 擇一`);
    return `${ph.label} ${mm(ph)} 個月：${[...core, ...ch].join(' + ') || '（無必要藥物）'}${opt.length ? `；選擇性：${opt.join('、')}` : ''}${pend.length ? `；待排除 RMP 抗藥後加入：${pend.join('、')}` : ''}`;
  });
  result.prescriptionText = parts.join('；');
  result.title = `${result.situation}｜處方 ${result.regimenCode}`;
  result.summary = `處方：${result.prescriptionText}。${TEXT_MARK}${result.background}`;
  for (const ph of result.phases) if (typeof ph.note === 'string' && ph.note && !ph.note.startsWith('【說明')) ph.note = `【說明】${ph.note}`;
}

/**
 * 共用判定（處方建議 finalize()、排程守門、審核皆呼叫此函式）：INH 抗藥之病人使用 fluoroquinolone 前，是否已排除 RMP 抗藥。
 *  - 治療一段時間後才得知 INH 抗藥（12.3.1(2)）：僅「最新痰檢體」之快速分子檢測敏感可滿足
 *  - 兒童（13.3.1）：須快速分子檢測（GeneXpert）敏感
 *  - 其餘（12.3.1(1)）：傳統藥敏或分子檢測任一證實 RMP 敏感
 * @returns {{required:boolean, satisfied:boolean, kind:string|null, message:string}}
 */
export function fqPrecondition(p, d) {
  const none = { required: false, satisfied: true, kind: null, message: '' };
  if (!p || !d || !d.dst || d.dst.inh !== 'R') return none;
  if (rmpResistant(d)) return none; // RR/MDR：另依第十二章（轉介）
  const recentS = d.rmpMolecularRecent === 'sensitive';
  if (d.hrIdentifiedAfterStart) return { required: true, satisfied: recentS, kind: 'rmp_molecular_recent_sensitive', message: 'fluoroquinolone 待排除續發 RMP 抗藥後加入：治療一段時間後才得知 INH 抗藥者，須以「最新的痰檢體」進行快速分子抗藥性檢測（12.3.1(2)）；治療起始時之藥敏或分子檢測結果不足以排除' };
  if (p.isChild) return { required: true, satisfied: recentS || d.rmpMolecular === 'sensitive', kind: 'rmp_molecular_sensitive', message: 'fluoroquinolone 待排除 RMP 抗藥後加入：13.3.1 建議先以 GeneXpert（快速分子檢測）檢驗是否已有 RMP 抗藥' };
  return { required: true, satisfied: rmpStatus(d) === 'susceptible_confirmed', kind: 'rmp_susceptibility_documented', message: 'fluoroquinolone 待排除 RMP 抗藥後加入：尚未確認 RMP 敏感，須先以分子檢測排除 RMP 抗藥（12.3.1）' };
}
/**
 * 治療中才得知 Hr-TB 時之續發 RMP 抗藥風險（12.3.1(2)）：依指引所列條件判定，手動旗標（hrHighRisk）僅能提高風險。
 * 高風險：EMB 抗藥、肺部廣泛性病灶／開洞、痰液陰轉慢（第 2 個月培養仍陽性）、因副作用等導致藥物種類不足。
 */
export function hrLateRisk(d) {
  const criteria = [];
  if (!d || !d.dst) return { level: 'low', criteria };
  if (d.dst.emb === 'R') criteria.push('EMB 抗藥');
  if (d.cavitaryOrExtensive) criteria.push('肺部廣泛性病灶／開洞');
  if (d.month2CulturePositive) criteria.push('痰液陰轉慢（第 2 個月培養仍陽性）');
  if ((d.intolerant || []).length) criteria.push('因副作用導致藥物種類不足');
  if (d.hrHighRisk) criteria.push('臨床判定為高風險');
  return { level: criteria.length ? 'high' : 'low', criteria };
}
/** 有臨床前提之閘門代碼（非警示代碼，不可被「確認」）：INH 抗藥而 RMP 抗藥尚未排除時之 fluoroquinolone */
export const FQ_GATE = 'FQ_PENDING_RMP_DST';
function gateFq(x, precondition, note) { x.gatedBy = FQ_GATE; x.gateKind = 'precondition'; x.gatePrecondition = precondition; x.roleNote = note; return x; }
const H_NOTE = '是否續用 INH 無定論；無副作用且為配合複方便利性可續用。inhA 突變可考慮高劑量 INH（10–15 mg/kg，注意肝毒性），katG 突變效果有限。';
function hrTb(p, d) {
  const result = blank('hr_tb');
  const A = result.alerts, T = result.trace;
  const pre = fqPrecondition(p, d), risk = hrLateRisk(d);
  const late = !!d.hrIdentifiedAfterStart, high = late && risk.level === 'high';
  // M4：「RMP 敏感性是否已確立」一律以 fqPrecondition()／rmpStatus() 判定，不另行比對個別欄位
  const recentS = pre.satisfied;
  const rmpUnconfirmed = rmpStatus(d) === 'unconfirmed';
  if (late) result.hrRisk = risk;
  const lfx = drugLine('LFX', p);
  if (p.isChild) {
    // 13.3.1：兒童 INH 單一抗藥、RMP 敏感 → RMP、PZA、EMB（未滿 4 歲不建議）及 INH，治療六個月；考慮加上 LFX(or MFX) 前以 GeneXpert 檢驗是否已有 RMP 抗藥
    result.hrPath = 'pediatric_13_3_1';
    const molS = pre.satisfied;
    lfx.role = 'optional';
    if (molS) lfx.roleNote = '13.3.1：可考慮加上 LFX（或 MFX）；快速分子檢測已排除 RMP 抗藥';
    const inhLine = drugLine('INH', p, 'core', '13.3.1：兒童較不易產生 INH 相關副作用，且部分 INH 低濃度抗藥可由使用 INH 得到治療上的好處'); inhLine.keepDespiteResistance = true;
    const drugs = [inhLine, drugLine('RMP', p), drugLine('PZA', p), ...(p.ageYears < 4 ? [] : [drugLine('EMB', p)]), lfx];
    if (p.ageYears < 4) { fire(T, 'TB-PEDS-EMB-LT4', { ageYears: round1(p.ageYears) }, '未滿 4 歲：處方不含 EMB'); A.push(alert('info', 'PEDS_EMB_LT4', '未滿 4 歲：處方不含 EMB', '13.3.1：未滿 4 歲不建議使用 EMB。', cite('第十三章', '13.3.1'))); }
    result.phases = [mkPhase('full', '全程', 6, 6, drugs)];
    result.title = '兒童 INH 抗藥、RMP 敏感結核病（13.3.1）';
    result.summary = '13.3.1：建議使用 RMP、PZA、EMB（未滿 4 歲不建議使用 EMB）以及 INH，治療六個月；病人有嚴重疾病、肺部空洞、痰培養滿兩個月未陰轉等可考慮延長治療時間。如考慮加上 LFX（或 MFX），須先以 GeneXpert 檢驗是否已有 RMP 抗藥；若已產生 RMP 抗藥請依 13.3.2 處理（轉介）。';
    fire(T, 'TB-PEDS-HR', { ageYears: round1(p.ageYears), rmpMolecular: d.rmpMolecular, rmpMolecularRecent: d.rmpMolecularRecent, late }, '6 個月 INH + RMP + PZA + EMB（未滿 4 歲不用 EMB）；FQ 為選擇性且須先排除 RMP 抗藥');
    A.push(alert('warning', 'HR_CHILD', '兒童 INH 抗藥結核病：建議照會兒童感染科', '處方依第十三章 13.3.1；inhA 基因突變造成之 INH 抗藥也經常導致 ethionamide/prothionamide 抗藥，使用前宜以藥敏證實有效。嚴重疾病、肺部空洞或痰培養滿兩個月未陰轉者可考慮延長治療時間，請照會兒童感染科醫師。', cite('第十三章', '13.3.1')));
    if (d.cavitaryOrExtensive || d.month2CulturePositive || d.severe) { result.expertConsult = true; A.push(alert('warning', 'PEDS_HR_EXTEND', '可考慮延長治療時間', '13.3.1：病人有嚴重疾病、肺部空洞、痰培養滿兩個月未陰轉等，可考慮延長治療時間（指引未訂延長之月數，請與兒童感染科醫師決定）。', cite('第十三章', '13.3.1'))); }
    if (rmpUnconfirmed) {
      fire(T, 'TB-HR-RMP-UNKNOWN', { dstRmp: d.dst.rmp, rmpMolecular: d.rmpMolecular, child: true }, '先排除 RMP 抗藥');
      A.push(alert('danger', 'HR_RMP_UNKNOWN', 'RMP 敏感性尚未確認：先排除 RMP 抗藥', 'INH 抗藥而 RMP 敏感性尚未確認：請立即以 GeneXpert（快速分子檢測）檢驗是否已有 RMP 抗藥；若為 RMP 抗藥，依 13.3.2 處理並轉介。確認前不可加入 fluoroquinolone。', cite('第十三章', '13.3.1、13.3.2')));
    }
  } else if (late) {
    // 12.3.1(2)：治療一段時間後才得知 Hr-TB → 依續發 RIF 抗藥風險決定
    result.hrPath = high ? 'late_high_risk' : 'late_low_risk';
    result.expertConsult = high || !recentS && high;
    const inh = drugLine('INH', p, 'optional', H_NOTE);
    if (high) {
      lfx.role = 'core';
      if (recentS) lfx.roleNote = '最新痰檢體之快速分子檢測已排除續發 RMP 抗藥；治療時間自加上 LFX 起算滿 6 個月';
      result.title = '治療中才得知 INH 抗藥（續發 RMP 抗藥風險高）';
      result.summary = `12.3.1(2) 續發 RIF 抗藥風險高（本病人：${risk.criteria.join('、')}；指引所列條件為 EMB 抗藥、肺部廣泛性病灶、痰液陰轉慢，或因副作用等導致藥物種類不足）：`+'建議加上 LFX，並應採集最新的痰檢體進行快速分子抗藥性檢測以排除續發 RIF 抗藥；可考慮同時加上另一種二線藥直到痰液陰轉，之後維持 RIF、EMB、PZA、FQ ± INH；治療時間從加上 LFX 開始起滿六個月。';
    } else {
      lfx.role = 'optional';
      if (recentS) lfx.roleNote = '如考慮加上 LFX：最新痰檢體之快速分子檢測已排除續發 RMP 抗藥；治療時間自加上 LFX 起算滿 6 個月';
      result.title = '治療中才得知 INH 抗藥（續發 RMP 抗藥風險低）';
      result.summary = '12.3.1(2) 續發 RIF 抗藥風險低（輕度肺結核、痰液陰轉、影像改善、臨床進步、無明顯副作用）：可以維持原來第一線藥物治療（RIF、EMB、PZA ± INH）至少六個月。如果考慮加上 LFX，可送最新的痰檢體進行快速分子抗藥性檢測以排除續發 RIF 抗藥，治療時間從加上 LFX 開始起算要滿六個月。';
    }
    result.phases = [mkPhase('full', '全程（自得知 INH 抗藥並調整處方起）', 6, 6, [drugLine('RMP', p), drugLine('EMB', p), drugLine('PZA', p), lfx, inh])];
    fire(T, 'TB-HR-LATE', { hrHighRisk: high, criteria: risk.criteria, rmpMolecularRecent: d.rmpMolecularRecent }, high ? '續發 RMP 抗藥風險高：建議加 LFX（須最新痰檢體分子檢測排除續發抗藥），可同時加另一種二線藥至痰陰轉；自加上 LFX 起滿 6 個月' : '續發 RMP 抗藥風險低：維持 R、E、Z ± H 至少 6 個月；LFX 為選擇性且須最新痰檢體分子檢測');
    A.push(alert('warning', 'HR_LATE', '治療一段時間後才得知 Hr-TB', result.summary + (high ? ' 建議照會專家。' : ''), C12('12.3.1')));
    A.push(alert('info', 'HR_LFX_CLOCK', '若加上 LFX：療程自加上 LFX 當日起算滿 6 個月', '12.3.1(2)：治療時間從加上 LFX 開始起算要滿六個月。本工具之排程以輸入之開始日起算 6 個月；請以「加上 LFX 之日」（未加 LFX 者為調整為 R、E、Z ± H 之日）作為排程開始日，本工具無法自行推算該日期。', C12('12.3.1')));
    if (!recentS) {
      fire(T, 'TB-HR-RMP-UNKNOWN', { rmpMolecularRecent: d.rmpMolecularRecent, late: true }, '未以最新痰檢體排除續發 RMP 抗藥：不加 LFX');
      A.push(alert(high ? 'danger' : 'warning', 'HR_RECENT_MOLECULAR', high ? '請採集最新痰檢體進行快速分子檢測：排除續發 RMP 抗藥前不可加入 LFX' : '如考慮加上 LFX：須先以最新痰檢體排除續發 RMP 抗藥', '治療一段時間後才得知 INH 抗藥者，治療期間可能已產生續發性 RIF 抗藥；治療起始時之藥敏（或分子檢測）敏感不足以排除。若病人其實已為 MDR-TB，單獨加上 LFX 很可能製造 pre-XDR-TB。', C12('12.3.1')));
    }
  } else {
    // 12.3.1(1)：開始治療前即得知 Hr-TB → 6 個月 (H)REZ + LFX；使用 LFX 前排除（borderline）RIF 抗藥
    result.hrPath = 'known_before_start';
    result.title = 'INH 抗藥、RMP 敏感結核病（Hr-TB）';
    result.summary = '建議 6 個月 (H)REZ + LFX。使用 LFX 前務必排除 RMP 抗藥（含 borderline），並可送驗二線藥分子檢測以排除 LFX 及 PZA 抗藥。';
    result.phases = [mkPhase('full', '全程', 6, 6, [drugLine('RMP', p), drugLine('EMB', p), drugLine('PZA', p), lfx, drugLine('INH', p, 'optional', H_NOTE)])];
    fire(T, 'TB-HR-6REZL', { dstInh: d.dst.inh, dstRmp: d.dst.rmp, rmpMolecular: d.rmpMolecular }, '6 (H)REZ + LFX');
    A.push(alert('warning', 'HR_EXCLUDE_RR', '加上 LFX 前須排除 RMP 抗藥', '若病人已產生 RMP 抗藥（MDR-TB），單獨加上 LFX 可能製造 pre-XDR-TB。請將菌株送分子抗藥性檢測排除 borderline/續發性 RMP 抗藥；LFX 於腎功能不全需調整。', C12('12.3.1')));
    if (!pre.satisfied) {
      result.expertConsult = true;
      lfx.role = 'optional';
      result.title = 'INH 抗藥（RMP 藥敏尚未確認）';
      result.summary = 'INH 抗藥但 RMP 敏感性尚未確認：請立即送驗 rpoB 快速分子檢測。確認 RMP 敏感前維持 RMP、EMB、PZA（± INH），不可單獨加上 LFX；確認敏感後採 6 個月 (H)REZ + LFX（自加上 LFX 起算）。若為 RMP 抗藥則依 MDR-TB 轉介 TMTC。';
      fire(T, 'TB-HR-RMP-UNKNOWN', { dstRmp: d.dst.rmp, rmpMolecular: d.rmpMolecular }, '先排除 RMP 抗藥；未確認前不加 LFX');
      A.push(alert('danger', 'HR_RMP_UNKNOWN', 'RMP 敏感性尚未確認：先排除 RMP 抗藥', '使用 (H)REZ+LFX 前最重要的是排除 RIF 抗藥；若病人其實為 MDR-TB，單獨加上 LFX 很可能製造 pre-XDR-TB。請立即送驗快速分子抗藥性檢測，結果出來前勿加入 LFX。', C12('12.3.1')));
    }
    if (d.rmpMolecular === 'not_done' && d.rmpMolecularRecent === 'not_done') A.push(alert('warning', 'HR_NO_MOLECULAR', '尚未進行 RMP 分子檢測', '建議以最新痰檢體進行快速分子抗藥性檢測。', C12('12.3.1')));
  }
  if (d.dst.emb === 'R' || d.dst.pza === 'R' || d.dst.fq === 'R' || d.intolerant.length) {
    result.expertConsult = true;
    fire(T, 'TB-HR-EXTRA-RES', { emb: d.dst.emb, pza: d.dst.pza, fq: d.dst.fq, intolerant: d.intolerant }, '需專家個人化調整以維持四種有效藥');
    A.push(alert('danger', 'HR_EXTRA', 'Hr-TB 合併其他抗藥或藥物無法使用', '如 EMB、PZA 或 FQ 抗藥，或有藥物無法使用，標準處方不足；請照會專家進行個人化處方調整以維持足夠之有效用藥。下列處方僅為標準參考，不可直接套用（未經專家確認前，本工具不允許將其排入行事曆）。', C12('12.3.1')));
  }
  return finalize(result, p, d, { noFdc: !p.isChild });
}

/* ---------------- 表 5-3：藥物無法使用 ---------------- */
// key = 無法使用之一線藥（依 H,R,E,Z 排序）；b=rifabutin 可用時；nb=rifabutin 亦無法使用
export const TABLE_5_3 = table({
  H: { any: { noDst: '9REZS', dst: '9REZ' } },
  R: { b: { noDst: '2HBEZ/4HB', dst: '2HBEZ/4HB' }, nb: { noDst: '2HEZS/16HEZ', dst: '18HEZ', star: true } },
  E: { any: { noDst: '2HRZ/4HR', dst: '2HRZ/4HR' } },
  Z: { any: { noDst: '9HRE', dst: '9HR(E)' } },
  HR: { b: { noDst: '9BEZS', dst: '9BEZ' }, nb: { noDst: '6EZKQT/12EZQT', dst: '18EZQT(S)', star: true } },
  HE: { any: { noDst: '2RZKQT/7RZQ', dst: '9RZQ' } },
  RE: { b: { noDst: '2HBZ/4HB', dst: '2HBZ/4HB' }, nb: { noDst: '4HZQKT/8HZQ', dst: '12HZQ(S)', star: true, hash: true } },
  EZ: { any: { noDst: '2HRQKT/7HRQ', dst: '9HR(S)' } },
  HZ: { any: { noDst: '2REQKT/7REQ', dst: '9REQ(S)' } },
  RZ: { b: { noDst: '9HBE', dst: '9HBE' }, nb: { noDst: '6HEQKT/12HEQ', dst: '18HEQ(S)', star: true, dagger: true } },
  HEZ: { any: { noDst: '2RQKT/7RQT', dst: '9RQT(S)' } },
});

/** 解析如 '2HEZS/16HEZ'、'9HR(E)' 之處方字串 */
export function parseRegimenCode(code) {
  if (typeof code !== 'string') return [];
  return code.split('/').map((seg) => {
    const m = /^(\d+)([A-Z]+)(?:\(([A-Z]+)\))?$/.exec(seg.trim());
    if (!m) return null;
    return { months: +m[1], core: m[2].split(''), optional: m[3] ? m[3].split('') : [] };
  });
}

/**
 * 表 5-3 查詢。
 * @param {{cannotUse:string[], rifabutinUsable?:boolean, dstKnown?:boolean}} q
 */
export function intoleranceRegimen(q) {
  const trace = [];
  q = q && typeof q === 'object' ? q : {};
  const raw = typeof q.cannotUse === 'string' ? q.cannotUse.toUpperCase().split('') : Array.isArray(q.cannotUse) ? q.cannotUse : [];
  const set = [...new Set(raw.filter((x) => typeof x === 'string').map((x) => x.toUpperCase()))];
  if (set.some((x) => !['H', 'R', 'E', 'Z', 'B'].includes(x))) return failure([{ field: 'cannotUse', code: 'INVALID_INPUT', message: "cannotUse 需為 'H','R','E','Z','B' 之陣列" }], { found: false });
  const bUnusable = set.includes('B') || q.rifabutinUsable === false;
  const key = ['H', 'R', 'E', 'Z'].filter((x) => set.includes(x)).join('');
  const row = lookup(TABLE_5_3, key);
  if (!key || !row) {
    fire(trace, 'TB-INTOL-UNLISTED', { cannotUse: set }, '表 5-3 未列此組合：需專家個別化/比照 MDR-TB 處理');
    return { ok: true, found: false, key, trace, alerts: [alert('danger', 'INTOL_UNLISTED', '表 5-3 未涵蓋此藥物組合', key ? `無法使用 ${key} 之組合未列於指引表 5-3；請與結核病專家討論或轉介專責醫院（rifamycin 類無法使用時可考慮比照多重抗藥結核病處理）。` : '未指定無法使用之一線藥。', C5('5.3.1、表 5-3'))] };
  }
  const variant = row.any ? 'any' : bUnusable ? 'nb' : 'b';
  const entry = row[variant];
  const code = q.dstKnown ? entry.dst : entry.noDst;
  const notes = [];
  if (variant === 'b') notes.push('因不良反應無法使用 RMP 時，除非有其他禁忌，應先嘗試以 rifabutin 取代。');
  if (entry.star) notes.push('* 若希望使用二線藥物以縮短療程到 12 個月，請主動提交免費藥物審查委員審核。');
  if (entry.hash) notes.push('# 如果治療 4 個月後痰未陰轉或 X 光改善不佳，建議針劑延長至 6 個月、總共治療 18 個月。');
  if (entry.dagger) notes.push('† rifamycin 類與 PZA 都不能使用時，可考慮加入 clofazimine 以縮短療程為 12 個月。');
  notes.push('( ) 內的藥物在痰塗片陰轉後即可停止。');
  notes.push('針劑選擇：處方中其他藥物為一線藥時選 SM；含 FQ 等二線藥時建議 KM（若藥敏確定 SM 敏感可用 SM 取代）。');
  if (!q.dstKnown) notes.push('「無藥敏結果」處方係針對病灶廣泛/開洞或菌量大等易產生續發性抗藥之情況設計；若無上述狀況，可經病審或與專家討論後簡化。');
  fire(trace, 'TB-INTOL-TABLE53', { cannotUse: key, rifabutinUsable: !bUnusable, dstKnown: !!q.dstKnown }, code);
  if (variant === 'b') fire(trace, 'TB-INTOL-RFB-FIRST', { cannotUse: key }, '以 rifabutin 取代 RMP');
  return { ok: true, found: true, key, variant, code, parsed: parseRegimenCode(code), noDst: entry.noDst, dst: entry.dst, notes, trace, alerts: [], cite: C5('表 5-3') };
}

function intolerance(p, d) {
  const result = blank('intolerance');
  const dstKnown = d.dst.inh !== 'U' && d.dst.rmp !== 'U';
  const boosted = noRmp(p);
  const hr = d.dst.inh === 'R';
  const letters = [...new Set([...(hr ? ['H'] : []), ...(d.unusable || d.intolerant), ...(boosted ? ['R'] : [])])];
  const q = intoleranceRegimen({ cannotUse: letters, dstKnown });
  result.trace.push(...q.trace);
  result.expertConsult = true;
  if ((d.resistantLetters || []).length) {
    fire(result.trace, 'TB-DST-TABLE53', { resistant: d.resistantLetters, dstKnown }, `對 ${d.resistantLetters.map((L) => INTOL_MAP[L]).join('、')} 抗藥：比照無法使用該藥，依表 5-3 並與專家討論`);
    result.alerts.push(alert('warning', 'FIRST_LINE_RESISTANCE', `藥敏顯示對 ${d.resistantLetters.map((L) => INTOL_MAP[L]).join('、')} 抗藥`, '指引 4.5-3：DST 發現對任一個一線抗結核藥物為抗藥，請參考第十二章並與專家討論。第十二章未列 EMB/PZA 單獨抗藥之處方，本工具比照「無法使用該藥」套用表 5-3（工具之處理）；EMB、PZA 之藥敏結果較不穩定（4.5-1），請對照臨床並照會專家。', C4('4.5；第五章 表 5-3')));
  }
  if (boosted && isBoostedArt(p.hiv.art) && !noRfb(p)) boostedAlert(result, p);
  const rmpConfirmed = fqPrecondition(p, d).satisfied || !!d.hrIdentifiedAfterStart; // 治療中才得知者之警示由 finalize() 之共同步驟提出
  if (hr) {
    fire(result.trace, 'TB-HR-TABLE53', { dstInh: 'R', unusable: d.unusable }, 'INH 抗藥合併其他一線藥不可使用：依表 5-3 多藥列');
    result.alerts.push(alert('warning', 'HR_TABLE53', 'INH 抗藥且另有一線藥不可使用：不適用 6 個月 (H)REZ+LFX', '第十二章之 Hr-TB 處方需 RMP、EMB、PZA 皆可使用；另有藥物不可使用時，本工具將 INH 視為不可使用並依表 5-3 之多藥列（療程 9–18 個月）處理，請照會專家個別化以維持足夠之有效用藥。', C12('12.3.1；第五章 表 5-3')));
    if (!rmpConfirmed) result.alerts.push(alert('danger', 'HR_RMP_UNKNOWN', 'RMP 敏感性尚未確認：先排除 RMP 抗藥', 'INH 抗藥時加上 fluoroquinolone 前最重要的是排除 RIF 抗藥；若病人其實為 MDR-TB，可能製造 pre-XDR-TB。請立即送驗快速分子抗藥性檢測，結果出來前勿加入 fluoroquinolone。', C12('12.3.1')));
  }
  if (!q.found) {
    result.referral = true;
    result.title = '藥物無法使用：需專家個別化處方';
    result.regimenCode = '—（指引表 5-3 未列）';
    result.summary = '此藥物無法使用之組合未列於表 5-3，本工具不輸出處方。';
    result.alerts.push(...q.alerts);
    return finalize(result, p, d, { noFdc: true });
  }
  if (p.isChild && d.site === 'cns') { // 表 8-1 腦膜炎處方（含第四種藥物）無法與成人表 5-3 相容
    result.referral = true; result.referenceCode = q.code;
    result.title = '兒童結核性腦膜炎且無法使用 INH 或 rifamycin：需兒童感染科個別化處方';
    result.regimenCode = '—（表 8-1 與表 5-3 無法相容，不輸出處方）';
    result.summary = `表 8-1 之兒童腦膜炎處方為 INH + RMP + PZA + 第四種藥物；表 5-3（成人，原列 ${q.code}）未涵蓋兒童腦膜炎，本工具不輸出處方，請照會兒童感染科並考慮比照抗藥性結核病處理。`;
    fire(result.trace, 'TB-REGIMEN-INSUFFICIENT', { category: 'intolerance', child: true, site: d.site, referenceCode: q.code }, '不輸出處方：照會兒童感染科');
    result.alerts.push(alert('danger', 'REGIMEN_NOT_APPLICABLE', '指引處方無法套用於此病人：不輸出處方，請轉介專家', result.summary, cite('第八章', '表 8-1；第五章 表 5-3')));
    return finalize(result, p, d, { noFdc: true, skipMonitoring: true });
  }
  result.title = `無法使用 ${q.key.split('').map((L) => INTOL_MAP[L] || L).join('、')}（${hr ? 'INH 抗藥；' : ''}不良反應${(d.resistantLetters || []).length ? '／抗藥' : ''}${boosted ? '／併用之 ART 不可用 RMP' : ''}）${q.variant === 'nb' ? '（rifabutin 亦無法使用）' : ''}：表 5-3 建議處方`;
  result.summary = `${dstKnown ? '藥敏結果已知' : '無藥敏結果'}：${q.code}。此為原則性建議，多無實證依據，請參酌病史與臨床狀況，並建議與結核病專家討論或轉診。`;
  result.notes = q.notes;
  q.parsed.forEach((seg, i) => {
    const drugs = [];
    for (const L of seg.core) { const x = drugLine(LETTER_TO_DRUG[L], p, 'core', L === 'Q' ? 'FQ：levofloxacin 或 moxifloxacin（400 mg/日）擇一' : ''); drugs.push(x); }
    for (const L of seg.optional) drugs.push(drugLine(LETTER_TO_DRUG[L], p, 'optional', '痰塗片陰轉後即可停止'));
    result.phases.push(mkPhase(q.parsed.length === 1 ? 'full' : `phase${i + 1}`, q.parsed.length === 1 ? '全程' : `第 ${i + 1} 階段`, seg.months, seg.months, drugs));
  });
  result.regimenCode = q.code; result.referenceCode = q.code; result.tableRow = true;
  result.alerts.push(alert('warning', 'INTOL_EXPERT', '處方調整請與專家討論', '表 5-3 所列處方僅供大方向參考；調整後仍應持續追蹤，及早發現治療效果不佳或抗藥性。使用 FQ 時務必確認處方中有足夠種類的有效藥物。', C5('5.3.1、5.3.2')));
  if (p.isChild || p.pregnant) result.alerts.push(alert('warning', 'INTOL_SPECIAL', '特殊族群', '表 5-3 以成人為對象；兒童或孕婦（針劑、prothionamide 禁忌）須由專家個別化調整。', C5('表 5-3')));
  return finalize(result, p, d);
}

/* ---------------- 兒童（表 8-1） ---------------- */
function pediatric(p, d) {
  const result = blank('pediatric');
  const T = result.trace, C8 = (r) => cite('第八章', r);
  const lt4 = p.ageYears < 4;
  const noEmb = (d.unusable || []).includes('E');
  const embLine = (ctx = {}) => {
    const e = drugLine('EMB', p, lt4 || noEmb ? 'omitted' : 'core', lt4 ? '未滿 4 歲不建議使用 EMB' : noEmb ? '無法使用 EMB（不良反應或抗藥）' : '', ctx);
    if (noEmb && !lt4) e.omittedReason = d.dst.emb === 'R' ? '藥敏顯示抗藥' : '病人因不良反應無法使用';
    return e;
  };
  if (noEmb && !lt4) {
    result.expertConsult = true;
    result.alerts.push(alert('warning', 'PEDS_NO_EMB', '無法使用 EMB：處方不含 EMB', '表 8-1 之兒童處方於未滿 4 歲即不含 EMB，表 5-3 無法使用 EMB 時亦為 2HRZ/4HR；本工具據此將 EMB 自處方移除（腦膜炎處方原本即不含 EMB）。HIV 感染兒童之持續期原含 EMB，移除後請照會兒童感染科。', C8('表 8-1；第五章 表 5-3')));
  }
  if (lt4) fire(T, 'TB-PEDS-EMB-LT4', { ageYears: round1(p.ageYears) }, '處方不含 EMB');
  const noPza = d.intolerant.includes('Z') || d.dst.pza === 'R' || !d.pzaFullIntensive;
  const noRif = false;
  void noRif;
  const severeEp = ['miliary', 'bone_joint', 'genitourinary'].includes(d.site) || (d.severe && d.site !== 'pulmonary' && d.site !== 'cns');
  const hrS = d.dst.inh === 'S' && d.dst.rmp === 'S';
  const retreat = RETREAT.includes(d.history) && !hrS;
  const ext42 = d.cavitaryOrExtensive || d.month2CulturePositive;
  if (noPza && (d.site === 'cns' || p.hiv.positive || severeEp)) {
    result.referral = true; result.expertConsult = true;
    result.title = '兒童無法使用 PZA 且為腦膜炎／HIV 感染／嚴重肺外結核：需兒童感染科個別化處方';
    result.regimenCode = '—（表 8-1 無不含 PZA 之對應處方）';
    result.summary = '表 8-1 僅於肺結核/輕度肺外結核列出無法耐受 PZA 時之 9 個月 INH+RMP 療程；腦膜炎、HIV 感染及嚴重肺外結核之建議處方皆含 PZA，指引未提供不含 PZA 之替代處方，本工具不輸出處方。';
    fire(T, 'TB-PEDS-NOPZA-REFER', { site: d.site, hiv: p.hiv.positive, severeEp, intolerantZ: d.intolerant.includes('Z'), pzaR: d.dst.pza === 'R', pzaFullIntensive: d.pzaFullIntensive }, '不輸出處方：照會兒童感染科');
    result.alerts.push(alert('danger', 'PEDS_NOPZA_NO_REGIMEN', '無法使用 PZA：表 8-1 無對應處方，請照會兒童感染科', result.summary + ' 切勿開立含 PZA 之處方。', C8('表 8-1 註†')));
    return finalize(result, p, d, { noFdc: true, skipMonitoring: true });
  }
  if (d.site === 'cns') {
    const ph1 = mkPhase('intensive', '加強期', 2, 2, [drugLine('INH', p), drugLine('RMP', p), drugLine('PZA', p)]);
    const opts = ['LFX', 'MFX', 'AMK', 'TBN'].map((c) => { const o = drugLine(c, p, 'choice'); o.onlyFirstMonths = 2; return o; });
    ph1.choices.push({ id: 'fourth_drug', mandatory: true, months: 2, label: '第四種藥物（擇一）', short: '(Q/AG/T)', note: 'levofloxacin 或 moxifloxacin 或 aminoglycoside 或 prothionamide，使用 2 個月', options: opts });
    result.phases = [ph1, mkPhase('continuation', '持續期', 10, 10, [drugLine('INH', p), drugLine('RMP', p)])];
    result.title = '兒童結核性腦膜炎：12 個月';
    fire(T, 'TB-PEDS-MENINGITIS', { site: d.site }, '2HRZ+(FQ/AG/TBN) / 10HR');
  } else if (p.hiv.positive) {
    result.phases = [
      mkPhase('intensive', '加強期', 2, 2, [drugLine('INH', p), drugLine('RMP', p), drugLine('PZA', p), embLine()]),
      mkPhase('continuation', '持續期', 7, 10, [drugLine('INH', p), drugLine('RMP', p), embLine({ embMoreThan2Months: true })]),
    ];
    result.title = '兒童 HIV 感染合併結核病：9–12 個月';
    fire(T, 'TB-PEDS-HIV', { hiv: true }, '2HRZE / 7–10HRE');
  } else if (noPza) {
    result.phases = [mkPhase('full', '全程', 9, 9, [drugLine('INH', p), drugLine('RMP', p)])];
    result.title = '兒童無法使用 PZA：9 個月處方';
    fire(T, 'TB-PEDS-NOPZA', { intolerantZ: d.intolerant.includes('Z'), pzaR: d.dst.pza === 'R', pzaFullIntensive: d.pzaFullIntensive }, '9HR');
  } else if (retreat) {
    const mn = severeEp || ext42 ? 9 : 6, mx = severeEp ? 12 : 9;
    result.phases = [mkPhase('full', '全程（DST 未知）', mn, mx, [drugLine('INH', p), drugLine('RMP', p), drugLine('PZA', p), embLine()])];
    result.title = `兒童${HISTORIES[d.history]}（DST 未知）：依 4.3 再治處方 ${mn}–${mx} 個月（表 8-1 未涵蓋，需照會兒童感染科）`;
    result.expertConsult = true;
    fire(T, 'TB-RETREAT-EMPIRIC', { history: d.history, child: true, dstInh: d.dst.inh, dstRmp: d.dst.rmp }, `全程 HRZ${lt4 ? '' : 'E'} ${mn}–${mx} 個月`);
    fire(T, 'TB-RETREAT-MOLECULAR', { rmpMolecular: d.rmpMolecular }, '儘早送驗 INH 及 RMP 抗藥基因');
    result.alerts.push(alert(d.rmpMolecular === 'not_done' ? 'danger' : 'warning', 'RETREAT_MOLECULAR', '再治病人：儘早送驗抗藥基因', '再次治療病人抗藥風險較高，應盡早將檢體送驗 INH 及 RMP 抗藥基因；如為抗藥請依第十二、十三章處理。', C4('4.3-1')));
  } else if (severeEp) {
    result.phases = [
      mkPhase('intensive', '加強期', 2, 2, [drugLine('INH', p), drugLine('RMP', p), drugLine('PZA', p), embLine()]),
      mkPhase('continuation', '持續期', 7, 10, [drugLine('INH', p), drugLine('RMP', p)]),
    ];
    result.title = '兒童嚴重肺外結核：9–12 個月';
    fire(T, 'TB-PEDS-SEVERE-EP', { site: d.site, severe: d.severe }, '2HRZE / 7–10HR');
    result.alerts.push(alert('info', 'PEDS_SEVERE', '嚴重肺外結核', '包括粟粒性結核、先天性感染、骨關節結核、腎結核（不含腦膜炎）；危及生命之感染可加上第四種藥物。', C8('表 8-1 註††')));
  } else {
    const cont = ext42 ? 7 : 4;
    result.phases = [
      mkPhase('intensive', '加強期', 2, 2, [drugLine('INH', p), drugLine('RMP', p), drugLine('PZA', p), embLine()]),
      mkPhase('continuation', '持續期', cont, cont, [drugLine('INH', p), drugLine('RMP', p)]),
    ];
    result.title = ext42 ? '兒童肺結核/輕度肺外結核：依 4.2 延長為 9 個月（表 8-1 未涵蓋，需照會兒童感染科）' : '兒童肺結核/輕度肺外結核：6 個月';
    fire(T, 'TB-PEDS-STD', { site: d.site }, lt4 ? '2HRZ / 4HR（未滿 4 歲不用 EMB）' : '2HRZE / 4HR');
    if (d.cavitaryOrExtensive) fire(T, 'TB-CONT-7M-CAVITY', { cavitaryOrExtensive: true, child: true }, '持續期延長為 7 個月');
    if (d.month2CulturePositive) fire(T, 'TB-CONT-7M-CULTURE', { month2CulturePositive: true, child: true }, '持續期延長為 7 個月');
  }
  if (lt4) result.alerts.push(alert('info', 'PEDS_EMB_LT4', '未滿 4 歲：處方不含 EMB', '表 8-1 註明未滿四歲不建議使用 EMB；滿 4 歲以上病灶嚴重或 INH 抗藥性較高地區可考慮在加強期加上 EMB。', C8('表 8-1、8-3')));
  if (RETREAT.includes(d.history) || ext42) {
    result.expertConsult = true;
    fire(T, 'TB-PEDS-RETREAT', { history: d.history, cavitaryOrExtensive: d.cavitaryOrExtensive, month2CulturePositive: d.month2CulturePositive }, '表 8-1 未涵蓋：套用 4.2/4.3 並照會兒童感染科');
    result.alerts.push(alert('danger', 'PEDS_CONSULT', '表 8-1 未涵蓋此情境：請照會兒童感染科醫師', '兒童再治、空洞/廣泛病灶或第 2 個月培養仍陽性時，表 8-1 未提供療程細則；第四章 4.2（持續期延長為 7 個月）與 4.3（再治、DST 未知時全程 HRZE 6–9 個月）並未限定成人，本工具據以輸出較保守之處方（工具之處理，非表 8-1 原文），不可視為定論。請照會兒童感染科醫師並儘速送驗分子抗藥性檢測。', C8('表 8-1 註*；第四章 4.2、4.3')));
  }
  result.summary = '依表 8-1 兒童抗結核藥物建議療程；劑量依表 8-2（mg/kg）。每次回診測量體重並調整劑量。';
  return finalize(result, p, d);
}

/* ---------------- 成人 ---------------- */
function adult(p, d) {
  const T = [];
  const hrKnownS = d.dst.inh === 'S' && d.dst.rmp === 'S';
  const usePi = p.hiv.positive && isBoostedArt(p.hiv.art) && !noRfb(p);
  const rif = usePi ? 'RFB' : 'RMP'; // 其餘不可併用 rifampin 之 ART 由 finalize() 之共同步驟處理（改 rifabutin 或不輸出處方）
  const retreatEmpiric = RETREAT.includes(d.history) && !hrKnownS;
  const pzaR = d.dst.pza === 'R';
  const embR = d.dst.emb === 'R';
  const result = blank(retreatEmpiric ? 'retreatment_empiric' : 'standard');
  result.trace = T;
  const A = result.alerts;

  // 療程下限/上限
  let totalMin = 6, totalMax = 6;
  const ext = [];
  if (d.cavitaryOrExtensive) { ext.push('胸部 X 光廣泛侵犯或開洞'); fire(T, 'TB-CONT-7M-CAVITY', { cavitaryOrExtensive: true }, '持續期延長為 7 個月'); }
  if (d.month2CulturePositive) { ext.push('第 2 個月痰培養仍陽性'); fire(T, 'TB-CONT-7M-CULTURE', { month2CulturePositive: true }, '持續期延長為 7 個月'); }
  if (!d.pzaFullIntensive || pzaR) { ext.push(pzaR ? 'PZA 抗藥（無法使用 PZA）' : '加強期未全程使用 PZA'); fire(T, 'TB-CONT-7M-NOPZA', { pzaFullIntensive: d.pzaFullIntensive, dstPza: d.dst.pza }, '持續期延長為 7 個月（總療程 9 個月）'); }
  if (ext.length) { totalMin = 9; totalMax = 9; }
  if (d.site === 'cns') {
    totalMin = Math.max(totalMin, 12); totalMax = 18;
    fire(T, 'TB-EP-CNS', { site: d.site }, '總療程 12–18 個月');
  } else if (d.site === 'bone_joint') {
    totalMin = Math.max(totalMin, 9); totalMax = 12;
    fire(T, 'TB-EP-BONE', { site: d.site }, '總療程 9–12 個月');
  } else if (d.site !== 'pulmonary') {
    totalMax = 9;
    fire(T, 'TB-EP-OTHER', { site: d.site }, '療程同肺結核（有用 2 個月 PZA 可 6 個月；無 PZA 為 9 個月；可視臨床延長）');
  }
  if (p.hiv.positive) {
    if (d.site === 'cns') { totalMin = Math.max(totalMin, 12); fire(T, 'TB-HIV-CNS-12M', { site: d.site }, '神經系統結核療程 12 個月'); }
    else { totalMin = Math.max(totalMin, 9); fire(T, 'TB-HIV-9M', { hiv: true }, '治療期程 9 個月'); }
    totalMax = Math.max(totalMax, totalMin);
  }
  totalMax = Math.max(totalMax, totalMin);

  if (usePi) {
    result.expertConsult = true;
    fire(T, 'TB-HIV-ART-PI-RFB', { art: p.hiv.art }, '依 9.3.1 以 rifabutin 150 mg qd 取代 RMP，但表 9-1/9-2 註二不建議 DRV/c、EVG/c 與 rifabutin 併用：需與愛滋病專科討論');
    A.push(alert('danger', 'HIV_PI', 'ritonavir/cobicistat 增強之 ART：指引前後不一致，處方需與愛滋病專科醫師共同決定',
      '第九章 9.3.1 內文：「必須使用以蛋白酶抑制劑為主的藥物組合時，此時 rifampin 必須隨同更換為 rifabutin」，且 rifabutin 劑量減為原劑量 1/2（150 mg 每日 1 次）。但表 9-1 與表 9-2 註二：「Rifabutin 和 cobicistat-boosted darunavir…rifabutin 濃度增加，但是 DRV/c 濃度下降，因此並不建議同時使用」，EVG/c 併用 rifabutin 亦「不建議同時使用」；表 9-1 註一並指出需合併 ritonavir 之蛋白酶抑制劑處方已不推薦。下列以 rifabutin 取代 RMP 之處方僅依 9.3.1 內文列出，不可視為標準處方；請優先與愛滋病專科醫師討論將 ART 轉換為嵌入酶抑制劑（DTG 50 mg BID 或 RAL 800 mg BID 併用 rifampin）。', cite('第九章', '9.3.1、表 9-1、表 9-2 註二')));
  }

  if (retreatEmpiric) {
    const tMin = Math.max(6, totalMin), tMax = Math.max(9, totalMax);
    const drugs = [drugLine('INH', p), drugLine(rif, p), drugLine('PZA', p), drugLine('EMB', p)];
    result.phases = [mkPhase('full', '全程（DST 未知）', tMin, tMax, drugs)];
    result.title = `${HISTORIES[d.history]}（DST 未知）：依 4.3 再治處方 6–9 個月`;
    result.summary = 'DST 結果尚無法取得時，建議全程 INH + RMP + PZA + EMB 6–9 個月；得到 DST 後，INH、RMP 均敏感者可依新病人處方治療。';
    fire(T, 'TB-RETREAT-EMPIRIC', { history: d.history, dstInh: d.dst.inh, dstRmp: d.dst.rmp }, `全程 HRZE ${tMin}–${tMax} 個月`);
    if (tMin > 9 || tMax > 9 || (totalMin > 6 && (d.site === 'bone_joint' || d.site === 'cns'))) {
      result.expertConsult = true;
      const note = '4.3 僅規定 DST 未知時全程 HRZE 6–9 個月；總療程下限來自第七章（部位）或第九章（HIV）。指引未說明此情境 PZA、EMB 應使用多久：請維持 HRZE 至取得 DST，其後之處方與療程依藥敏結果（4.5）與專家建議決定。';
      const p1 = result.phases[0];
      setMonths(p1, 6, 9); p1.label = '至取得藥敏結果（4.3：6–9 個月）'; p1.id = 'full'; p1.note = note;
      const rest = mkPhase('after_dst', '其後：依藥敏結果與專家建議（處方未定）', Math.max(0, tMin - 6), Math.max(0, tMax - 9), []);
      rest.pending = true; rest.note = `總療程至少 ${tMin} 個月（${tMin === tMax ? tMin : `${tMin}–${tMax}`} 個月；下限依第七/九章）。此階段之藥物組成本工具不輸出。`;
      if (rest.months.max < rest.months.min) setMonths(rest, rest.months.min, rest.months.min);
      result.phases.push(rest);
      result.totalMonthsOverride = { min: tMin, max: tMax };
      result.title = `${HISTORIES[d.history]}（DST 未知）：再治處方至取得 DST；總療程至少 ${tMin} 個月（下限依第七/九章，其後處方依藥敏與專家建議）`;
      A.push(alert('danger', 'RETREAT_EP_DURATION', '再治合併需較長療程之情境：指引未規定取得 DST 後之處方與 PZA/EMB 使用期間', note, cite('第四章', '4.3、4.5；第七章 表 7-1；第九章 9.3.2')));
    }
    if (d.cavitaryOrExtensive) {
      const sm = drugLine('SM', p, 'optional', '肺部廣泛或開洞病灶、或預期較高風險產生 RMP 獲得性抗藥者，可於加強期（前 2 個月）加入；需權衡耳毒性');
      sm.onlyFirstMonths = 2;
      result.phases[0].drugs.push(sm);
      fire(T, 'TB-RETREAT-SM', { cavitaryOrExtensive: true, pregnant: p.pregnant }, sm.contraindicated ? 'SM 禁忌，不加入' : '可於加強期加入 SM');
    }
    fire(T, 'TB-RETREAT-MOLECULAR', { rmpMolecular: d.rmpMolecular }, d.rmpMolecular === 'sensitive' ? 'rpoB 敏感；仍應取得 INH 抗藥基因及傳統 DST' : '儘早送驗 INH 及 RMP 抗藥基因');
    A.push(alert(d.rmpMolecular === 'not_done' ? 'danger' : 'info', 'RETREAT_MOLECULAR', '再治病人：儘早送驗抗藥基因', '再次治療病人 INH 抗藥風險為新病人 2 倍、RMP 抗藥約 8 倍；應盡早將痰送疾管署檢測 INH 及 RMP 抗藥基因。如為 INH 或 RMP 抗藥，或先前曾培養出抗藥菌，請依第十二章處理。', C4('4.3-1')));
    if (d.history === 'after_failure') {
      result.expertConsult = true;
      fire(T, 'TB-RETREAT-FAILURE', { history: d.history }, '失敗再治：高度懷疑抗藥，勿只加一種藥，提出病審/轉介');
      A.push(alert('danger', 'FAILURE', '失敗再治：高度懷疑抗藥', '治療失敗病人應進行抗藥結核之快速分子檢驗；只加入一種新藥物補強處方是常見錯誤。如需補強，通常需同時加入 3 種預期有感受性且未使用過的藥物；更動處方前建議提出病例審查與專家討論或轉介 TMTC。', C4('4.4-4')));
    }
  } else {
    if (RETREAT.includes(d.history)) fire(T, 'TB-RETREAT-DST-S', { history: d.history, dstInh: 'S', dstRmp: 'S' }, 'INH、RMP 均敏感：依新病人處方（4.2）');
    const contMin = totalMin - 2, contMax = totalMax - 2;
    const usePza = !pzaR && d.pzaFullIntensive;
    const intensive = [drugLine('INH', p), drugLine(rif, p)];
    if (!pzaR) intensive.push(drugLine('PZA', p, 'core', d.pzaFullIntensive ? '' : '加強期未能全程使用'));
    if (!embR) intensive.push(drugLine('EMB', p));
    const cont = [drugLine('INH', p), drugLine(rif, p)];
    if (!embR) {
      cont.push(drugLine('EMB', p, hrKnownS ? 'optional' : 'core', hrKnownS ? 'INH、RMP 均敏感且臨床改善：持續期可停用 EMB（痰塗片持續陽性且無不良反應者可考慮保留）' : '待 DST 確認 INH、RMP 均敏感後可停用'));
    }
    result.phases = [mkPhase('intensive', '加強期', 2, 2, intensive), mkPhase('continuation', '持續期', contMin, contMax, cont)];
    void usePza;
    result.title = `${d.site === 'pulmonary' ? '' : SITES[d.site] + '：'}第一線標準處方（總療程 ${totalMin === totalMax ? totalMin : `${totalMin}–${totalMax}`} 個月）`;
    result.summary = `加強期 2 個月 INH + ${rif === 'RFB' ? 'rifabutin' : 'RMP'}${pzaR ? '' : ' + PZA'}${embR ? '' : ' + EMB'}；持續期 ${contMin === contMax ? contMin : `${contMin}–${contMax}`} 個月 INH + ${rif === 'RFB' ? 'rifabutin' : 'RMP'}${embR ? '' : hrKnownS ? '（EMB 可停用）' : ' + EMB'}。${ext.length ? '持續期延長原因：' + ext.join('、') + '。' : ''}`;
    fire(T, 'TB-STD-NEW', { history: d.history, site: d.site }, '2HRZE / 4HR(E)');
    if (hrKnownS) fire(T, 'TB-CONT-STOP-EMB', { dstInh: 'S', dstRmp: 'S' }, '持續期可停用 EMB');
    if (pzaR) {
      result.expertConsult = true;
      fire(T, 'TB-DST-TABLE53', { dstPza: 'R' }, '不使用 PZA，總療程 9 個月；建議與專家討論');
      A.push(alert('warning', 'PZA_R', 'PZA 抗藥（或 M. bovis）', '指引 4.5：對任一一線藥抗藥請參考第十二章並與專家討論。本工具依「加強期未全程使用 PZA→持續期延長為 7 個月」原則，輸出不含 PZA 之 9 個月處方（比照表 5-3 無法使用 PZA：9HRE／9HR(E)）。', C4('4.2、4.5')));
    }
    if (embR) {
      result.expertConsult = true;
      fire(T, 'TB-DST-TABLE53', { dstEmb: 'R', hrKnownS }, '不使用 EMB；建議與專家討論');
      A.push(alert('warning', 'EMB_R', 'EMB 抗藥', `指引 4.5：對任一一線藥抗藥請參考第十二章並與專家討論。${hrKnownS ? 'INH、RMP 均敏感時可依表 5-3（無法使用 EMB：2HRZ/4HR）治療。' : 'INH/RMP 藥敏尚未確認，缺少 EMB 保護時有效藥物可能不足，請儘速取得 DST 並照會專家。'}`, C4('4.5')));
    }
    if (d.history === 'unknown') A.push(alert('warning', 'HISTORY_UNKNOWN', '治療史不明', '無法確認是否曾接受治療時，應考慮抗藥結核的可能性，宜進行抗藥基因檢測。', C4('前言、4.1')));
  }
  if (!hrKnownS && d.rmpMolecular === 'sensitive' && d.dst.inh === 'U') {
    A.push(alert('info', 'AWAIT_DST', '等待傳統藥敏', 'rpoB 分子檢測敏感；仍需追蹤傳統 DST（INH 等），有結果後依 4.5 調整處方。', C4('4.5')));
  }
  if (d.site !== 'pulmonary') A.push(alert('info', 'EP_DURATION', '肺外結核療程', '本指引建議結核性腦膜炎 12–18 個月、骨結核 9–12 個月，其餘肺外結核療程同肺結核（6–9 個月）；主治醫師可視臨床狀況延長。須照胸部 X 光並積極驗痰以排除合併肺結核。', cite('第七章', '7.9、表 7-1')));
  return finalize(result, p, d);
}

/**
 * 活動性結核病處方建議。
 * @param {object} patientInput 見 API.md Patient
 * @param {object} diseaseInput 見 API.md Disease
 */
export function recommendTbRegimen(patientInput, diseaseInput) {
  const n = normalizePatient(patientInput);
  const dn = normalizeDisease(diseaseInput);
  if (!n.ok || !dn.ok) return failure([...n.errors, ...dn.errors], { phases: [], adjuncts: [], monitoring: [], referral: false });
  const p = n.patient, d = dn.disease;
  if (rmpResistant(d)) {
    const r = drReferral(p, d);
    return finalize(r, p, d, { noFdc: true, skipMonitoring: true });
  }
  // 不可使用之一線藥＝因不良反應無法使用 ∪ 藥敏抗藥（EMB、PZA；4.5-3 → 第五章表 5-3／第十二章）
  const resLetters = [d.dst.emb === 'R' ? 'E' : null, d.dst.pza === 'R' ? 'Z' : null].filter(Boolean);
  d.resistantLetters = resLetters;
  d.unusable = [...new Set([...d.intolerant, ...resLetters])];
  const boosted0 = noRmp(p);
  if (d.dst.inh === 'R') {
    // Hr-TB 且另有一線藥不可使用：視 INH 為不可使用，改走表 5-3 多藥列（HR、HE、HZ、HEZ…），不得輸出 6 個月之 Hr-TB 處方
    const second = d.unusable.filter((L) => ['R', 'E', 'Z'].includes(L));
    if (second.length || (boosted0 && d.unusable.includes('B'))) return intolerance(p, d);
    return hrTb(p, d);
  }
  // 僅當不可使用之藥物確實在該病人之基礎處方內，才改變處方（M2）
  const beyond = d.unusable.filter((L) => (p.isChild ? !['E', 'Z', 'B'].includes(L) : L !== 'B')); // 兒童之 E/Z 由表 8-1 處理；單獨 B 不影響以 RMP 為主之處方
  const boosted = noRmp(p);
  if (beyond.length || (!p.isChild && boosted && d.unusable.includes('B'))) return intolerance(p, d);
  if (p.isChild) return pediatric(p, d);
  return adult(p, d);
}
