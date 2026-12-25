// 行事曆匯出：以 engine 的 scheduleToEvents／followUpsToEvents／buildIcs 產生 .ics，kit downloadFile 下載；
// 另提供 googleCalendarUrl 的「加入 Google 日曆」連結、匯出前預覽與匯入教學。
import {
  h, icon, mount, Card, Alert, AlertList, Badge, Button, Disclosure, DecisionTrace, downloadFile, toast,
  checkboxGroup, selectField, textField, toggle, formGrid, formSection, fmt,
} from '../../ui/index.js';
import { RuleAlert, RuleAlertList } from './common.js';
import { scheduleToEvents, followUpsToEvents, buildIcs, googleCalendarUrl, expandEventDates } from '../../engine/index.js';

const DAY_ZH = { SU: '日', MO: '一', TU: '二', WE: '三', TH: '四', FR: '五', SA: '六' };
const ALARMS = [
  { value: 'none', label: '不另設提醒' }, { value: 0, label: '準時提醒' }, { value: 10, label: '提前 10 分鐘' },
  { value: 30, label: '提前 30 分鐘' }, { value: 60, label: '提前 1 小時' },
];
const FU_ALARMS = [{ value: 'none', label: '不另設提醒' }, { value: 360, label: '前一天 18:00 提醒' }, { value: 900, label: '前一天 09:00 提醒' }];

/** 依匯出選項把排程轉成 IcsEvent[]（全部交給 engine）。 */
export function buildExportEvents({ sched, fuEvents, opts, seriesId }) {
  const events = []; const trace = []; const errors = []; const refusals = [];
  const alarm = opts.alarm === 'none' ? null : Number(opts.alarm);
  if (opts.meds) {
    const r = scheduleToEvents(sched, { time: opts.time, alarmMinutesBefore: alarm, discreet: opts.discreet, seriesId });
    if (r.ok) { events.push(...r.events); trace.push(...r.trace); } else { errors.push(...r.errors); refusals.push(...(r.alerts || [])); }
  }
  if (opts.fu && fuEvents?.length) {
    const r = followUpsToEvents(fuEvents, { discreet: opts.discreet, alarmMinutesBefore: opts.fuAlarm === 'none' ? null : Number(opts.fuAlarm), seriesId });
    if (r.ok) { events.push(...r.events); trace.push(...r.trace); } else errors.push(...r.errors);
  }
  return { events, trace, errors, refusals };
}

function recurrenceText(ev) {
  if (!ev.rrule) return '單次（全天）';
  const by = ev.rrule.byDay?.length ? `每週${ev.rrule.byDay.map((c) => DAY_ZH[c]).join('、')}` : (ev.rrule.freq === 'DAILY' ? '每日' : '每週');
  return `${by}，重複 ${ev.rrule.count} 次${ev.exdates?.length ? `，排除 ${ev.exdates.length} 天中斷日` : ''}`;
}

/**
 * createExporter({ store }) → { el, update({ sched, fuEvents, kind, seriesId, pending }) }
 * 選項保存在 store.get('ex')。
 */
