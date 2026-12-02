// 互動教學中心：情境演練、測驗、藥物卡、流程圖與時間軸、名詞縮寫。
// 子頁以查詢字串保存狀態：#/learn?tab=cases&case=pregnancy、#/learn?tab=flows&flow=hepatotoxicity、#/learn?tab=quiz&topic=dosing…
// 內容一律取自 js/content/*（不新增臨床內容）；學習進度只存在本機（tbdrug:learn:v1）。
import { h, icon, mount, Tabs, confirmDialog, toast } from '../ui/index.js';
import { CASES, validateCase } from '../content/cases.js';

// 只計作者撰寫的結局（自動產生的 *_after_harm 降級結局不另計，見 learn/cases.js）
const AUTHORED = Object.fromEntries(CASES.map((k) => [k.id, new Set(validateCase(k).endings.filter((e) => !e.afterHarm).map((e) => e.id))]));
const TOTAL_ENDINGS = Object.values(AUTHORED).reduce((n, set) => n + set.size, 0);
import { QUIZ } from '../content/quiz.js';
import { FLOWS } from '../content/flows.js';
import { progress, setLearnQuery } from './learn/common.js';
import { renderCases } from './learn/cases.js';
import { renderQuiz } from './learn/quiz.js';
import { renderDrugs } from './learn/drugs.js';
import { renderFlows } from './learn/flows.js';
import { renderGlossary } from './learn/glossary.js';

const SECTIONS = [
  { id: 'cases', label: '情境演練', icon: 'doctor', render: renderCases },
  { id: 'quiz', label: '測驗', icon: 'check', render: renderQuiz },
  { id: 'drugs', label: '藥物卡', icon: 'pill', render: renderDrugs },
  { id: 'flows', label: '流程圖', icon: 'logic', render: renderFlows },
  { id: 'glossary', label: '名詞縮寫', icon: 'book', render: renderGlossary },
];

function statTiles() {
  const cases = progress.get('cases'); const quiz = progress.get('quiz'); const flows = progress.get('flows'); const drill = progress.get('drill');
  const qIds = Object.keys(quiz); const qRight = qIds.filter((id) => quiz[id].last).length;
  const tile = (ico, value, label, sub) => h('li.ln-tile', h('span.ln-tile-ico', { 'aria-hidden': 'true' }, icon(ico)), h('span.ln-tile-body', h('strong.num', value), h('span', label), sub ? h('span.ln-tile-sub', sub) : null));
  return [
    tile('doctor', `${Object.keys(cases).length}／${CASES.length}`, '情境完成', `已解鎖結局 ${Object.entries(cases).reduce((n, [id, c]) => n + (c.endings || []).filter((e) => AUTHORED[id]?.has(e)).length, 0)}／${TOTAL_ENDINGS}`),
    tile('check', `${qIds.length}／${QUIZ.length}`, '題目已作答', qIds.length ? `最近答對率 ${Math.round((qRight / qIds.length) * 100)}%` : '試試題型體驗'),
    tile('logic', `${Object.keys(flows).length}／${FLOWS.length}`, '流程圖走完', null),
    tile('pill', `${drill.known}`, '藥物卡記住次數', drill.review ? `再複習 ${drill.review} 次` : null),
  ];
}

export default {
  title: '互動教學',
  lead: '用病人情境、測驗、藥物卡與流程圖，邊做邊學台灣結核病診治指引第七版。',
  render(container, ctx) {
    const cleanups = [];
    const wanted = ctx.query.get('tab');
    const selected = SECTIONS.some((s) => s.id === wanted) ? wanted : 'cases';

    const tiles = h('ul.ln-tiles', { 'aria-label': '學習進度摘要' });
    const drawTiles = () => mount(tiles, statTiles());
    drawTiles();
    cleanups.push(progress.subscribe(drawTiles));

    const reset = h('button.btn.btn-sm.btn-ghost', { type: 'button', onclick: async () => {
      const ok = await confirmDialog({ title: '清除學習進度', message: '將刪除這台裝置上的情境成績、測驗紀錄、流程圖與藥物卡自我測驗紀錄。此動作無法復原。', confirmLabel: '清除', danger: true });
      if (!ok) return;
      progress.reset(); toast('已清除學習進度'); ctx.announce('已清除學習進度');
    } }, icon('trash'), '清除學習進度');

    const tabs = Tabs({
      label: '教學單元',
      selected,
      tabs: SECTIONS.map((s) => ({
        id: s.id,
        label: [icon(s.icon), h('span', s.label)],
        content: () => {
          const host = h('div.ln-panel');
          const ret = s.render(host, { ctx, initial: s.id === selected ? ctx.query : null });
          if (typeof ret === 'function') cleanups.push(ret);
          return host;
        },
      })),
      onChange: (id) => { setLearnQuery({ tab: id }); ctx.announce(`${SECTIONS.find((s) => s.id === id).label}`); },
    });
    tabs.el.classList.add('ln-tabs');

    container.append(h('div.ln-hub',
      h('section.ln-progress', { 'aria-labelledby': 'ln-progress-h' },
        h('div.ln-progress-head', h('h2#ln-progress-h', icon('learn'), '我的學習進度'), reset),
        tiles,
        h('p.small.muted.ln-privacy', icon('lock', { size: 14 }), ' 進度只存在這台裝置的瀏覽器，不會上傳；選單「清除資料」也會一併清除。')),
      tabs.el));
    if (wanted && wanted !== selected) setLearnQuery({ tab: selected });
    return () => cleanups.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  },
};
