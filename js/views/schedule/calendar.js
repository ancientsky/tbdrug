// 療程月曆：可用鍵盤操作的月格（WAI-ARIA grid）、同內容的清單表格，以及 kit Timeline。
// 每一天的意義同時以「圖示形狀＋文字」呈現（不只靠顏色）；完整文字描述放在儲存格的 sr-only 與下方「當日明細」。
import { h, icon, mount, Tabs, Timeline, DataTable, Badge, fmt } from '../../ui/index.js';
import { addDays, diffDays, weekday } from '../../engine/index.js';
import { WEEKDAY_ZH, monthOf, shiftMonth, monthLabel, daysOfMonth, zhDate } from './common.js';

/** 圖例：每種標記都有獨立圖示與文字。 */
export const MARKS = {
  dose: { icon: 'pill', label: '服藥日' },
  missed: { icon: 'pause', label: '中斷（應服未服）' },
  phase: { icon: 'arrow', label: '階段開始' },
  end: { icon: 'success', label: '預計完成' },
  fu: { icon: 'doctor', label: '回診／檢查' },
  tiw: { text: '3×', label: '加服每週 3 次之藥物' },
  multi: { text: '2次', label: '有藥物需一日服用 2 次以上' },
  chg: { text: '量', label: '自今日起劑量變更' },
  hd: { text: '透', label: '透析日（藥於透析後服用）' },
  gap: { icon: 'close', label: '中斷期間（非服藥日）' },
};
const FU_TYPE = { lab: '抽血', sputum: '驗痰', cxr: '胸部 X 光', vision: '視力', post: '完治後追蹤' };

/**
 * 由 buildSchedule／buildFollowUps 結果建立 { iso → day }。
 * @param {object} sched buildSchedule() 結果（ok）
 * @param {Array} fuEvents buildFollowUps().events
 * @param {{interruptions:Array<{from,to}>, tiwDates:Set<string>}} extra
 */
export function buildDayMap(sched, fuEvents, { interruptions = [], tiwDates = new Set(), dialysisWeekdays = null } = {}) {
  const map = new Map();
  const day = (iso) => { if (!map.has(iso)) map.set(iso, { date: iso, fu: [], phaseStart: [] }); return map.get(iso); };
  let n = 0;
  sched.phases.forEach((p, pi) => {
    p.doseDates.forEach((d, k) => { n += 1; day(d).dose = { n, k: k + 1, phase: p.label, phaseIdx: pi, planned: p.plannedDoses }; });
    p.missedDates.forEach((d) => { day(d).missed = { phase: p.label, phaseIdx: pi }; });
    // engine drugSchedules：每一天應服的藥物（每週 3 次之藥物只出現在選定星期）
    (p.drugSchedules || []).forEach((ds) => {
      // 劑量期間（dosePeriods，例：兒童 EMB 第 61 治療日起改 15 mg/kg）：每天取所屬期間之劑量；期間開始日標示「劑量變更」
      const periods = Array.isArray(ds.dosePeriods) && ds.dosePeriods.length ? ds.dosePeriods : null;
      const periodOf = new Map();
      if (periods) periods.forEach((pr, k) => (pr.dates || []).forEach((d) => periodOf.set(d, { pr, k })));
      ds.dates.forEach((d) => {
        const x = day(d);
        const hit = periodOf.get(d);
        const doseText = hit?.pr.doseText || ds.doseText || '';
        const multi = (ds.timesPerDay || 1) >= 2 || ds.divided === true;
        (x.drugs ||= []).push({ drug: ds.drug, name: ds.name, tiw: ds.frequency === 'tiw' && p.frequency === 'daily', doseText, multi, timesPerDay: ds.timesPerDay });
        if (multi) x.multi = true;
        if (hit && hit.k > 0 && (hit.pr.startDate === d || hit.pr.dates?.[0] === d)) {
          (x.doseChange ||= []).push({ drug: ds.drug, name: ds.name, from: periods[hit.k - 1].doseText, to: doseText, note: hit.pr.note || '' });
        }
      });
    });
    if (p.startDate) day(p.startDate).phaseStart.push(p.label);
  });
  interruptions.forEach((r) => {
    for (let d = r.from; d <= r.to && diffDays(r.from, d) < 4000; d = addDays(d, 1)) {
      if (d >= sched.startDate && d <= sched.endDate) day(d).gap = true;
    }
  });
  tiwDates.forEach((d) => { if (map.has(d)) map.get(d).tiw = true; });
  if (Array.isArray(dialysisWeekdays) && dialysisWeekdays.length) map.forEach((x) => { if (x.dose && dialysisWeekdays.includes(weekday(x.date))) x.hd = true; });
  day(sched.endDate).end = true;
  (fuEvents || []).forEach((e) => day(e.date).fu.push(e));
  return map;
}