export function createExporter({ store, announce }) {
  const ex = { meds: true, fu: true, discreet: true, time: '08:00', alarm: 0, fuAlarm: 'none', ...(store.get('ex') || {}) };
  let ctx = null;

  const include = checkboxGroup({
    label: '要匯出的內容', name: 'ex-include', value: [ex.meds ? 'meds' : null, ex.fu ? 'fu' : null].filter(Boolean),
    options: [{ value: 'meds', label: '服藥提醒', description: '每階段一個重複事件，中斷日自動排除' }, { value: 'fu', label: '回診與檢查', description: '抽血、驗痰、胸部 X 光、視力、完治後追蹤' }],
  });
  const discreet = toggle({
    label: '隱私模式：標題不含疾病與藥名', name: 'ex-discreet', value: ex.discreet, onText: '開啟', offText: '關閉',
    hint: '行事曆通知常出現在手機鎖定畫面，也可能同步到家人共用或公司帳號的日曆。為避免他人得知病情、減少污名與歧視，預設只顯示「服藥提醒」「回診/檢查提醒」。',
  });
  const time = textField({ label: '每日服藥提醒時間', name: 'ex-time', type: 'time', value: ex.time, required: true, hint: '台灣時間（Asia/Taipei）', validate: (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? null : '請輸入 HH:MM 格式的時間') });
  const alarm = selectField({ label: '服藥提醒通知', name: 'ex-alarm', options: ALARMS, value: ex.alarm });
  const fuAlarm = selectField({ label: '回診提醒通知', name: 'ex-fualarm', options: FU_ALARMS, value: ex.fuAlarm, hint: '回診事件為全天事件' });
  const fields = [include, discreet, time, alarm, fuAlarm];

  const preview = h('div.sc-preview');
  const traceHost = h('div');
  const dlBtn = Button('下載 .ics 行事曆檔', { icon: 'download', variant: 'primary', onClick: download });
  const countLine = h('p.sc-export-count', { 'aria-live': 'polite' });

  const el = Card({ title: '匯出到手機行事曆', subtitle: '給病人：服藥與回診提醒（.ics 檔／Google 日曆）', icon: 'calendar', class: 'sc-export' },
    h('div.sc-export-grid',
      h('div.stack',
        formSection('匯出選項', include, discreet, formGrid(time, alarm, fuAlarm)),
        h('div.sc-dlbar', dlBtn, countLine)),
      h('div.stack', h('h3.sc-sub', '將匯出的事件預覽'), preview)),
    instructions(),
    traceHost);

  const sync = () => {
    const inc = include.value;
    Object.assign(ex, { meds: inc.includes('meds'), fu: inc.includes('fu'), discreet: discreet.value, time: time.value, alarm: alarm.value, fuAlarm: fuAlarm.value });
    store.set({ ex: { ...ex } });
    draw();
  };
  fields.forEach((f) => f.on(sync));
  time.input.addEventListener('input', () => { if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value)) sync(); });

  function current() {
    if (!ctx) return { events: [], trace: [], errors: [] };
    return buildExportEvents({ sched: ctx.sched, fuEvents: ex.fu ? ctx.fuEvents : [], opts: ex, seriesId: ctx.seriesId });
  }

  function draw() {
    if (!ctx) return;
    const okTime = time.validate();
    const { events, trace, errors, refusals } = current();
    dlBtn.disabled = !events.length || !okTime;
    if (!okTime) { mount(preview, RuleAlert({ level: 'warning', title: '提醒時間格式不正確', detail: '請輸入 HH:MM（例如 08:00）。' })); countLine.textContent = ''; mount(traceHost); return; }
    if (errors.length) {
      // engine 拒絕匯出（LTBI 超過完治期限／TB 連續中斷 ≥60 天）：以 engine 之警示（標題與原因）呈現，另補一句下一步
      const HOW = { LTBI_SCHEDULE_INVALID: '請按上方「重新開始完整療程」或改用新的開始日重新排程，再匯出。', TB_SCHEDULE_INVALID: '請先在「中斷與例外」完成評估，依再治原則重新排程後再匯出。' };
      dlBtn.disabled = true; countLine.textContent = '不匯出';
      mount(preview, h('div.sc-export-block', refusals.length ? refusals.map((a) => RuleAlert(a)) : errors.map((e) => RuleAlert({ level: 'danger', code: e.code, title: '無法產生事件', detail: e.message })),
        errors.map((e) => HOW[e.code]).filter(Boolean).map((t) => h('p.small', t))));
      mount(traceHost); return;
    }
    if (!events.length) { mount(preview, h('p.muted', '請至少勾選一項要匯出的內容。')); countLine.textContent = '沒有可匯出的事件'; mount(traceHost); return; }
    const occ = events.reduce((s, e) => s + expandEventDates(e).length, 0);
    countLine.textContent = `共 ${events.length} 個事件、${occ} 次提醒`;
    const meds = events.filter((e) => e.kind === 'medication'); const fus = events.filter((e) => e.kind !== 'medication');
    mount(preview,
      ctx.manual ? h('p.sc-export-pending.sc-export-manual', icon('warning'), h('span', h('strong', '手動模式（未經處方檢核）'), ctx.manual === 'ltbi' ? '：提醒只有服藥日期，不含藥名與劑量，且未檢核此處方是否適用於病人。' : '：階段長度與藥物為常見預設，未依病人條件檢核。', '正式排程請先在「', h('a', { href: ctx.manual === 'ltbi' ? '#/ltbi' : '#/treatment' }, ctx.manual === 'ltbi' ? '潛伏結核感染' : '結核病處方'), '」完成評估後再帶入。')) : null,
      ctx.pendingDrugs?.length ? h('p.sc-export-pending', icon('lock'), h('span', h('strong', `尚未排入：${ctx.pendingDrugs.join('、')}`), '。此檔不含這些藥物的提醒；前提確認後請更新排程並重新匯出。')) : null,
      ctx.acknowledged?.length ? h('p.sc-export-acks', h('strong', '已確認之危險警示：'), ctx.acknowledged.join('；'), '。這些提醒僅依已確認之處方產生。') : null,
      ctx.pending ? RuleAlert({ level: 'warning', title: '只匯出已定處方的階段', detail: '其後階段之處方與長度未定（依藥敏結果與專家建議），不產生提醒；處方確定後請更新排程並重新匯出。' }) : null,
      h('p.sc-preview-sum', Badge(`${events.length} 個事件`, 'primary', 'calendar'), ' ', Badge(`${occ} 次提醒`, null, 'check'),
        ex.discreet ? Badge('隱私模式', 'success', 'lock') : Badge('標題含疾病／藥名', 'warning', 'warning')),
      meds.length ? group('服藥提醒', meds) : null,
      fus.length ? group('回診與檢查', fus) : null,
      h('p.small.muted', '「加入 Google 日曆」會在新分頁開啟 Google 的建立活動畫面（需登入）；含中斷日的事件不提供 Google 連結（無法保留排除日期）；請下載 .ics 匯入，並確認提醒日期。'));
    mount(traceHost, DecisionTrace(trace, { title: '匯出決策邏輯' }));
  }

  function group(title, list) {
    return h('section.sc-evgroup', h('h4', `${title}（${list.length}）`),
      h('ol.sc-evlist', list.map((e) => {
        const g = googleCalendarUrl(e);
        const n = expandEventDates(e).length;
        return h('li.sc-ev',
          h('div.sc-ev-main', h('strong.sc-ev-title', e.title), h('span.sc-ev-when', `${fmt.date(e.date)}${e.time ? ` ${e.time}` : '（全天）'}`), h('span.sc-ev-rec', `${recurrenceText(e)}・實際 ${n} 次`),
            e.kind === 'medication' && e.description ? h('span.sc-ev-desc', e.description.split('\n').filter((l) => !/^共 \d+ 劑|服藥後如有不適/.test(l)).join('\n')) : null),
          g.ok ? h('a.btn.btn-sm.sc-gcal', { href: g.url, target: '_blank', rel: 'noopener noreferrer' }, icon('external'), '加入 Google 日曆', h('span.sr-only', `：${e.title} ${fmt.date(e.date)}（另開新視窗）`)) : null,
          g.hasExdates ? h('p.sc-ev-warn', icon('warning'), '此事件含中斷日，已停用 Google 連結；請下載 .ics 匯入以保留排除日期') : null);
      })));
  }

  function download() {
    const { events } = current();
    const r = buildIcs({ events, discreet: ex.discreet });
    if (!r.ok) { toast(r.errors.map((e) => e.message).join('；'), { tone: 'danger' }); return; }
    downloadFile(r.filename, r.ics, 'text/calendar');
    toast(`已下載 ${r.filename}（${r.eventCount} 個事件）`);
    announce?.(`已下載行事曆檔，共 ${r.eventCount} 個事件`);
  }

  return {
    el,
    update(next) { ctx = next; draw(); },
    get options() { return { ...ex }; },
  };
}

