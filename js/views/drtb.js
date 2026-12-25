// 抗藥性結核（#/drtb）：RR／MDR／pre-XDR／XDR-TB 的處方建議、處方檢核與療程事件。
// 定位：輔助 TMTC 專家與公衛檢核，逐條列出「依據哪一條、哪個來源、有哪些但書」；不取代 TMTC 轉介與專家決定。
// 所有分類、資格判定、劑量與檢核結果皆來自 js/engine（recommendDrTb / auditDrTbPrescription / drTbCourseEvent）；
// 本檔只負責輸入、驗證、呈現與動作。契約見 docs/mdr/DESIGN.md（§8 之裁定優先）。
import {
  h, icon, mount, Card, Alert, Button, CopyButton, PrintButton, ReportButton, Tabs, createStore, toast,
} from '../ui/index.js';
import { recommendDrTb, auditDrTbPrescription, drTbCourseEvent, DR_TMTC_NOTE } from '../engine/index.js';
import { buildForm, fromTreatment } from './drtb/form.js';
import { renderRecommendation, recommendationText, recommendationRuleIds, rowsFromOption, inputSummary, alertItem, normCite } from './drtb/result.js';
import { buildAuditInputs, renderAudit, auditText, auditRuleIds } from './drtb/audit.js';
import { buildEventInputs, renderEvent, eventText, eventRuleIds, TYPE_LABEL } from './drtb/events.js';
import { LimitsSection } from './drtb/limits.js';
import { AvailabilitySection } from './drtb/avail.js';

/* 本機保存（僅臨床條件與處方內容，不含任何個人識別資料）；clearAllData() 會一併清除。 */
const AUDIT_DEFAULT = { regimenId: 'auto', week: null, planned: null, bdqScheme: '', rows: [{ drug: '', doseMg: null, frequency: 'daily' }] };
const store = createStore({ tab: 'recommend', ageMode: 'years', patient: {}, dr: {}, audit: AUDIT_DEFAULT, event: {} }, { persistKey: 'drtb:v1' });

const TAB_LABEL = { recommend: '處方建議', audit: '處方檢核', event: '療程事件' };
const disclaimer = () => h('p.dr-disclaimer.small', icon('info'), '本頁結果是依台灣指引第七版（第十二、十三、六章）與 WHO 文件逐條比對的輔助資訊。抗藥性結核病的處方設計、調整與停藥應由 TMTC 團隊決定。');

