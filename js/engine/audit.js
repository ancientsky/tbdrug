// 處方審核（公衛人員用）：比對醫師開立處方與指引建議
import { DRUGS, FDC_PRODUCTS, FREQ_LABEL } from './drugs.js';
import { calcDose, checkDoseAgainstRange } from './dosing.js';
import { fdcDose } from './fdc.js';
import { recommendTbRegimen, normalizeDisease } from './regimen.js';
import { recommendLtbi, LTBI_REGIMENS } from './ltbi.js';
import { normalizePatient, failure, fire, cite, isNum, round1 } from './util.js';

const VERDICT_LABEL = { pass: '符合指引', caution: '需注意', fail: '不符合指引' };
const FREQ_OK = ['daily', 'tiw', 'biw', 'biw_tiw', 'weekly', 'bid', 'bid_tid'];
const fLabel = (f) => FREQ_LABEL[f] || (f === 'biw' ? '每週 2 次' : f);

function finding(level, code, title, detail, expected, actual, citation, source = 'TW') {
  return { level, code, title, detail, expected: expected ?? null, actual: actual ?? null, cite: citation || null, source };
}
function verdictOf(findings) {
  if (findings.some((f) => f.level === 'danger')) return 'fail';
  if (findings.some((f) => f.level === 'warning')) return 'caution';
  return 'pass';
}

/** 將處方項目（單方 mg 與複方顆數）展開為各成分每次劑量 */
export function normalizeRxItems(items) {
  const errors = [], drugs = {}, fdcs = [];
  if (!Array.isArray(items) || !items.length) {
    return { ok: false, errors: [{ field: 'items', code: 'INVALID_INPUT', message: '請輸入至少一項處方藥物' }], drugs, fdcs };
  }
  items.forEach((it, k) => {
    const code = it && it.code;
    const freq = (it && it.frequency) || (code === 'HP-FDC' ? 'weekly' : 'daily');
    if (!FREQ_OK.includes(freq)) { errors.push({ field: `items[${k}].frequency`, code: 'INVALID_INPUT', message: `頻率需為 ${FREQ_OK.join(' / ')}` }); return; }
    const addDrug = (d, mg, src) => {
      if (!drugs[d]) drugs[d] = { drug: d, mg: 0, frequency: freq, sources: [], freqConflict: false };
      if (drugs[d].frequency !== freq) drugs[d].freqConflict = true;
      drugs[d].mg += mg; drugs[d].sources.push(src);
    };
    if (FDC_PRODUCTS[code]) {
      const t = it.tablets;
      if (!isNum(t) || t <= 0 || t > 12 || Math.abs(t * 2 - Math.round(t * 2)) > 1e-9) { errors.push({ field: `items[${k}].tablets`, code: 'INVALID_INPUT', message: `${code} 需輸入每次顆數（0.5 的倍數）` }); return; }
      fdcs.push({ code, tablets: t, frequency: freq });
      for (const [d, mg] of Object.entries(FDC_PRODUCTS[code].components)) addDrug(d, mg * t, `${code}×${t}`);
    } else if (DRUGS[code]) {
      if (!isNum(it.doseMg) || it.doseMg <= 0 || it.doseMg > 20000) { errors.push({ field: `items[${k}].doseMg`, code: 'INVALID_INPUT', message: `${code} 需輸入每次劑量（mg）` }); return; }
      addDrug(code, it.doseMg, `${code} ${it.doseMg} mg`);
    } else errors.push({ field: `items[${k}].code`, code: 'INVALID_INPUT', message: `不支援的藥物/複方代碼：${code}` });
  });
  return { ok: errors.length === 0, errors, drugs, fdcs };
}

function freqMatches(expected, actual) {
  if (expected === actual) return true;
  if (expected === 'biw_tiw') return actual === 'tiw' || actual === 'biw';
  if (expected === 'bid' || expected === 'bid_tid') return ['bid', 'bid_tid', 'daily'].includes(actual);
  return false;
}

