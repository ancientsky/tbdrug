// 中斷與例外（#/interruption）：活動性結核病服藥中斷的處理判定（engine assessInterruption）。
// 臺灣指引結論為主要建議；engine 標示 source:'ATS' 的內容只放在獨立的「補充參考（非台灣指引）」區塊。
//
// 可由網址帶入（「療程與行事曆」的「評估此中斷」使用）：
//   #/interruption?phase=intensive|continuation&from=YYYY-MM-DD&resume=YYYY-MM-DD   （或 days=<連續中斷天數>）
//                 &taken=<本階段已服劑次>&planned=<本階段應服劑次>&phaseStart=YYYY-MM-DD
//                 &cum=<累計中斷天數>&before=<中斷前已治療天數>&smear=pos|neg|unknown&rpoB=sensitive|resistant|not_done
// 「套用到排程」會寫入 appState.schedule（格式見 js/views/schedule.js 檔頭）：
//   - 可接續：附加 pendingInterruptions:[{from, to}]（to＝恢復服藥日前一天）
//   - 重新開始／失落再治：以恢復服藥日為 startDate 重新帶入一份處方（source:'中斷與例外'）
import {
  h, icon, mount, Card, Alert, AlertList, Badge, Button, CiteChip, DecisionTrace, KeyValue, toast, createStore,
  numberField, dateField, radioGroup, checkboxGroup, segmented, formGrid, formSection,
} from '../ui/index.js';
import * as E from '../engine/index.js';
import { debounce, todayIso, zhDate, shortDate, RuleAlert, RuleAlertList } from './schedule/common.js';

const DEFAULTS = {
  phase: 'intensive', mode: 'dates', from: '', resume: '', days: null, cum: null, taken: null, planned: 60,
  phaseStart: '', before: null, smear: 'unknown', rpoB: 'not_done', flags: [],
};
const S = createStore(DEFAULTS, { persistKey: 'interruption-view:v1' });

const ACTION_TONE = { continue: 'success', test_then_continue: 'warning', refer_dr: 'danger', reevaluate_retreatment: 'danger', restart: 'warning' };
const ACTION_ICON = { success: 'success', warning: 'warning', danger: 'danger', info: 'info' };
const CLASS_LABEL = { loss_to_follow_up: '連續中斷 ≥ 2 個月：失落', interruption_lt_2_months: '中斷少於 2 個月' };
const SUPP_LABEL = { continue: '接續', restart: '重新開始', may_stop: '可能不需額外治療' };

const d = (iso, n) => E.addDays(iso, n);
const EXAMPLES = [
  { id: 'short5', label: '加強期中斷 5 天（rpoB 未驗）', v: { phase: 'intensive', mode: 'days', days: 5, cum: 5, taken: 20, planned: 60, phaseStart: '', before: 20, smear: 'pos', rpoB: 'not_done', from: '', resume: '', flags: [] } },
  { id: 'int10', label: '加強期中斷 10 天（rpoB 敏感）', v: { phase: 'intensive', mode: 'dates', from: '2026-10-20', resume: '2026-10-30', cum: null, taken: 25, planned: 60, phaseStart: '2026-09-25', before: 25, smear: 'pos', rpoB: 'sensitive' } },
  { id: 'cont6w', label: '持續期中斷 6 週（rpoB 未驗）', v: { phase: 'continuation', mode: 'days', days: 42, cum: 42, taken: 50, planned: 120, phaseStart: '', before: 110, smear: 'pos', rpoB: 'not_done', from: '', resume: '' } },
  { id: 'ltfu', label: '中斷 ≥ 2 個月（失落再治）', v: { phase: 'intensive', mode: 'dates', from: '2026-08-01', resume: '2026-10-15', cum: null, taken: 40, planned: 60, phaseStart: '2026-06-22', before: 40, smear: 'pos', rpoB: 'not_done' } },
  { id: 'lt4w', label: '治療未滿 4 週即中斷 2 個月', v: { phase: 'intensive', mode: 'days', days: 65, cum: 65, taken: 20, planned: 60, phaseStart: '', before: 20, smear: 'unknown', rpoB: 'not_done', from: '', resume: '' } },
  { id: 'rr', label: '中斷 3 週後 rpoB 抗藥', v: { phase: 'continuation', mode: 'days', days: 21, cum: 21, taken: 30, planned: 120, phaseStart: '', before: 90, smear: 'pos', rpoB: 'resistant', from: '', resume: '' } },
];

