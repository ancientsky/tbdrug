// 固定成分複方製劑（6.1.7、表 6-2、表 8-3）
import { DRUGS, FDC_PRODUCTS, lookup } from './drugs.js';
import { calcDose, checkDoseAgainstRange } from './dosing.js';
import { normalizePatient, failure, fire, alert, cite, round1, echo } from './util.js';

function componentCheck(drug, mg, p) {
  const d = DRUGS[drug];
  let range = null, max = null;
  if (p.isChild) {
    const pd = drug === 'INH' ? (p.weightKg < 30 ? d.peds.lt30 : d.peds.ge30) : d.peds;
    if (pd) { range = pd.range; max = pd.max; }
  } else if (d.adult) { range = d.adult.range; max = d.adult.max; }
  const v = mg / p.weightKg;
  const lowOk = !range || range[0] == null || v >= range[0] - 0.05;
  const highOk = !range || range[1] == null || v <= range[1] + 0.05;
  return {
    drug, name: d.name, mg, mgPerKg: round1(v), rangeMgPerKg: range, maxMg: max,
    inRange: lowOk && highOk, belowRange: !lowOk, aboveRange: !highOk, overMax: max != null && mg > max,
    // Maj4：成分一律以與單方相同之函式分級（checkDoseAgainstRange）
    grade: checkDoseAgainstRange(drug, mg, p, {}, 'daily').status,
  };
}

/**
 * 單一複方製劑的每日顆數與成分換算。
 * @returns {{ok, product, label, tablets, suitable, bandConformant, reasons, components, notes, alerts, trace}}
 */