function doseFindings(F, T, drug, entry, p, ctx, opts = {}) {
  const chk = checkDoseAgainstRange(drug, entry.mg, p, ctx);
  const d = DRUGS[drug], ref = chk.ref;
  const rangeTxt = chk.range && chk.range[0] != null ? `${chk.range[0]}–${chk.range[1]} mg/kg` : '固定劑量';
  const expected = ref && isNum(ref.doseMg) ? `${ref.doseMg} mg（${fLabel(ref.frequency)}；容許 ${rangeTxt}${isNum(chk.maxMg) ? `，最大 ${chk.maxMg} mg` : ''}）` : '不建議使用';
  const actual = `${entry.mg} mg（${chk.mgPerKg} mg/kg，${fLabel(entry.frequency)}）`;
  const inputs = { drug, prescribedMg: entry.mg, mgPerKg: chk.mgPerKg, weightKg: p.weightKg };
  if (chk.status === 'contraindicated') {
    fire(T, 'AUD-CONTRA', inputs, '禁忌');
    F.push(finding('danger', 'CONTRAINDICATED', `${d.name} 為禁忌`, ref.alerts.map((a) => a.detail).join(' '), '不使用', actual, ref.alerts[0] ? ref.alerts[0].cite : d.cite));
    return;
  }
  if (opts.bandOk) {
    fire(T, 'AUD-DOSE-OK', inputs, '複方顆數符合體重分級');
  } else if (chk.status === 'over_max') {
    fire(T, 'AUD-DOSE-OVERMAX', inputs, '超過最大劑量');
    F.push(finding('danger', 'DOSE_OVER_MAX', `${d.name} 超過每日最大劑量`, `開立 ${entry.mg} mg，超過指引最大劑量 ${chk.maxMg} mg。`, expected, actual, d.cite));
  } else if (chk.status === 'high') {
    fire(T, 'AUD-DOSE-HIGH', inputs, '高於容許範圍');
    F.push(finding('warning', 'DOSE_HIGH', `${d.name} 劑量高於建議範圍`, `換算 ${chk.mgPerKg} mg/kg，高於指引容許範圍（${rangeTxt}）；請確認體重或是否有特殊考量（如高劑量 INH）。`, expected, actual, d.cite));
  } else if (chk.status === 'low') {
    fire(T, 'AUD-DOSE-LOW', inputs, '低於容許範圍');
    F.push(finding('danger', 'DOSE_LOW', `${d.name} 劑量不足`, `換算 ${chk.mgPerKg} mg/kg，低於指引容許範圍（${rangeTxt}）；劑量不足會增加治療失敗與抗藥性風險。`, expected, actual, d.cite));
  } else {
    fire(T, 'AUD-DOSE-OK', inputs, '劑量在容許範圍內');
    if (ref && isNum(ref.doseMg) && ref.doseMg !== entry.mg) F.push(finding('info', 'DOSE_DIFF', `${d.name} 劑量在容許範圍內`, `與本工具建議劑量（${ref.doseMg} mg）不同，但換算 ${chk.mgPerKg} mg/kg 仍在容許範圍內。`, expected, actual, d.cite));
  }
  if (ref && ref.notRecommended) {
    fire(T, 'AUD-EMB-LT4', { ageYears: round1(p.ageYears) }, '未滿 4 歲不建議使用 EMB');
    F.push(finding('warning', 'EMB_LT4', '未滿 4 歲使用 EMB', '指引表 8-1：未滿四歲不建議使用 EMB（無法配合視力檢查）；如因病灶嚴重或抗藥考量使用，請確認已評估並記錄。', '不含 EMB', actual, cite('第八章', '表 8-1 註**')));
  }
  if (ref && isNum(ref.doseMg)) {
    if (entry.freqConflict) {
      fire(T, 'AUD-FREQ', { drug, conflict: true }, '同一藥物頻率不一致');
      F.push(finding('danger', 'FREQ_CONFLICT', `${d.name} 於多個處方項目中頻率不一致`, '同一成分來自不同項目且頻率不同，請釐清。', fLabel(ref.frequency), entry.sources.join(' + '), d.cite));
    } else if (!freqMatches(ref.frequency, entry.frequency)) {
      fire(T, 'AUD-FREQ', { drug, expected: ref.frequency, actual: entry.frequency, renal: p.renal }, '頻率不符');
      const renal = p.renalImpaired && ref.frequency !== 'daily';
      F.push(finding('danger', 'FREQ_MISMATCH', `${d.name} 給藥頻率不符`, renal
        ? `CCr <30 mL/min 或透析病人，${d.name} 每次劑量不變但頻率須改為${fLabel(ref.frequency)}；每日給藥有蓄積中毒風險。`
        : `指引建議${fLabel(ref.frequency)}；開立為${fLabel(entry.frequency)}。${ref.frequency === 'daily' ? '指引指示一天吃 1 次藥，不採間歇給藥。' : ''}`,
      fLabel(ref.frequency), fLabel(entry.frequency), renal ? cite('第四章', '4.7') : cite('第四章', '4.2-2')));
    }
  }
}

