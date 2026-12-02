// 英文簡寫與中英文對照表、抗結核藥品名稱縮寫對照表（指引書前附表）
const CITE_TERMS = { chapter: '書前附表', ref: '英文簡寫與中英文對照表' };
const CITE_DRUGS = { chapter: '書前附表', ref: '抗結核藥品名稱縮寫對照表' };

const terms = [
  ['ADR', 'adverse drug reaction', '藥物不良反應'],
  ['AFB', 'acid-fast bacilli', '耐酸性桿菌'],
  ['ALT', 'alanine aminotransferase', '麩丙酮酸轉胺酶'],
  ['AST', 'aspartate aminotransferase', '麩草醋酸轉胺酶'],
  ['BCG', 'Bacille Calmette–Guérin', '卡介苗'],
  ['CBC/DC', 'complete blood count/differential count', '全套血球計數／白血球分類'],
  ['Ccr', 'creatinine clearance rate', '肌酸酐廓清率'],
  ['CD4', 'Cluster of Differentiation 4', ''],
  ['CDC', 'Centers for Disease Control and Prevention', '美國疾病管制與預防中心'],
  ['CNS', 'central nervous system', '中央神經系統'],
  ['CXR', 'chest X-ray (radiography)', '胸部 X 光'],
  ['DOPT', 'directly observed preventive therapy', '直接觀察預防治療'],
  ['DOTS/DOT', 'directly observed treatment short-course / directly observed therapy', '都治'],
  ['DOTS-Plus', 'directly observed treatment short-course-plus', '進階都治'],
  ['DR-TB', 'drug-resistant tuberculosis', '抗藥結核'],
  ['DST', 'drug susceptibility test', '藥物感受性試驗'],
  ['EBA', 'early bactericidal activity', '早期殺菌力'],
  ['EKG/ECG', 'electrocardiogram', '心電圖'],
  ['GDF', 'Global Drug Facility', '全球藥物購置機構'],
  ['HIV', 'human immunodeficiency virus', '人類免疫缺乏病毒'],
  ['IGRA', 'interferon-gamma release assay', '丙型干擾素釋放試驗'],
  ['LTBI', 'latent tuberculosis infection', '潛伏結核感染'],
  ['LPA', 'line probe assay', '線性探針檢測法'],
  ['MDR-TB', 'multidrug-resistant tuberculosis', '多重抗藥性結核病'],
  ['MIC', 'minimum inhibitory concentration', '最低抑菌濃度'],
  ['MTB', 'Mycobacterium tuberculosis', '結核菌'],
  ['NAA', 'nucleic acid amplification', '核酸增幅'],
  ['NAT', 'N-acetyltransferase', '乙醯轉移酶'],
  ['NTM', 'nontuberculous mycobacteria', '非結核分枝桿菌'],
  ['PCR', 'polymerase chain reaction', '聚合酶鏈鎖反應'],
  ['PT', 'prothrombin time', '凝血酵素原時間'],
  ['pre-XDR-TB', 'pre-extensively drug-resistant TB', '前驅廣泛抗藥結核病'],
  ['QTc', 'corrected QT interval', '校正 QT 間期'],
  ['TB', 'tuberculosis', '結核病'],
  ['TDM', 'therapeutic drug monitoring', '治療藥物監測'],
  ['TMTC', 'The Taiwan MDR-TB Consortium', '抗藥性結核病醫療照護體系'],
  ['TST', 'tuberculin skin test', '結核菌素皮膚試驗'],
  ['WHO', 'World Health Organization', '世界衛生組織'],
  ['XDR-TB', 'extensively drug-resistant tuberculosis', '廣泛性抗藥結核病'],
  ['Xpert', 'GeneXpert', '「賽沛」結核基因檢測'],
  ['1HP', '1 month Isoniazid + Rifapentine (daily)', '1 個月 Isoniazid + Rifapentine（LTBI 處方）'],
  ['3HP', '3 months Isoniazid + Rifapentine (once weekly)', '3 個月速克伏（LTBI 處方）'],
  ['3HR', '3 months Isoniazid + Rifampin (daily)', '3 個月 Isoniazid + Rifampin（LTBI 處方）'],
  ['4R', '4 months Rifampin (daily)', '4 個月 Rifampin'],
  ['9H', '9 months Isoniazid (daily)', '9 個月 isoniazid'],
  ['adherence', 'adherence', '服藥順從性'],
  ['continuation phase', 'continuation phase', '持續期'],
  ['intensive phase', 'intensive phase', '加強期'],
  ['re-challenge', 're-challenge', '重新試藥'],
  ['smear', 'smear', '塗片'],
  ['sensitivity', 'sensitivity', '敏感度'],
  ['specificity', 'specificity', '特異度'],
];

