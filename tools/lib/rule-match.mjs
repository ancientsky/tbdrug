// 規則與指引文字的自動比對（純函式，無檔案存取）。供 tools/verify-rules.mjs 與測試共用。
//
// 比對結果 found：
//   'quote'   規則所附原句在指引文字中逐字找到（以「…」節略者，每一段都逐字找到）
//   'partial' 原句大部分找到（常見於表格：PDF 轉文字時儲存格內容會被其他欄打斷）
//   'anchor'  沒有附原句，但引用的章節編號、表號、圖號都還在
//   'manual'  沒有可自動比對的線索（例如只寫「前言」）
//   'missing' 原句找不到，或引用的章節／表／圖已不存在

/** 正規化：去空白、統一全半形與各式連接號／引號，讓排版差異不影響比對 */
export function normalizeText(s) {
  return String(s ?? '').normalize('NFKC')
    .replace(/[\s­​]+/g, '')
    .replace(/[~～〜∼]/g, '~')
    .replace(/[–—−‐‑－-]/g, '-')
    .replace(/[≧≥]/g, '≥').replace(/[≦≤]/g, '≤')
    .replace(/[「」『』“”"'‘’]/g, '')
    .toLowerCase();
}

/** 建立一個版次的比對語料 */
export function buildCorpus(texts) {
  const raw = texts.join('\n\f\n');
  return { raw, norm: normalizeText(raw) };
}

const NGRAM = 6;
export const PARTIAL_THRESHOLD = 0.6;

/** 原句比對：回傳 {level:'quote'|'partial'|'missing', coverage} */
export function matchQuote(quote, corpus) {
  const parts = String(quote).split(/…+|\.{3,}/).map(normalizeText).filter((p) => p.length >= 4);
  if (!parts.length) return { level: 'missing', coverage: 0 };
  if (parts.every((p) => corpus.norm.includes(p))) return { level: 'quote', coverage: 1 };
  let total = 0, hit = 0;
  for (const p of parts) {
    if (p.length <= NGRAM) { total += 1; if (corpus.norm.includes(p)) hit += 1; continue; }
    for (let i = 0; i + NGRAM <= p.length; i += 1) { total += 1; if (corpus.norm.includes(p.slice(i, i + NGRAM))) hit += 1; }
  }
  const coverage = total ? hit / total : 0;
  return { level: coverage >= PARTIAL_THRESHOLD ? 'partial' : 'missing', coverage: Math.round(coverage * 100) / 100 };
}

/** 從出處字串取出可比對的錨點：章節編號（6.1.1）、表號（表 6-1）、圖號（圖 3-1） */
export function extractAnchors(cite) {
  const s = `${cite?.chapter ?? ''} ${cite?.ref ?? ''}`.normalize('NFKC');
  const out = new Set();
  for (const m of s.matchAll(/(表|圖)\s*(\d{1,2}-\d{1,2})/g)) out.add(`${m[1]} ${m[2]}`);
  for (const m of s.matchAll(/(?<![\d.\-])(\d{1,2}(?:\.\d{1,2}){1,3})(?![\d.])/g)) out.add(m[1]);
  return [...out];
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 錨點是否仍存在：表／圖比對「表 6-1」；章節編號須出現在行首（標題）或前後不是數字 */
export function anchorExists(anchor, corpus) {
  const tf = anchor.match(/^(表|圖) (\d+-\d+)$/);
  if (tf) return new RegExp(`${tf[1]}\\s*${esc(tf[2])}(?!\\d)`).test(corpus.raw.normalize('NFKC'));
  return new RegExp(`(?<![\\d.])${esc(anchor)}(?![\\d.]|\\s*(?:mg|kg|ml|%|公斤|毫克))`, 'i').test(corpus.raw.normalize('NFKC'));
}

/** 單一規則的自動比對。rule：{cite:{chapter, ref, quote?}, source} */
export function checkRule(rule, corpus) {
  const cite = rule.cite || {};
  const anchors = extractAnchors(cite);
  const missingAnchors = anchors.filter((a) => !anchorExists(a, corpus));
  if (cite.quote) {
    const q = matchQuote(cite.quote, corpus);
    if (q.level === 'quote') return { found: 'quote', anchors, missingAnchors };
    if (q.level === 'partial') return { found: 'partial', coverage: q.coverage, anchors, missingAnchors };
    return { found: 'missing', why: 'quote', coverage: q.coverage, anchors, missingAnchors };
  }
  if (!anchors.length) return { found: 'manual', anchors, missingAnchors };
  if (missingAnchors.length) return { found: 'missing', why: 'anchor', anchors, missingAnchors };
  return { found: 'anchor', anchors, missingAnchors };
}