function fromQuery(q) {
  const out = {};
  const int = (k) => { const n = Number(q.get(k)); return q.has(k) && Number.isInteger(n) ? n : undefined; };
  if (['intensive', 'continuation'].includes(q.get('phase'))) out.phase = q.get('phase');
  if (E.isIsoDate(q.get('from')) && E.isIsoDate(q.get('resume'))) Object.assign(out, { mode: 'dates', from: q.get('from'), resume: q.get('resume') });
  else if (int('days') != null) Object.assign(out, { mode: 'days', days: int('days') });
  if (int('taken') != null) out.taken = int('taken');
  if (int('planned') != null) out.planned = int('planned');
  if (int('cum') != null) out.cum = int('cum');
  if (int('before') != null) out.before = int('before');
  if (E.isIsoDate(q.get('phaseStart'))) out.phaseStart = q.get('phaseStart');
  if (['pos', 'neg', 'unknown'].includes(q.get('smear'))) out.smear = q.get('smear');
  if (['sensitive', 'resistant', 'not_done'].includes(q.get('rpoB'))) out.rpoB = q.get('rpoB');
  const fl = (q.get('flags') || '').split(',').filter((x) => ['retreatment', 'poorResponse', 'suspectedResistance'].includes(x));
  if (fl.length) out.flags = fl;
  if (Object.keys(out).length && out.before == null && out.phaseStart && out.from) out.before = Math.max(0, E.diffDays(out.phaseStart, out.from));
  if (Object.keys(out).length && out.cum == null) out.cum = null;
  return out;
}

