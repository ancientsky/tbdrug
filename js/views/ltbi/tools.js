// #/ltbi 工具分頁：中斷與接續（ltbiResume）、轉換處方（ltbiSwitch）、結核病治療等同完成 LTBI（tbTreatmentEquivalent）。
import {
  h, icon, mount, fmt, uid, appState, Card, Alert, AlertList, Badge, CiteChip, DecisionTrace, DosePill, Button, numberField, selectField,
  radioGroup, segmented, toggle, formGrid, dateField, downloadFile,
} from '../../ui/index.js';
import * as E from '../../engine/index.js';
import {
  FREQ, regimenOptions, todayIso, isIso, facts, verdict, disclaimer, waiting, doseStrip, windowBar, fieldLabel, invalidNumbers,
  announcer, watch, tabletFallback, lineNeedsIndividual, gateTitleOf, ackPanel, gateBlocked, reassuringTone, verdictTone, isBlocked,
} from './common.js';

const RESISTANT_DST = ['inh_r', 'rmp_r', 'mdr', 'mdr_fq_r'];
const store = (key) => (appState.get('ltbi') || {})[key] || {};
const save = (key, patch) => appState.update('ltbi', { [key]: { ...store(key), ...patch } });

function errorBlock(res, fieldsByName) {
  return h('div.stack',
    AlertList(res.alerts),
    h('ul.lt-errors', (res.errors || []).map((e) => {
      const f = fieldsByName[e.field];
      return h('li', h('span', e.message), f && !f.el.hidden && !f.el.closest('[hidden]') ? Button(`前往「${fieldLabel(f)}」`, { small: true, icon: 'arrow', onClick: () => f.focus() }) : null);
    })));
}
function invalidBlock(bad) {
  return Alert({ level: 'warning', title: '輸入有誤，結果暫停更新', detail: bad.map((f) => `${fieldLabel(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) });
}

/* ═════════ 中斷與接續 ═════════ */
export function resumeTool({ ctx, shared, cleanups }) {
  const s = store('resume');
  const lt = appState.get('ltbi') || {};
  const say = announcer(ctx); cleanups.push(say.cancel);
  const regimen = selectField({ label: '處方', name: 'regimenId', options: regimenOptions(), value: s.regimenId || lt.regimenId || '3HP', required: true });
  const start = dateField({ label: '開始治療日（第一個實際服藥日）', name: 'startDate', value: s.startDate || '', required: true, hint: '完治期限自第一個實際服藥日起算' });
  const mode = segmented({ label: '已服劑次的計算方式', name: 'mode', options: [{ value: 'count', label: '直接輸入已服劑次' }, { value: 'gap', label: '由中斷開始日推算' }], value: s.mode || 'count' });
  const taken = numberField({ label: '已服劑次', name: 'dosesTaken', unit: '劑', min: 0, max: 270, integer: true, required: true, value: s.dosesTaken ?? null });
  const lastDose = dateField({ label: '最後服藥日', name: 'lastDoseDate', value: s.lastDoseDate || '', hint: '選填；用來判斷中斷是否超過 1 個月' });
  const gapFrom = dateField({ label: '中斷開始日（第一個未服藥日）', name: 'gapFrom', value: s.gapFrom || '', required: true, hint: '依處方頻率推算中斷前已服劑次與最後服藥日（假設中斷前未漏服）' });
  const resume = dateField({ label: '預計接續日（今天或回診日）', name: 'resumeDate', value: s.resumeDate || todayIso(), required: true });
  // 中斷後重新評估（引擎 ltbiReevaluation）：預設未勾選、空白，且不保存——治療前之排除不可沿用
  const reevaluated = toggle({ label: '已完成中斷後之重新評估（身體檢查、臨床評估，排除活動性結核病）', name: 'reevaluatedAfterGap', value: false });
  const reevalCxr = dateField({ label: '中斷後胸部 X 光日期', name: 'reevaluationCxrDate', value: '', hint: '須晚於最後服藥日，且在接續日前 30 天內（含當日）' });
  const reevalNote = h('p.lt-reeval-note.small');
  const reevalWrap = h('fieldset.form-section.lt-reeval', { hidden: true }, h('legend', '中斷後重新評估'), reevalNote, reevaluated.el, reevalCxr.el);
  const out = h('div.lt-tool-out', { 'aria-live': 'off' });
  const derived = h('p.lt-derived', { hidden: true });
  const countWrap = h('div.form-grid', taken.el, lastDose.el);
  const gapWrap = h('div.form-grid', gapFrom.el, derived);
  const fields = [regimen, start, mode, taken, lastDose, gapFrom, resume, reevaluated, reevalCxr];
  const byName = { regimenId: regimen, startDate: start, dosesTaken: taken, lastDoseDate: lastDose, resumeDate: resume, reevaluationCxrDate: reevalCxr };

  function sync() {
    const gap = mode.value === 'gap';
    countWrap.hidden = gap; gapWrap.hidden = !gap;
    const info = E.LTBI_REGIMENS[regimen.value];
    if (info) taken.input.closest('.field').querySelector('.field-hint')?.replaceChildren(`可輸入範圍 0–${info.doses} 劑`);
  }

  function run() {
    sync();
    save('resume', { regimenId: regimen.value, startDate: start.value, mode: mode.value, dosesTaken: taken.value, lastDoseDate: lastDose.value, gapFrom: gapFrom.value, resumeDate: resume.value });
    const bad = invalidNumbers([taken]);
    if (bad.length) { mount(out, invalidBlock(bad)); return; }
    const info = E.LTBI_REGIMENS[regimen.value];
    if (!isIso(start.value) || !isIso(resume.value)) { mount(out, waiting('請輸入開始治療日與預計接續日。')); derived.hidden = true; return; }
    let dosesTaken = taken.value; let lastDoseDate = isIso(lastDose.value) ? lastDose.value : undefined;
    if (mode.value === 'gap') {
      if (!isIso(gapFrom.value)) { mount(out, waiting('請輸入中斷開始日（第一個未服藥日）。')); derived.hidden = true; return; }
      if (gapFrom.value < start.value) { gapFrom.setError('中斷開始日不可早於開始治療日'); mount(out, waiting('中斷開始日不可早於開始治療日。')); derived.hidden = true; return; }
      gapFrom.setError(null);
      const sch = E.buildSchedule({ startDate: start.value, phases: E.phasesFromLtbi(info.id), ltbiManual: true }); // 僅推算日期（不含劑量）
      if (!sch.ok) { // 引擎拒絕：顯示原因，不以 0 劑推算
        derived.hidden = true;
        mount(out, Alert({ level: 'danger', code: sch.errors?.[0]?.code, title: '無法由中斷開始日推算', detail: (sch.errors || []).map((e) => e.message) }));
        return;
      }
      const before = sch.phases[0].doseDates.filter((d) => d < gapFrom.value);
      dosesTaken = before.length; lastDoseDate = before[before.length - 1];
      derived.hidden = false;
      mount(derived, '推算：中斷前已服 ', h('strong', `${dosesTaken} 劑`), lastDoseDate ? ['，最後服藥日 ', h('strong', fmt.date(lastDoseDate))] : '（尚未服藥）', `（${FREQ[info.frequency]}）。`);
    } else {
      derived.hidden = true;
      if (dosesTaken == null) { mount(out, waiting('請輸入已服劑次。')); return; }
    }
    // 是否需要中斷後重新評估：由引擎判定（>1 個月或無最後服藥日）
    const rv = E.ltbiReevaluation({ lastDoseDate, resumeDate: resume.value, reevaluatedAfterGap: !!reevaluated.value, reevaluationCxrDate: isIso(reevalCxr.value) ? reevalCxr.value : undefined });
    reevalWrap.hidden = rv.required === false;
    mount(reevalNote, rv.required === false ? '' : (rv.message || ''));
    const interruption = { lastDoseDate, resumeDate: resume.value, reevaluatedAfterGap: !!reevaluated.value, reevaluationCxrDate: isIso(reevalCxr.value) ? reevalCxr.value : undefined };
    const inp = shared.rec && shared.inputs ? shared.inputs : null; // 病人條件有效時一併檢核處方是否仍適用
    const res = E.ltbiResume({ regimenId: regimen.value, startDate: start.value, dosesTaken, lastDoseDate, resumeDate: resume.value,
      reevaluatedAfterGap: interruption.reevaluatedAfterGap, reevaluationCxrDate: interruption.reevaluationCxrDate,
      ...(inp ? { patient: inp.patient, ctx: inp.ctx } : shared.inputs ? { ctx: { indexDst: shared.inputs.ctx.indexDst } } : {}) });
    if (!res.ok) {
      mount(out, errorBlock(res, byName));
      say(`無法評估：${res.errors.map((e) => e.message).join('；')}`);
      return;
    }
    if (res.action === 'completed' || res.action === 'retreat_full_course') reevalWrap.hidden = true; // 已服滿：不需接續前之重新評估輸入
    mount(out, renderResume(res, { start: start.value, resumeDate: resume.value, info, ctx, shared, interruption }));
    say(`中斷評估：${res.actionLabel}。剩餘 ${res.remainingDoses} 劑，完治期限 ${res.deadlineDate}${res.needCxr === true ? '；中斷超過 1 個月，須先重新評估（身體檢查、臨床評估與 1 個月內胸部 X 光）' : res.needCxr === 'unknown' ? '；未提供最後服藥日，無法判斷是否需胸部 X 光' : ''}。`);
  }

  let t = null; const sched = () => { clearTimeout(t); t = setTimeout(run, 220); };
  cleanups.push(() => clearTimeout(t));
  fields.forEach((f) => watch(f.el, sched));
  cleanups.push(shared.onRec(() => sched()));
  sync();
  setTimeout(run, 0);

  return h('div.lt-pane.lt-pane-tool',
    Card({ title: '中斷與接續', icon: 'pause', subtitle: '依表 10-5 完治期限判斷可否接續完成，或須重啟治療。', class: 'lt-form-card' },
      h('form.lt-form', { novalidate: true, 'aria-label': '中斷與接續條件', onsubmit: (e) => { e.preventDefault(); run(); } },
        formGrid(regimen, start),
        mode, countWrap, gapWrap,
        formGrid(resume), reevalWrap)),
    Card({ title: '評估結果', icon: 'calendar', class: 'lt-result-card' }, disclaimer(), out));
}

function renderResume(res, { start, resumeDate, info, ctx, shared, interruption }) {
  const daysLeft = E.diffDays(resumeDate, res.deadlineDate) + 1; // 含期限當日
  const hasDanger = (res.alerts || []).some((a) => a.level === 'danger');
  const sw = res.action === 'switch_regimen';
  const retreat = res.action === 'retreat_full_course';
  const notStarted = res.action === 'start_new_course';
  const unchecked = res.eligibilityChecked === false;
  const artFirst = res.action === 'specify_art_first';
  let base = sw || retreat || notStarted ? null : (res.actionAfterEvaluation || res.actionAfterSpecification || res.action);
  if (base && base.startsWith('reevaluate_then_')) base = base.replace('reevaluate_then_', '');
  const reeval = /^reevaluate_then_/.test(res.action) || (artFirst && /^reevaluate_then_/.test(res.actionAfterSpecification || ''));
  const gated = reeval || artFirst || res.schedulable === false || unchecked || res.reviewNeeded === true;
  const late = base === 'completed' && (res.completedLate || res.withinDeadline === false);
  const blocks = [];
  const baseBlocked = isBlocked(res, gated);
  const okLines = []; // 綠色勾選行：被拒／阻擋時改為中性
  const okLine = (text) => { const el = h('p.lt-check.small', { class: baseBlocked ? '' : 'is-ok' }, icon('check'), h('span', text)); okLines.push(el); return el; };
  const windowHost = h('div.lt-window-host'); let drawWindow = () => {};
  // 1. 前提與阻擋（危險在前）
  if (sw) {
    blocks.push(verdict({ tone: 'danger', kicker: '需轉換處方', headingLevel: 3, label: res.actionLabel,
      extra: h('div.stack',
        res.regimenCheck ? h('ul.lt-reasons', res.regimenCheck.reasons.map((x) => h('li', x))) : null,
        res.fullCourse && (res.retreatWith || []).length ? h('ul.lt-reasons', res.retreatWith.map((x) => h('li', h('strong', x.regimenId), `：指標個案抗藥，原處方無效——須服完整 ${x.doses} 劑（已服劑次不採計）`))) : null,
        (res.switchTo || []).length ? h('div.row', (res.switchTo || []).slice(0, 4).map((to) => Button(`以「轉換處方」試算 ${info.id} → ${to}`, { small: true, icon: 'arrow', onClick: () => shared.openSwitch && shared.openSwitch({ fromId: info.id, dosesTaken: res.dosesTaken, toId: to, lastDoseDate: interruption && interruption.lastDoseDate, resumeDate, startDate: start }) })))
          : h('p.lt-verdict-sub', '沒有適用的指引處方：請轉介 TMTC 或專家。')) }));
  }
  if (notStarted) {
    blocks.push(verdict({ tone: 'warning', kicker: '尚未開始服藥：視為新療程', headingLevel: 3, label: res.actionLabel,
      sub: `新的開始日 ${fmt.date(res.newStartDate)}；完治期限 ${fmt.date(res.deadlineDate)}（自新的開始日起算）。`,
      extra: h('div.row', Button('前往「處方建議」排入新療程', { small: true, icon: 'arrow', onClick: () => shared.openTab && shared.openTab('rx') })) }));
  }
  if (retreat) {
    blocks.push(verdict({ tone: 'danger', kicker: '須依指標個案藥敏以另一處方完整重新治療', headingLevel: 3, label: res.actionLabel,
      extra: h('div.stack',
        h('ul.lt-reasons', (res.retreatWith || []).map((x) => h('li', h('strong', x.regimenId), `：完整 ${x.doses} 劑（${FREQ[E.LTBI_REGIMENS[x.regimenId]?.frequency] || ''}）`))),
        h('div.row', Button('前往「處方建議」開立新處方', { small: true, icon: 'arrow', onClick: () => shared.openTab && shared.openTab('rx') }))) }));
  }
  if (unchecked) {
    blocks.push(h('p.lt-check.is-unchecked.small', icon('info'), h('span', '未依病人條件檢核：結果僅依日期與劑次計算，尚未確認此處方仍適用於病人（請先在「處方建議」分頁輸入病人條件）。')));
  }
  if (artFirst) {
    blocks.push(verdict({ tone: 'danger', kicker: '先指定 ART 藥物', headingLevel: 3, label: res.actionLabel, sub: '請在「處方建議」分頁的抗病毒治療欄位選擇病人實際使用的藥物。' }));
  }
  if (reeval || (sw && res.needCxr === true && !(res.reevaluation && res.reevaluation.satisfied))) {
    blocks.push(verdict({ tone: 'danger', kicker: '接續前必做：先重新評估', headingLevel: 3,
      label: sw || artFirst ? '中斷後須先重新評估以排除活動性結核病' : res.actionLabel,
      sub: res.reevaluation && res.reevaluation.message ? res.reevaluation.message : null,
      extra: h('ul.lt-checklist', ['身體檢查與臨床評估（症狀詢問）', '最近 1 個月內的胸部 X 光（晚於最後服藥日）', '完成後在左側「中斷後重新評估」勾選並填入胸部 X 光日期'].map((x) => h('li', x))) }));
  } else if (res.needCxr === 'unknown' && !(res.reevaluation && res.reevaluation.satisfied)) {
    blocks.push(verdict({ tone: 'warning', kicker: '無法判斷中斷長度', label: '未提供最後服藥日：無法判斷是否需先重新評估', headingLevel: 3,
      sub: '若中斷超過 1 個月，接續或重啟前須先做身體檢查、臨床評估與 1 個月內胸部 X 光以排除活動性結核病。請補上最後服藥日。' }));
  }
  if (res.reevaluation && res.reevaluation.required !== false && res.reevaluation.satisfied) {
    blocks.push(okLine(res.reevaluation.message));
  }
  // 2. 結論（有前提時為條件式；有危險警示時絕不顯示為成功）。排程被拒時（例如所選服藥日），由 onSchedule 降為警示
  const outcomeHost = h('div.lt-outcome-host'); let outcomeArgs = null;
  const alertsHost = h('div.lt-alerts-host');
  const drawAlerts = (refused) => mount(alertsHost, AlertList(refused ? res.alerts.filter((a) => a.level !== 'success') : res.alerts, { empty: '沒有額外提醒。' }));
  const onSchedule = (refused) => {
    const blocked = baseBlocked || refused;
    drawAlerts(refused);
    okLines.forEach((el) => el.classList.toggle('is-ok', !blocked));
    drawWindow(blocked);
    if (!outcomeArgs) return;
    const args = refused && outcomeArgs.tone === 'success'
      ? { ...outcomeArgs, tone: 'warning', sub: `${outcomeArgs.sub || ''} 但依目前的排程選擇無法排入（原因見下方「接續後的服藥提醒」）。` } : { ...outcomeArgs, tone: verdictTone(outcomeArgs.tone, blocked) };
    mount(outcomeHost, verdict(args));
  };
  drawAlerts(false);
  if (!sw && !retreat && !notStarted) {
    const cond = reeval ? '通過再評估後' : artFirst ? '指定 ART 並確認可併用後' : unchecked ? '確認處方仍適用後' : '';
    const known = ['continue', 'restart', 'completed'].includes(base);
    let tone = base === 'restart' || late ? 'danger' : base === 'completed' && res.withinDeadline == null ? 'info' : known ? 'success' : 'info'; // 未知之行動值（如尚未開始）一律不顯示為成功
    if (gated && tone === 'success') tone = 'info';
    if (gated && tone === 'danger') tone = 'warning';
    if ((hasDanger || res.reviewNeeded) && tone === 'success') tone = 'warning';
    tone = verdictTone(tone, baseBlocked);
    const outcome = base === 'restart' ? '無法於完治期限內完成：應重啟治療' : base === 'continue' ? '可於完治期限內完成：接續完成原療程' : null;
    outcomeArgs = ({ tone, headingLevel: 3,
      kicker: !known ? '評估結果' : cond && base !== 'completed' ? `${cond}：${base === 'restart' ? '重啟治療' : '可接續'}` : base === 'restart' ? '重啟治療' : late ? '超過完治期限' : base === 'completed' ? (res.reviewNeeded ? '已服滿・需檢視' : '已完成') : '可接續',
      label: late ? res.actionLabel : base === 'completed' && res.withinDeadline == null ? '已服滿劑次（未提供最後服藥日，無法確認是否在期限內）'
        : cond && outcome ? `${outcome}（${cond}）` : (outcome || res.actionLabel),
      sub: base === 'continue' ? `剩餘 ${res.remainingDoses} 劑，自 ${fmt.date(resumeDate)} 起不再中斷，預計 ${fmt.date(res.projectedEndDate)} 完成。`
        : base === 'restart' ? `自 ${fmt.date(resumeDate)} 起需重新服滿完整 ${res.restart ? res.restart.doses : res.totalDoses} 劑。`
          : late ? `最後服藥日 ${fmt.date(res.projectedEndDate)} 晚於完治期限 ${fmt.date(res.deadlineDate)}；是否視為完治請與診治醫師及衛生單位確認。` : '已服滿療程劑次。' });
    mount(outcomeHost, verdict(outcomeArgs));
    blocks.push(outcomeHost);
  }
  const rc = res.regimenCheck;
  if (rc && !rc.eligible && !sw && !retreat) {
    blocks.push(verdict({ tone: 'danger', kicker: '處方不適用', headingLevel: 3, label: `${info.id} 依目前病人條件不適用：不宜直接接續`,
      extra: h('div', h('ul.lt-reasons', rc.reasons.map((x) => h('li', x))), h('p.lt-verdict-sub', rc.eligibleAlternatives.length ? `可改用：${rc.eligibleAlternatives.join('、')}（以「轉換處方」計算剩餘療程）` : '沒有適用的指引處方，請轉介 TMTC 或專家。')) }));
  } else if (rc) {
    blocks.push(okLine(`已依「處方建議」分頁的病人條件確認 ${info.id} 仍適用。`));
  } else if (!unchecked) {
    blocks.push(h('p.lt-check.is-unchecked.small', icon('info'), h('span', '未依病人條件檢核處方是否仍適用（請先在「處方建議」分頁輸入年齡與體重）。')));
  }
  if (res.plausibilityChecked === false && res.dosesTaken > 0) {
    blocks.push(Alert({ level: 'warning', code: 'PLAUSIBILITY_UNCHECKED', title: '未能檢核已服劑次與日期是否相符', detail: '沒有最後服藥日，無法確認輸入的已服劑次是否合理，也無法判斷中斷是否超過 1 個月。請補上最後服藥日，或改用「由中斷開始日推算」。' }));
  }
  blocks.push(facts([
    { k: '已服／總劑次', v: `${res.dosesTaken} / ${res.totalDoses} 劑`, sub: res.plausibilityChecked ? '已與日期核對' : '未與日期核對', tone: res.plausibilityChecked ? null : 'warning' },
    { k: '剩餘劑次', v: `${res.remainingDoses} 劑` },
    { k: '完治期限', v: fmt.date(res.deadlineDate), sub: `開始日起 ${res.deadlineDays} 天內`, icon: 'calendar' },
    { k: '距期限剩餘', v: daysLeft > 0 ? `${daysLeft} 天` : '已過期限', sub: daysLeft > 0 ? `自 ${fmt.date(resumeDate)} 起算（含當日）` : `已超過 ${-daysLeft + 1} 天`, tone: daysLeft > 0 ? null : 'danger' },
    res.gapDays != null ? { k: '最後服藥至接續', v: `${res.gapDays} 天`, tone: res.gapDays > 30 ? 'danger' : null, sub: res.gapDays > 30 ? '超過 1 個月：須先重新評估' : '未超過 1 個月' } : { k: '中斷天數', v: '未知', sub: '未提供最後服藥日：無法判斷是否需胸部 X 光', tone: 'warning' },
    base === 'continue' ? { k: '期限前餘裕', v: `${res.slackDays} 天` } : null,
  ]));
  blocks.push(h('h3.lt-sub', '劑次'), doseStrip({ taken: res.dosesTaken, total: res.totalDoses, label: `${info.id} 劑次進度` }));
  if (base && base !== 'completed') {
    drawWindow = (blocked) => mount(windowHost, windowBar({
      start, deadline: res.deadlineDate, label: `${info.id} 原療程時間窗`,
      marks: [{ date: resumeDate, label: '接續日', kind: 'b' }, { date: base === 'continue' ? res.projectedEndDate : E.addDays(resumeDate, (res.remainingDoses - 1) * info.intervalDays), label: '接續後預計完成', kind: 'a', badge: base === 'restart' ? Badge('超過期限', 'danger', 'warning') : Badge('在期限內', reassuringTone(blocked), 'check') }],
      over: base === 'restart' ? E.addDays(resumeDate, (res.remainingDoses - 1) * info.intervalDays) : null,
    }));
    drawWindow(baseBlocked);
    blocks.push(h('h3.lt-sub', '原療程時間窗'), windowHost);
  }
  if (base === 'restart' && res.restart) {
    blocks.push(h('section.lt-restart', h('h3.lt-sub', '重啟後的新療程'),
      facts([
        { k: '重新開始', v: fmt.date(res.restart.startDate) },
        { k: '劑次', v: `${res.restart.doses} 劑（${FREQ[info.frequency]}）` },
        { k: '不中斷預計完成', v: fmt.date(res.restart.projectedEndDate) },
        { k: '新的完治期限', v: fmt.date(res.restart.deadlineDate), icon: 'calendar', tone: 'warning' },
      ]),
      h('p.small.muted', '亦可與醫師討論改用其他處方（見「轉換處方」分頁）。')));
  }
  if (sw || retreat || notStarted || (base && base !== 'completed')) {
    blocks.push(res.schedulable === false
      ? h('section.lt-actions.no-print', h('p.lt-ics-title', '接續後的服藥提醒'), h('div.lt-gated', { dataset: { code: res.blockedBy || '' } }, icon('lock'), h('div',
        h('p', h('strong', '目前不提供排程或提醒匯出')),
        h('p.small', { REEVALUATION_AFTER_GAP_REQUIRED: '須先完成中斷後之重新評估（身體檢查、臨床評估與中斷後 1 個月內胸部 X 光）。', LTBI_REGIMEN_INELIGIBLE: '原處方已不適用於此病人：請先轉換處方。', LTBI_ART_UNSPECIFIED: '請先指定 ART 藥物並確認可與 rifamycin 併用。', LTBI_RETREAT_INDEX_RESISTANT: '原療程因指標個案抗藥而無效：請在「處方建議」開立新處方。', LTBI_INDEX_RESISTANT: '指標個案對原處方抗藥：請以「轉換處方」排入新處方之完整療程。' }[res.blockedBy] || (retreat ? '原療程因指標個案抗藥而無效：請在「處方建議」開立新處方。' : '此情形不可排程。')))))
      : notStarted ? h('section.lt-actions.no-print', h('p.lt-ics-title', '排程'), h('p.small', '尚未開始之療程請在「處方建議」分頁以全新療程排程（開始前須有 1 個月內之胸部 X 光）。'))
        : resumeIcs(res, { start, resumeDate, info, ctx, shared, interruption, onSchedule }));
  }
  blocks.push(h('h3.lt-sub', '提醒事項'), alertsHost, limitationsNote(res.limitations), DecisionTrace(res.trace, { title: '決策邏輯', headingLevel: 4 }));
  return h('div.stack', blocks);
}

/** 接續後剩餘劑次之提醒：一律經引擎守門（phasesFromLtbiRecommendation）；完治期限自原始首次服藥日起算；無效療程引擎拒絕匯出 */
const WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
/** 排程（buildSchedule）之拒絕：引擎訊息原文（含 B1 後置條件：實際服藥日之間隔與重新評估紀錄） */
function scheduleRefusal(sch) {
  const e = (sch.errors || [])[0] || {};
  return h('div.lt-gated', { dataset: { code: e.code || '' } }, icon('lock'), h('div',
    h('p', h('strong', '無法排程或匯出')),
    (sch.errors || []).map((x) => h('p.small', x.message))));
}

function resumeIcs(res, { start, resumeDate, info, ctx, shared, interruption, onSchedule = () => {} }) {
  const msg = h('div.lt-ics-msg', { role: 'status' });
  const head = [h('p.lt-ics-title', '接續後的服藥提醒'),
    h('p.small.muted', '以隱私標題匯出（每次 08:00）：接續者為剩餘劑次，重啟者為自接續日起之完整療程；無法於完治期限內完成的療程不會產生提醒。')];
  const rec = shared.rec;
  if (!rec) {
    return h('section.lt-actions.no-print', head, h('div.lt-gated', icon('lock'), h('div', h('p', h('strong', '無法匯出提醒')),
      h('p.small', '匯出前需依病人條件檢核處方（含是否已排除活動性結核病）：請先在「處方建議」分頁輸入病人條件。'))));
  }
  const acks = new Set();
  // 接續＝已服劑次延續原療程（完治期限自原始首次服藥日）；重啟＝自接續日起完整療程
  const base = res.actionAfterEvaluation || res.actionAfterSpecification || res.action;
  const courseType = base === 'restart' ? 'restart' : 'resume';
  // 先前療程資料（API m1a）：startDate、dosesTaken、regimenId——未提供最後服藥日時據以推算可能之最長中斷，與 ltbiResume 一致
  const interr = { ...(interruption || {}), startDate: start, dosesTaken: res.dosesTaken, regimenId: info.id };
  const sel = () => ({ courseType, dosesAlreadyTaken: courseType === 'restart' ? 0 : res.dosesTaken, acknowledgedAlerts: [...acks], interruption: interr });
  // 每週 1 次之處方（3HP）：可選服藥星期；第一個實際服藥日可能因此延後（B1：間隔以實際服藥日判定）
  const weekly = info.frequency === 'weekly';
  const wd = weekly ? selectField({ label: '每週服藥日', name: 'weekday', options: WEEKDAYS.map((l, i) => ({ value: i, label: l })), value: E.weekday(resumeDate), hint: '第一個實際服藥日為接續日當天或之後的這一天' }) : null;
  const build = () => {
    const gate = E.phasesFromLtbiRecommendation(rec, info.id, sel());
    if (!gate.ok) return { gate };
    const phases = [...gate].map((p) => (weekly ? { ...p, weekdays: [Number(wd.value)] } : p));
    const sch = E.buildSchedule({ startDate: resumeDate, phases, ltbiStartDate: courseType === 'restart' ? resumeDate : start });
    return { gate, sch };
  };
  const gate0 = E.phasesFromLtbiRecommendation(rec, info.id, sel());
  const reg = rec.regimens.find((x) => x.id === info.id);
  const activeTb = (gate0.errors || []).some((e) => e.code === 'ACTIVE_TB_NOT_EXCLUDED');
  const codes = !gate0.ok && (gate0.errors || []).some((e) => e.code === 'DANGER_ALERT_UNACKNOWLEDGED') ? (gate0.requiresAcknowledgement || []) : [];
  const host = h('div.lt-export');
  const run = () => {
    mount(msg);
    const { gate, sch } = build();
    if (!gate.ok) { mount(msg, Alert({ level: 'danger', code: gate.errors?.[0]?.code, title: '未匯出服藥提醒', detail: (gate.errors || []).map((e) => e.message) })); return; }
    const ev = sch.ok ? E.scheduleToEvents(sch, { discreet: true }) : sch;
    if (!ev.ok) {
      mount(msg, Alert({ level: 'danger', code: ev.errors?.[0]?.code, title: '未匯出服藥提醒', detail: [...(ev.errors || []).map((e) => e.message), ...(sch.alerts || []).filter((a) => a.code === 'LTBI_SCHEDULE_INVALID').map((a) => a.detail)] }));
      ctx.announce(`未匯出服藥提醒：${(ev.errors || []).map((e) => e.message).join('；')}`, { assertive: true });
      return;
    }
    const ics = E.buildIcs({ events: ev.events, discreet: true });
    if (!ics.ok) { mount(msg, Alert({ level: 'danger', title: '無法產生 .ics 檔', detail: (ics.errors || []).map((e) => e.message) })); return; }
    downloadFile(ics.filename, ics.ics, 'text/calendar');
    const nRe = ev.events.filter((e) => e.kind === 'reevaluation').length;
    mount(msg, Alert({ level: 'success', title: `已下載 .ics：${courseType === 'restart' ? '重啟療程' : '剩餘'} ${sch.totalPlannedDoses} 次服藥提醒${nRe ? `、${nRe} 則重新評估紀錄` : ''}`, detail: `隱私標題；完治期限 ${sch.ltbi && sch.ltbi.deadlineDate ? sch.ltbi.deadlineDate : res.deadlineDate}。` }));
  };
  const draw = () => {
    const { gate, sch } = build();
    onSchedule(!gate.ok || !sch.ok); // 被拒時結論與提醒不得呈現為成功
    if (!gate.ok) mount(host, gateBlocked(gate));
    else if (!sch.ok) mount(host, scheduleRefusal(sch)); // 例：所選星期使第一劑距最後服藥日 >30 天而無重新評估紀錄
    else mount(host, Button(courseType === 'restart' ? '匯出重啟療程提醒（.ics）' : '匯出接續提醒（.ics）', { icon: 'download', onClick: run }), msg);
    return gate;
  };
  draw();
  if (wd) wd.on(() => { const before = host.querySelector('.lt-gated'); draw(); const after = host.querySelector('.lt-gated'); if (!before !== !after) ctx.announce(after ? '所選星期無法排程，原因已顯示。' : '可匯出提醒。'); });
  return h('section.lt-actions.no-print', head,
    wd ? formGrid(wd) : null,
    !activeTb && codes.length ? ackPanel({ codes, titleOf: gateTitleOf(rec, reg || {}, gate0), acked: acks, onChange: () => { const g = draw(); ctx.announce(g.ok ? '已完成逐項確認，可匯出提醒。' : '尚有未確認的項目。'); } }) : null,
    host);
}

/* ═════════ 轉換處方 ═════════ */
export function switchTool({ ctx, shared, cleanups }) {
  const s = store('switch');
  const say = announcer(ctx); cleanups.push(say.cancel);
  const from = selectField({ label: '原處方', name: 'fromId', options: regimenOptions(), value: s.fromId || '9H', required: true });
  const taken = numberField({ label: '原處方已服劑次', name: 'dosesTaken', unit: '劑', min: 0, max: 270, integer: true, required: true, value: s.dosesTaken ?? null });
  const to = selectField({ label: '新處方', name: 'toId', options: regimenOptions(), value: s.toId || '4R', required: true });
  const resist = toggle({ label: '指標個案對原處方抗藥（藥敏細節未知）', name: 'indexResistantToOriginal', value: !!s.indexResistantToOriginal, hint: '僅在「處方建議」分頁的指標個案藥敏未指明抗藥時使用；是：不採計已服比例，新處方須完成完整療程（表 10-3）' });
  const dstNote = h('p.lt-check.small', { hidden: true });
  // 指標個案藥敏已指明抗藥時，由引擎依藥敏判定；隱藏手動開關以免兩者矛盾
  function syncResist(dstKey) {
    const derived = RESISTANT_DST.includes(dstKey);
    resist.el.hidden = derived;
    dstNote.hidden = !derived;
    if (derived) mount(dstNote, icon('info'), h('span', `依「處方建議」分頁之指標個案藥敏「${E.INDEX_DST[dstKey]}」判定原處方是否失效與新處方是否可用（表 10-3）。`));
  }
  // 中斷／重新評估（與「中斷與接續」相同；未提供或未通過 → 不可排程，無法以確認略過）
  const lastDose = dateField({ label: '原處方最後服藥日', name: 'lastDoseDate', value: s.lastDoseDate || '', hint: '用來判斷轉換前是否中斷超過 1 個月' });
  const fromStart = dateField({ label: '原處方開始日（選填）', name: 'fromStartDate', value: s.fromStartDate || '', hint: '未知最後服藥日時，用來推算可能之最長中斷（與排程守門一致）' });
  const switchStart = dateField({ label: '新處方開始日', name: 'switchStart', value: s.switchStart || todayIso(), required: true });
  const reevaluated = toggle({ label: '已完成中斷後之重新評估（身體檢查、臨床評估與胸部 X 光，排除活動性結核病）', name: 'reevaluatedAfterGap', value: false });
  const reevalCxr = dateField({ label: '中斷後胸部 X 光日期', name: 'reevaluationCxrDate', value: '', hint: '須晚於最後服藥日，且在新處方開始日前 30 天內（含當日）' });
  const reevalNote = h('p.lt-reeval-note.small');
  const reevalWrap = h('fieldset.form-section.lt-reeval', { hidden: true }, h('legend', '中斷後重新評估'), reevalNote, reevaluated.el, reevalCxr.el);
  const out = h('div.lt-tool-out');
  const fields = [from, taken, to, resist, lastDose, fromStart, switchStart, reevaluated, reevalCxr];
  const byName = { fromId: from, dosesTaken: taken, toId: to };

  function run() {
    save('switch', { fromId: from.value, dosesTaken: taken.value, toId: to.value, indexResistantToOriginal: resist.value, lastDoseDate: lastDose.value, fromStartDate: fromStart.value, switchStart: switchStart.value });
    const info = E.LTBI_REGIMENS[from.value];
    taken.el.querySelector('.field-hint')?.replaceChildren(`可輸入範圍 0–${info.doses} 劑`);
    const bad = invalidNumbers([taken]);
    if (bad.length) { mount(out, invalidBlock(bad)); return; }
    if (taken.value == null) { mount(out, waiting('請輸入原處方已服劑次。')); return; }
    const inp = shared.rec && shared.inputs ? shared.inputs : null; // 病人條件有效時由引擎一併檢核新處方適用性
    const dstKey = shared.inputs ? shared.inputs.ctx.indexDst : null;
    const dstSaysResistant = RESISTANT_DST.includes(dstKey);
    syncResist(dstKey);
    const gapIn = { lastDoseDate: isIso(lastDose.value) ? lastDose.value : undefined, resumeDate: isIso(switchStart.value) ? switchStart.value : undefined,
      reevaluatedAfterGap: !!reevaluated.value, reevaluationCxrDate: isIso(reevalCxr.value) ? reevalCxr.value : undefined,
      ...(isIso(fromStart.value) ? { startDate: fromStart.value } : {}) };
    const res = E.ltbiSwitch({ fromId: from.value, dosesTaken: taken.value, toId: to.value, indexResistantToOriginal: !dstSaysResistant && !!resist.value, ...gapIn,
      ...(inp ? { patient: inp.patient, ctx: inp.ctx } : dstKey ? { ctx: { indexDst: dstKey } } : {}) });
    const refused = !res.ok && (res.errors || []).some((e) => e.code === 'INELIGIBLE_TARGET');
    if (refused) {
      const tc = res.targetCheck;
      const reasons = tc && !tc.eligible && tc.reasons.length ? tc.reasons : res.errors.map((e) => e.message);
      const alts = tc ? tc.eligibleAlternatives.filter((x) => x !== from.value) : [];
      mount(out, h('div.stack',
        verdict({ tone: 'danger', kicker: '不可轉換', label: `${to.value} 不可作為轉換目標`, headingLevel: 3, extra: h('ul.lt-reasons', reasons.map((x) => h('li', x))) }),
        tc ? (alts.length ? h('p', '此病人適用的處方：', alts.map((x, i) => [i ? '、' : '', h('strong', x)])) : h('p', '此病人沒有適用的指引處方，請轉介 TMTC 或專家。')) : null,
        DecisionTrace(res.trace, { title: '決策邏輯', headingLevel: 4 })));
      say(`${to.value} 依目前病人條件不適用，未輸出轉換劑次。`);
      return;
    }
    if (!res.ok) { mount(out, errorBlock(res, byName)); say(`無法試算：${res.errors.map((e) => e.message).join('；')}`); return; }
    reevalWrap.hidden = !res.reevaluation || res.reevaluation.required === false;
    mount(reevalNote, res.reevaluation && res.reevaluation.required !== false ? (res.reevaluation.message || '') : '');
    const switchFrom = { regimenId: from.value, dosesTaken: taken.value, ...(!dstSaysResistant && resist.value ? { indexResistantToOriginal: true } : {}) };
    mount(out, renderSwitch(res, res.targetCheck, taken.value, shared, { ctx, gapIn, switchFrom }));
    say(`轉換試算：${res.fromId} 已完成 ${Math.round(res.proportionCompleted * 1000) / 10}%，改 ${res.toId} 需再服 ${res.remainingDoses} 劑（共 ${res.toTotalDoses} 劑）。`);
  }
  let t = null; const sched = () => { clearTimeout(t); t = setTimeout(run, 220); };
  cleanups.push(() => clearTimeout(t));
  fields.forEach((f) => watch(f.el, sched));
  cleanups.push(shared.onRec(() => sched()));
  setTimeout(run, 0);
  // 由「中斷與接續」帶入（switch_regimen）
  shared.switchApi = { prefill(pf) { from.value = pf.fromId; taken.value = pf.dosesTaken; to.value = pf.toId; resist.value = false; if (pf.lastDoseDate) lastDose.value = pf.lastDoseDate; if (pf.resumeDate) switchStart.value = pf.resumeDate; if (pf.startDate) fromStart.value = pf.startDate; reevaluated.value = false; reevalCxr.value = ''; run(); } };

  return h('div.lt-pane.lt-pane-tool',
    Card({ title: '轉換處方', icon: 'arrow', subtitle: '因副作用等原因換處方時，按已服用比例接續新處方（10.4.4-3）。', class: 'lt-form-card' },
      h('form.lt-form', { novalidate: true, 'aria-label': '轉換處方條件', onsubmit: (e) => { e.preventDefault(); run(); } },
        formGrid(from, taken, to), resist, dstNote, formGrid(lastDose, fromStart, switchStart), reevalWrap)),
    Card({ title: '試算結果', icon: 'calendar', class: 'lt-result-card' }, disclaimer(), out),
    equivalentTool({ ctx, cleanups }));
}

function renderSwitch(res, target, dosesTaken, shared, { ctx, gapIn, switchFrom } = {}) {
  const toInfo = E.LTBI_REGIMENS[res.toId]; const fromInfo = E.LTBI_REGIMENS[res.fromId];
  const pct = Math.round(res.proportionCompleted * 1000) / 10;
  const days = res.remainingDoses > 0 ? (res.remainingDoses - 1) * toInfo.intervalDays + 1 : 0;
  const full = res.alerts.some((a) => a.code === 'SWITCH_RESIST');
  const lead = [];
  if (res.schedulable === false && res.blockedBy === 'LTBI_ART_UNSPECIFIED') {
    return h('div.stack',
      verdict({ tone: 'danger', kicker: '先指定 ART 藥物', headingLevel: 3, label: `${res.toId} 含 rifamycin：指定確切的抗愛滋病毒藥物前不可轉換`,
        sub: '同類藥物與 rifamycin 之相容性差異很大；此前提無法以確認略過。',
        extra: h('div.row', Button('前往「抗病毒治療（ART）」欄位', { small: true, icon: 'arrow', onClick: () => shared && shared.openTab && shared.openTab('rx') })) }),
      // 不可轉換時不呈現「需再服 N 劑」之比例試算（引擎仍附 SWITCH_PROP），以免看似可開立
      AlertList(res.alerts.filter((a) => a.code !== 'SWITCH_PROP')), DecisionTrace(res.trace, { title: '決策邏輯', headingLevel: 4 }));
  }
  if (res.schedulable === false && res.blockedBy === 'REEVALUATION_AFTER_GAP_REQUIRED') {
    lead.push(verdict({ tone: 'danger', kicker: '轉換前必做：先重新評估', headingLevel: 3, label: '須先排除活動性結核病，才可開始新處方',
      sub: res.reevaluation && res.reevaluation.message, extra: h('ul.lt-checklist', ['身體檢查與臨床評估（症狀詢問）', '1 個月內的胸部 X 光（晚於原處方最後服藥日）', '完成後在左側「中斷後重新評估」勾選並填入胸部 X 光日期'].map((x) => h('li', x))) }));
  } else if (res.reevaluation && res.reevaluation.required !== false && res.reevaluation.satisfied) {
    lead.push(h('p.lt-check.small', { class: isBlocked(res) ? '' : 'is-ok' }, icon('check'), h('span', res.reevaluation.message)));
  }
  const blockedNote = res.schedulable === false ? '（通過重新評估後）' : '';
  const blocks = [...lead,
    full ? verdict({ tone: 'warning', kicker: `${res.fromId} → ${res.toId}・完整療程（表 10-3）`, headingLevel: 3,
      label: `改用 ${res.toId} 須服完整 ${res.toTotalDoses} 劑${blockedNote}`,
      sub: `指標個案對原處方 ${res.fromId} 倚賴的藥物抗藥，原處方視為無效：已服劑次不採計，${res.toId} 需從第 1 劑重新完成（${FREQ[res.frequency]}）。` })
      : verdict({ tone: verdictTone(res.remainingDoses === 0 ? 'success' : 'info', isBlocked(res)), kicker: `${res.fromId} → ${res.toId}`, headingLevel: 3,
        label: res.remainingDoses === 0 ? '已完成等量療程，無須再服' : `改用 ${res.toId} 後需再服 ${res.remainingDoses} 劑${blockedNote}`,
        sub: `共 ${res.toTotalDoses} 劑之 ${res.remainingDoses} 劑（${FREQ[res.frequency]}）` }),
    facts([
      { k: '原處方完成比例', v: full ? '不採計' : `${pct}%`, sub: full ? '指標個案抗藥：原處方無效' : `${Math.round(res.proportionCompleted * fromInfo.doses)} / ${fromInfo.doses} 劑`, tone: full ? 'warning' : null },
      { k: '新處方剩餘劑次', v: `${res.remainingDoses} / ${res.toTotalDoses} 劑` },
      { k: '頻率', v: FREQ[res.frequency] },
      { k: '不中斷最短需時', v: `${days} 天`, sub: `約 ${fmt.num(days / 30, 1)} 個月` },
    ]),
    h('div.grid-2',
      h('div', h('h3.lt-sub', `原處方 ${res.fromId}`), doseStrip({ taken: full ? dosesTaken : Math.round(res.proportionCompleted * fromInfo.doses), total: fromInfo.doses, label: `原處方 ${res.fromId}`, takenWord: full ? '已服（不採計）' : '已服' })),
      h('div', h('h3.lt-sub', `新處方 ${res.toId}`), doseStrip({ taken: res.toTotalDoses - res.remainingDoses, total: res.toTotalDoses, label: `新處方 ${res.toId}`, takenWord: '依比例折算完成' }))),
  ];
  if (target && target.eligible) {
    const indiv = target.drugs.some(lineNeedsIndividual);
    blocks.push(h('h3.lt-sub', `${res.toId} 每次${indiv ? '參考' : ''}劑量（依目前病人條件）`),
      indiv ? Alert({ level: 'danger', code: 'INDIVIDUALIZE', title: '劑量需個別化，不可直接開立', detail: '請由 TMTC／專家確認劑量。' }) : null,
      h('div.lt-doses', target.drugs.map((d) => h('div.lt-dose', { dataset: { drug: d.drug, doseMg: String(d.doseMg) } }, DosePill({ drug: d.drug, name: d.name, doseMg: d.doseMg, frequency: d.frequency, mgPerKg: d.mgPerKg, rangeMgPerKg: d.rangeMgPerKg, targetMgPerKg: d.targetMgPerKg, maxMg: d.maxMg, tablets: d.tablets && d.tablets.length ? d.tablets : [tabletFallback(d)], badge: lineNeedsIndividual(d) ? '劑量需個別化' : d.needsCompounding ? '需藥師調劑' : null }), d.alerts && d.alerts.length ? AlertList(d.alerts) : null))),
      target.cautions && target.cautions.length ? h('ul.lt-cautions', target.cautions.map((c) => h('li', h('span', c)))) : null);
  }
  blocks.push(switchExport(res, { shared, ctx, gapIn, switchFrom }));
  // 轉換後完治期限（本工具慣例）：引擎以 SWITCH_DEADLINE 警示（source:'TOOL'）呈現，於下方提醒中顯示並帶「本工具慣例」徽章
  if (res.deadline && res.deadline.applies === false && !(res.alerts || []).some((a) => a.code === 'SWITCH_DEADLINE')) {
    blocks.push(h('div.lt-tool-note', h('p.small', h('strong', '完治期限：'), res.deadline.note), h('div.lt-cites', CiteChip(null, res.deadline.source || 'TOOL'))));
  }
  blocks.push(AlertList(res.alerts), limitationsNote(res.limitations), DecisionTrace(res.trace, { title: '決策邏輯', headingLevel: 4 }));
  return h('div.stack', blocks);
}

/**
 * 轉換後處方之排程（API 第十輪 m4）：phasesFromLtbiRecommendation(rec, toId, { courseType:'switch', switchFrom:{regimenId, dosesTaken, indexResistantToOriginal?},
 * interruption, acknowledgedAlerts })——剩餘劑次由引擎以 ltbiSwitch() 計算（＝res.remainingDoses）；buildSchedule 不需 ltbiStartDate，且不套用表 10-5 完治期限。
 */
function switchExport(res, { shared, ctx, gapIn, switchFrom }) {
  const head = h('p.lt-ics-title', icon('calendar'), ` 排程轉換後的 ${res.toId}（剩餘 ${res.remainingDoses} 劑）`);
  const rec = shared && shared.rec;
  const wrap = (...c) => h('section.lt-actions.no-print', head, ...c);
  if (!rec || !shared.inputs) return wrap(h('div.lt-gated', icon('lock'), h('div', h('p', h('strong', '無法排程')), h('p.small', '排程前需依病人條件檢核新處方（含是否已排除活動性結核病）：請先在「處方建議」分頁輸入病人條件。'))));
  if (res.remainingDoses <= 0) return wrap(h('p.small.muted', '無剩餘劑次可排程。'));
  if (res.schedulable === false) return wrap(h('div.lt-gated', { dataset: { code: res.blockedBy || '' } }, icon('lock'), h('div', h('p', h('strong', '目前不提供排程或提醒匯出')), h('p.small', res.reevaluation && res.reevaluation.message ? res.reevaluation.message : '此情形不可排程。'))));
  const reg = rec.regimens.find((x) => x.id === res.toId) || {};
  const acks = new Set();
  const interruption = { lastDoseDate: gapIn.lastDoseDate, resumeDate: gapIn.resumeDate, reevaluatedAfterGap: gapIn.reevaluatedAfterGap, reevaluationCxrDate: gapIn.reevaluationCxrDate,
    ...(gapIn.startDate ? { startDate: gapIn.startDate, dosesTaken: switchFrom.dosesTaken, regimenId: switchFrom.regimenId } : {}) };
  const sel = () => ({ courseType: 'switch', switchFrom, interruption, acknowledgedAlerts: [...acks] });
  const evalGate = () => E.phasesFromLtbiRecommendation(rec, res.toId, sel());
  const gate0 = evalGate();
  const codes = !gate0.ok && (gate0.errors || []).some((e) => e.code === 'DANGER_ALERT_UNACKNOWLEDGED') ? (gate0.requiresAcknowledgement || []) : [];
  const msg = h('div.lt-ics-msg', { role: 'status' });
  const host = h('div.lt-export');
  const startDate = gapIn.resumeDate;
  const build = () => {
    const gate = evalGate();
    if (!gate.ok) return { gate };
    const sch = E.buildSchedule({ startDate, phases: [...gate] });
    return { gate, sch };
  };
  const toSchedule = () => {
    const { gate, sch } = build();
    if (!gate.ok || !sch || !sch.ok) { mount(msg, Alert({ level: 'danger', title: '無法排程', detail: [...((gate && gate.errors) || []), ...((sch && sch.errors) || [])].map((e) => e.message) })); return; }
    const { ltbiStartDate: _drop, dosesAlreadyTaken: _drop2, switchFrom: _drop3, ...prev } = appState.get('schedule') || {};
    void _drop; void _drop2; void _drop3;
    appState.set({ schedule: { ...prev, source: 'ltbi', kind: 'ltbi', regimenId: res.toId, regimenName: E.LTBI_REGIMENS[res.toId].name, startDate,
      patient: shared.inputs.patient, ctx: shared.inputs.ctx,
      selection: { ...sel(), acknowledgedAlerts: [...(gate.acknowledgedAlerts || [])] }, phases: [...gate], updatedAt: todayIso() } });
    ctx.navigate('/schedule');
  };
  const download = () => {
    mount(msg);
    const { gate, sch } = build();
    if (!gate.ok) { mount(msg, Alert({ level: 'danger', code: gate.errors?.[0]?.code, title: '未匯出服藥提醒', detail: (gate.errors || []).map((e) => e.message) })); return; }
    const ev = sch.ok ? E.scheduleToEvents(sch, { discreet: true }) : sch;
    if (!ev.ok) { mount(msg, Alert({ level: 'danger', code: ev.errors?.[0]?.code, title: '未匯出服藥提醒', detail: (ev.errors || []).map((e) => e.message) })); return; }
    const ics = E.buildIcs({ events: ev.events, discreet: true });
    if (!ics.ok) { mount(msg, Alert({ level: 'danger', title: '無法產生 .ics 檔', detail: (ics.errors || []).map((e) => e.message) })); return; }
    downloadFile(ics.filename, ics.ics, 'text/calendar');
    mount(msg, Alert({ level: 'success', title: `已下載 .ics：${res.toId} ${sch.totalPlannedDoses} 次服藥提醒`, detail: '隱私標題；轉換後之療程不套用表 10-5 完治期限（以疾管署試算表為準）。' }));
  };
  const draw = () => {
    const gate = evalGate();
    if (!gate.ok) {
      const e0 = (gate.errors || [])[0] || {};
      mount(host, gateBlocked(gate, e0.code === 'ACTIVE_TB_NOT_EXCLUDED' || e0.code === 'LTBI_ART_UNSPECIFIED'
        ? Button('前往「處方建議」條件', { small: true, icon: 'arrow', onClick: () => shared.openTab && shared.openTab('rx') }) : null));
    } else {
      const { sch } = build();
      if (!sch || !sch.ok) mount(host, scheduleRefusal(sch || { errors: [] }));
      else mount(host, h('div.row', Button('排入行事曆', { icon: 'calendar', variant: 'primary', onClick: toSchedule }), Button('下載 .ics（隱私標題）', { icon: 'download', onClick: download })), msg);
    }
    return gate;
  };
  draw();
  return wrap(
    h('p.small.muted', '依轉換試算排入剩餘劑次（每次 08:00）。不要回到「處方建議」另排完整療程，否則劑次會與轉換結果不符。'),
    codes.length ? ackPanel({ codes, titleOf: gateTitleOf(rec, reg, gate0), acked: acks, onChange: () => { const g = draw(); ctx.announce(g.ok ? '已完成逐項確認，可排入行事曆或匯出提醒。' : '尚有未確認的項目。'); } }) : null,
    host);
}

/** 引擎標示之未納入模型的情境（limitations）：低調說明 */
export function limitationsNote(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return h('div.lt-limits.small', h('p', h('strong', '本工具未納入的情況：')), h('ul', list.map((x) => h('li', typeof x === 'string' ? x : (x && (x.text || x.message || x.label)) || ''))));
}

/* ═════════ 已接受結核病治療：等同完成 LTBI ═════════ */
function equivalentTool({ ctx, cleanups }) {
  const s = store('equiv');
  const say = announcer(ctx); cleanups.push(say.cancel);
  const combo = radioGroup({ label: '診斷確定前已使用的處方', name: 'combination', required: true, value: s.combination || 'HR', options: [
    { value: 'RZ', label: '含 RMP + PZA 的處方', description: '需 ≥2 個月' },
    { value: 'HR', label: '含 INH + RMP 的處方', description: '需 ≥3 個月' },
  ] });
  const months = numberField({ label: '已治療月數', name: 'months', unit: '個月', min: 0, max: 24, required: true, value: s.months ?? null, hint: '1 個月以 30 天計' });
  const out = h('div.lt-tool-out');
  const id = uid('eq');
  function run() {
    save('equiv', { combination: combo.value, months: months.value });
    const bad = invalidNumbers([months]);
    if (bad.length) { mount(out, invalidBlock(bad)); return; }
    if (months.value == null) { mount(out, waiting('請輸入已治療月數。')); return; }
    const res = E.tbTreatmentEquivalent({ combination: combo.value, months: months.value });
    if (!res.ok) { mount(out, errorBlock(res, { combination: combo })); return; }
    mount(out, h('div.stack',
      verdict({ tone: res.equivalent ? 'success' : 'warning', kicker: res.equivalent ? '等同完成' : '未達標準', label: res.equivalent ? '等同已完成 LTBI 治療' : `尚未達等同完成之標準（需 ≥${res.requiredMonths} 個月）`, sub: res.detail, headingLevel: 4 }),
      DecisionTrace(res.trace, { title: '決策邏輯', headingLevel: 4 })));
    say(res.equivalent ? '判定：等同已完成 LTBI 治療。' : `判定：未達等同完成之標準，需至少 ${res.requiredMonths} 個月。`);
  }
  let t = null; const sched = () => { clearTimeout(t); t = setTimeout(run, 220); };
  cleanups.push(() => clearTimeout(t));
  [combo, months].forEach((f) => watch(f.el, sched));
  setTimeout(run, 0);
  return Card({ title: '已接受結核病治療者', icon: 'success', subtitle: '結核病診斷確定前已用過含 rifampin 處方，是否等同完成 LTBI 治療（10.4.4-7）', class: 'lt-equiv-card' },
    h('form.lt-form', { novalidate: true, 'aria-labelledby': id, onsubmit: (e) => { e.preventDefault(); run(); } },
      h('p.sr-only', { id }, '等同完成 LTBI 治療試算'), formGrid(combo, months)),
    out);
}