function fdcFindings(F, T, fdcs, p) {
  const bandOk = new Set();
  for (const f of fdcs) {
    const prod = FDC_PRODUCTS[f.code];
    const ref = fdcDose(f.code, p);
    const inputs = { product: f.code, tablets: f.tablets, weightKg: p.weightKg };
    if (!ref.suitable) {
      const renalIssue = p.renalImpaired && !prod.renalOk;
      fire(T, 'AUD-FDC-UNSUITABLE', { ...inputs, renal: p.renal }, ref.reasons.join('；'));
      F.push(finding(renalIssue ? 'danger' : 'warning', 'FDC_UNSUITABLE', `${prod.label} 不適用於此病人`, ref.reasons.join(' '), '改以單方依體重/腎功能開立', `${f.code} × ${f.tablets} 錠`, renalIssue ? cite('第六章', '6.1.7；第四章 4.7') : prod.cite));
      continue;
    }
    if (ref.tablets === f.tablets || (ref.altTablets && ref.altTablets === f.tablets)) {
      fire(T, 'AUD-FDC-BAND-OK', inputs, '顆數符合體重分級');
      for (const d of Object.keys(prod.components)) bandOk.add(d);
      const off = ref.tablets === f.tablets ? ref.components.filter((c) => !c.inRange || c.overMax) : [];
      if (off.length) F.push(finding('info', 'FDC_BAND_NOTE', `${prod.label}：顆數符合指引體重分級`, '部分成分換算與單方容許範圍略有差異，屬指引分級表本身之差異，非開立錯誤：' + off.map((c) => `${c.name} ${c.mg} mg（${c.mgPerKg} mg/kg）`).join('、') + '。', `${ref.tablets} 錠`, `${f.tablets} 錠`, prod.cite));
    } else {
      fire(T, 'AUD-FDC-BAND-MISMATCH', { ...inputs, expectedTablets: ref.tablets }, '顆數與體重分級不符');
      F.push(finding('warning', 'FDC_BAND_MISMATCH', `${prod.label} 顆數與體重分級不符`, `體重 ${round1(p.weightKg)} kg 依指引應為每日 ${ref.tablets} 錠${ref.altTablets ? `（可考慮 ${ref.altTablets} 錠）` : ''}；各成分是否仍在容許範圍另見下列逐項檢查。`, `${ref.tablets} 錠`, `${f.tablets} 錠`, prod.cite));
    }
  }
  return bandOk;
}

/**
 * 活動性結核病處方審核。
 * @param {object} patientInput
 * @param {object} diseaseInput
 * @param {{phaseId?:string, monthOfTreatment?:number, plannedTotalMonths?:number, items:Array, pyridoxine?:boolean, addedDrugs?:string[], poorResponse?:boolean}} rx
 */
