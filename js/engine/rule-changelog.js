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
    date: '2026-12-25',
    edition: 'TW-TB-7',
    summary: '新增抗藥性結核病（RR/MDR/pre-XDR/XDR）之處方建議、處方檢核與療程事件規則（第十二章、第十三章 13.3、第六章二線藥；台灣指引未載處以 WHO 2025 操作手冊與 2026 指引補充並標示）。',
    added: Object.freeze([
      'DR-CLASS', 'DR-NOT-RR', 'DR-TMTC', 'DR-SEV-TW', 'DR-SEV-WHO', 'DR-STATUS',
      'DR-REF-ONLY', 'DR-REG-BPALM', 'DR-REG-BPAL', 'DR-REG-BPALC', 'DR-REG-BDLLFXC', 'DR-REG-MOD9',
      'DR-REG-ORAL9', 'DR-REG-ORAL9-LZD', 'DR-ETO-PTO', 'DR-REG-LONG', 'DR-REG-STREAM-ORAL', 'DR-REG-STREAM-CONTROL',
      'DR-REG-STREAM-6M', 'DR-REG-NEXT', 'DR-REG-INDIA', 'DR-LONG-BUILD', 'DR-LONG-EFFECTIVE', 'DR-LONG-GROUPC',
      'DR-XDR', 'DR-EXCL-AGE14', 'DR-EXCL-PREG-PA', 'DR-EXCL-SEVERE-EP', 'DR-EXCL-FQ', 'DR-EXCL-SEVERE-PTB',
      'DR-EXCL-STREAM', 'DR-CHILD-ORAL9', 'DR-CHILD-13', 'DR-AGE-BDQ-DLM', 'DR-LZD-AVOID', 'DR-WHO-LZD-LAB',
      'DR-WHO-EXPOSURE', 'DR-WHO-CRITERIA', 'DR-PREFER', 'DR-PREG-AVOID', 'DR-PREG-TW', 'DR-PREG-WHO',
      'DR-DOSE-T12-1', 'DR-DOSE-T12-2', 'DR-DOSE-STREAM', 'DR-DOSE-T13-2', 'DR-DOSE-WHO-BAND', 'DR-DOSE-AG',
      'DR-BDQ-SCHEME', 'DR-DOSE-ROUND', 'DR-DOSE-CONFLICT', 'DR-DOSE-NONE', 'DR-RENAL-TW', 'DR-RENAL-AG',
      'DR-RENAL-WHO', 'DR-QT', 'DR-QT-WHO', 'DR-BDQ-DDI', 'DR-DDI-WHO', 'DR-LZD-SSRI',
      'DR-HEPATIC-WHO', 'DR-HIV', 'DR-LABS-UNKNOWN', 'DR-CROSS-RES', 'DR-CONSENT', 'DR-AVAIL',
      'DR-CARBAPENEM-CLAV', 'DR-B6', 'DR-MONITOR', 'DR-EVT-BDQ-GAP', 'DR-EVT-LZD9', 'DR-EVT-FQ',
      'DR-EVT-FAIL', 'DR-EVT-ORAL9-EXT', 'DR-EVT-BPAL-EXT', 'DR-EVT-STREAM-EXT', 'DR-EVT-WHO', 'DR-ATS-BPAL', 'DR-ATS-LONG', 'DR-ATS-DOSE', 'DR-EVT-NONE',
      'DR-AUD-INPUT', 'DR-AUD-DST', 'DR-AUD-EXCL', 'DR-AUD-COMPOSITION', 'DR-AUD-BDQ', 'DR-AUD-LZD',
      'DR-AUD-COUNT', 'DR-AUD-DOSE', 'DR-AUD-FREQ', 'DR-AUD-RENAL', 'DR-AUD-DURATION', 'DR-AUD-SAFETY',
      'DR-AUD-UNMATCHED',
    ]),
    changed: Object.freeze([]),
    retired: Object.freeze([]),
  }),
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