function instructions() {
  const steps = (list) => h('ol.sc-steps', list.map((s) => h('li', s)));
  return h('div.sc-howto',
    h('h3.sc-sub', '如何匯入 Google 日曆'),
    Disclosure({ summary: '電腦（建議）：匯入 .ics 檔', icon: 'download', open: false },
      steps([
        '按上方「下載 .ics 行事曆檔」，檔名為 medication-reminders.ics。',
        h('span', '用電腦瀏覽器開啟 Google 日曆（calendar.google.com）並登入病人自己的帳號。'),
        '建議先建立專用日曆：左側「其他日曆」旁的「＋」→「建立新日曆」，取個不顯眼的名稱（例如「每日提醒」）。日後要刪除全部提醒，只要刪除這個日曆即可。',
        '右上角齒輪 →「設定」→ 左側選單「匯入與匯出」。',
        '「從電腦選取檔案」選擇剛下載的 .ics，「新增至日曆」選擇剛建立的專用日曆，按「匯入」。',
        '匯入後手機上的 Google 日曆 App 會自動同步；若沒有出現，請在 App 的選單中確認該日曆已勾選並開啟同步。',
      ]),
      RuleAlert({ level: 'info', title: '療程有變動時：重新下載並匯入即可', detail: '從這台裝置匯出的提醒使用固定的事件識別碼，且每次匯出版本號遞增；把更新後的檔案匯入同一個日曆，會取代先前匯入的同一系列提醒，不會重複。若新檔案的事件比舊檔少（例如移除了回診），多出的舊事件可能保留，請刪除專用日曆後重新匯入。' }),
      RuleAlert({ level: 'info', title: '提醒通知', detail: 'Google 日曆匯入 .ics 時可能不採用檔案內的提醒時間，而改用該日曆的「預設通知」。請到該日曆的設定 →「活動通知」設定一次（例如「活動開始時」）。' })),
    Disclosure({ summary: '手機：Android／iPhone', icon: 'calendar', open: false },
      h('p', h('strong', 'Android：'), 'Google 日曆 App 無法直接匯入 .ics 檔。可改用下列任一方式：'),
      steps([
        '將檔案傳到電腦，依「電腦」步驟匯入；手機會自動同步。',
        '或在手機瀏覽器開啟 calendar.google.com，從瀏覽器選單切換為「電腦版網站」，再依「電腦」步驟匯入。',
        '無排除日期的事件也可直接點預覽中的「加入 Google 日曆」；含中斷日的事件只能使用 .ics。',
      ]),
      h('p', h('strong', 'iPhone／iPad：'), '在「檔案」或郵件中點開 .ics →「加入全部」，可匯入 iOS 行事曆；若要放在 Google 日曆，請用電腦匯入後由 Google 日曆 App 同步。')),
    h('p.small.muted', icon('lock', { size: 14 }), ' 檔案在您的瀏覽器中產生，不會上傳到任何伺服器。'));
}

