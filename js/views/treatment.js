// 結核病處方（#/treatment）：依病人與疾病條件即時產生活動性結核病處方建議。
// 所有劑量、療程與判定皆來自 js/engine 的 recommendTbRegimen()；本檔只負責輸入、驗證、呈現與動作。
import {
  h, icon, mount, Card, Alert, Button, CopyButton, PrintButton, ReportButton, segmented, toggle, createStore, toast,
} from '../ui/index.js';
import * as ENG from '../engine/index.js';

const { recommendTbRegimen, rxItemFromDose } = ENG;
import { buildForm } from './treatment/form.js';
import { renderResult, textSummary, printHeader, disclaimer, isActive, adjunctSection, ruleLink } from './treatment/result.js';
import { selectionPanel, statusNode, evaluate, emptySelection, engineSelection, ackList } from './treatment/selection.js';

/* 本頁顯示偏好（不含病人資料）。病人／疾病條件存於共用 appState.patient / appState.disease。 */
const prefs = createStore({ mode: 'single', ageMode: 'years' }, { persistKey: 'treatment:v1' });

export default {
  title: '結核病處方',
  lead: '輸入病人與疾病條件，即時取得依指引第七版推導的處方、劑量、複方選項與監測計畫，並可查詢每一步決策依據。',
  render(container, ctx) {
    const cleanups = [];
    const form = buildForm(prefs.get());
    form.restore(ctx.state.get('patient') || {}, ctx.state.get('disease') || {});

    const out = h('div.tx-out', { 'aria-live': 'off' });
    const resultHeading = h('h2#tx-result-h.card-title', { tabindex: '-1' }, '處方建議');
    const modeCtl = segmented({ label: '劑量呈現方式', name: 'tx-mode', value: prefs.get('mode'), options: [{ value: 'single', label: '單方' }, { value: 'fdc', label: '複方' }] });
    modeCtl.el.classList.add('tx-mode');
    modeCtl.on((v) => { prefs.set({ mode: v }); draw(); ctx.announce(v === 'fdc' ? '已切換為複方顯示' : '已切換為單方顯示'); });

    let last = null; // { rec, patient, disease }
    let lastSummary = null; let first = true; let timer = null;

    let sel = emptySelection(); let selKey = null;
    let weightConfirmed = false; let weightKey = null; // 極端體重之確認：不保存，年齡或體重變更即重設
    const keyOf = (rec) => `${rec.regimenCode}|${JSON.stringify(rec.scheduling || {})}`;

    /** 動作區：排程前選擇＋引擎可排程判定＋按鈕。選擇變更只更新此區（不重繪整個結果）。 */
    const actions = () => {
      const wrap = h('div.tx-actions-area.stack');
      const paint = (focusName) => {
        const { rec } = last;
        const can = rec.ok && !rec.referral;
        const ev = can ? evaluate(rec, sel) : null;
        let acksBefore = JSON.stringify(ackList(rec, sel));
        const panel = can ? selectionPanel(rec, sel, (kind) => {
          if (kind === 'selection') {
            refreshAdjuncts();
            const now = JSON.stringify(ackList(rec, sel));
            if (now !== acksBefore) { acksBefore = now; paint(document.activeElement?.name); return; }
          }
          if (kind === true) { paint(document.activeElement?.name); return; }
          const e2 = evaluate(rec, sel); mount(statusEl, statusNode(e2, rec)); schedBtn.disabled = !e2.ok;
        }, { focusField: (n) => { const f = form.el.querySelector(`[name="${n}"]`); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } } }) : null;
        const statusEl = h('div.tx-sched-status');
        if (ev) mount(statusEl, statusNode(ev, rec));
        const schedBtn = Button('排入療程行事曆', { icon: 'calendar', small: true, onClick: toSchedule, 'aria-describedby': 'tx-sched-why' });
        schedBtn.disabled = !(ev && ev.ok);
        statusEl.id = 'tx-sched-why';
        mount(wrap,
          panel,
          can ? statusEl : null,
          h('div.tx-actions.no-print', { role: 'group', 'aria-label': '處方動作' },
            PrintButton({ label: '列印處方摘要' }),
            CopyButton(() => textSummary(last.rec, { ...last, mode: prefs.get('mode'), acked: sel.acknowledgedAlerts }), { label: '複製文字' }),
            can ? schedBtn : null,
            rec.ok ? Button('送去處方審核', { icon: 'audit', small: true, onClick: toAudit }) : null,
            reportBtn()));
        if (focusName) (wrap.querySelector(`[name="${focusName}"]:checked`) || wrap.querySelector(`[name="${focusName}"]`))?.focus();
      };
      paint();
      return wrap;
    };

    function focusFormField(n) {
      const f = form.el.querySelector(`[name="${n}"]`);
      if (!f) return;
      f.closest('details')?.setAttribute('open', '');
      f.scrollIntoView({ block: 'center' }); f.focus();
    }
    /** 依目前選擇重算輔助用藥（例如選 prothionamide 為第四種藥 → pyridoxine）。 */
    function refreshAdjuncts() {
      const wrapEl = out.querySelector('#tx-adj-wrap');
      if (!wrapEl || !last || typeof ENG.adjunctsFor !== 'function') return;
      const list = ENG.adjunctsFor(last.rec, engineSelection(sel), last.patient);
      mount(wrapEl, adjunctSection(list));
    }
    function saveInputs(r) {
      ctx.state.update('patient', r.patient);
      ctx.state.update('disease', r.disease);
    }
    /** RxItem：以引擎排程結果（含使用者之選擇）的第一階段藥物為準；不可排程時退回必要藥物。 */
    function rxItems(rec, disease) {
      const toItem = (d) => (typeof rxItemFromDose === 'function' ? rxItemFromDose(d) : { code: d.drug, doseMg: d.doseMg, frequency: d.frequency });
      const ev = evaluate(rec, sel);
      const ph0 = rec.phases[0];
      if (!ph0) return [];
      const pool = [...ph0.drugs, ...ph0.choices.flatMap((c) => c.options)];
      if (ev.ok && ev.phases[0]) return ev.phases[0].drugs.map((x) => pool.find((d) => d.drug === x.drug && d.doseMg != null)).filter(Boolean).map(toItem);
      return ph0.drugs.filter((d) => isActive(d, disease) && d.role === 'core' && d.doseMg != null).map(toItem);
    }
    function handoff(rec, disease) {
      const selection = engineSelection(sel);
      return { regimen: rec, regimenCode: rec.regimenCode, selection, items: rxItems(rec, disease), phaseId: rec.phases[0]?.id || null, source: 'treatment', savedAt: new Date().toISOString() };
    }
    function toSchedule() {
      const { rec, patient, disease } = last;
      if (!evaluate(rec, sel).ok) return;
      saveInputs({ patient, disease });
      const ho = handoff(rec, disease);
      ctx.state.set({ rx: { ...(ctx.state.get('rx') || {}), ...ho }, schedule: { ...(ctx.state.get('schedule') || {}), regimen: rec, regimenCode: rec.regimenCode, selection: ho.selection, source: 'treatment' } });
      toast('已將處方帶入療程行事曆');
      ctx.navigate('/schedule');
    }
    function toAudit() {
      const { rec, patient, disease } = last;
      saveInputs({ patient, disease });
      ctx.state.set({ rx: { ...(ctx.state.get('rx') || {}), ...handoff(rec, disease) } });
      ctx.navigate('/audit');
    }

    /** 問題回報：當下的輸入（可重現）、畫面結果與觸發的規則。 */
    function reportData() {
      const r = form.read();
      const bad = form.invalid(); // 格式有誤的欄位不會進入引擎輸入，另列原始填寫值
      const rec = last?.rec;
      const patient = last?.patient || r.patient; const disease = last?.disease || r.disease;
      return {
        page: '結核病處方', path: '/treatment',
        headline: !rec ? '未輸出處方（輸入未完成或有誤）' : !rec.ok ? '未輸出處方' : rec.referral ? `轉介（${rec.title}）` : rec.regimenCode,
        inputs: { patient: rec && weightConfirmed ? { ...patient, weightConfirmed: true } : patient, disease, display: prefs.get('mode'), selection: rec?.ok ? engineSelection(sel) : undefined, invalidFields: bad.length ? Object.fromEntries(bad.map((f) => [form.label(f), f.el.querySelector('input,select')?.value ?? ''])) : undefined },
        summary: rec ? textSummary(rec, { patient, disease, mode: prefs.get('mode'), acked: sel.acknowledgedAlerts }) : screenText(),
        ruleIds: (rec?.trace || []).map((t) => t.ruleId),
      };
    }
    /** 沒有引擎結果時（輸入未完成或格式有誤），以畫面上的訊息作為「當時顯示的結果」（不含按鈕文字）。 */
    function screenText() {
      const c = out.cloneNode(true); c.querySelectorAll('button').forEach((b) => b.remove());
      return [...c.querySelectorAll('p, li')].map((n) => n.textContent.trim()).filter(Boolean).join('\n') || '尚無結果';
    }
    const reportBtn = () => ReportButton(reportData);

    function say(msg, assertive) { if (!first) ctx.announce(msg, { assertive }); }

    function draw() {
      if (!last) return;
      const { rec, patient, disease } = last;
      if (!rec.ok) {
        const needs = rec.errors.find((e) => e.code === 'NEEDS_CONFIRMATION' && e.needsInput === 'weightConfirmed');
        let confirmEl = null;
        if (needs) {
          const t = toggle({ label: '體重已確認無誤（年齡與體重皆已核對）', name: 'weightConfirmed', value: false, hint: '勾選後才會依此體重計算；年齡或體重變更時會自動取消勾選' });
          t.on((v) => { weightConfirmed = v; if (v) run(); });
          confirmEl = h('div.tx-gate.tx-weight-confirm', t);
        }
        // 以引擎之警示呈現（前提未滿足為 PRECONDITION_NOT_MET，標題即該前提；格式錯誤為 INVALID_INPUT）
        const engineAlerts = (rec.alerts || []).length ? rec.alerts
          : [{ level: 'danger', code: 'INVALID_INPUT', title: '輸入資料不完整或不合理：未輸出任何劑量或處方', detail: rec.errors.map((e) => e.message) }];
        mount(out,
          h('div.stack',
            h('ul.alert-list', engineAlerts.map((a) => h('li', { dataset: { alert: a.code } }, Alert(a), a.ruleId ? h('p.tx-alert-rule', ruleLink(a.ruleId)) : null))),
            confirmEl,
            h('div.tx-actions.no-print', reportBtn()),
            disclaimer()));
        return;
      }
      const wasOpen = !!out.querySelector('.tx-trace-card details.trace[open]');
      mount(out, printHeader(patient, disease, rec, sel.acknowledgedAlerts), renderResult(rec, { patient, disease, mode: prefs.get('mode'), modeControl: modeCtl.el, actions: actions(), focusField: focusFormField }));
      if (wasOpen) out.querySelector('.tx-trace-card details.trace')?.setAttribute('open', '');
      refreshAdjuncts();
    }

    function run() {
      clearTimeout(timer);
      const bad = form.invalid();
      const r = form.read();
      prefs.set({ ageMode: r.ageMode });
      if (bad.length) {
        last = null;
        mount(out, h('div.stack',
          Alert({ level: 'warning', title: '輸入有誤，結果暫停更新（不顯示任何劑量）', detail: bad.map((f) => `${form.label(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) }),
          h('div.row', bad.map((f) => Button(`前往「${form.label(f)}」`, { small: true, icon: 'arrow', onClick: () => f.focus() }))),
          h('div.tx-actions.no-print', reportBtn()),
          disclaimer()));
        const s = `輸入有誤：${bad.map(form.label).join('、')}，結果暫停更新`;
        if (s !== lastSummary) { lastSummary = s; say(s); }
        first = false;
        return;
      }
      saveInputs(r);
      if (r.missing.length) {
        last = null;
        mount(out, h('div.tx-waiting', icon('info'), h('p', '請輸入', h('strong', r.missing.join('、')), '，即會自動產生處方建議。其餘條件已預設為最常見情況，可依病人狀況調整。')), disclaimer());
        lastSummary = null; first = false;
        return;
      }
      const wk = `${r.patient.ageYears}|${r.patient.ageMonths}|${r.patient.weightKg}`;
      if (wk !== weightKey) { weightKey = wk; weightConfirmed = false; }
      const rec = recommendTbRegimen(weightConfirmed ? { ...r.patient, weightConfirmed: true } : r.patient, r.disease);
      last = { rec, patient: r.patient, disease: r.disease };
      if (rec.ok && keyOf(rec) !== selKey) { sel = emptySelection(); selKey = keyOf(rec); }
      draw();
      const s = !rec.ok ? `${rec.alerts?.[0]?.title || '輸入資料有誤'}：${rec.errors.map((e) => e.message).join('；')}`
        : rec.referral ? `需轉介：${rec.title}`
          : `處方建議已更新：${rec.regimenCode}，總療程 ${rec.totalMonths.min === rec.totalMonths.max ? rec.totalMonths.min : `${rec.totalMonths.min} 至 ${rec.totalMonths.max}`} 個月${rec.expertConsult ? '，需與專家討論' : ''}`;
      if (s !== lastSummary) { lastSummary = s; say(s, !rec.ok); }
      first = false;
    }
    const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 300); };
    cleanups.push(() => clearTimeout(timer));

    form.el.addEventListener('input', () => { form.sync(); schedule(); });
    form.el.addEventListener('change', () => { form.sync(); schedule(); });

    const jump = Button('查看處方建議', { icon: 'arrow', small: true, onClick: () => { resultHeading.scrollIntoView({ block: 'start' }); resultHeading.focus({ preventScroll: true }); } });
    const resetBtn = Button('重設表單', { icon: 'trash', small: true, variant: 'ghost', onClick: () => { form.reset(); ctx.state.set({ patient: {}, disease: {} }); run(); ctx.announce('已重設表單'); form.F.ageYears.focus(); } });

    container.append(
      h('div.tx.split',
        Card({ title: '病人與疾病條件', icon: 'doctor', class: 'tx-form-card no-print' },
          h('p.tx-privacy.small', icon('lock'), '請勿輸入姓名、病歷號等個人識別資料；條件僅存於本機瀏覽器，可由選單「清除資料」刪除。'),
          h('div.tx-jump-wrap', jump),
          form.el,
          h('div.tx-form-foot', resetBtn)),
        h('section.card.tx-result-card', { 'aria-labelledby': 'tx-result-h' },
          h('div.card-head', h('span.card-icon', { 'aria-hidden': 'true' }, icon('pill')), resultHeading),
          out)));
    run();
    return () => cleanups.forEach((fn) => fn());
  },
};