const drugs = [
  ['AKT-3/Trac 3', 'AKuriT-3/Trac 3', '每一錠含 INH 75 mg、RMP 150 mg、EMB 275 mg'],
  ['AKT-4/Trac 4', 'AKuriT-4/Trac 4', '每一錠含 INH 75 mg、RMP 150 mg、PZA 400 mg、EMB 275 mg'],
  ['AMK (AM)', 'Amikacin', ''],
  ['BDQ (B)', 'Bedaquiline', ''],
  ['CFZ', 'Clofazimine', ''],
  ['CLR', 'Clarithromycin', ''],
  ['CM', 'Capreomycin', ''],
  ['CS', 'Cycloserine', ''],
  ['DLM', 'Delamanid', ''],
  ['EMB (E)', 'Ethambutol', ''],
  ['ETO/ETH', 'Ethionamide', ''],
  ['FQ/FLQ', 'Fluoroquinolone', ''],
  ['GFX (G)', 'Gatifloxacin', ''],
  ['HP FDC', 'INH 300 mg / RPT 300 mg fixed-dose combination', '固定成分複方'],
  ['INH (H)', 'Isoniazid', ''],
  ['IPM', 'Imipenem', ''],
  ['IPM-CLN', 'Imipenem-cilastatin', ''],
  ['KM (K)', 'Kanamycin', ''],
  ['LFX/LEVO', 'Levofloxacin', ''],
  ['LZD', 'Linezolid', ''],
  ['MFX (M)/MOXI', 'Moxifloxacin', ''],
  ['MPM', 'Meropenem', ''],
  ['OFX', 'Ofloxacin', ''],
  ['PAS', 'Para-aminosalicylate', ''],
  ['PTO', 'Prothionamide', ''],
  ['PZA (Z)', 'Pyrazinamide', ''],
  ['RFB', 'Rifabutin', ''],
  ['RFN 300/Rina/Macox Plus 300', 'Rifinah 300/Rina/Macox Plus 300', '每一錠含 INH 150 mg、RMP 300 mg'],
  ['RFN 150', 'Rifinah 150', '每一錠含 INH 100 mg、RMP 150 mg'],
  ['RFT', 'Rifater', '每一錠含 INH 80 mg、RMP 120 mg、PZA 250 mg'],
  ['RH', 'RHZ-2', '每一錠含 RMP 75 mg、INH 50 mg'],
  ['RHZ', 'RHZ-3', '每一錠含 RMP 75 mg、INH 50 mg、PZA 150 mg'],
  ['RMP (R)', 'Rifampicin', ''],
  ['RPT', 'Rifapentine', ''],
  ['SM (S)', 'Streptomycin', ''],
  ['TBN', 'Prothionamide', ''],
  ['TRD', 'Terizidone', ''],
];

/** @type {Array<{abbr:string, en:string, zh:string, kind:'term', cite:object, source:string}>} */
export const GLOSSARY = terms.map(([abbr, en, zh]) => ({ abbr, en, zh, zhMissing: !zh, note: zh ? '' : '指引「英文簡寫與中英文對照表」未提供中文名稱', kind: 'term', cite: CITE_TERMS, source: 'TW' }));
/** @type {Array<{abbr:string, en:string, zh:string, kind:'drug', cite:object, source:string}>} */
export const NO_ZH_NAME_NOTE = '指引「抗結核藥品名稱縮寫對照表」僅列英文全名，未提供中文名稱';
/** zh 為空字串者，zhMissing 為 true，note 說明指引未提供中文名稱（不自行翻譯）。 */
export const DRUG_ABBREVIATIONS = drugs.map(([abbr, en, zh]) => ({ abbr, en, zh, zhMissing: !zh, note: zh ? '' : NO_ZH_NAME_NOTE, kind: 'drug', cite: CITE_DRUGS, source: 'TW' }));

/** 處方代碼中的單字母藥物縮寫（表 5-3 註）。 */
export const REGIMEN_LETTERS = { H: 'isoniazid', R: 'rifampin', E: 'ethambutol', Z: 'pyrazinamide', B: 'rifabutin', S: 'streptomycin', Q: 'fluoroquinolone', T: 'prothionamide', K: 'kanamycin', P: 'rifapentine' };

/** 不分大小寫搜尋縮寫、英文或中文。 */
export function lookupGlossary(text) {
  const t = String(text || '').trim().toLowerCase();
  const all = [...GLOSSARY, ...DRUG_ABBREVIATIONS];
  if (!t) return all;
  return all.filter((g) => g.abbr.toLowerCase().includes(t) || g.en.toLowerCase().includes(t) || g.zh.toLowerCase().includes(t));
}