export function fdcDose(productCode, patientInput) {
  const prod = lookup(FDC_PRODUCTS, productCode);
  if (!prod) return failure([{ field: 'product', code: 'UNKNOWN_PRODUCT', message: `不支援的複方代碼：${echo(productCode)}` }], { product: typeof productCode === 'string' ? productCode.slice(0, 40) : null });
  const n = normalizePatient(patientInput);
  if (!n.ok) return failure(n.errors, { product: productCode });
  const p = n.patient, w = p.weightKg;
  const r = {
    ok: true, product: prod.code, label: prod.label, tablets: null, suitable: true, bandConformant: false,
    frequency: prod.code === 'HP-FDC' ? 'weekly' : 'daily',
    reasons: [], components: [], notes: [], alerts: [], trace: [], cite: prod.cite,
  };
  const unsuit = (ruleId, inputs, reason, level = 'warning') => {
    r.suitable = false; r.reasons.push(reason);
    fire(r.trace, ruleId, inputs, `不適用：${reason}`);
    r.alerts.push(alert(level, ruleId.replace(/-/g, '_'), `${prod.label} 不適用`, reason, prod.cite, 'TW', ruleId));
  };

  const whoNote = () => {
    fire(r.trace, 'FDC-WHO-25KG', { ageYears: round1(p.ageYears), weightKg: w }, '（補充）WHO：體重 ≥25 kg 之兒童可採成人劑量與成人複方，需醫師個別判斷');
    r.alerts.push(alert('info', 'FDC_WHO_25KG', '補充參考（WHO）：體重 ≥25 kg 之兒童', 'WHO 建議體重 ≥25 kg 之兒童可採成人劑量與成人複方；此非臺灣指引內容，臺灣指引兒童劑量見表 8-2，請由醫師個別判斷。', { chapter: 'WHO', ref: 'WHO consolidated guidelines on tuberculosis, Module 5 (children and adolescents), 2022', external: true, label: 'WHO（非臺灣指引）' }, 'WHO'));
  };
  if (prod.population === 'child') {
    if (!p.isChild) unsuit('FDC-PEDS-DT-OUT', { ageYears: Math.floor(p.ageYears) }, '兒童複方可溶錠僅列於兒童結核病章節（表 8-3）。');
    else if (w < 4 || w >= 25) { unsuit('FDC-PEDS-DT-OUT', { weightKg: w }, `表 8-3 僅列 4–24 kg 之顆數；體重 ${round1(w)} kg 需以單方依表 8-2（mg/kg）開立。`); if (w >= 25) whoNote(); }
  } else if (prod.population === 'adult' && p.isChild) {
    unsuit('FDC-UNSUIT-CHILD', { ageYears: round1(p.ageYears), weightKg: w },
      '指引之成人複方體重分級僅針對成人；兒童（未滿 18 歲）請依表 8-2 以單方計算，或 4–24 kg 使用兒童複方可溶錠。');
    if (w >= 25) whoNote();
  } else if (w < prod.minWeight) {
    unsuit('FDC-UNSUIT-WEIGHT', { weightKg: w, minWeight: prod.minWeight }, `體重小於 ${prod.minWeight} 公斤不建議使用，須單方開立並依體重調整劑量。`);
  } else if (prod.maxWeightExclusive && w >= prod.maxWeightExclusive) {
    unsuit('FDC-UNSUIT-WEIGHT', { weightKg: w, maxWeightExclusive: prod.maxWeightExclusive }, `此規格用於未滿 ${prod.maxWeightExclusive} 公斤者；請改用對應規格。`);
  }
  if (r.suitable) {
    const band = prod.bands.find(([lo, hi]) => w >= lo && w < hi);
    if (!band) {
      unsuit('FDC-UNSUIT-WEIGHT', { weightKg: w, maxTablets: prod.maxTablets }, `依體重每日劑量超過 ${prod.maxTablets} 錠，不建議使用，須單方開立並依體重調整劑量。`);
    } else {
      r.tablets = band[2]; r.bandConformant = true;
      const ruleId = prod.population === 'child' ? 'FDC-PEDS-DT' : 'FDC-BAND';
      fire(r.trace, ruleId, { product: prod.code, weightKg: w }, `每日 ${r.tablets} 錠`);
      if (prod.population === 'child' && w % 1 !== 0 && [7, 11, 15, 24].includes(Math.floor(w))) { // 表 8-3 分級為整數公斤（4–7、8–11…）：7.x 等落在分級間隙
        r.individualize = true; r.bandGap = true;
        r.alerts.push(alert('warning', 'FDC_BAND_GAP', '體重落在表 8-3 分級之間：顆數需個別判斷', `表 8-3 以整數公斤分級（4–7、8–11、12–15、16–24 kg）；體重 ${round1(w)} kg 介於兩級之間，本工具暫列較低一級之 ${r.tablets} 顆，請對照各成分 mg/kg（表 8-2）決定採用上一級顆數或改以單方開立。`, prod.cite));
      }
      if ((prod.code === 'AKT-4' || prod.code === 'AKT-3') && w >= 50 && w < 55) {
        fire(r.trace, 'FDC-AKT-50-54', { weightKg: w }, '50–54 kg：可考慮依肝腎功能調整至每日 4 錠');
        r.notes.push('體重 50 kg 以上（50–54 kg）：可考慮依病人肝腎功能調整至每日 4 錠。');
        r.altTablets = 4;
      }
      if ((prod.code === 'AKT-4' || prod.code === 'AKT-3') && w >= 71) {
        // 表 6-2：55–70 kg 4 錠；≥71 kg「可考慮」5 錠。兩種顆數皆列出各成分 mg/kg，並以與單方相同之分級決定預設：
        //  - 4 錠各成分皆未明顯低於範圍 → 預設 4 錠，5 錠為替代（成分高於單方最大劑量 → 需注意）
        //  - 4 錠之 EMB/PZA 明顯低於範圍、而 5 錠又超過單方最大劑量（指引自身之不一致）→ 兩者皆非理想：建議單方，或 4 錠另補單方
        const comp = (t) => Object.entries(prod.components).filter(([d]) => DRUGS[d]).map(([d, mg]) => componentCheck(d, mg * t, p));
        const c4 = comp(4), c5 = comp(5);
        const low4 = c4.filter((c) => c.grade === 'low'), over5 = c5.filter((c) => c.overMax || c.grade === 'over_max' || c.grade === 'very_high');
        r.altTablets = 5; r.altComponents = c5; r.altOverMax = over5.length > 0;
        r.tabletOptions = [{ tablets: 4, components: c4, lowComponents: low4.map((c) => c.drug) }, { tablets: 5, components: c5, overMaxComponents: over5.map((c) => c.drug) }];
        r.altNote = `≥71 kg 可考慮投與每日 5 錠（表 6-2）${over5.length ? `；惟 5 錠之 ${over5.map((c) => `${c.name} ${c.mg} mg`).join('、')} 高於單方每日最大劑量（${over5.map((c) => `${c.maxMg} mg`).join('、')}）` : ''}。`;
        if (low4.length && over5.length) {
          r.cleanDefault = false; r.preferSingleDrugs = true;
          const supp = [];
          for (const c of low4) { // 以整顆單方補足至範圍內（不超過最大劑量）
            const unit = Math.min(...DRUGS[c.drug].strengths), target = calcDose(c.drug, p).doseMg;
            let add = 0; for (let k = 1; k <= 4; k++) { const tot = c.mg + unit * k; if (tot > c.maxMg) break; add = unit * k; if (tot >= target) break; }
            if (add > 0 && checkDoseAgainstRange(c.drug, c.mg + add, p, {}, 'daily').status !== 'low') supp.push({ drug: c.drug, name: c.name, doseMg: add, totalMg: c.mg + add, mgPerKg: round1((c.mg + add) / w) });
          }
          r.supplements = supp;
          const why = `體重 ${round1(w)} kg：每日 4 錠時 ${low4.map((c) => `${c.name} ${c.mg} mg（${c.mgPerKg} mg/kg，低於 ${c.rangeMgPerKg[0]}–${c.rangeMgPerKg[1]} mg/kg）`).join('、')}；每日 5 錠時 ${over5.map((c) => `${c.name} ${c.mg} mg（高於單方最大劑量 ${c.maxMg} mg）`).join('、')}。表 6-2 之兩種顆數皆無法使各成分同時落在單方劑量範圍內（指引內部之不一致）`;
          r.notes.push(`${why}：建議改以單方依體重開立${supp.length ? `，或每日 4 錠另加 ${supp.map((q) => `${q.name} ${q.doseMg} mg（合計 ${q.totalMg} mg，${q.mgPerKg} mg/kg）`).join('、')}` : ''}。`);
          fire(r.trace, 'FDC-AKT-HEAVY', { weightKg: w, low4: low4.map((c) => c.drug), over5: over5.map((c) => c.drug) }, '4 錠成分不足、5 錠超過單方最大劑量：建議單方或 4 錠另補單方');
          r.alerts.push(alert('warning', 'FDC_NO_CLEAN_COUNT', `${prod.label}：此體重之兩種表列顆數皆非理想`, `${why}。建議改以單方依體重開立${supp.length ? `，或每日 4 錠另加 ${supp.map((q) => `${q.name} ${q.doseMg} mg`).join('、')}` : ''}。`, prod.cite, 'TOOL'));
        } else r.notes.push(`≥71 kg：本工具預設每日 4 錠；${r.altNote}`);
      }
    }
  }
  if (p.renalImpaired && !prod.renalOk) {
    const why = prod.components.PZA
      ? (prod.population === 'child' ? '腎功能不全時 PZA 須改為每週 3 次，每日服用之含 PZA 兒童複方無法配合（指引 6.1.7 僅就成人複方明文規定，延伸至兒童可溶錠為本工具之處理）。' : '腎功能不全者不應開立含 PZA 之複方，以避免 PZA 過量（PZA 須改為每週 3 次）。')
      : '腎功能不全（CCr <30 mL/min）時 EMB 須改為每週 3 次，每日服用之含 EMB 複方無法配合（依 4.7 推論，為本工具之處理）。';
    r.suitable = false; r.reasons.push(why);
    fire(r.trace, 'FDC-UNSUIT-RENAL', { product: prod.code, renal: p.renal }, `不適用：${why}`);
    r.alerts.push(alert('danger', 'FDC_UNSUIT_RENAL', `${prod.label} 不適用於腎功能不全`, why, prod.components.PZA ? cite('第六章', '6.1.7') : cite('第四章', '4.7')));
  }
  const tabs = r.tablets;
  if (tabs != null) {
    r.components = Object.entries(prod.components).filter(([d]) => DRUGS[d] && d !== 'RPT').map(([d, mg]) => componentCheck(d, mg * tabs, p));
    if (prod.components.RPT) r.components.push({ drug: 'RPT', name: 'rifapentine', mg: prod.components.RPT * tabs, mgPerKg: round1(prod.components.RPT * tabs / w), rangeMgPerKg: null, maxMg: 900, inRange: true, belowRange: false, aboveRange: false, overMax: false });
    const off = prod.population === 'ltbi' ? [] : r.components.filter((c) => !c.inRange || c.overMax);
    if (off.length && r.suitable) {
      fire(r.trace, 'FDC-BAND-OUTRANGE', { product: prod.code, tablets: tabs, components: off.map((c) => `${c.drug} ${c.mg} mg (${c.mgPerKg} mg/kg)`) }, '符合指引體重分級，但部分成分換算超出單方容許範圍（僅提示）');
      const over = off.filter((c) => c.overMax);
      if (over.length) r.notes.push(`注意：此顆數之 ${over.map((c) => `${c.name} ${c.mg} mg`).join('、')} 高於單方每日最大劑量（${over.map((c) => `${c.maxMg} mg`).join('、')}）。`);
      const lowC = off.filter((c) => c.grade === 'low');
      if (lowC.length) r.lowComponents = lowC.map((c) => c.drug);
      // 表列顆數之成分高於單方最大劑量（如 Rifater 之 INH）屬指引自身之差異 → 提示（info）；成分明顯低於範圍 → 警示（warning）
      r.alerts.push(alert(lowC.length ? 'warning' : 'info', 'FDC_BAND_OUTRANGE', lowC.length ? `符合指引體重分級，但 ${lowC.map((c) => c.name).join('、')} 明顯低於單方劑量範圍` : over.length ? '符合指引體重分級，但成分高於單方最大劑量（指引內部不一致）' : '符合指引體重分級，成分換算與單方範圍有差異',
        off.map((c) => `${c.name} ${c.mg} mg（${c.mgPerKg} mg/kg${c.rangeMgPerKg ? `；單方範圍 ${c.rangeMgPerKg[0]}–${c.rangeMgPerKg[1]} mg/kg` : ''}${c.overMax ? `；高於單方最大劑量 ${c.maxMg} mg` : ''}）`).join('；') + '。此顆數符合表 6-2 之體重分級，但與表 6-1 單方劑量/最大劑量不一致，屬指引內部差異，請依臨床判斷；如有疑慮可改以單方依體重開立。', prod.cite));
    }
  }
  return r;
}

