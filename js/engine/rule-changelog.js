// 指引版次、規則改版紀錄、已停用規則與人工核對紀錄（純資料，由人維護）。
// 指引改版時的完整步驟見專案 README「指引改版流程」。

/** 本工具支援過的指引版次。新版次加在這裡，並把 CURRENT_EDITION 指向它。 */
export const EDITIONS = Object.freeze({
  'TW-TB-7': Object.freeze({
    id: 'TW-TB-7',
    label: '台灣結核病診治指引第七版',
    short: '第七版',
    publisher: '衛生福利部疾病管制署',
    note: '第十二章為 2024/10/18 修訂版',
    chapterRevisions: Object.freeze({ 第十二章: '2024/10/18 修訂版' }),
    textDir: 'raw/text/TW-TB-7',
  }),
});

/** 目前畫面上所有建議所依據的版次 */
export const CURRENT_EDITION = 'TW-TB-7';

/**
 * 人工核對紀錄：規則代碼 → { edition, by, on, note? }。
 * 自動比對只能確認「原句或章節還在」，內容是否仍正確需由熟悉指引的人核對後登錄於此。
 * 指引改版後，原句未逐字相符的規則必須在這裡登錄新版次的核對，才會從「待複核」移除。
 */
export const HUMAN_REVIEWS = Object.freeze({
});

/**
 * 已停用的規則。規則被新版指引取代或刪除時，從 rules.js 移到這裡（保留原內容），不直接刪除。
 * 每筆：{ id, title, domain, condition, action, cite:{chapter, ref, quote?}, source,
 *         edition（最後適用的版次）, retiredOn, reason, replacedBy? }
 */
export const RETIRED_RULES = Object.freeze([
]);

/**
 * 改版紀錄（新的在前）。每筆：{ date, edition, summary, added:[id], changed:[{id, what}], retired:[id] }。
 * added 可寫 'ALL' 表示該版次初次建立整份目錄。
 */
export const RULE_CHANGELOG = Object.freeze([
  Object.freeze({
    date: '2026-12-08',
    edition: 'TW-TB-7',
    summary: '為每條規則加上依據版次與核對狀態；建立改版紀錄。修正 3 條規則所附原句，使其與指引逐字相符（規則內容未變）。',
    added: Object.freeze([]),
    changed: Object.freeze([
      Object.freeze({ id: 'DOSE-RENAL-TIW', what: '所附原句改為與 4.7 逐字相符' }),
      Object.freeze({ id: 'DOSE-RENAL-NOCHANGE', what: '所附原句改為與 4.7 逐字相符' }),
      Object.freeze({ id: 'INT-TW-NEW-LT4W', what: '所附原句補上「(New patient)」，與 2.3 逐字相符' }),
    ]),
    retired: Object.freeze([]),
  }),
  Object.freeze({
    date: '2026-12-01',
    edition: 'TW-TB-7',
    summary: '依第七版建立規則目錄（處方引擎與診斷共 433 條）。',
    added: 'ALL',
    changed: Object.freeze([]),
    retired: Object.freeze([]),
  }),
]);