export default {
  title: '抗藥性結核',
  lead: 'RMP 抗藥（RR／MDR／pre-XDR／XDR）結核病的處方選項、劑量、處方檢核與療程事件。每一項都標示依據的條文、來源（台灣指引或 WHO 補充）與但書，供 TMTC 專家與公衛檢核使用。',
  render(container, ctx) {
    const cleanups = [];
    let notice = null;

    /* 由「結核病處方」的 RR 轉介結果帶入：只帶兩邊定義相同的欄位；帶入後移除網址參數，避免重新整理時覆蓋修改。 */
    if (ctx.query.get('from') === 'treatment') {
      const pre = fromTreatment(ctx.state.get('patient') || {}, ctx.state.get('disease') || {});
      store.set({ patient: pre.patient, dr: pre.dr, ageMode: pre.patient.ageMonths != null ? 'months' : 'years' });
      notice = Alert({ level: 'info', code: 'DR_HANDOFF', title: '已帶入「結核病處方」頁的病人條件與已知藥敏', detail: ['請確認下方條件；未帶入的項目維持「未知」。', ...pre.notes] });
      try { history.replaceState(null, '', '#/drtb'); } catch { /* 不影響功能 */ }
    }
    const wantTab = ctx.query.get('tab');
    if (TAB_LABEL[wantTab]) store.set({ tab: wantTab });

    const form = buildForm({ ageMode: store.get('ageMode') });
    form.restore(store.get('patient') || {}, store.get('dr') || {});

    const tmtcBox = h('div.dr-tmtc', { dataset: { testid: 'tmtc' } });
    /* 提示文字為引擎的 DR_TMTC_NOTE；有結果時改用該結果的 tmtc（含出處）。 */
    const paintTmtc = (title, tmtc) => mount(tmtcBox, Alert({
      level: 'warning', code: 'DR_TMTC_REQUIRED', title: title || '抗藥性結核病個案應由 TMTC 團隊照護',
      detail: tmtc?.note || DR_TMTC_NOTE, cite: normCite(tmtc?.cite), source: 'TW',
    }, { headingLevel: 2 }));
    paintTmtc();

    const limits = LimitsSection();
    const avail = AvailabilitySection();
    const availLink = () => h('p.dr-limlink.no-print', Button('查看藥品可得性與取得管道', { icon: 'pill', small: true, onClick: () => avail.show(), dataset: { act: 'avail' } }));
    const limitsLink = (codes) => h('p.dr-limlink.no-print',
      Button(`查看限制與但書${codes?.length ? `（與本次結果相關 ${codes.length} 項）` : ''}`, { icon: 'warning', small: true, onClick: () => limits.show(!!codes?.length), dataset: { act: 'limits' } }));

    /* ───────── 共用：輸入狀態 ───────── */
    let first = true; let timer = null; const said = {};
    const say = (tab, msg, assertive) => { if (!msg) { said[tab] = ''; return; } if (first || tabs?.selected !== tab || said[tab] === msg) { said[tab] = msg; return; } said[tab] = msg; ctx.announce(msg, { assertive }); };
    let tabs = null;

    /** 表單狀態：{ bad:[Field], missing:[string], patient, dr }。格式有誤或缺必要欄位時三個分頁都不輸出結果。 */
    function inputs() {
      const bad = form.invalid();
      const r = form.read();
      return { ...r, bad };
    }
    function blocked(inp, what) {
      if (inp.bad.length) {
        return h('div.stack',
          Alert({ level: 'warning', title: '輸入有誤，結果暫停更新（不顯示任何劑量）', detail: inp.bad.map((f) => `${form.label(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) }),
          h('div.row.no-print', inp.bad.map((f) => Button(`前往「${form.label(f)}」`, { small: true, icon: 'arrow', onClick: () => form.focusField(f) }))));
      }
      if (inp.missing.length) {
        return h('div.tx-waiting', icon('info'), h('p', '請在「病人與抗藥性條件」輸入', h('strong', inp.missing.join('、')), `，即會自動產生${what}。其餘未填的條件一律以「未知」處理，不會當成正常。`));
      }
      return null;
    }
    const engineErrors = (res) => h('ul.alert-list', ((res.alerts || []).length ? res.alerts : [{ level: 'danger', code: 'INVALID_INPUT', title: '輸入資料不完整或不合理：未輸出任何劑量或處方', detail: (res.errors || []).map((e) => e.message) }]).map(alertItem));
    const screenText = (node) => { const c = node.cloneNode(true); c.querySelectorAll('button').forEach((b) => b.remove()); return [...c.querySelectorAll('p, li')].map((n) => n.textContent.trim()).filter(Boolean).join('\n') || '尚無結果'; };
    const invalidFields = (inp) => (inp.bad.length ? Object.fromEntries(inp.bad.map((f) => [form.label(f), f.input.value])) : undefined);
    const printHead = (tab, inp) => h('div.print-only.dr-print-head', h('p', h('strong', `抗藥性結核｜${TAB_LABEL[tab]}`)), inputSummary(inp.patient, inp.dr).map((t) => h('p', t)),
      h('p.dr-print-note', '列印範圍：只包含列印時畫面上已展開的處方、限制與可得性項目；未展開者只列標題。'));

    /* ───────── 分頁一：處方建議 ───────── */
    const recOut = h('div.dr-out', { dataset: { out: 'recommend' } });
    const openState = new Map();
    let rec = null; let recKey = null; let recInp = null;
    function recReport() {
      const inp = inputs();
      return {
        page: '抗藥性結核｜處方建議', path: '/drtb',
        headline: !rec ? '未輸出處方（輸入未完成或有誤）' : !rec.ok ? '未輸出處方' : `${rec.classification}；適用 ${rec.options.filter((o) => o.status === 'eligible').length} 個處方`,
        inputs: { function: 'recommendDrTb(patient, dr)', patient: recInp?.patient || inp.patient, dr: recInp?.dr || inp.dr, invalidFields: invalidFields(inp) },
        summary: rec ? recommendationText(rec, recInp) : screenText(recOut),
        ruleIds: rec ? (rec.ok ? recommendationRuleIds(rec) : (rec.trace || []).map((t) => t.ruleId)) : [],
      };
    }
    function useOption(o) {
      const rows = rowsFromOption(o);
      const st = { ...AUDIT_DEFAULT, regimenId: o.id, rows };
      store.set({ audit: st }); audit.set(st);
      tabs.select('audit'); runAudit(true);
      toast(`已帶入 ${o.name}（${rows.length} 項）`);
      ctx.announce(`已將 ${o.name} 的 ${rows.length} 項藥物帶入處方檢核。標示「擇一」的藥物只帶入每組第一個，請依實際處方修改。`);
      auditHeading.scrollIntoView({ block: 'start' }); auditHeading.focus({ preventScroll: true });
    }
    function runRecommend(inp) {
      const stop = blocked(inp, '處方建議');
      if (stop) {
        rec = null; recKey = null; recInp = null; limits.setRelevant(null); paintTmtc();
        mount(recOut, stop, h('div.tx-actions.no-print', ReportButton(recReport)), disclaimer());
        say('recommend', inp.bad.length ? `輸入有誤：${inp.bad.map(form.label).join('、')}，結果暫停更新` : '');
        return;
      }
      const key = JSON.stringify([inp.patient, inp.dr]);
      if (key === recKey) return;
      recKey = key; recInp = { patient: inp.patient, dr: inp.dr };
      rec = recommendDrTb(inp.patient, inp.dr);
      if (!rec.ok) {
        limits.setRelevant(null); paintTmtc();
        mount(recOut, h('div.stack', engineErrors(rec), h('div.tx-actions.no-print', ReportButton(recReport)), disclaimer()));
        say('recommend', `未輸出處方：${(rec.errors || []).map((e) => e.message).join('；')}`, true);
        return;
      }
      limits.setRelevant(rec.limitations);
      paintTmtc(rec.alerts.find((a) => a.code === 'DR_TMTC_REQUIRED')?.title, rec.tmtc);
      const actions = h('div.tx-actions.no-print', { role: 'group', 'aria-label': '處方建議動作' },
        PrintButton({ label: '列印處方建議' }),
        CopyButton(() => recommendationText(rec, recInp), { label: '複製文字' }),
        ReportButton(recReport));
      mount(recOut, printHead('recommend', inp), renderRecommendation(rec, { openState, onUse: useOption, actions, limitsLink: limitsLink(rec.limitations), availLink: availLink() }), disclaimer());
      const el = rec.options.filter((o) => o.status === 'eligible').length;
      say('recommend', `處方建議已更新：${rec.classification}，適用 ${el} 個處方${rec.preferred?.[0] ? `，建議順序第一為 ${rec.options.find((o) => o.id === rec.preferred[0])?.name}` : ''}`);
    }

    /* ───────── 分頁二：處方檢核 ───────── */
    const auditOut = h('div.dr-out', { dataset: { out: 'audit' } });
    const auditHeading = h('h3.dr-tab-h', { tabindex: '-1' }, '處方檢核：逐項比對醫師處方');
    let aud = null; let audKey = null; let audIn = null;
    const audit = buildAuditInputs(store.get('audit') || AUDIT_DEFAULT, () => schedule());
    function auditReport() {
      const inp = inputs(); const a = audit.read();
      return {
        page: '抗藥性結核｜處方檢核', path: '/drtb',
        headline: !aud ? '未檢核（輸入未完成或有誤）' : !aud.ok ? '未能檢核' : `${aud.verdictLabel}（${aud.matchedRegimen?.name || ''}）`,
        inputs: { function: 'auditDrTbPrescription(patient, dr, rx)', patient: audIn?.patient || inp.patient, dr: audIn?.dr || inp.dr, rx: audIn?.rx || a.rx || a.state, invalidFields: invalidFields(inp) },
        summary: aud && audIn ? auditText(aud, audIn.rx) : screenText(auditOut),
        ruleIds: aud ? (aud.ok ? auditRuleIds(aud) : (aud.trace || []).map((t) => t.ruleId)) : [],
      };
    }
    function runAudit(force) {
      const inp = inputs(); const a = audit.read();
      store.set({ audit: a.state });
      const badA = audit.invalid();
      const stop = blocked(inp, '檢核結果');
      const foot = () => [h('div.tx-actions.no-print', ReportButton(auditReport)), disclaimer()];
      if (stop || badA.length || !a.rx) {
        aud = null; audKey = null; audIn = null;
        mount(auditOut, stop || (badA.length
          ? Alert({ level: 'warning', title: '輸入有誤，檢核暫停', detail: badA.map((f) => `${audit.label(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) })
          : h('div.tx-waiting', icon('info'), h('p', '請輸入', h('strong', a.incomplete.join('、')), '，即會自動檢核。也可以在「處方建議」分頁按「帶入此處方到處方檢核」。'))), foot());
        return;
      }
      const key = JSON.stringify([inp.patient, inp.dr, a.rx]);
      if (key === audKey && !force) return;
      audKey = key; audIn = { patient: inp.patient, dr: inp.dr, rx: a.rx };
      aud = auditDrTbPrescription(inp.patient, inp.dr, a.rx);
      if (!aud.ok) { mount(auditOut, h('div.stack', engineErrors(aud)), foot()); say('audit', `未能檢核：${(aud.errors || []).map((e) => e.message).join('；')}`, true); return; }
      mount(auditOut, printHead('audit', inp),
        renderAudit(aud),
        h('div.tx-actions.no-print', { role: 'group', 'aria-label': '處方檢核動作' }, PrintButton({ label: '列印檢核結果' }), CopyButton(() => auditText(aud, audIn.rx), { label: '複製文字' }), ReportButton(auditReport)),
        h('div.dr-links.no-print', limitsLink(aud.limitations), availLink()), disclaimer());
      say('audit', `檢核結果：${aud.verdictLabel}。${aud.verdictQualifier}`);
    }

    /* ───────── 分頁三：療程事件 ───────── */
    const eventOut = h('div.dr-out', { dataset: { out: 'event' } });
    let evr = null; let evKey = null; let evIn = null;
    const ev = buildEventInputs(store.get('event') || {}, () => schedule());
    function eventReport() {
      const inp = inputs(); const e = ev.read();
      return {
        page: '抗藥性結核｜療程事件', path: '/drtb',
        headline: !evr ? '未判定（輸入未完成或有誤）' : !evr.ok ? '未能判定' : `${evr.outcomeLabel}：${TYPE_LABEL[evr.type] || evr.type}`,
        inputs: { function: 'drTbCourseEvent(patient, dr, event)', patient: evIn?.patient || inp.patient, dr: evIn?.dr || inp.dr, event: evIn?.event || e.event || e.state, invalidFields: invalidFields(inp) },
        summary: evr && evIn ? eventText(evr, evIn.event) : screenText(eventOut),
        ruleIds: evr ? (evr.ok ? eventRuleIds(evr) : (evr.trace || []).map((t) => t.ruleId)) : [],
      };
    }
    function runEvent() {
      const inp = inputs(); const e = ev.read();
      store.set({ event: e.state });
      const badE = ev.invalid();
      const stop = blocked(inp, '療程事件的判定');
      const foot = () => [h('div.tx-actions.no-print', ReportButton(eventReport)), disclaimer()];
      if (stop || badE.length || !e.event) {
        evr = null; evKey = null; evIn = null;
        mount(eventOut, stop || (badE.length
          ? Alert({ level: 'warning', title: '輸入有誤，判定暫停', detail: badE.map((f) => `${ev.label(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) })
          : h('div.tx-waiting', icon('info'), h('p', '請選擇或輸入', h('strong', e.incomplete.join('、')), '。只有台灣指引或 WHO 有明文的情況才會判定；其餘回覆「指引未規定」。'))), foot());
        return;
      }
      const key = JSON.stringify([inp.patient, inp.dr, e.event]);
      if (key === evKey) return;
      evKey = key; evIn = { patient: inp.patient, dr: inp.dr, event: e.event };
      evr = drTbCourseEvent(inp.patient, inp.dr, e.event);
      if (!evr.ok) { mount(eventOut, h('div.stack', engineErrors(evr)), foot()); say('event', `未能判定：${(evr.errors || []).map((x) => x.message).join('；')}`, true); return; }
      mount(eventOut, printHead('event', inp),
        renderEvent(evr),
        h('div.tx-actions.no-print', { role: 'group', 'aria-label': '療程事件動作' }, PrintButton({ label: '列印' }), CopyButton(() => eventText(evr, evIn.event), { label: '複製文字' }), ReportButton(eventReport)),
        h('div.dr-links.no-print', limitsLink(null), availLink()), disclaimer());
      say('event', `療程事件判定：${evr.outcomeLabel}。${evr.title}`);
    }

    /* ───────── 執行與版面 ───────── */
    function run() {
      clearTimeout(timer);
      const inp = inputs();
      if (!inp.bad.length) store.set({ patient: inp.patient, dr: inp.dr, ageMode: inp.ageMode });
      runRecommend(inp); runAudit(); runEvent();
      first = false; sweepSoon();
    }
    const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 300); };
    cleanups.push(() => clearTimeout(timer));
    /* 列印：只印畫面上已展開的處方卡與清單分組（15 個處方全部展開會超過百頁）。
       全站的 beforeprint 會把所有 <details> 打開，所以平時就把「目前展開」記在 class 上（列印期間不更新），列印樣式據此只留標題。 */
    const PRINT_SCOPED = '.dr-opt, .dr-lim-group, .dr-avail-details, .dr-access';
    let printing = false; let sweepTimer = null;
    const sweepOpen = () => { if (!printing) container.querySelectorAll(PRINT_SCOPED).forEach((d) => d.classList.toggle('dr-user-open', d.open)); };
    const sweepSoon = () => { clearTimeout(sweepTimer); sweepTimer = setTimeout(sweepOpen, 0); };
    const onBeforePrint = () => { printing = true; };
    const onAfterPrint = () => { setTimeout(() => { printing = false; sweepOpen(); }, 250); };
    window.addEventListener('beforeprint', onBeforePrint, true); window.addEventListener('afterprint', onAfterPrint);
    for (const t of ['toggle', 'click', 'input', 'change']) container.addEventListener(t, sweepSoon, true);
    cleanups.push(() => { clearTimeout(sweepTimer); window.removeEventListener('beforeprint', onBeforePrint, true); window.removeEventListener('afterprint', onAfterPrint); });
    form.el.addEventListener('input', () => { form.sync(); schedule(); });
    form.el.addEventListener('change', () => { form.sync(); schedule(); });

    tabs = Tabs({
      label: '抗藥性結核功能', selected: store.get('tab'),
      onChange: (id) => { store.set({ tab: id }); },
      tabs: [
        { id: 'recommend', label: TAB_LABEL.recommend, content: h('div.stack.dr-panel', h('h3.sr-only', '處方建議'), recOut) },
        { id: 'audit', label: TAB_LABEL.audit, content: h('div.stack.dr-panel', auditHeading,
          h('p.dr-note', '把醫師開立的處方逐項輸入，與該處方在此病人條件下的建議劑量、頻率、有效藥數與排除條件比對。病人與藥敏條件沿用「病人與抗藥性條件」。'),
          h('div.dr-inputs.no-print', audit.el), auditOut) },
        { id: 'event', label: TAB_LABEL.event, content: h('div.stack.dr-panel', h('h3.dr-tab-h', '療程事件：治療中發生的狀況'),
          h('p.dr-note', '選擇目前的處方與發生的事件，查詢台灣指引或 WHO 是否有明文規定。'),
          h('div.dr-inputs.no-print', ev.el), eventOut) },
      ],
    });
    tabs.el.classList.add('dr-tabs');
    // 三個分頁的內容一開始就建立（Tabs 預設延遲建立未選取的分頁），列印與「帶入此處方」才不會落空。
    const current = tabs.selected; ['recommend', 'audit', 'event'].forEach((id) => { if (id !== current) tabs.select(id); }); tabs.select(current); store.set({ tab: current });

    const resultHeading = h('h2#dr-result-h.card-title', { tabindex: '-1' }, '結果');
    const jump = Button('查看結果', { icon: 'arrow', small: true, onClick: () => { resultHeading.scrollIntoView({ block: 'start' }); resultHeading.focus({ preventScroll: true }); } });
    const resetBtn = Button('重設表單', { icon: 'trash', small: true, variant: 'ghost', dataset: { act: 'reset' }, onClick: () => {
      form.reset(); store.reset(); audit.set(AUDIT_DEFAULT); ev.set({}); openState.clear(); recKey = null; audKey = null; evKey = null;
      tabs.select('recommend'); run(); ctx.announce('已重設表單'); form.F.ageYears.focus();
    } });

    container.append(
      h('div.stack-lg.dr',
        tmtcBox,
        notice ? h('div.dr-handoff', { dataset: { testid: 'handoff' } }, notice) : null,
        h('div.dr-layout',
          Card({ title: '病人與抗藥性條件', icon: 'doctor', class: 'dr-form-card no-print' },
            h('p.tx-privacy.small', icon('lock'), '請勿輸入姓名、病歷號等個人識別資料；條件僅存於本機瀏覽器，可由選單「清除資料」刪除。'),
            h('div.dr-jump', jump),
            form.el,
            h('div.tx-form-foot', resetBtn)),
          h('section.card.dr-result-card', { 'aria-labelledby': 'dr-result-h' },
            h('div.card-head', h('span.card-icon', { 'aria-hidden': 'true' }, icon('pill')), resultHeading),
            tabs.el)),
        limits.el,
        avail.el));
    run();
    return () => cleanups.forEach((fn) => fn());
  },
};