const SETS = [
  { products: ['AKT-4'], covers: ['INH', 'RMP', 'PZA', 'EMB'] },
  { products: ['AKT-3'], covers: ['INH', 'RMP', 'EMB'] },
  { products: ['RFT'], covers: ['INH', 'RMP', 'PZA'] },
  { products: ['RFN300', 'RFN150'], covers: ['INH', 'RMP'] },
  { products: ['RHZ-DT'], covers: ['INH', 'RMP', 'PZA'] },
  { products: ['RH-DT'], covers: ['INH', 'RMP'] },
];

/**
 * 針對一組藥物（如 ['INH','RMP','PZA','EMB']）列出可用的複方組合與需補上的單方。
 * @returns {{ok, options:[{product,label,tablets,suitable,reasons,components,complements,alerts,notes}], trace, alerts}}
 */
export function fdcOptions(patientInput, drugCodes, ctx = {}) {
  const n = normalizePatient(patientInput);
  if (!n.ok) return failure(n.errors, { options: [] });
  const p = n.patient;
  const want = new Set(Array.isArray(drugCodes) ? drugCodes.filter((d) => lookup(DRUGS, d) && d !== 'RPT') : []);
  ctx = ctx && typeof ctx === 'object' ? ctx : {};
  const out = { ok: true, options: [], alerts: [], trace: [] };
  for (const s of SETS) {
    if (!s.covers.every((d) => want.has(d))) continue;
    for (const code of s.products) {
      const prod = FDC_PRODUCTS[code];
      if (prod.population === 'child' && !p.isChild) continue;
      if (prod.population === 'adult' && p.isChild && s.products.length && SETS.some((t) => t.covers.every((d) => want.has(d)) && t.products.some((c) => FDC_PRODUCTS[c].population === 'child') && p.weightKg < 25)) continue;
      if (code === 'RFN300' && !p.isChild && p.weightKg < 50) continue;
      if (code === 'RFN150' && !p.isChild && p.weightKg >= 50) continue;
      const f = fdcDose(code, p);
      const rest = [...want].filter((d) => !s.covers.includes(d));
      f.complements = rest.map((d) => calcDose(d, p, ctx));
      f.covers = s.covers;
      out.trace.push(...f.trace);
      out.options.push(f);
    }
  }
  out.options.sort((a, b) => (b.suitable - a.suitable) || ((a.preferSingleDrugs ? 1 : 0) - (b.preferSingleDrugs ? 1 : 0)) || (b.covers.length - a.covers.length));
  return out;
}