export function auditTbPrescription(patientInput, diseaseInput, rx) {
  const n = normalizePatient(patientInput);
  const dn = normalizeDisease(diseaseInput);
  const r = rx && typeof rx === 'object' ? rx : {};
  const norm = normalizeRxItems(r.items);
  const errors = [...n.errors, ...dn.errors, ...norm.errors];
  if (r.monthOfTreatment != null && (!isNum(r.monthOfTreatment) || r.monthOfTreatment < 1 || r.monthOfTreatment > 36)) errors.push({ field: 'monthOfTreatment', code: 'INVALID_INPUT', message: '治療月份需為 1–36' });
  if (r.plannedTotalMonths != null && (!isNum(r.plannedTotalMonths) || r.plannedTotalMonths <= 0 || r.plannedTotalMonths > 36)) errors.push({ field: 'plannedTotalMonths', code: 'INVALID_INPUT', message: '預計總療程需為 0–36 個月' });
  if (errors.length) return failure(errors, { verdict: null, findings: [] });
  const p = n.patient, d = dn.disease;
  const rec = recommendTbRegimen(p, d);
  const F = [], T = [];
  const month = r.monthOfTreatment || null;
  const drugsRx = norm.drugs;
  fire(T, 'AUD-NORMALIZE', { items: r.items.map((x) => x.code), drugs: Object.keys(drugsRx) }, Object.values(drugsRx).map((x) => `${x.drug} ${x.mg} mg`).join('、'));

  // 階段判定
  let phase = null;
  if (rec.phases.length) {
    phase = rec.phases.find((ph) => ph.id === r.phaseId) || null;
    if (!phase && month != null) {
      let acc = 0;
      for (const ph of rec.phases) { acc += ph.months.max; if (month <= acc) { phase = ph; break; } }
      if (!phase) phase = rec.phases[rec.phases.length - 1];
    }
    if (!phase) phase = rec.phases[0];
  }
  const ctx = { embMoreThan2Months: month != null && month > 2 };
  const antiTb = Object.keys(drugsRx);

  if (rec.referral) {
    fire(T, 'AUD-REFERRAL', { category: rec.category, classification: rec.classification || null }, '需由 TMTC/專家審核');
    F.push(finding('warning', 'NEEDS_EXPERT_REVIEW', rec.title, '此情境指引要求轉介 TMTC 團隊或由專家個別化設計處方，本工具無法判定處方組成是否適當，僅檢核各藥劑量與禁忌。', 'TMTC/專家設計之處方', antiTb.join('+'), rec.alerts[0] ? rec.alerts[0].cite : null));
    if (rec.category === 'mdr_rr_referral' && antiTb.includes('RMP') && !antiTb.some((x) => ['LFX', 'MFX', 'LZD', 'CS', 'TBN', 'KM', 'AMK', 'SM', 'PAS'].includes(x))) {
      fire(T, 'AUD-RMP-IN-RR', { drugs: antiTb }, 'RR/MDR-TB 仍使用一線處方');
      F.push(finding('danger', 'FIRST_LINE_IN_RR', 'RMP 抗藥仍開立一線藥物處方', 'RR/MDR-TB 單純以第一線藥物治療失敗率高，指引不再建議以一線藥治療；應立即轉介 TMTC。', 'MDR-TB 處方（TMTC）', antiTb.join('+'), cite('第十二章', '12.3.2')));
    }
  } else if (phase) {
    const usable = (x) => !x.contraindicated;
    const core = phase.drugs.filter((x) => x.role === 'core' && usable(x)).map((x) => x.drug);
    const optional = [...phase.drugs.filter((x) => x.role === 'optional').map((x) => x.drug), ...phase.choices.flatMap((c) => c.options.map((o) => o.drug))];
    const fqEq = (a) => (a === 'LFX' || a === 'MFX' ? ['LFX', 'MFX'] : [a]);
    const has = (x) => fqEq(x).some((y) => antiTb.includes(y));
    for (const c of core) {
      if (has(c)) continue;
      if (c === 'RMP' && antiTb.includes('RFB')) {
        const ok = p.conditions.anticoagulant || p.hiv.positive;
        fire(T, 'AUD-RIF-SUBST', { expected: 'RMP', actual: 'RFB', anticoagulant: p.conditions.anticoagulant, hiv: p.hiv.positive }, ok ? '以 rifabutin 取代，符合適用情形' : '以 rifabutin 取代，需確認適應情形');
        F.push(finding(ok ? 'info' : 'warning', 'RFB_FOR_RMP', '以 rifabutin 取代 RMP', 'rifabutin 較易引起白血球低下且與 RMP 交叉抗藥性高，指引建議僅用於：併用蛋白酶抑制劑/NNRTI 之 HIV 病人、口服抗凝血劑、RMP 副作用且確認 rifabutin 可避免、或 RMP 抗藥但 DST 證實 rifabutin 有效。', 'RMP', 'rifabutin', cite('第四章', '4.2-5')));
        continue;
      }
      if (c === 'RFB' && antiTb.includes('RMP')) {
        fire(T, 'AUD-RIF-SUBST', { expected: 'RFB', actual: 'RMP', art: p.hiv.art }, 'PI 併用 RMP：不符');
        F.push(finding('danger', 'RMP_WITH_PI', '使用蛋白酶抑制劑卻開立 RMP', 'rifampin 會大幅度降低蛋白酶抑制劑濃度，須更換為 rifabutin（150 mg 每日 1 次）或調整 ART。', 'rifabutin 150 mg qd', 'RMP', cite('第九章', '9.3.1、表 9-2')));
        continue;
      }
      const soft = c === 'EMB' && phase.id === 'continuation';
      fire(T, 'AUD-MISSING-DRUG', { drug: c, phase: phase.id }, '缺少建議藥物');
      F.push(finding(soft ? 'warning' : 'danger', 'MISSING_DRUG', `缺少 ${DRUGS[c].name}（${c}）`, soft
        ? '持續期在 INH、RMP 藥敏均確認敏感前應保留 EMB；若已確認全敏感請更新藥敏資料。'
        : `指引建議之「${phase.label}」處方（${rec.regimenCode}）應包含 ${DRUGS[c].name}；藥物種類不足會增加治療失敗及抗藥性風險。`, core.join('+'), antiTb.join('+'), rec.trace[0] ? rec.trace.find((t) => t.ruleId.startsWith('TB-'))?.cite : null));
    }
    for (const x of antiTb) {
      if (core.some((c) => fqEq(c).includes(x)) || optional.some((c) => fqEq(c).includes(x))) continue;
      if (x === 'RFB' && core.includes('RMP')) continue;
      if (x === 'RMP' && core.includes('RFB')) continue;
      if (x === 'PZA' && rec.phases.some((ph) => ph.drugs.some((dd) => dd.drug === 'PZA'))) {
        fire(T, 'AUD-PZA-PROLONGED', { phase: phase.id, month }, 'PZA 使用超過建議階段');
        F.push(finding('warning', 'PZA_PROLONGED', '持續期仍使用 PZA', '標準處方 PZA 僅用於加強期 2 個月；延長 PZA 需有理由（如滿 2 個月痰塗片仍陽性但臨床改善，4.4-2），請確認並注意肝毒性與高尿酸。', `${phase.label}：${core.join('+')}`, antiTb.join('+'), cite('第四章', '4.2、4.4-2')));
        continue;
      }
      fire(T, 'AUD-EXTRA-DRUG', { drug: x, phase: phase.id }, '非建議處方內之藥物');
      F.push(finding('warning', 'EXTRA_DRUG', `處方含建議以外的藥物：${DRUGS[x].name}（${x}）`, `指引建議之「${phase.label}」處方為 ${core.join('+')}${optional.length ? `（可選 ${[...new Set(optional)].join('/')}）` : ''}；額外藥物請確認適應症（二線藥須向疾管署申請）。`, core.join('+'), antiTb.join('+'), cite('第六章', '6.2')));
    }
    // 療程
    if (r.plannedTotalMonths != null) {
      const { min, max } = rec.totalMonths;
      if (r.plannedTotalMonths < min) {
        fire(T, 'AUD-DURATION-SHORT', { planned: r.plannedTotalMonths, min, max }, '療程不足');
        F.push(finding('danger', 'DURATION_SHORT', '預計療程短於指引建議', `此情境建議總療程 ${min === max ? min : `${min}–${max}`} 個月（1 個月以 30 天計）；預計 ${r.plannedTotalMonths} 個月不足。`, `${min === max ? min : `${min}–${max}`} 個月`, `${r.plannedTotalMonths} 個月`, cite('第四章', '4.2、4.9.1')));
      } else if (r.plannedTotalMonths > max) {
        fire(T, 'AUD-DURATION-LONG', { planned: r.plannedTotalMonths, min, max }, '療程長於建議（提示）');
        F.push(finding('info', 'DURATION_LONG', '預計療程長於指引建議', `此情境建議總療程 ${min === max ? min : `${min}–${max}`} 個月；延長治療可由主治醫師視臨床狀況決定，請確認理由已記錄。`, `${min === max ? min : `${min}–${max}`} 個月`, `${r.plannedTotalMonths} 個月`, cite('第四章', '4.2')));
      } else fire(T, 'AUD-DURATION-OK', { planned: r.plannedTotalMonths, min, max }, '療程符合');
    }
  }

  // 複方與劑量
  const bandOk = fdcFindings(F, T, norm.fdcs, p);
  for (const [drug, entry] of Object.entries(drugsRx)) {
    if (drug === 'RPT') {
      F.push(finding('danger', 'RPT_IN_TB', 'rifapentine 不用於活動性結核病治療', '指引中 rifapentine（及 INH 300 mg 劑型、HP 複方）僅限潛伏結核感染治療使用。', '不使用', `${entry.mg} mg`, cite('第六章', '6.1.1 3-3')));
      fire(T, 'AUD-CONTRA', { drug }, 'rifapentine 僅限 LTBI');
      continue;
    }
    const onlyFromBandFdc = bandOk.has(drug) && entry.sources.length === 1;
    doseFindings(F, T, drug, entry, p, ctx, { bandOk: onlyFromBandFdc });
  }
  // 單一藥物治療
  if (antiTb.filter((x) => x !== 'RPT').length < 2) {
    fire(T, 'AUD-MONO', { drugs: antiTb }, '有效藥物不足 2 種');
    F.push(finding('danger', 'MONOTHERAPY', '活動性結核病僅開立單一抗結核藥物', '活動性結核病不可單一藥物治療，會篩選出抗藥性結核菌；若為潛伏結核感染治療請改用 LTBI 審核。', '多種有效藥物合併治療', antiTb.join('+'), cite('第四章', '4.1')));
  }
  if (r.poorResponse && Array.isArray(r.addedDrugs) && r.addedDrugs.length === 1) {
    fire(T, 'AUD-SINGLE-ADD', { addedDrugs: r.addedDrugs, poorResponse: true }, '治療反應不佳時只加一種藥');
    F.push(finding('danger', 'SINGLE_DRUG_ADDITION', '治療反應不佳卻只加入一種新藥', '只加入一種新藥物企圖補強處方是常見的錯誤，會使新藥也暴露在產生抗藥的風險中；應先送驗 RMP 抗藥基因，如需補強通常需同時加入 3 種預期有感受性且未使用過的藥物，並提出病例審查與專家討論。', '同時加入 ≥3 種有效新藥（經專家討論）', `僅加入 ${r.addedDrugs[0]}`, cite('第四章', '4.4-4')));
  }
  // pyridoxine
  const b6 = rec.adjuncts && rec.adjuncts.find((a) => a.id === 'pyridoxine');
  if (b6 && r.pyridoxine === false) {
    fire(T, 'AUD-B6-MISSING', { reasons: b6.reasons, strength: b6.strength }, '未開立 pyridoxine');
    F.push(finding(b6.strength === 'should' ? 'warning' : 'info', 'B6_MISSING', '未併用 pyridoxine', `病人有下列情形：${b6.reasons.join('、')}；指引建議${b6.strength === 'should' ? '應' : '可考慮'}給予 pyridoxine 50 mg/日。`, 'pyridoxine 50 mg/日', '未開立', b6.cite));
  }
  const verdict = verdictOf(F);
  fire(T, 'AUD-VERDICT', { danger: F.filter((f) => f.level === 'danger').length, warning: F.filter((f) => f.level === 'warning').length, info: F.filter((f) => f.level === 'info').length }, VERDICT_LABEL[verdict]);
  const order = { danger: 0, warning: 1, info: 2, success: 3 };
  F.sort((a, b) => order[a.level] - order[b.level]);
  const normalized = {};
  for (const [k, v] of Object.entries(drugsRx)) normalized[k] = { mg: v.mg, mgPerKg: round1(v.mg / p.weightKg), frequency: v.frequency, sources: v.sources };
  return {
    ok: true, verdict, verdictLabel: VERDICT_LABEL[verdict], findings: F, normalized,
    expected: {
      regimenCode: rec.regimenCode, title: rec.title, phaseId: phase ? phase.id : null, phaseLabel: phase ? phase.label : null, totalMonths: rec.totalMonths,
      drugs: phase ? phase.drugs.filter((x) => x.role !== 'omitted').map((x) => ({ drug: x.drug, name: x.name, role: x.role, doseMg: x.doseMg, frequency: x.frequency, frequencyLabel: x.frequencyLabel, contraindicated: x.contraindicated })) : [],
    },
    recommendation: rec, alerts: rec.alerts, trace: [...T, ...rec.trace], errors: [],
  };
}