/** 一天的完整文字描述（螢幕報讀、清單與明細共用）。 */
export function describeDay(d, { total } = {}) {
  if (!d) return '無排程';
  const parts = [];
  if (d.dose) parts.push(`服藥：第 ${d.dose.n}${total ? `／${total}` : ''} 劑（${d.dose.phase}第 ${d.dose.k} 劑）${d.drugs?.length ? `，應服 ${d.drugs.map((x) => (x.multi ? `${x.drug} ${x.doseText}` : x.drug)).join('、')}` : ''}`);
  if (d.hd) parts.push('透析日：藥於透析後服用');
  (d.doseChange || []).forEach((c) => parts.push(`劑量變更：${c.drug} 自今日起 ${c.to}（原 ${c.from}）`));
  if (d.missed) parts.push(`中斷：應服未服（${d.missed.phase}）`);
  else if (d.gap && !d.dose) parts.push('中斷期間');
  if (d.tiw) parts.push('加服每週 3 次之藥物');
  d.phaseStart.forEach((l) => parts.push(`${l}開始`));
  if (d.end) parts.push('預計完成療程');
  d.fu.forEach((e) => parts.push(`${e.label}`));
  return parts.length ? parts.join('；') : '無排程';
}
const hasAnything = (d) => d && (d.dose || d.missed || d.gap || d.tiw || d.phaseStart.length || d.end || d.fu.length);

function markNodes(d) {
  const out = [];
  const ico = (k) => h('span.sc-mark', { class: `m-${k}` }, MARKS[k].icon ? icon(MARKS[k].icon) : MARKS[k].text);
  if (d.dose) out.push(ico('dose'));
  if (d.missed) out.push(ico('missed')); else if (d.gap && !d.dose) out.push(ico('gap'));
  if (d.tiw) out.push(ico('tiw'));
  if (d.multi) out.push(ico('multi'));
  if (d.doseChange) out.push(ico('chg'));
  if (d.hd) out.push(ico('hd'));
  if (d.phaseStart.length) out.push(ico('phase'));
  if (d.end) out.push(ico('end'));
  if (d.fu.length) out.push(ico('fu'));
  return out;
}

export function Legend() {
  return h('ul.sc-legend', { 'aria-label': '月曆圖例' },
    Object.entries(MARKS).map(([k, m]) => h('li', h('span.sc-mark', { class: `m-${k}`, 'aria-hidden': 'true' }, m.icon ? icon(m.icon) : m.text), h('span', m.label))),
    h('li', h('span.sc-mark.m-today', { 'aria-hidden': 'true' }, '今'), h('span', '今天（外框）')));
}

/**
 * createCalendar({ onState }) → { el, update(data), focusDate(iso) }
 * data = { map, total, minMonth, maxMonth, today, start, end, segments, markers, month, selected, tab }
 * onState({ month, selected, tab }) 用於保存目前月份與分頁。
 */
