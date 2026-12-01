// 活動性結核病服藥中斷評估
// 臺灣指引（第二章 2.3、2.6；第四章 4.3-4）為主；臺灣指引未提供逐劑補服細則，
// 另以 ATS/CDC/IDSA 2016（Clin Infect Dis 2016;63:e147, Table 6）作為「補充參考」，並明確標示 source:'ATS'。
import { failure, fire, alert, cite, isNum, isIsoDate, addDays, diffDays, round1 } from './util.js';

const ATS_CITE = { ...cite('ATS/CDC/IDSA 2016', 'Treatment of Drug-Susceptible TB, Table 6（治療中斷之處理）'), external: true, label: 'ATS/CDC/IDSA 2016（非臺灣指引）', verification: 'unverified_against_source' };
export const ATS_REFERENCE = Object.freeze({ citation: 'Nahid P, et al. Official ATS/CDC/IDSA Clinical Practice Guidelines: Treatment of Drug-Susceptible Tuberculosis. Clin Infect Dis 2016;63:e147–e195.', doi: '10.1093/cid/ciw376', table: 'Table 6' });
export const ATS_NOTICE = '以下為 ATS/CDC/IDSA 2016 指引表 6 之摘要，非台灣指引內容；本工具未能逐字對照原文，使用前請查閱原文（Clin Infect Dis 2016;63:e147，doi:10.1093/cid/ciw376）。';

/**
 * @param {{phase:'intensive'|'continuation', consecutiveDays:number, cumulativeMissedDays?:number,
 *   dosesTakenInPhase:number, dosesPlannedInPhase:number, daysTreatedBefore?:number,
 *   initialSmearPositive?:boolean, rpoB?:'sensitive'|'resistant'|'not_done',
 *   phaseStartDate?:string, resumeDate?:string}} input
 */
/** 本工具之「短暫中斷」分界（天）：指引未訂數值；短於此且無再治／反應不佳／疑似抗藥者不要求先驗 rpoB */
export const SHORT_GAP_DAYS = 14;