/**
 * LTBI 處方審核。
 * @param {object} patientInput
 * @param {object} ctx  同 recommendLtbi
 * @param {{regimenId:string, items:Array, plannedDoses?:number, dot?:boolean}} rx
 */
export function auditLtbiPrescription(patientInput, ctx, rx) {
  const n = normalizePatient(patientInput);
  const r = rx && typeof rx === 'object' ? rx : {};
  const info = LTBI_REGIMENS[r.regimenId];
  const norm = normalizeRxItems(r.items);
  const errors = [...n.errors, ...norm.errors];
  if (!info) errors.push({ field: 'regimenId', code: 'INVALID_INPUT', message: `LTBI 處方需為 ${Object.keys(LTBI_REGIMENS).join(' / ')}` });
  if (r.plannedDoses != null && (!Number.isInteger(r.plannedDoses) || r.plannedDoses < 1)) errors.push({ field: 'plannedDoses', code: 'INVALID_INPUT', message: '預計劑次需為正整數' });
  if (errors.length) return failure(errors, { verdict: null, findings: [] });
  const p = n.patient, w = p.weightKg;
  const rec = recommendLtbi(p, ctx);
  if (!rec.ok) return failure(rec.errors, { verdict: null, findings: [] });
  const reg = rec.regimens.find((x) => x.id === info.id);
  const F = [], T = [];
  const C10 = cite('第十章', '10.4.3、表 10-5');
  const rxDrugs = norm.drugs, names = Object.keys(rxDrugs);
  fire(T, 'AUD-NORMALIZE', { items: r.items.map((x) => x.code), drugs: names }, Object.values(rxDrugs).map((x) => `${x.drug} ${x.mg} mg`).join('、'));
  if (!reg.eligible) {
    fire(T, 'AUD-LTBI-INELIGIBLE', { regimenId: info.id, reasons: reg.reasons }, '此處方不適用於此病人');
    F.push(finding('danger', 'LTBI_INELIGIBLE', `${info.id} 不適用於此病人`, reg.reasons.join('；') + '。', rec.recommendedIds.length ? `建議：${rec.recommendedIds.join('、')}` : '轉介專家/TMTC', info.id, C10));
  }
  const active = rec.alerts.find((a) => a.code === 'EXCLUDE_ACTIVE_TB');
  if (active) F.push(finding('warning', 'ACTIVE_TB_NOT_EXCLUDED', active.title, active.detail, '已排除活動性結核病（含 1 個月內胸部 X 光）', '未確認', active.cite));
  // 藥物組成
  const expSet = info.drugs.includes('FQ') ? null : info.drugs;
  let setOk = true;
  if (expSet) {
    for (const d of expSet) if (!names.includes(d)) { setOk = false; F.push(finding('danger', 'LTBI_MISSING', `${info.id} 缺少 ${d}`, `${info.name} 應包含 ${expSet.join(' + ')}。`, expSet.join('+'), names.join('+'), C10)); }
    for (const d of names) if (!expSet.includes(d)) { setOk = false; F.push(finding('danger', 'LTBI_EXTRA', `${info.id} 含非此處方之藥物 ${d}`, `${info.name} 應僅包含 ${expSet.join(' + ')}；若為活動性結核病治療請改用結核病處方審核。`, expSet.join('+'), names.join('+'), C10)); }
  } else {
    const fq = names.filter((d) => d === 'LFX' || d === 'MFX');
    if (fq.length !== 1) { setOk = false; F.push(finding('danger', 'LTBI_FQ', `${info.id} 應以 LFX 或 MFX 擇一為主`, '處方以 FQ（LFX 或 MFX）單方或合併其他一種藥物（EMB、PTO 或 CS）治療。', 'LFX 或 MFX（± EMB/PTO/CS）', names.join('+'), C10)); }
    const others = names.filter((d) => d !== 'LFX' && d !== 'MFX');
    if (others.length > 1 || others.some((d) => !['EMB', 'TBN', 'CS'].includes(d))) { setOk = false; F.push(finding('warning', 'LTBI_FQ_COMPANION', '合併藥物不符', '6FQ/9FQ 僅可選擇性合併一種藥物：EMB、prothionamide 或 cycloserine。', 'FQ ± 一種（EMB/PTO/CS）', names.join('+'), C10)); }
  }
  fire(T, 'AUD-LTBI-DRUGSET', { regimenId: info.id, drugs: names }, setOk ? '藥物組成符合' : '藥物組成不符');
  // 劑量
  const expDose = {};
  if (reg.eligible) { for (const d of reg.drugs) expDose[d.drug] = d; if (reg.altDrug) expDose[reg.altDrug.drug] = reg.altDrug; }
  for (const [drug, e] of Object.entries(rxDrugs)) {
    const exp = expDose[drug];
    if (!exp) continue;
    const actual = `${e.mg} mg（${round1(e.mg / w)} mg/kg，${fLabel(e.frequency)}）`;
    const expected = `${exp.doseMg} mg（${fLabel(exp.frequency)}）`;
    let status = 'ok';
    const hpFdc = info.id === '3HP' && w >= 50 && e.sources.length === 1 && e.sources[0] === 'HP-FDC×3';
    if (hpFdc) status = 'ok';
    else if (drug === 'RPT' || (drug === 'INH' && info.id === '1HP')) status = e.mg === exp.doseMg ? 'ok' : e.mg < exp.doseMg ? 'low' : 'high';
    else if (drug === 'INH' && info.id === '3HP') status = e.mg > 900 ? 'over_max' : Math.abs(e.mg - exp.doseMg) <= 50 ? 'ok' : e.mg < exp.doseMg ? 'low' : 'high';
    else if (isNum(exp.maxMg) && e.mg > exp.maxMg) status = 'over_max';
    else if (e.mg !== exp.doseMg && exp.rangeMgPerKg && exp.rangeMgPerKg[0] != null) {
      const v = e.mg / w;
      if (v > exp.rangeMgPerKg[1] + 0.05) status = 'high';
      else if (v < exp.rangeMgPerKg[0] - 0.05 && e.mg < exp.maxMg) status = 'low';
    } else if (e.mg !== exp.doseMg && !exp.rangeMgPerKg) status = e.mg < exp.doseMg ? 'low' : 'high';
    if ((drug === 'RPT' && e.mg > exp.maxMg) || (drug === 'INH' && info.id === '1HP' && e.mg > 300)) status = 'over_max';
    fire(T, 'AUD-LTBI-DOSE', { drug, prescribedMg: e.mg, expectedMg: exp.doseMg, weightKg: w }, { ok: '劑量符合', low: '劑量不足', high: '劑量偏高', over_max: '超過最大劑量' }[status]);
    if (status === 'low') F.push(finding('danger', 'LTBI_DOSE_LOW', `${drug} 劑量不足`, `${info.id} 依體重/年齡應為 ${exp.doseMg} mg；劑量不足影響保護效果。`, expected, actual, C10));
    else if (status === 'high') F.push(finding('warning', 'LTBI_DOSE_HIGH', `${drug} 劑量高於建議`, `${info.id} 依體重/年齡應為 ${exp.doseMg} mg。`, expected, actual, C10));
    else if (status === 'over_max') F.push(finding('danger', 'LTBI_DOSE_OVER_MAX', `${drug} 超過最大劑量`, `${info.id} 之 ${drug} 最大劑量為 ${exp.maxMg} mg。`, expected, actual, C10));
    else if (e.mg !== exp.doseMg && !hpFdc) F.push(finding('info', 'LTBI_DOSE_DIFF', `${drug} 劑量在容許範圍內`, `與本工具建議劑量（${exp.doseMg} mg）不同，但仍在容許範圍內。`, expected, actual, C10));
    if (e.freqConflict || e.frequency !== exp.frequency) {
      fire(T, 'AUD-LTBI-FREQ', { drug, expected: exp.frequency, actual: e.frequency }, '頻率不符');
      F.push(finding('danger', 'LTBI_FREQ', `${drug} 給藥頻率不符`, `${info.name}：應為${fLabel(exp.frequency)}。`, fLabel(exp.frequency), fLabel(e.frequency), C10));
    }
  }
  for (const f of norm.fdcs) {
    if (f.code === 'HP-FDC' && (w < 50 || (info.id === '3HP' && f.tablets !== 3))) {
      fire(T, 'AUD-FDC-UNSUITABLE', { product: f.code, tablets: f.tablets, weightKg: w }, 'HP 複方限 ≥50 kg，3HP 固定每次 3 顆');
      F.push(finding('danger', 'HP_FDC_MISUSE', 'HP 複方使用不符', 'HP 複方（INH 300 mg/RPT 300 mg）限體重 50 公斤（含）以上使用；3HP 固定每次 3 顆，不依體重或年齡調整。', '≥50 kg：每次 3 顆', `${round1(w)} kg：${f.tablets} 顆`, C10));
    }
  }
  if (r.plannedDoses != null) {
    const st = r.plannedDoses === info.doses ? 'ok' : r.plannedDoses < info.doses ? 'short' : 'long';
    fire(T, 'AUD-LTBI-COUNT', { plannedDoses: r.plannedDoses, required: info.doses }, { ok: '劑次符合', short: '劑次不足', long: '劑次超過' }[st]);
    if (st === 'short') F.push(finding('danger', 'LTBI_COUNT_SHORT', '預計劑次不足', `${info.id} 應服滿 ${info.doses} 劑次（完治期限 ${info.deadlineDays} 天）；若為轉換處方按比例接續，請以轉換試算確認。`, `${info.doses} 劑次`, `${r.plannedDoses} 劑次`, cite('第十章', '表 10-5、10.4.4-5')));
    else if (st === 'long') F.push(finding('warning', 'LTBI_COUNT_LONG', '預計劑次超過療程', `${info.id} 療程為 ${info.doses} 劑次。`, `${info.doses} 劑次`, `${r.plannedDoses} 劑次`, cite('第十章', '表 10-5')));
  }
  if (r.dot === false && info.dot === 'required') {
    fire(T, 'AUD-LTBI-DOT', { regimenId: info.id, dot: false }, '未加入都治');
    F.push(finding('warning', 'LTBI_DOT', '此處方必須接受都治', `${info.id} 個案必須接受直接觀察預防治療（都治），以確保治療成功率。`, '加入都治', '未加入', C10));
  }
  const verdict = verdictOf(F);
  fire(T, 'AUD-VERDICT', { danger: F.filter((f) => f.level === 'danger').length, warning: F.filter((f) => f.level === 'warning').length, info: F.filter((f) => f.level === 'info').length }, VERDICT_LABEL[verdict]);
  const order = { danger: 0, warning: 1, info: 2, success: 3 };
  F.sort((a, b) => order[a.level] - order[b.level]);
  const normalized = {};
  for (const [k, v] of Object.entries(rxDrugs)) normalized[k] = { mg: v.mg, mgPerKg: round1(v.mg / w), frequency: v.frequency, sources: v.sources };
  return {
    ok: true, verdict, verdictLabel: VERDICT_LABEL[verdict], findings: F, normalized,
    expected: { regimenId: info.id, name: info.name, doses: info.doses, deadlineDays: info.deadlineDays, frequency: info.frequency, eligible: reg.eligible, drugs: reg.drugs, fdc: reg.fdc },
    recommendation: rec, alerts: rec.alerts, trace: [...T, ...rec.trace], errors: [],
  };
}

void calcDose;
