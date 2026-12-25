// 抗藥性結核（#/drtb）—「藥品可得性與取得管道」：列出引擎 DR_AVAILABILITY 的每一個藥物（狀態、藥證、規格、是否限 TMTC、取得管道、資料可信度）。
// 內容與劑量表各列的可得性同一來源；此表供一次查閱全部藥物。
import { h, icon, Badge } from '../../ui/index.js';
import { DR_AVAILABILITY, DR_DRUG_LIST, DR_ACCESS_ROUTES, DR_AVAIL_LABEL } from '../../engine/index.js';
import { availBadges, cdcBasis, licenceInfo, nhiInfo, Cite } from './result.js';

const NAME = Object.fromEntries(DR_DRUG_LIST.map((d) => [d.code, d]));
const ORDER = [...DR_DRUG_LIST.map((d) => d.code), ...Object.keys(DR_AVAILABILITY).filter((c) => !NAME[c])].filter((c) => DR_AVAILABILITY[c]);
/* 需要特別留意的兩種狀態：以列首的圖示＋文字標示（不只靠顏色）。 */
const FLAG = { not_in_taiwan: ['danger', '台灣沒有此藥'], uncertain: ['warning', '供應不確定：使用前請先確認'] };

/** AvailabilitySection() → { el, heading, show() } */
export function AvailabilitySection() {
  const heading = h('h2#dr-avail-h.card-title', { tabindex: '-1' }, '藥品可得性與取得管道');
  const cell = (label, cls, ...children) => h(`td.${cls}`, { role: 'cell', dataset: { label } }, children);
  const rows = ORDER.map((code) => {
    const av = DR_AVAILABILITY[code]; const d = NAME[code];
    const flag = FLAG[av.status];
    const access = av.access || (av.status === 'not_in_taiwan' ? DR_ACCESS_ROUTES.drug : '');
    return h('tr', { role: 'row', class: flag ? `is-flag is-${av.status}` : null, dataset: { drug: code, avail: av.status, licence: av.licence || '', tmtc: String(!!av.tmtcOnly) } },
      h('th.dr-c-drug', { role: 'rowheader', scope: 'row' }, h('span.dr-drug-code', code), ' ', h('span.dr-drug-name', d?.name || ''), d?.groupLabel ? h('span.dr-av-group', d.groupLabel) : null),
      cell('狀態', 'dr-av-status',
        flag ? h('p.dr-av-flag', { class: `tone-${flag[0]}` }, icon(flag[0]), h('strong', flag[1])) : null,
        h('p.dr-badges', availBadges({ ...av, tmtcOnly: false })),
        h('p.dr-note', av.statusLabel || DR_AVAIL_LABEL[av.status] || av.status),
        av.note ? h('p.dr-note', av.note) : null),
      cell('藥證與健保', 'dr-av-licence', licenceInfo(av) || h('p.dr-note', '—'), av.product ? h('p.dr-note', h('strong', '品項：'), av.product) : null, nhiInfo(av.nhi)),
      cell('規格', 'dr-av-strengths', av.strengths?.length ? av.strengths.map((x) => `${x} mg`).join('、') : '—'),
      cell('限 TMTC', 'dr-av-tmtc', av.tmtcOnly ? Badge('限 TMTC', 'accent', 'lock') : h('span', '否')),
      cell('取得管道', 'dr-av-access', access ? h('p.dr-note', access) : h('p.dr-note.muted', '來源未另列取得管道'), cdcBasis(av.cdc)),
      cell('資料可信度', 'dr-av-conf', h('p.dr-note', av.confidence || '—'), av.cite ? h('p.dr-cites', Cite(av.cite)) : null));
  });
  const flagged = ORDER.filter((c) => FLAG[DR_AVAILABILITY[c].status]);
  const chev = icon('chevron'); chev.classList.add('chev');
  const details = h('details.disclosure.dr-avail-details',
    h('summary', icon('pill'), h('span', `全部藥物（${ORDER.length} 項）`), chev),
    h('div.disclosure-body',
      h('div.dr-table-wrap', h('table.table.dr-dose-table.dr-avail-table', { role: 'table' },
        h('caption', '抗藥性結核病用藥在台灣的可得性與取得管道'),
        h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ['藥物', '狀態', '藥證與健保', '規格', '限 TMTC', '取得管道', '資料可信度'].map((t) => h('th', { role: 'columnheader', scope: 'col' }, t)))),
        h('tbody', { role: 'rowgroup' }, rows)))));
  const el = h('section.card.dr-availability', { 'aria-labelledby': 'dr-avail-h' },
    h('div.card-head', h('span.card-icon', { 'aria-hidden': 'true' }, icon('pill')), heading),
    h('p', '供應管道依台灣指引表 6-5 與疾管署文件整理；藥證依食藥署「全部藥品許可證資料集」列出許可證字號（有藥證不等於疾管署有供應，兩者分開標示）。實際可否取得以 TMTC 團隊與疾管署慢性傳染病組之答覆為準。'),
    flagged.length ? h('p.dr-av-summary', { dataset: { testid: 'avail-flagged' } }, icon('warning'), h('span', h('strong', '需特別留意：'),
      flagged.map((c, i) => [i ? '；' : '', `${c}（${NAME[c]?.name || c}）— ${FLAG[DR_AVAILABILITY[c].status][1]}`]))) : null,
    h('ul.dr-av-routes', ['programme', 'hospital', 'formulation', 'consent'].filter((k) => DR_ACCESS_ROUTES[k]).map((k) => h('li', h('strong', { programme: '公費供應：', hospital: '醫院自行專案進口：', formulation: '台灣無此兒童劑型：', consent: '專案進口藥品之同意與藥害救濟：' }[k]), DR_ACCESS_ROUTES[k]))),
    details);
  return {
    el, heading, details,
    show() { details.open = true; heading.scrollIntoView({ block: 'start' }); heading.focus({ preventScroll: true }); },
  };
}