export function createCalendar({ onState } = {}) {
  let data = null; let month = null; let selected = null; let wantFocus = false;
  const capId = `sc-cap-${Math.random().toString(36).slice(2, 8)}`;
  const helpId = `${capId}-help`;
  const monthTitle = h('p.sc-month-title', { 'aria-live': 'polite' });
  const prev = h('button.btn.btn-sm.btn-icon', { type: 'button', 'aria-label': '上個月', title: '上個月', onclick: () => go(shiftMonth(month, -1)) }, flip(icon('chevron'), 90));
  const next = h('button.btn.btn-sm.btn-icon', { type: 'button', 'aria-label': '下個月', title: '下個月', onclick: () => go(shiftMonth(month, 1)) }, flip(icon('chevron'), -90));
  const toStart = h('button.btn.btn-sm.btn-ghost', { type: 'button', onclick: () => { selected = data.start; go(monthOf(data.start)); } }, '療程開始');
  const toToday = h('button.btn.btn-sm.btn-ghost', { type: 'button', onclick: () => { selected = data.today; go(monthOf(data.today)); } }, '今天');
  const toEnd = h('button.btn.btn-sm.btn-ghost', { type: 'button', onclick: () => { selected = data.end; go(monthOf(data.end)); } }, '預計完成');
  const nav = h('div.sc-calnav', h('div.sc-calnav-main', prev, monthTitle, next), h('div.sc-calnav-jump', toStart, toToday, toEnd));

  const gridHost = h('div.sc-gridhost');
  const detail = h('div.sc-detail');
  const listHost = h('div.sc-listhost');
  const tlHost = h('div.sc-tlhost');
  const help = h('p.small.muted#' + helpId, '方向鍵移動日期、Page Up／Page Down 切換月份、Home／End 跳到週首／週末；選取的日期明細顯示於月曆下方。');
  const gridPanel = h('div.stack', gridHost, help, detail);
  const tabs = Tabs({
    label: '療程檢視方式',
    tabs: [
      { id: 'grid', label: '月曆', content: gridPanel },
      { id: 'list', label: '清單', content: listHost },
      { id: 'timeline', label: '時間軸', content: tlHost },
    ],
    onChange: (id) => onState?.({ tab: id }),
  });
  const el = h('div.sc-cal', nav, Legend(), tabs.el);

  function flip(svg, deg) { svg.classList.add(deg > 0 ? 'rot-l' : 'rot-r'); return svg; }

  function clampMonth(key) {
    if (key < data.minMonth) return data.minMonth;
    if (key > data.maxMonth) return data.maxMonth;
    return key;
  }
  function go(key, focus = false) {
    month = clampMonth(key);
    if (!selected || monthOf(selected) !== month) selected = (data.today && monthOf(data.today) === month) ? data.today : `${month}-01`;
    wantFocus = focus;
    draw();
    onState?.({ month, selected });
  }

  function draw() {
    if (!data) return;
    monthTitle.textContent = monthLabel(month);
    prev.disabled = month <= data.minMonth; next.disabled = month >= data.maxMonth;
    drawGrid(); drawDetail(); drawList();
  }

  function drawGrid() {
    const days = daysOfMonth(month);
    const lead = weekday(days[0]);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(null);
    days.forEach((d) => cells.push(d));
    while (cells.length % 7) cells.push(null);
    const rows = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    const table = h('table.sc-grid', { role: 'grid', 'aria-labelledby': capId, 'aria-describedby': helpId },
      h('caption', { id: capId }, `${monthLabel(month)} 療程月曆`),
      h('thead', h('tr', { role: 'row' }, WEEKDAY_ZH.map((w) => h('th', { role: 'columnheader', scope: 'col' }, h('span', { 'aria-hidden': 'true' }, w), h('span.sr-only', `星期${w}`))))),
      h('tbody', rows.map((r) => h('tr', { role: 'row' }, r.map((iso) => cell(iso))))));
    table.addEventListener('keydown', onKey);
    mount(gridHost, table);
    if (wantFocus) { wantFocus = false; table.querySelector(`[data-date="${selected}"]`)?.focus(); }
  }

  function cell(iso) {
    if (!iso) return h('td.sc-blank', { role: 'gridcell' });
    const d = data.map.get(iso);
    const cls = ['sc-day'];
    if (d?.dose) cls.push(`ph-${d.dose.phaseIdx % 4}`);
    if (d?.missed || (d?.gap && !d?.dose)) cls.push('is-off');
    if (d?.fu.length) cls.push('has-fu');
    if (iso === data.today) cls.push('is-today');
    if (iso < data.start || iso > data.end) cls.push('is-out');
    const isSel = iso === selected;
    const td = h('td', {
      role: 'gridcell', class: cls.join(' '), tabindex: isSel ? '0' : '-1', 'aria-selected': isSel ? 'true' : 'false',
      'aria-current': iso === data.today ? 'date' : null, dataset: { date: iso, dose: d?.dose ? String(d.dose.n) : '' },
      onclick: () => select(iso, true),
    },
    h('span.sc-num', { 'aria-hidden': 'true' }, String(Number(iso.slice(8)))),
    d ? h('span.sc-marks', { 'aria-hidden': 'true' }, markNodes(d)) : null,
    h('span.sr-only', `${zhDate(iso)}${iso === data.today ? '（今天）' : ''}：${describeDay(d, { total: data.total })}`));
    return td;
  }

  function select(iso, focus) {
    if (monthOf(iso) !== month) { selected = iso; go(monthOf(iso), focus); return; }
    selected = iso;
    gridHost.querySelectorAll('td[data-date]').forEach((td) => {
      const on = td.dataset.date === iso;
      td.tabIndex = on ? 0 : -1; td.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && focus) td.focus();
    });
    drawDetail();
    onState?.({ selected });
  }

  function onKey(e) {
    const td = e.target.closest('td[data-date]');
    if (!td) return;
    const iso = td.dataset.date;
    let to = null;
    switch (e.key) {
      case 'ArrowRight': to = addDays(iso, 1); break;
      case 'ArrowLeft': to = addDays(iso, -1); break;
      case 'ArrowDown': to = addDays(iso, 7); break;
      case 'ArrowUp': to = addDays(iso, -7); break;
      case 'Home': to = addDays(iso, -weekday(iso)); break;
      case 'End': to = addDays(iso, 6 - weekday(iso)); break;
      case 'PageDown': to = sameDayIn(shiftMonth(month, 1), iso); break;
      case 'PageUp': to = sameDayIn(shiftMonth(month, -1), iso); break;
      case 'Enter': case ' ': e.preventDefault(); select(iso, true); detail.classList.add('flash'); setTimeout(() => detail.classList.remove('flash'), 400); return;
      default: return;
    }
    e.preventDefault();
    const m = monthOf(to);
    if (m < data.minMonth || m > data.maxMonth) return;
    select(to, true);
  }
  function sameDayIn(key, iso) {
    const days = daysOfMonth(key);
    return days[Math.min(days.length, Number(iso.slice(8))) - 1];
  }

  function drawDetail() {
    const d = data.map.get(selected);
    const items = [];
    if (d?.dose) items.push(h('li', h('span.sc-mark.m-dose', { 'aria-hidden': 'true' }, icon('pill')), h('div.sc-detail-main', h('strong', `第 ${d.dose.n} / ${data.total} 劑`), `　${d.dose.phase}第 ${d.dose.k} / ${d.dose.planned} 劑`,
      d.drugs?.length ? h('ul.sc-druglist', { 'aria-label': '當日應服藥物與劑量' }, d.drugs.map((x) => h('li.sc-drug', { class: [x.tiw ? 'is-tiw' : '', x.multi ? 'is-multi' : ''].join(' ') },
        h('strong', x.drug), h('span.sc-drug-name', x.name), h('span.sc-drug-dose', x.doseText || ''),
        x.multi ? Badge(x.timesPerDay ? `一日 ${x.timesPerDay} 次` : '一日分次服用', 'warning', 'warning') : null,
        x.tiw ? h('span.sc-drug-tiw', '（每週 3 次）') : null))) : null)));
    (d?.doseChange || []).forEach((c) => items.push(h('li', h('span.sc-mark.m-chg', { 'aria-hidden': 'true' }, '量'), h('span', h('strong', `劑量變更：${c.drug}（${c.name}）自今日起 ${c.to}`), `（原 ${c.from}）`, c.note ? h('span.sc-detail-sub', c.note) : null))));
    if (d?.hd) items.push(h('li', h('span.sc-mark.m-hd', { 'aria-hidden': 'true' }, '透'), h('span', h('strong', '透析日'), '：今日的藥請於透析後服用（4.7）')));
    if (d?.missed) items.push(h('li', h('span.sc-mark.m-missed', { 'aria-hidden': 'true' }, icon('pause')), h('span', h('strong', '中斷：應服未服'), `　${d.missed.phase}；此劑順延至療程末`)));
    else if (d?.gap && !d?.dose) items.push(h('li', h('span.sc-mark.m-gap', { 'aria-hidden': 'true' }, icon('close')), h('span', '中斷期間（本日非服藥日）')));
    if (d?.tiw) items.push(h('li', h('span.sc-mark.m-tiw', { 'aria-hidden': 'true' }, '3×'), h('span', `加服每週 3 次之藥物：${(d.drugs || []).filter((x) => x.tiw).map((x) => x.drug).join('、') || 'EMB／PZA'}`)));
    d?.phaseStart.forEach((l) => items.push(h('li', h('span.sc-mark.m-phase', { 'aria-hidden': 'true' }, icon('arrow')), h('span', h('strong', `${l}開始`)))));
    if (d?.end) items.push(h('li', h('span.sc-mark.m-end', { 'aria-hidden': 'true' }, icon('success')), h('span', h('strong', '預計完成療程'), '（最後一劑）')));
    d?.fu.forEach((e) => items.push(h('li', h('span.sc-mark.m-fu', { 'aria-hidden': 'true' }, icon('doctor')), h('span', h('strong', e.label), Badge(FU_TYPE[e.type] || e.type, 'info'), h('span.sc-detail-sub', e.detail)))));
    mount(detail,
      h('h3.sc-detail-title', zhDate(selected), selected === data.today ? Badge('今天', 'primary') : null),
      items.length ? h('ul.sc-detail-list', items) : h('p.muted', selected < data.start ? '療程尚未開始。' : selected > data.end ? '療程已結束（無服藥）。' : '本日無服藥或檢查安排。'));
  }

  function drawList() {
    const rows = daysOfMonth(month).map((iso) => data.map.get(iso)).filter(hasAnything).map((d) => ({
      date: d.date,
      dose: d.dose ? `第 ${d.dose.n} 劑（${d.dose.phase} ${d.dose.k}/${d.dose.planned}）${d.drugs?.length ? `：${d.drugs.map((x) => `${x.drug} ${x.doseText}`.trim()).join('；')}` : ''}${d.hd ? '；透析日：藥於透析後服用' : ''}` : d.missed ? `中斷：應服未服（${d.missed.phase}）` : d.gap ? '中斷期間' : '',
      fu: d.fu.map((e) => e.label).join('、'),
      note: [d.phaseStart.map((l) => `${l}開始`).join('、'), ...(d.doseChange || []).map((c) => `劑量變更：${c.drug} 改為 ${c.to}`), d.tiw ? '加服每週 3 次藥物' : '', d.end ? '預計完成' : ''].filter(Boolean).join('；'),
    }));
    mount(listHost, h('div.stack',
      DataTable({
        caption: `${monthLabel(month)}：${rows.length} 天有安排`,
        rowHeader: 'date',
        columns: [
          { key: 'date', label: '日期', render: (r) => h('span.nowrap', fmt.date(r.date)) },
          { key: 'dose', label: '服藥' },
          { key: 'fu', label: '回診／檢查' },
          { key: 'note', label: '備註' },
        ],
        rows,
        empty: '本月無排程',
      }),
      h('p.small.muted', '以上下月按鈕切換月份；此清單與月曆內容相同。')));
  }

  function drawTimeline() {
    mount(tlHost, data.tlNote ? h('p.sc-tl-note', icon('lock'), h('strong', data.tlNote)) : null, data.segments.length
      ? Timeline({ title: '療程時間軸', segments: data.segments, markers: data.markers, unitDays: 30 })
      : h('p.muted', '尚無排程。'));
  }

  return {
    el,
    update(next) {
      // 重新計算時若焦點在月曆中（使用者正在用鍵盤瀏覽），保留目前選取的日期與焦點
      const hadFocus = gridHost.contains(document.activeElement);
      const keep = hadFocus ? { selected, month } : null;
      data = next;
      if (keep) { next = { ...next, selected: keep.selected, month: keep.month }; wantFocus = true; }
      selected = next.selected && next.map ? next.selected : next.start;
      month = clampMonth(next.month || monthOf(selected));
      if (monthOf(selected) !== month) selected = `${month}-01`;
      if (next.tab && next.tab !== tabs.selected) tabs.select(next.tab);
      draw(); drawTimeline();
    },
  };
}