export function assessInterruption(input) {
  const i = input || {};
  const errors = [];
  if (!['intensive', 'continuation'].includes(i.phase)) errors.push({ field: 'phase', code: 'INVALID_INPUT', message: "階段需為 'intensive' 或 'continuation'" });
  if (!isNum(i.consecutiveDays) || i.consecutiveDays < 1 || i.consecutiveDays > 3650) errors.push({ field: 'consecutiveDays', code: 'INVALID_INPUT', message: '連續中斷天數需為 1 以上' });
  if (!Number.isInteger(i.dosesPlannedInPhase) || i.dosesPlannedInPhase < 1) errors.push({ field: 'dosesPlannedInPhase', code: 'INVALID_INPUT', message: '本階段應服劑次需為正整數' });
  if (!Number.isInteger(i.dosesTakenInPhase) || i.dosesTakenInPhase < 0) errors.push({ field: 'dosesTakenInPhase', code: 'INVALID_INPUT', message: '本階段已服劑次需為 0 以上整數' });
  if (!errors.length && i.dosesTakenInPhase > i.dosesPlannedInPhase) errors.push({ field: 'dosesTakenInPhase', code: 'INVALID_INPUT', message: '已服劑次不可超過應服劑次' });
  const cum = i.cumulativeMissedDays == null ? i.consecutiveDays : i.cumulativeMissedDays;
  if (!isNum(cum) || cum < (isNum(i.consecutiveDays) ? i.consecutiveDays : 0)) errors.push({ field: 'cumulativeMissedDays', code: 'INVALID_INPUT', message: '累計中斷天數不可小於連續中斷天數' });
  const rpoB = i.rpoB == null ? 'not_done' : i.rpoB;
  if (!['sensitive', 'resistant', 'not_done'].includes(rpoB)) errors.push({ field: 'rpoB', code: 'INVALID_INPUT', message: 'rpoB 需為 sensitive / resistant / not_done' });
  for (const k of ['phaseStartDate', 'resumeDate']) if (i[k] != null && !isIsoDate(i[k])) errors.push({ field: k, code: 'INVALID_INPUT', message: `${k} 格式需為 YYYY-MM-DD` });
  if (errors.length) return failure(errors);

  const trace = [], alerts = [], tests = [];
  const days = i.consecutiveDays;
  const pct = round1((i.dosesTakenInPhase / i.dosesPlannedInPhase) * 100);
  const remaining = i.dosesPlannedInPhase - i.dosesTakenInPhase;
  const treatedBefore = isNum(i.daysTreatedBefore) ? i.daysTreatedBefore : null;
  const out = { ok: true, phase: i.phase, consecutiveDays: days, cumulativeMissedDays: cum, percentOfPhaseCompleted: pct, remainingDosesInPhase: remaining, alerts, trace, requiredTests: tests, errors: [] };

  /* ---- 臺灣指引 ---- */
  let tw;
  if (rpoB === 'resistant') {
    // C2：任何分支皆先檢查 RMP 抗藥（4.3-1、第十二章）——不得建議一線再治處方
    out.classification = days >= 60 ? 'loss_to_follow_up' : 'interruption_lt_2_months';
    fire(trace, 'INT-TW-RPOB-R', { rpoB, consecutiveDays: days }, 'RMP 抗藥：依第十二章處理並轉介 TMTC');
    tw = { action: 'refer_dr', label: 'RMP 抗藥：停止原處方，轉介 TMTC', detail: `RMP 基因檢測為抗藥${days >= 60 ? '（且連續中斷治療 ≥2 個月，屬失落）' : ''}：不可繼續原處方，亦不適用第一線之再治處方；請依第十二章處理並轉介抗藥性結核病醫療照護體系（TMTC），同時協助解決中斷原因。` };
    alerts.push(alert('danger', 'INT_RR', 'RMP 抗藥', tw.detail, cite('第十二章', '12.3.2；第四章 4.3-1')));
    if (days >= 60) tests.push('痰塗片、培養及藥物感受性試驗（含二線藥）', '胸部 X 光', '肝腎功能等基礎檢查');
  } else if (days >= 60) {
    out.classification = 'loss_to_follow_up';
    if (treatedBefore != null && treatedBefore < 28) {
      fire(trace, 'INT-TW-NEW-LT4W', { consecutiveDays: days, daysTreatedBefore: treatedBefore }, '曾接受治療少於 4 週：仍歸類新病人，重新開始完整療程');
      tw = { action: 'restart', label: '重新開始完整療程（仍屬新病人）', detail: '連續中斷治療 ≥2 個月（失落）。因先前接受抗結核藥治療少於 4 週，依定義仍屬「新病人」；重新評估（驗痰、胸部 X 光、分子抗藥性檢測）後，重新開始完整療程。' };
      fire(trace, 'INT-TW-LTFU-EARLY-ALERT', { consecutiveDays: days, daysTreatedBefore: treatedBefore }, '警示：失落，重新評估後重新開始完整療程');
      alerts.push(alert('danger', 'INT_LTFU_EARLY', '連續中斷 ≥2 個月（先前治療未滿 4 週）：重新評估後重新開始完整療程', tw.detail + ' 務必協助解決中斷原因並鼓勵加入都治。', cite('第二章', '2.3-1、2.6')));
    } else {
      fire(trace, 'INT-TW-LTFU', { consecutiveDays: days, daysTreatedBefore: treatedBefore }, '失落再治：依再治原則重新評估與治療');
      tw = { action: 'reevaluate_retreatment', label: '失落再治：依再治處方原則重新評估', detail: '連續中斷治療兩個月以上屬「失落」，再回來治療為「失落再治」。重點在解決中斷吃藥的原因；應儘早將痰送驗 INH 及 RMP 抗藥基因，DST 未知前依 4.3 再治處方（全程 HRZE 6–9 個月，療程重新計算），取得 DST 後依 4.5 調整。' };
      alerts.push(alert('danger', 'INT_LTFU', '連續中斷 ≥2 個月：失落再治', tw.detail, cite('第二章', '2.3-2-2、2.6；第四章 4.3')));
    }
    tests.push('痰塗片、培養及藥物感受性試驗', 'INH 及 RMP 抗藥基因快速分子檢測（送疾管署）', '胸部 X 光', '肝腎功能等基礎檢查');
  } else {
    out.classification = 'interruption_lt_2_months';
    if (rpoB === 'sensitive') {
      fire(trace, 'INT-TW-CONTINUE', { consecutiveDays: days, rpoB }, '可繼續原處方，待 DST 結果再依 4.5 調整');
      tw = { action: 'continue', label: '可繼續原處方', detail: '中斷治療少於二個月，且 RMP 基因檢測為敏感：可以繼續原處方，待取得 DST 結果後參考 4.5 調整。務必協助解決中斷原因並加強都治。' };
    } else if (days < SHORT_GAP_DAYS && !i.retreatment && !i.poorResponse && !i.suspectedResistance) {
      // 指引未訂「短暫漏服」之天數門檻；4.3-4 之 rpoB 條件係針對（失落）再治病人。短暫中斷且無再治／反應不佳／疑似抗藥者：接續原處方並處理順從性（5.1.2-1）
      fire(trace, 'INT-TW-SHORT-GAP', { consecutiveDays: days, threshold: SHORT_GAP_DAYS }, '短暫中斷：接續原處方並補足劑次，加強服藥順從性');
      tw = { action: 'continue', label: '短暫中斷：接續原處方並補足劑次', detail: `連續中斷 ${days} 天（少於 ${SHORT_GAP_DAYS} 天；此天數為本工具之分界，指引未訂短暫漏服之門檻）：接續原處方並補足漏服之劑次。請依 5.1.2-1 了解中斷原因、評估服藥順從性，鼓勵加入都治，並通知個案管理師與公衛人員協助。若病人為再治、治療反應不佳或懷疑抗藥，應送驗 RMP（rpoB）抗藥基因（4.3、4.4）。` };
      out.shortGap = true;
    } else {
      fire(trace, 'INT-TW-RPOB-NEEDED', { consecutiveDays: days, rpoB }, '先送驗 RMP 抗藥基因；敏感才可繼續原處方');
      tw = { action: 'test_then_continue', label: '先確認 RMP 基因檢測，敏感即可繼續原處方', detail: '中斷治療少於二個月者，指引以「RMP 的基因檢測為敏感」作為繼續原處方的條件；請儘速送驗 rpoB 分子檢測。' };
      alerts.push(alert('warning', 'INT_RPOB', '尚未確認 RMP 基因檢測', tw.detail, cite('第四章', '4.3-4')));
      tests.push('RMP（rpoB）抗藥基因快速分子檢測');
    }
  }
  out.taiwan = { ...tw, source: out.shortGap ? 'TOOL' : 'TW', cite: out.shortGap ? cite('第五章', '5.1.2-1（14 天之分界為本工具慣例）') : cite('第四章', '4.3-4；第二章 2.3、2.6') };
  // 累計中斷 ≥2 個月但連續中斷 <2 個月：臺灣之「失落」定義係指連續中斷，累計中斷需臨床判斷
  if (days < 60 && cum >= 60) {
    out.cumulativeGapNote = true;
    fire(trace, 'INT-TW-CUMULATIVE', { consecutiveDays: days, cumulativeMissedDays: cum }, '累計中斷 ≥2 個月（連續 <2 個月）：非定義上之失落，需臨床判斷');
    alerts.push(alert('warning', 'INT_CUMULATIVE', '累計中斷已達 2 個月以上（但連續中斷未滿 2 個月）', `指引之「失落」定義為「連續」中斷治療兩個月以上（2.3、2.6）；本病人連續中斷 ${days} 天、累計中斷 ${cum} 天，定義上不屬失落，但多次中斷同樣增加治療失敗與抗藥風險：請由診治醫師依臨床、細菌學與影像判斷是否需重新評估（驗痰、分子抗藥性檢測）或重新治療，並加強都治。`, cite('第二章', '2.3、2.6；第四章 4.1'), 'TOOL'));
  }
  out.action = tw.action; out.actionLabel = tw.label;

  /* ---- ATS 補充參考（僅 <2 個月且非抗藥時） ---- */
  if (days < 60 && rpoB !== 'resistant') {
    let s;
    if (i.phase === 'intensive') {
      if (days < 14) {
        let tf = null;
        if (i.phaseStartDate && i.resumeDate) {
          const end = addDays(i.resumeDate, remaining - 1);
          tf = diffDays(i.phaseStartDate, end) + 1 <= 90;
        }
        if (tf === false) {
          fire(trace, 'INT-ATS-TIMEFRAME', { phaseStartDate: i.phaseStartDate, resumeDate: i.resumeDate, remaining }, '加強期無法於 3 個月內服滿：重新開始');
          s = { action: 'restart', label: '加強期無法於 3 個月內完成：從頭重新開始', detail: '加強期中斷 <14 天原可接續，但所有劑次須於 3 個月內完成；依輸入日期推算無法達成，建議重新開始治療。' };
        } else {
          fire(trace, 'INT-ATS-INT-LT14', { consecutiveDays: days }, '接續治療並補足加強期所有劑次（須於 3 個月內完成）');
          s = { action: 'continue', label: '接續治療，補足加強期所有劑次', detail: `加強期中斷 <14 天：繼續治療以完成預定總劑次（尚餘 ${remaining} 劑），惟加強期所有劑次須於 3 個月內完成。` };
        }
      } else {
        fire(trace, 'INT-ATS-INT-GE14', { consecutiveDays: days }, '從頭重新開始治療');
        s = { action: 'restart', label: '從頭重新開始治療', detail: '加強期中斷 ≥14 天：建議從頭重新開始治療（重新計算加強期）。' };
      }
    } else if (pct >= 80) {
      if (i.initialSmearPositive) {
        fire(trace, 'INT-ATS-CONT-80-POS', { percent: pct, initialSmearPositive: true }, '繼續治療至服滿所有劑次');
        s = { action: 'continue', label: '繼續治療至服滿所有劑次', detail: `持續期已完成 ${pct}%（≥80%）且初始痰塗片陽性：繼續治療直到完成所有劑次（尚餘 ${remaining} 劑）。` };
      } else {
        fire(trace, 'INT-ATS-CONT-80-NEG', { percent: pct, initialSmearPositive: false }, '可能不需額外治療（仍建議補足劑次）');
        s = { action: 'may_stop', label: '可能不需額外治療', detail: `持續期已完成 ${pct}%（≥80%）且初始痰塗片陰性：ATS 認為進一步治療可能不必要。臺灣完治條件要求治療時間滿足建議時程，否則應經疾管署推薦之專家認可；本工具建議仍補足所有劑次。` };
      }
    } else if (cum < 90) {
      let tf = null;
      if (i.phaseStartDate && i.resumeDate && i.dosesPlannedInPhase <= 120) {
        const end = addDays(i.resumeDate, remaining - 1);
        tf = diffDays(i.phaseStartDate, end) + 1 <= 180;
      }
      if (tf === false) {
        fire(trace, 'INT-ATS-TIMEFRAME', { phaseStartDate: i.phaseStartDate, resumeDate: i.resumeDate, remaining }, '無法於建議時限內完成：從頭重新開始');
        s = { action: 'restart', label: '無法於建議時限內完成：從頭重新開始', detail: '持續期（4 個月劑次）須於 6 個月內完成；依輸入日期推算無法達成，建議從頭重新開始（加強期＋持續期）。' };
      } else {
        fire(trace, 'INT-ATS-CONT-LT80-LT3M', { percent: pct, cumulativeMissedDays: cum }, '繼續治療至服滿所有劑次');
        s = { action: 'continue', label: '繼續治療至服滿所有劑次（完整療程）', detail: `持續期已完成 ${pct}%（<80%）且累計中斷 <3 個月：繼續治療直到完成所有劑次（尚餘 ${remaining} 劑）；若無法於該處方建議時限內完成，則須從頭重新開始。` };
      }
    } else {
      fire(trace, 'INT-ATS-CONT-LT80-GE3M', { percent: pct, cumulativeMissedDays: cum }, '從頭重新開始（新的加強期與持續期）');
      s = { action: 'restart', label: '從頭重新開始（新的加強期＋持續期）', detail: `持續期已完成 ${pct}%（<80%）且累計中斷 ≥3 個月：建議從頭重新開始治療。` };
    }
    const supTests = days >= 14 ? ['痰塗片及培養（中斷 ≥14 天：評估是否再度陽轉；14 天為 ATS 表 6 之分界，非臺灣指引數值）'] : [];
    out.supplementary = { ...s, source: 'ATS', cite: ATS_CITE, requiredTests: supTests, verification: 'unverified_against_source', notice: ATS_NOTICE, reference: ATS_REFERENCE, note: '補充參考（非臺灣指引內容）：臺灣指引未訂逐劑補服細則。' + ATS_NOTICE };
    const conflict = s.action === 'restart' && tw.action !== 'reevaluate_retreatment';
    alerts.push(alert(conflict ? 'warning' : 'info', 'INT_ATS', `補充參考（ATS/CDC/IDSA 2016）：${s.label}`, ATS_NOTICE + ' ' + s.detail + (conflict ? ' 此建議較臺灣指引「可繼續原處方」保守，請由診治醫師綜合判斷，必要時提出病例審查。' : ''), ATS_CITE, 'ATS'));
  } else out.supplementary = null;

  fire(trace, 'INT-TW-RESISTANCE-NOTE', { consecutiveDays: days }, '任何服藥不規則皆提醒續發性抗藥風險');
  alerts.push(alert('info', 'INT_RESISTANCE', '留意續發性抗藥', '用藥不規則會增加治療失敗並篩選出抗藥性結核菌（4.1）；治療反應不佳時應重新送驗分子抗藥性檢測，切勿只加入單一藥物（4.4-4）。', cite('第四章', '4.1、4.4-4')));
  out.requiredTests = [...new Set(tests)];
  return out;
}
