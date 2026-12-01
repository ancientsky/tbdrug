// 名詞縮寫：可搜尋的英文簡寫、中英對照與藥品縮寫；附處方代碼字母解碼。
import { h, icon, mount, Badge, CiteChip, EmptyState, textField, segmented } from '../../ui/index.js';
import { GLOSSARY, DRUG_ABBREVIATIONS, REGIMEN_LETTERS, lookupGlossary } from '../../content/glossary.js';
import { setLearnQuery, highlight, SectionHead } from './common.js';

export function renderGlossary(host, { ctx, initial }) {
  const root = h('div.ln-glossary'); host.append(root);
  const q = textField({ label: '搜尋名詞或縮寫', name: 'gl-q', type: 'search', placeholder: '例如：IGRA、藥物感受性、rifapentine', value: initial?.get('q') || '', hint: '不分大小寫，可搜尋縮寫、英文或中文' });
  const kind = segmented({ label: '類別', name: 'gl-kind', options: [{ value: '', label: '全部' }, { value: 'term', label: '名詞' }, { value: 'drug', label: '藥品' }], value: '' });
  const count = h('p.ln-count', { role: 'status' });
  const list = h('ul.ln-gloss');
  let timer = null;

  function draw(announce) {
    const term = q.value.trim(); setLearnQuery({ tab: 'glossary', q: term });
    const hits = lookupGlossary(term).filter((g) => !kind.value || g.kind === kind.value);
    count.textContent = `${hits.length} 筆（名詞 ${GLOSSARY.length}、藥品 ${DRUG_ABBREVIATIONS.length}）`;
    mount(list, hits.length ? hits.map((g) => h('li.ln-gloss-item', { class: `kind-${g.kind}` },
      h('p.ln-gloss-abbr', { lang: 'en' }, highlight(g.abbr, term)),
      h('p.ln-gloss-en', { lang: 'en' }, highlight(g.en, term)),
      g.zh ? h('p.ln-gloss-zh', highlight(g.zh, term)) : (g.zhMissing && g.note ? h('p.ln-gloss-note', icon('info'), h('span', g.note)) : null),
      Badge(g.kind === 'drug' ? '藥品' : '名詞', g.kind === 'drug' ? 'accent' : 'info', g.kind === 'drug' ? 'pill' : 'book')))
      : h('li.ln-gloss-empty', EmptyState({ title: '查無此名詞', text: '請換個關鍵字，或清空搜尋看全部。', icon: 'search', level: 3 })));
    if (announce) { clearTimeout(timer); timer = setTimeout(() => ctx.announce(`找到 ${hits.length} 筆`), 400); }
  }
  q.input.addEventListener('input', () => draw(true));
  kind.on(() => draw(true));

  // 處方代碼字母解碼（只對照 REGIMEN_LETTERS，不解讀其他符號）
  const code = textField({ label: '處方代碼', name: 'gl-code', placeholder: '例如：2HRZE/4HR', value: '2HRZE/4HR', hint: '逐一對照代碼中的藥物字母' });
  const decoded = h('ul.ln-decode', { 'aria-live': 'polite' });
  const decode = () => {
    const letters = [...code.value.toUpperCase()].filter((c) => /[A-Z]/.test(c));
    const uniq = [...new Set(letters)];
    mount(decoded, uniq.length ? uniq.map((c) => (REGIMEN_LETTERS[c]
      ? h('li', h('span.ln-decode-key', { lang: 'en' }, c), h('span', { lang: 'en' }, REGIMEN_LETTERS[c]))
      : h('li.is-unknown', h('span.ln-decode-key', { lang: 'en' }, c), h('span.muted', '不在處方代碼字母表中')))) : h('li.muted', '請輸入含藥物字母的代碼'));
  };
  code.input.addEventListener('input', decode);

  const cite = GLOSSARY[0]?.cite;
  mount(root,
    SectionHead('名詞縮寫', '指引書前附表的英文簡寫、中英文對照與抗結核藥品縮寫。'),
    h('div.ln-gloss-layout',
      h('div.stack',
        h('div.ln-toolbar', q, kind),
        h('div.row', count, CiteChip(cite, 'TW'), CiteChip(DRUG_ABBREVIATIONS[0]?.cite, 'TW')),
        list),
      h('aside.card.ln-decoder', { 'aria-labelledby': 'gl-dec-h' },
        h('h3#gl-dec-h', icon('pill'), '處方代碼解碼'),
        h('p.small.muted', '處方代碼中的單字母藥物縮寫（指引表 5-3 註）。'),
        code, decoded,
        h('details.ln-more', h('summary', '看全部字母'), h('dl.ln-letter-dl', Object.entries(REGIMEN_LETTERS).map(([k, v]) => [h('dt', { lang: 'en' }, k), h('dd', { lang: 'en' }, v)]))))));
  draw(false); decode();
  return () => clearTimeout(timer);
}