export default {
  title: '中斷與例外',
  lead: '病人中斷服藥後：可否接續原處方、是否須重新開始或依再治評估，以及需要補做的檢查。',
  render(container, ctx) {
    const fromUrl = fromQuery(ctx.query);
    const m = { ...DEFAULTS, ...S.get(), ...fromUrl };
    const formHost = h('div.ir-form.stack');
    const resultHost = h('div.ir-result.stack');
    let F = {}; let lastSay = null; let first = true;
    const recompute = debounce(compute, 220);

    /* ───────── 表單 ───────── */
    function buildForm(focusName) {
      F = {};
      F.phase = segmented({ label: '中斷發生於', name: 'phase', value: m.phase, options: [{ value: 'intensive', label: '加強期' }, { value: 'continuation', label: '持續期' }] });
      F.phase.on((v) => { const prevDefault = m.phase === 'intensive' ? 60 : 120; if (F.planned.value === prevDefault) F.planned.value = v === 'intensive' ? 60 : 120; m.phase = v; recompute.run(); });
      F.mode = segmented({ label: '中斷期間的輸入方式', name: 'mode', value: m.mode, options: [{ value: 'dates', label: '輸入日期' }, { value: 'days', label: '只知天數' }] });
      F.mode.on((v) => { pull(); m.mode = v; buildForm('mode'); recompute.run(); });
      const period = [];
      if (m.mode === 'dates') {
        F.from = dateField({ label: '第一天未服藥', name: 'from', value: m.from, required: true });
        F.resume = dateField({ label: '恢復（或預計恢復）服藥日', name: 'resume', value: m.resume, required: true, hint: '連續中斷天數＝恢復日 − 第一天未服藥', validate: (v) => (F.from?.value && v <= F.from.value ? '恢復服藥日必須晚於第一天未服藥' : null) });
        period.push(F.from, F.resume);
      } else {
        F.days = numberField({ label: '連續中斷天數', name: 'days', unit: '天', integer: true, min: 1, max: 3650, value: m.days, required: true });
        period.push(F.days);
      }
      F.cum = numberField({ label: '本療程累計中斷天數（選填）', name: 'cum', unit: '天', integer: true, min: 1, max: 3650, value: m.cum, hint: '含本次；未填時以本次連續天數計', validate: (v) => (v != null && v < consecutive() ? '累計天數不可少於本次連續中斷天數' : null) });
      F.taken = numberField({ label: '本階段已服劑次', name: 'taken', unit: '劑', integer: true, min: 0, max: 1000, value: m.taken, required: true, validate: (v) => (F.planned?.value != null && v > F.planned.value ? '已服劑次不可超過本階段應服劑次' : null) });
      F.planned = numberField({ label: '本階段應服劑次', name: 'planned', unit: '劑', integer: true, min: 1, max: 1000, value: m.planned, required: true, hint: '每日服藥：加強期 2 個月＝60、持續期 4 個月＝120' });
      F.phaseStart = dateField({ label: '本階段開始日（選填）', name: 'phaseStart', value: m.phaseStart, hint: '用於推算能否在建議時限內補完（補充參考）' });
      F.before = numberField({ label: '中斷前已接受治療天數（選填）', name: 'before', unit: '天', integer: true, min: 0, max: 3650, value: m.before, hint: '中斷 ≥ 2 個月時判斷是否仍屬新病人（未滿 4 週）' });
      F.smear = radioGroup({ label: '治療前痰塗片', name: 'smear', value: m.smear, options: [{ value: 'pos', label: '陽性' }, { value: 'neg', label: '陰性' }, { value: 'unknown', label: '不明' }] });
      F.flags = checkboxGroup({ label: '其他情況（影響是否須先驗 rpoB）', name: 'flags', value: m.flags || [], vertical: true, options: [
        { value: 'retreatment', label: '再治病人', description: '復發、失落後再治、失敗後再治等' },
        { value: 'poorResponse', label: '治療反應不佳' },
        { value: 'suspectedResistance', label: '懷疑抗藥' }] });
      F.rpoB = radioGroup({ label: 'RMP（rpoB）抗藥基因檢測', name: 'rpoB', value: m.rpoB, vertical: true, options: [
        { value: 'not_done', label: '尚未檢測／結果未出' }, { value: 'sensitive', label: '敏感' }, { value: 'resistant', label: '抗藥', description: '依第十二章處理並轉介' }] });
      Object.values(F).forEach((f) => { if (f !== F.mode && f !== F.phase) f.on(() => recompute.run()); });
      mount(formHost,
        formSection('中斷情形', F.phase, F.mode, formGrid(...period, F.cum)),
        formSection('本階段服藥進度', formGrid(F.taken, F.planned, F.phaseStart, F.before)),
        formSection('檢驗結果與病人情況', F.smear, F.rpoB, F.flags));
      if (focusName) formHost.querySelector(`[name="${focusName}"]:checked, [name="${focusName}"]`)?.focus();
    }

    function consecutive() {
      if (m.mode === 'dates') return F.from?.value && F.resume?.value ? E.diffDays(F.from.value, F.resume.value) : 0;
      return F.days?.value || 0;
    }
    function pull() {
      Object.entries(F).forEach(([k, f]) => { m[k] = f.value; });
      S.set({ ...m });
    }
    const fieldLabel = (f) => (f.el.querySelector('.field-label')?.textContent || f.name || '').replace(/＊/g, '').trim();

    /* ───────── 計算 ───────── */
    function compute() {
      pull();
      const empty = (f) => f.value == null || f.value === '';
      const required = [F.from, F.resume, F.days, F.taken, F.planned].filter(Boolean);
      const missing = required.filter((f) => empty(f) && !f.input.getAttribute('aria-invalid'));
      const bad = Object.values(F).filter((f) => !missing.includes(f) && !f.validate());
      if (missing.length && !bad.length) {
        mount(resultHost, h('div.ir-waiting', icon('info'), h('div',
          h('p', '請輸入：', h('strong', missing.map(fieldLabel).join('、')), '，判定會即時顯示。'),
          h('p.small.muted', '或從上方「範例情境」載入一個情境試試。'))));
        return;
      }
      if (bad.length) {
        mount(resultHost, RuleAlert({ level: 'warning', title: '輸入有誤，判定暫停更新', detail: bad.map((f) => `${fieldLabel(f)}：${f.el.querySelector('.field-error')?.textContent || '格式不正確'}`) }),
          h('div.row', bad.slice(0, 4).map((f) => Button(`前往「${fieldLabel(f)}」`, { small: true, icon: 'arrow', onClick: () => f.focus() }))));
        say(`輸入有誤：${bad.map(fieldLabel).join('、')}`);
        return;
      }
      const days = consecutive();
      const input = {
        phase: m.phase, consecutiveDays: days, dosesTakenInPhase: m.taken, dosesPlannedInPhase: m.planned,
        rpoB: m.rpoB,
        ...(m.cum != null ? { cumulativeMissedDays: m.cum } : {}),
        ...(m.before != null ? { daysTreatedBefore: m.before } : {}),
        ...(m.smear !== 'unknown' ? { initialSmearPositive: m.smear === 'pos' } : {}),
        ...(E.isIsoDate(m.phaseStart) ? { phaseStartDate: m.phaseStart } : {}),
        ...(m.mode === 'dates' ? { resumeDate: m.resume } : {}),
        retreatment: (m.flags || []).includes('retreatment'), poorResponse: (m.flags || []).includes('poorResponse'), suspectedResistance: (m.flags || []).includes('suspectedResistance'),
      };
      const r = E.assessInterruption(input);
      if (!r.ok) { mount(resultHost, RuleAlertList(r.alerts)); say('無法判定，請檢查輸入'); return; }
      render(r, input);
      say(`臺灣指引結論：${r.actionLabel}`);
    }
    function say(s) { if (first) { first = false; lastSay = s; return; } if (s !== lastSay) { lastSay = s; ctx.announce(s); } }

    /* ───────── 呈現 ───────── */
    function render(r, input) {
      const tone = ACTION_TONE[r.action] || 'info';
      const twAlerts = r.alerts.filter((a) => (a.source === 'TW' || !a.source) && a.detail !== r.taiwan.detail);
      const atsAlerts = r.alerts.filter((a) => a.source && a.source !== 'TW');
      const range = m.mode === 'dates' ? { from: m.from, to: d(m.resume, -1) } : null;

      const verdict = h('section.ir-verdict', { class: `tone-${tone}`, 'aria-labelledby': 'ir-verdict-h' },
        h('span.ir-verdict-ico', { 'aria-hidden': 'true' }, icon(ACTION_ICON[tone])),
        h('div.ir-verdict-body',
          h('p.ir-kicker', r.taiwan.source === 'TOOL' ? Badge('本工具慣例（非指引條文）', 'accent', 'info') : Badge('台灣指引', 'primary', 'book'), Badge(CLASS_LABEL[r.classification] || r.classification, r.classification === 'loss_to_follow_up' ? 'danger' : 'info', 'pause')),
          h('h3#ir-verdict-h.ir-verdict-label', r.taiwan.label),
          h('p.ir-verdict-detail', r.taiwan.detail),
          h('div.ir-cites', CiteChip(r.taiwan.cite, r.taiwan.source || 'TW'))));

      const facts = KeyValue([
        ['連續中斷', `${r.consecutiveDays} 天${range ? `（${shortDate(range.from)}–${shortDate(range.to)}）` : ''}`],
        ['累計中斷', `${r.cumulativeMissedDays} 天`],
        ['本階段完成', `${r.percentOfPhaseCompleted}%（${input.dosesTakenInPhase} / ${input.dosesPlannedInPhase} 劑）`],
        ['本階段剩餘', `${r.remainingDosesInPhase} 劑`],
      ]);

      // 接續時的本階段完成日（engine buildSchedule：自恢復日起每日服用剩餘劑次）
      let projection = null;
      if (['continue', 'test_then_continue'].includes(r.action) && m.mode === 'dates' && r.remainingDosesInPhase > 0) {
        const s = E.buildSchedule({ startDate: m.resume, phases: [{ id: input.phase, label: input.phase === 'intensive' ? '加強期' : '持續期', doses: r.remainingDosesInPhase }] });
        if (s.ok) projection = h('p.ir-proj', icon('calendar'), h('span', '若自 ', h('strong', zhDate(m.resume)), ` 起每日服藥不再中斷，本階段剩餘 ${r.remainingDosesInPhase} 劑預計於 `, h('strong', { dataset: { iso: s.endDate } }, zhDate(s.endDate)), ' 完成。'));
      }

      const tests = r.requiredTests.length
        ? h('ul.ir-tests', r.requiredTests.map((t) => h('li', icon('check'), h('span', t))))
        : h('p.muted', '本情境無額外必要檢查；仍依常規追蹤（見「療程與行事曆」）。');

      const sp = r.supplementary;
      const notice = sp?.notice || '';
      const supp = sp || atsAlerts.length ? h('section.ir-supp', { 'aria-labelledby': 'ir-supp-h' },
        h('div.ir-supp-head',
          h('h2#ir-supp-h', '補充參考（非台灣指引）'),
          h('div.ir-cites', CiteChip(null, 'ATS'), sp?.verification === 'unverified_against_source' ? Badge('未逐字對照原文', 'warning', 'warning') : null)),
        sp && (sp.verification || notice || sp.reference) ? h('div.ir-supp-verify', { role: 'note', 'aria-label': '補充參考之來源與查核狀態' },
          h('p.ir-supp-vtitle', icon('warning'), sp.verification === 'unverified_against_source' ? '本段內容未能逐字對照原文，使用前請查閱原始文獻' : '來源說明'),
          notice ? h('p', notice) : null,
          sp.reference ? h('p.ir-supp-ref', h('span.ir-supp-k', '原始文獻：'), sp.reference.citation, sp.reference.table ? `（${sp.reference.table}）` : '',
            sp.reference.doi ? [' ', h('span.nowrap', `doi:${sp.reference.doi}`)] : null) : null) : null,
        h('p.ir-supp-note', icon('info'), '臺灣指引未訂逐劑補服細則；以下僅供臨床判斷參考。'),
        suppExtras(sp),
        sp ? h('p.ir-supp-line', h('span.ir-supp-k', 'ATS/CDC/IDSA 2016 的作法：'), Badge(SUPP_LABEL[sp.action] || sp.action, 'accent'), h('strong', sp.label)) : null,
        sp?.requiredTests?.length ? [h('h3.ir-sub', 'ATS 另建議的檢查'), h('ul.ir-tests', sp.requiredTests.map((t) => h('li', icon('check'), h('span', t))))] : null,
        h('ul.alert-list', atsAlerts.map((a) => h('li', RuleAlert({ ...a, detail: notice && typeof a.detail === 'string' ? a.detail.replace(notice, '').trim() : a.detail, cite: a.cite }, { headingLevel: 3 })))),
        h('p.small.muted', '不作為本工具的主要建議；與臺灣指引不同時，以臺灣指引及診治醫師判斷為準，必要時提出病例審查。')) : null;

      mount(resultHost,
        Card({ title: '處理判定', icon: 'pause', tone: 'primary', class: 'ir-card' },
          verdict, facts, projection,
          h('h3.ir-sub', '需要的檢查與追蹤'), tests,
          twAlerts.length ? [h('h3.ir-sub', '提示'), RuleAlertList(twAlerts)] : null,
          applyBlock(r, range),
          DecisionTrace(r.trace, { title: '判定決策邏輯' })),
        supp,
        Card({ tone: 'sunken', class: 'ir-ltbi' }, h('p', icon('shield'), ' 潛伏結核感染（LTBI）治療中斷：完治期限內能否接續、何時須重啟，請用 ', h('a', { href: '#/ltbi' }, '潛伏結核感染 › 中斷與接續'), '。')));
    }

    /** engine 日後在 supplementary 新增的說明欄位（如「未經原文核對」notice）一律顯示，不吞掉。 */
    function suppExtras(sp) {
      if (!sp) return null;
      const KNOWN = new Set(['action', 'label', 'detail', 'note', 'source', 'cite', 'verification', 'notice', 'reference', 'requiredTests']);
      const extra = Object.entries(sp).filter(([k, v]) => !KNOWN.has(k) && v != null && v !== false && (typeof v === 'string' || v === true || (typeof v === 'object' && (v.title || v.detail || v.message))));
      if (!extra.length) return null;
      return extra.map(([k, v]) => RuleAlert({
        level: 'warning', code: `SUPP_${k.toUpperCase()}`, source: 'ATS',
        title: typeof v === 'object' ? (v.title || '補充參考注意事項') : (k === 'unverified' || v === true ? '尚未與原始文獻逐字核對' : '補充參考注意事項'),
        detail: typeof v === 'object' ? (v.detail || v.message || '') : (v === true ? '此補充參考內容尚未與 ATS/CDC/IDSA 原文核對，引用前請自行確認。' : v),
      }, { headingLevel: 3 }));
    }

    function applyBlock(r, range) {
      const note = h('p.small.muted');
      let btn = null;
      if (r.action === 'refer_dr') {
        note.textContent = 'RMP 抗藥：原處方不可繼續，排程由抗藥性結核病醫療照護體系（TMTC）另訂，故不提供套用。';
      } else if (r.action === 'continue' || r.action === 'test_then_continue') {
        if (range) {
          btn = Button('把此中斷加入療程排程', { icon: 'calendar', variant: 'primary', onClick: () => {
            const cur = ctx.state.get('schedule') || {};
            const pend = [...(cur.pendingInterruptions || []), { from: range.from, to: range.to }];
            ctx.state.set({ schedule: { ...cur, pendingInterruptions: pend } });
            toast('已加入中斷期間，前往療程與行事曆'); ctx.navigate('/schedule');
          } });
          note.textContent = `將 ${shortDate(range.from)}–${shortDate(range.to)} 標記為未服藥，漏服劑次補在療程最後並重算完成日與提醒。${r.action === 'test_then_continue' ? '請先確認 rpoB 結果為敏感。' : ''}`;
        } else note.textContent = '要套用到排程，請改用「輸入日期」提供中斷的起訖日。';
      } else {
        const retreat = r.action === 'reevaluate_retreatment';
        const start = m.mode === 'dates' ? m.resume : todayIso();
        btn = Button(retreat ? '以再治處方重新排程' : '以完整療程重新排程', { icon: 'calendar', variant: 'primary', onClick: () => {
          const cur = ctx.state.get('schedule') || {};
          const keep = !retreat && (cur.regimen || cur.phases) && cur.source !== 'ltbi' && (cur.kind || 'tb') === 'tb';
          const next = keep
            ? { ...cur, kind: 'tb', phases: cur.source === 'treatment' ? undefined : cur.phases, pendingInterruptions: undefined, interruptions: [], startDate: start, source: 'interruption', at: Date.now() }
            : retreat
              ? { kind: 'tb', source: 'interruption', title: '再治：全程 HRZE 6–9 個月（DST 未知）', phases: [{ id: 'full', label: '全程', months: 6, drugs: ['INH', 'RMP', 'PZA', 'EMB'] }], startDate: start, interruptions: [], at: Date.now() }
              : { kind: 'tb', source: 'interruption', title: '2HRZE / 4HR(E) 完整療程', phases: [{ id: 'intensive', label: '加強期', months: 2, drugs: ['INH', 'RMP', 'PZA', 'EMB'] }, { id: 'continuation', label: '持續期', months: 4, drugs: ['INH', 'RMP', 'EMB'] }], startDate: start, interruptions: [], at: Date.now() };
          delete next.pendingInterruptions;
          ctx.state.set({ schedule: next });
          toast('已帶入新的療程，前往療程與行事曆'); ctx.navigate('/schedule');
        } });
        note.textContent = `自 ${shortDate(start)}${m.mode === 'dates' ? '（恢復服藥日）' : '（今天）'}起${retreat ? '帶入全程 HRZE 6 個月（可延長至 9 個月；取得 DST 後依 4.5 調整）' : '重新排定完整療程'}；請先完成上列檢查。`;
      }
      return h('div.ir-apply', h('h3.ir-sub', '套用到療程排程'), btn, note);
    }

    /* ───────── 範例與組裝 ───────── */
    const examples = h('div.ir-examples', h('h2.ir-ex-title', icon('learn'), '範例情境'),
      h('ul.ir-ex-list', EXAMPLES.map((ex) => h('li', Button(ex.label, { small: true, onClick: () => {
        Object.assign(m, DEFAULTS, ex.v); S.set({ ...m }); buildForm(); compute();
        ctx.announce(`已載入範例：${ex.label}。${lastSay || ''}`);
        // 捲到結果卡片頂端（html 的 scroll-padding-top 會避開固定頂欄），不讓表單控制項半遮在頂欄下
        resultHost.querySelector('.ir-card')?.scrollIntoView({ block: 'start' });
      } })))));

    container.append(h('div.ir.stack-lg',
      Object.keys(fromUrl).length ? RuleAlert({ level: 'info', title: '已帶入療程排程中的中斷資料', detail: '請補上 rpoB 檢測與治療前痰塗片結果，判定會即時更新。' }) : null,
      examples,
      h('div.split',
        Card({ title: '輸入', icon: 'diagnosis', class: 'ir-setup' }, formHost),
        h('div.sticky.ir-side', resultHost))));
    buildForm();
    formHost.addEventListener('input', () => recompute.run());
    compute();
    return () => { recompute.cancel(); };
  },
};
