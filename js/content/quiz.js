// 題庫與批改邏輯（純資料 + 純函式）
// 題型：single 單選｜multi 複選｜numeric 數值（含容許誤差）｜order 排序｜match 配對
// audience：'clinician' 臨床醫師｜'public_health' 公衛人員｜'student' 學生；level：1 基礎、2 進階、3 挑戰
const c = (chapter, ref) => ({ chapter, ref });
const ALL = ['clinician', 'public_health', 'student'];
const CL = ['clinician'];
const CP = ['clinician', 'public_health'];
const CS = ['clinician', 'student'];
const PH = ['public_health'];

let n = 0;
const base = (type, topic, audience, level, prompt, explanation, cite, extra) => ({ id: `q${String(++n).padStart(3, '0')}`, type, topic, audience, level, prompt, explanation, cite, source: 'TW', ...extra });
const single = (topic, audience, level, prompt, options, answer, explanation, cite) => base('single', topic, audience, level, prompt, explanation, cite, { options, answer });
const multi = (topic, audience, level, prompt, options, answer, explanation, cite) => base('multi', topic, audience, level, prompt, explanation, cite, { options, answer });
const numeric = (topic, audience, level, prompt, answer, unit, tolerance, compute, explanation, cite) => base('numeric', topic, audience, level, prompt, explanation, cite, { answer, unit, tolerance, compute });
const order = (topic, audience, level, prompt, items, answer, explanation, cite) => base('order', topic, audience, level, prompt, explanation, cite, { items, answer });
const match = (topic, audience, level, prompt, left, right, answer, explanation, cite) => base('match', topic, audience, level, prompt, explanation, cite, { left, right, answer });

const PZA_BANDS = [[40, 55, 1000], [56, 75, 1500], [76, null, 2000]];
const EMB_BANDS = [[40, 55, 800], [56, 75, 1200], [76, null, 1600]];
const AKT_BANDS = [[30, 37, 2], [38, 54, 3], [55, 70, 4], [71, null, 5]];
const PEDS_FDC_BANDS = [[4, 7, 1], [8, 11, 2], [12, 15, 3], [16, 24, 4]];

export const QUIZ = [
  // ───── 診斷與定義 ─────
  single('diagnosis', ALL, 1, '痰塗片耐酸性染色鏡檢，每 mL 痰檢體約需多少隻細菌才能檢出？', ['10–100 隻', '500–1,000 隻', '5,000–10,000 隻', '100,000 隻以上'], 2, '塗片每 mL 痰需約 5,000 至 10,000 隻細菌方能檢出，因此塗片陰性不能排除結核病；培養每 mL 10–100 隻即可偵測。', c('第三章', '3.3.2、3.3.3')),
  single('diagnosis', ALL, 1, '所有懷疑肺結核的病人，痰檢體至少應送幾次？', ['1 次', '至少 2 次，最佳 3 次，且至少 1 次為清晨痰', '5 次', '只需在治療後送'], 1, '必須送痰至少 2 次，最佳為 3 次，並且至少有 1 次為清晨之痰檢體。', c('第三章', '3.3.2')),
  single('diagnosis', CS, 2, '痰塗片陽性、NAAT 陰性（已排除 PCR 抑制物），最合理的判讀是？', ['確診肺結核', '審慎評估是否為非結核分枝桿菌', '檢體無任何分枝桿菌', '多重抗藥結核'], 1, '若無抑制物影響，可推測痰中存在非結核分枝桿菌而無結核分枝桿菌。', c('第三章', '3.3.5-2、表 3-1')),
  single('diagnosis', CS, 2, '痰塗片陰性、NAAT 陽性，判讀為？', ['可排除結核病', '高度懷疑為結核分枝桿菌', '必為偽陽性', '非結核分枝桿菌'], 1, 'AFB(−) 但 NAAT(＋)：高度懷疑為結核分枝桿菌，可依臨床判斷再做另一套檢體 NAAT。', c('第三章', '表 3-1')),
  single('diagnosis', CL, 2, '胸部 X 光高度懷疑肺結核但塗片與 NAAT 皆陰性，可給予抗生素治療 1 星期後複查。此時不可使用哪些抗生素？', ['penicillin 類', 'cephalosporin 類', 'fluoroquinolones 及 aminoglycoside 類', 'macrolide 類'], 2, '試驗性抗生素須排除 fluoroquinolones 及 aminoglycoside 類。', c('第三章', '3.4.2-2-1(3)')),
  multi('diagnosis', ALL, 2, '下列何者符合「細菌學確診之結核個案」？（複選）', ['檢體培養陽性且鑑定為結核分枝桿菌群', '塗片陽性且 NAAT 陽性', '僅塗片陽性', 'IGRA 陽性且胸部 X 光異常'], [0, 1], '細菌學確診：結核分枝桿菌群培養陽性；或塗片陽性且 NAAT 陽性。', c('第二章', '2.1')),
  multi('diagnosis', CP, 2, '下列哪些個案應進行快速分子抗藥性檢測？（複選）', ['治療失落後再治個案', 'MDR-TB 接觸者轉為個案', '治療 2 個月痰培養仍陽性', 'LTBI 治療個案結核病發病', '所有 65 歲以上新病人'], [0, 1, 2, 3], '指引列有 11 類適用族群；年齡本身並非適應症。', c('第三章', '3.3.5-3')),
  single('diagnosis', ALL, 1, '固體培養基培養陰性，需等待多久才能發出陰性報告？', ['2 星期', '4 星期', '6 星期', '8 星期'], 3, '固體培養陰性須等待 8 星期；自動化液體培養陰性須等待 6 星期。', c('第三章', '3.3.3')),
  single('diagnosis', ALL, 1, '關於結核菌素皮膚測驗與 IGRA 在活動性結核病診斷的角色，何者正確？', ['陽性即可確診活動性結核病', '陰性即可排除結核病', '無法區分潛伏感染與活動性結核病，不列為診斷依據', '只適用於成人'], 2, '兩者敏感度與特異度皆非 100%，且無法區分潛伏結核感染或活動性結核病。', c('第三章', '3.3.6')),
  single('reporting', CP, 1, '醫師診斷為潛伏結核感染並給予 LTBI 治療，是否需通報結核病？', ['需要', '不需要', '視年齡而定', '僅 3HP 需要'], 1, '醫師診斷為潛伏結核感染而施予治療者，不需通報。', c('第二章', '2.5 註解 1')),
  single('reporting', CP, 2, '痰塗片陰性、NAAT 陽性，但培養結果尚未出來，醫師尚未決定給予完整療程。是否應通報？', ['不需通報', '應通報', '等培養陽性再通報', '只有塗片陽性才通報'], 1, '塗片陰性雖有 NAAT 陽性但尚未有培養結果的病人，亦應通報，以避免完成診斷前丟失。', c('第二章', '2.5-3-1')),
  single('definitions', ALL, 1, '「治療失敗」的定義為？', ['治療滿 2 個月塗片仍陽性', '治療滿 4 個月後痰培養仍陽性，或治療前培養陰性、治療 2 個月後變為培養陽性', '治療滿 6 個月胸部 X 光未改善', '中斷治療 2 個月'], 1, '依第二章 2.6.1 定義。', c('第二章', '2.6.1')),
  single('definitions', ALL, 1, '「失落」（Loss to follow-up）的定義為連續中斷治療多久以上？', ['2 週', '1 個月', '2 個月', '6 個月'], 2, '連續中斷治療兩個月以上。', c('第二章', '2.6.1')),
  single('definitions', ALL, 1, '「新病人」是指不曾接受抗結核藥治療，或曾接受少於多久抗結核藥治療之病人？', ['1 週', '2 週', '4 週', '8 週'], 2, '曾接受少於四週抗結核藥治療者仍為新病人。', c('第二章', '2.3')),
  single('definitions', CL, 3, '廣泛抗藥結核（XDR-TB）的定義為？', ['對 INH 及 RMP 抗藥', 'MDR／RR-TB 且對任一 fluoroquinolone 抗藥', '符合 pre-XDR-TB，且對 linezolid 或 bedaquiline 抗藥', '對所有一線藥抗藥'], 2, 'pre-XDR：RR／MDR 加上任一 FQ 抗藥；XDR：pre-XDR 再加上 Group A 之 linezolid 或 bedaquiline 抗藥。', c('第二章', '2.4')),

  // ───── 標準治療與劑量 ─────
  single('treatment', ALL, 1, '新病人的標準處方為？', ['INH + RMP 6 個月', '加強期 INH + RMP + PZA + EMB 2 個月，持續期 INH + RMP + EMB 4 個月', 'INH + EMB 18 個月', 'INH 9 個月'], 1, 'INH 和 RMP 都敏感者，持續期可考慮停用 EMB。', c('第四章', '4.2')),
  numeric('treatment', ALL, 1, '指引以 1 個月 30 天計算。標準加強期 2 個月共幾天？', 60, '天', 0, { kind: 'product', a: 2, b: 30 }, '加強期 2 個月（1 個月以 30 天計算）＝ 60 天。', c('第四章', '4.2')),
  multi('treatment', CS, 2, '下列哪些情形應將持續期延長為 7 個月？（複選）', ['胸部 X 光有廣泛結核侵犯或開洞病灶', '第二個月痰培養仍為陽性', '加強期沒有全程使用 PZA', '病人年齡超過 65 歲'], [0, 1, 2], '年齡本身不是延長的條件。', c('第四章', '4.2')),
  single('treatment', ALL, 1, '抗結核藥物的服用方式，何者正確？', ['同一種藥打散在三餐後吃', '一天吃 1 次，時間最好固定，不必強調空腹', '隔日服用', '只在有症狀時服用'], 1, '指示病人一天吃 1 次藥；不宜把同一種藥打散在一天的不同時間吃。', c('第四章', '4.2-2')),
  numeric('dosing', ALL, 1, '成人 45 kg，rifampin 一般用法為 150 mg/顆 × 3 顆。每日劑量為多少 mg？', 450, 'mg', 0, { kind: 'product', a: 3, b: 150 }, '50 kg 以下 RMP 150 mg × 3 顆 = 450 mg（10 mg/kg）。', c('第六章', '表 6-1')),
  numeric('dosing', ALL, 1, '成人 68 kg，pyrazinamide 一般每日劑量為多少 mg？', 1500, 'mg', 0, { kind: 'band', weightKg: 68, bands: PZA_BANDS }, '56–75 kg：500 mg × 3 顆 = 1500 mg。', c('第六章', '表 6-1')),
  numeric('dosing', ALL, 1, '成人 80 kg，ethambutol 一般每日劑量為多少 mg？', 1600, 'mg', 0, { kind: 'band', weightKg: 80, bands: EMB_BANDS }, '≥ 76 kg：400 mg × 4 顆 = 1600 mg（每日最大劑量）。', c('第六章', '表 6-1')),
  numeric('dosing', CP, 1, '成人 45 kg 使用 AKuriT-4／Trac 4，依體重分級每日幾錠？', 3, '錠', 0, { kind: 'band', weightKg: 45, bands: AKT_BANDS }, '38–54 kg 每日 3 錠。（表 6-2 另註：50 kg 以上可考慮依病人肝腎功能調整至每日 4 錠，故 50–54 kg 時 3 或 4 錠皆可能符合指引；45 kg 則為 3 錠。）', c('第六章', '6.1.7、表 6-2')),
  numeric('dosing', CP, 2, 'AKuriT-4 每錠含 PZA 400 mg。每日 4 錠時 PZA 劑量為多少 mg？', 1600, 'mg', 0, { kind: 'product', a: 4, b: 400 }, '4 × 400 = 1600 mg。', c('第六章', '6.1.7')),
  numeric('dosing', CP, 2, 'Rifater 成人依體重每 10 公斤服用 1 錠。50 kg 病人每日幾錠？', 5, '錠', 0, { kind: 'perUnit', weightKg: 50, per: 10, max: 5 }, '50 ÷ 10 = 5 錠（每日最多 5 錠；體重小於 40 kg 不建議使用）。', c('第六章', '6.1.7')),
  numeric('dosing', PH, 2, '48 kg 病人被開立 rifampin 600 mg/日，相當於每公斤多少 mg？（取小數一位）', 12.5, 'mg/kg', 0.05, { kind: 'ratio', num: 600, den: 48, decimals: 1 }, '600 ÷ 48 = 12.5 mg/kg，超出 10（8–12）mg/kg；未滿 50 kg 一般為 450 mg。', c('第六章', '6.1.2、表 6-1')),
  single('dosing', CP, 1, '48 kg 病人若使用 INH + RMP 二合一複方，應選？', ['Rifinah 300 每日 2 錠', 'Rifinah 150 每日 3 錠', 'Rifinah 300 每日 3 錠', 'Rifinah 150 每日 1 錠'], 1, '50 公斤以上每日服 RFN300 二錠；未滿 50 公斤每日服 RFN150 三錠。', c('第六章', '6.1.7')),
  single('renal', CP, 2, '肌酐酸廓清率 < 30 mL/min 的病人，哪些藥需將頻率改為每週 3 次（每次劑量不變）？', ['INH 與 RMP', 'EMB 與 PZA', '四種藥皆須', '四種藥皆不須'], 1, 'INH 及 RMP 不須改變劑量和頻率，但應加開 pyridoxine；EMB 及 PZA 劑量不變、頻率改每週 3 次。', c('第四章', '4.7')),
  single('renal', CP, 1, '血液透析病人，透析當天的抗結核藥應何時服用？', ['透析前', '透析中', '透析後', '當天停藥'], 2, '透析當天的藥建議於透析後吃。', c('第四章', '4.7')),
  single('renal', CP, 2, '腎功能不全病人可否開立 AKuriT-4 或 Rifater？', ['可以，劑量相同', '不應開立，以避免 PZA 過量', '可以，但需加倍', '僅 Rifater 可以'], 1, '腎功能不全者不應開立 AKT-4 及 Rifater。', c('第六章', '6.1.7')),
  multi('treatment', ALL, 2, '下列哪些情形可以考慮給予 pyridoxine（vitamin B6）？（複選）', ['糖尿病', '懷孕', '感染 HIV', '酗酒', '高血壓'], [0, 1, 2, 3], '4.2-4 列舉「可以考慮」給予的情形：糖尿病、腎功能不全、營養不良、慢性肝病、酗酒、感染 HIV、末梢神經炎、懷孕、哺乳、使用 cycloserine／高劑量 INH。其中治療結核病的孕婦，4.6.2-1 措辭更強：「服用 INH 時，應同時開給她 pyridoxine」。', c('第四章', '4.2-4、4.6.2-1')),
  single('pregnancy', ALL, 1, '孕婦結核病治療，下列何藥為禁忌？', ['isoniazid', 'rifampin', 'pyrazinamide', 'streptomycin'], 3, '孕婦可以吃 PZA；aminoglycosides（SM、KM、AMK）於孕婦為禁忌症。', c('第四章', '4.6.2；第六章 6.1.5')),
  single('dosing', CL, 2, '成人 60 kg 使用 rifabutin（150 mg/顆）取代 rifampin，一般每日幾顆？', ['1 顆', '1.5 顆', '2 顆', '4 顆'], 2, '≤ 30 kg 1 顆；31–45 kg 1.5 顆；≥ 46 kg 2 顆（最大 300 mg）。', c('第六章', '表 6-1')),
  numeric('hiv', CL, 2, '依指引 9.3.1 內文，rifabutin 若必須與含 ritonavir 或 cobicistat 的抗愛滋病毒藥物併用，每日劑量降為多少 mg？', 150, 'mg', 0, { kind: 'product', a: 300, b: 0.5 }, '9.3.1：劑量降低為原劑量的 1/2，亦即 150 mg 每日 1 次。注意：表 9-1 與表 9-2 註二指出 rifabutin 與 darunavir/cobicistat「不建議同時使用」，且 ritonavir 在臺灣已無法取得；本題僅考 9.3.1 之劑量原則，實際選藥以表列組合為準。', c('第九章', '9.3.1、表 9-1、表 9-2 註')),
  single('retreatment', CL, 2, '曾接受治療的病人，藥敏結果尚無法取得時，建議處方為？', ['2HRZE／4HR', '全程 INH + RMP + PZA + EMB 6–9 個月', 'INH + RMP 12 個月', '直接使用 MDR 處方'], 1, '病灶廣泛或開洞者可於加強期再加入 SM；得到藥敏且 INH、RMP 均敏感後可依 4.2 處方。', c('第四章', '4.3')),
  single('treatment', CS, 2, '持續期何時可以停用 EMB？', ['任何時候皆可', '傳統藥敏確定 INH 和 RMP 均敏感且臨床病情改善', '加強期第 1 週', '永遠不可'], 1, '痰塗片持續陽性者，如無相關不良反應，可考慮保留 EMB 和 PZA 直到病情較明確改善。', c('第四章', '4.5-3')),

  // ───── 監測與不良反應 ─────
  multi('monitoring', ALL, 1, '治療中至少應在哪些時間點收集痰追蹤塗片及培養？（複選）', ['治療約 2 個月', '治療約 5 個月', '完治時', '治療第 3 天'], [0, 1, 2], '另治療滿 4 個月須驗痰確認是否治療失敗；陽性者每月追蹤至陰轉。', c('第五章', '5.1.2-2')),
  single('hepatitis', ALL, 1, '治療前肝功能正常、無肝炎症狀的病人，AST/ALT 超過正常上限幾倍須停藥？', ['2 倍', '3 倍', '5 倍', '10 倍'], 2, '無症狀 > 5 倍；有肝炎症狀 > 3 倍（或 total bilirubin > 3 mg/dL）即符合肝炎定義。', c('第五章', '5.2.1-2-1、5.2.2-1-1')),
  numeric('hepatitis', CS, 2, '病人 ALT 130 U/L，正常上限 40 U/L。ALT 為正常上限的幾倍？（取小數兩位）', 3.25, '倍', 0.01, { kind: 'ratio', num: 130, den: 40, decimals: 2 }, '130 ÷ 40 = 3.25 倍：有肝炎症狀者已達停藥標準（> 3 倍）；無症狀者尚未達 5 倍，可密切觀察。', c('第五章', '5.2.1')),
  order('hepatitis', CS, 2, '藥物性肝炎恢復後，漸進式給藥試驗的加藥順序（由先到後）？', ['PZA', 'INH', 'RMP'], [1, 2, 0], 'INH → RMP → PZA；過程中可同時使用足量 EMB。', c('第五章', '表 5-1')),
  order('rash', CS, 2, '嚴重皮疹緩解後，藥物減敏試驗的順序（由先到後）？', ['EMB', 'PZA', 'INH', 'RMP'], [2, 3, 0, 1], 'INH → RMP → EMB → PZA，由小劑量至足夠劑量。', c('第五章', '5.2.2-2、表 5-2')),
  single('adverse', CL, 3, '嚴重血球細胞減少恢復後，漸進式給藥的建議順序為？', ['INH → RMP → PZA', 'INH → EMB → PZA', 'RMP → INH → EMB', 'PZA → EMB → INH'], 1, '最常見的引發藥物為 rifabutin，其次為 RMP；恢復後依 INH → EMB → PZA 順序試藥。', c('第五章', '5.2.2-5')),
  single('hyperuricemia', ALL, 1, '無關節炎症狀時，血清尿酸在多少 mg/dL 以下只需多喝水、低普林飲食而不必停用 PZA？', ['7', '9', '11', '13'], 3, '尿酸 13 mg/dL 以下且無關節炎症狀，暫不停藥也不使用降尿酸藥物。', c('第五章', '5.2.1-1-3')),
  single('hyperuricemia', CS, 2, 'PZA 引起的高尿酸血症，為何不建議使用 allopurinol？', ['會降低 INH 濃度', '與 PZA 有交互作用，會增加血中 pyrazinoic acid 濃度', '會造成視神經炎', '健保不給付'], 1, 'PZA 造成尿酸增加不可使用 allopurinol 治療；需長期使用可考慮 benzbromarone。', c('第六章', '6.1.3-4-2')),
  match('adverse', ALL, 1, '請將藥物與其代表性不良反應配對。', ['isoniazid', 'rifampin', 'pyrazinamide', 'ethambutol', 'streptomycin'], ['視神經炎', '周邊神經炎', '耳毒性', '體液呈橘紅色', '高尿酸血症'], [1, 3, 4, 0, 2], '表 6-1：INH 肝、神經；RMP 體液／尿液變橘；PZA 肝、高尿酸血症；EMB 視神經炎；SM 耳毒性、腎毒性。', c('第六章', '表 6-1、表 6-3')),
  match('adverse', CL, 2, '請將二線藥物與其代表性不良反應配對。', ['cycloserine', 'linezolid', 'fluoroquinolone', 'prothionamide'], ['肌腱斷裂、QT 間期延長', '中樞神經毒性（精神失常、驚厥）', '唾液金屬味、甲狀腺功能低下', '血球減少、周邊與視神經病變'], [1, 3, 0, 2], '依第六章 6.2 各藥不良反應。', c('第六章', '6.2.1、6.2.3、6.2.5、6.2.6')),
  single('hepatitis', CL, 3, '發生藥物性肝炎，但因結核病情嚴重必須繼續抗結核治療，建議的過渡處方為？', ['INH + RMP', '一種針劑 + EMB + 一種 fluoroquinolone', 'PZA + EMB', '單用 fluoroquinolone'], 1, '因 FQ 也可能造成肝炎，治療過程仍須持續追蹤肝功能。', c('第五章', '5.2.2-1-3(2)、圖 5-1')),
  single('hepatitis', CL, 2, '表 5-1 藥物性肝炎漸進式給藥試驗，第 1 天 INH 的劑量為？', ['50 mg', '100 mg', '200 mg', '足量'], 1, '第 1 天 100 mg、第 2 天 200 mg、第 3–5 天 full dose。（皮疹減敏表 5-2 則為第 1 天 50 mg。）', c('第五章', '表 5-1')),
  single('adverse', CL, 2, '使用抗結核藥物後 creatinine 上升超過多少 mg/dL 屬須停藥之不良反應？', ['0.1', '0.3', '0.5', '2.0'], 2, '同時留意是否有腎前或腎後等其他原因。', c('第五章', '5.2.1-2-6')),
  single('monitoring', CP, 1, '使用 ethambutol 的病人，視力及辨色力宜多久檢查一次？', ['每週由醫師檢查', '每月', '每 3 個月', '完治時一次'], 1, '宜每月檢查視力及辨色力；加入都治者關懷員亦每週協助視力評估。', c('第五章', '5.1.2-6；第六章 6.1.4')),
  single('regimen-adjust', CL, 3, '因不良反應無法使用 PZA，藥敏結果未知時，表 5-3 建議處方為？', ['9HRE', '6HRE', '2HRE／4HR', '18HE'], 0, '無法使用 Z：無藥敏結果 9HRE；藥敏結果已知 9HR(E)。', c('第五章', '表 5-3')),
  single('regimen-adjust', CL, 3, '因不良反應無法使用 INH，且藥敏結果未知時，表 5-3 建議處方為？', ['9REZS', '6REZ', '2RZE／4RE', '18REZ'], 0, '無法使用 H：無藥敏結果 9REZS；藥敏結果已知 9REZ。', c('第五章', '表 5-3')),
  single('monitoring', CP, 1, '完成治療後的追蹤建議為？', ['不需追蹤', '完治後第一年每半年一次，此後每年一次', '每月一次持續 5 年', '僅有症狀時'], 1, '追蹤時建議安排胸部 X 光，若有呼吸道症狀也應考慮驗痰。', c('第五章', '5.1.3')),
  multi('monitoring', CS, 2, '治療前及開始治療後，建議在哪些週數考慮安排血液及生化檢查？（複選）', ['第 2 週', '第 4 週', '第 8 週', '第 1 天後每天'], [0, 1, 2], '治療前以及開始治療後第 2、4、8 週；有肝炎、HIV 或基礎值異常者應更密集。', c('第五章', '5.1.2-5')),

  // ───── 特殊族群 ─────
  single('hiv', CL, 2, '愛滋病毒感染者發生結核病（非多重抗藥、非神經系統），建議療程為？', ['6 個月', '9 個月', '12 個月', '18 個月'], 1, '建議 9 個月；神經系統結核病則為 12 個月。', c('第九章', '9.3.2')),
  single('hiv', CL, 3, 'CD4 低於 50 cells/μL、無結核性腦膜炎的感染者，抗愛滋病毒藥物建議何時開始？', ['抗結核藥物開始後 2 星期內', '8–12 星期後', '結核病完治後', '與抗結核藥同一天絕對必要'], 0, '2 星期內開始可降低死亡率；合併結核性腦膜炎者則為 2 到 8 週後。', c('第九章', '9.4')),
  single('hiv', CL, 3, '併用 rifampin 時，dolutegravir 的建議劑量為？', ['50 mg 每日 1 次', '50 mg 每日 2 次', '25 mg 每日 1 次', '禁用'], 1, 'DTG 由 50 mg QD 改為 50 mg BID；RAL 由 400 mg BID 改為 800 mg BID。', c('第九章', '表 9-2')),
  single('extrapulmonary', CL, 2, '依臺灣指引，結核性腦膜炎建議療程為？', ['6 個月', '9 個月', '12–18 個月', '24 個月'], 2, '結核性腦膜炎 12–18 個月；骨結核 9–12 個月；其餘肺外結核同肺結核。', c('第七章', '7.9')),
  single('extrapulmonary', CL, 2, '依臺灣指引，骨結核建議療程為？', ['6 個月', '9–12 個月', '18 個月', '24 個月'], 1, '同上。', c('第七章', '7.9')),
  single('pediatric', CS, 2, '兒童結核病處方中，幾歲以下不建議使用 ethambutol？', ['未滿 1 歲', '未滿 2 歲', '未滿 4 歲', '未滿 12 歲'], 2, '未滿四歲不建議使用 EMB。', c('第八章', '表 8-1 註')),
  numeric('pediatric', CS, 2, '18 kg 兒童，isoniazid 以 10 mg/kg 計算，每日劑量為多少 mg？', 180, 'mg', 0, { kind: 'mgkg', weightKg: 18, perKg: 10, max: 300 }, '< 30 kg：10（7–15）mg/kg，最大 300 mg → 180 mg。', c('第八章', '表 8-2')),
  numeric('pediatric', CS, 2, '18 kg 兒童，rifampicin 以 15 mg/kg 計算，每日劑量為多少 mg？', 270, 'mg', 0, { kind: 'mgkg', weightKg: 18, perKg: 15, max: 600 }, '15（10–20）mg/kg，最大 600 mg → 270 mg。', c('第八章', '表 8-2')),
  numeric('pediatric', CS, 2, '12 kg 兒童，pyrazinamide 以 35 mg/kg 計算，每日劑量為多少 mg？', 420, 'mg', 0, { kind: 'mgkg', weightKg: 12, perKg: 35, max: 2000 }, '35（30–40）mg/kg，最大 2 g → 420 mg。', c('第八章', '表 8-2')),
  numeric('pediatric', CP, 2, '9 kg 嬰兒使用兒童複方可溶錠（RHZ 75/50/150），加強期每日幾顆？', 2, '顆', 0, { kind: 'band', weightKg: 9, bands: PEDS_FDC_BANDS }, '4–7 kg 1 顆；8–11 kg 2 顆；12–15 kg 3 顆；16–24 kg 4 顆。', c('第八章', '表 8-3')),
  single('pediatric', CL, 3, '確定為卡介苗肺外感染之病人，治療上須注意卡介苗菌株對何藥具抗藥性？', ['isoniazid', 'rifampicin', 'pyrazinamide', 'ethambutol'], 2, '可用 INH 與 RMP 治療 9–12 個月；卡介苗菌株對 pyrazinamide 有抗藥性。', c('第八章', '8.2.3-4-4')),

  // ───── 抗藥性結核 ─────
  single('drug-resistance', CL, 2, '開始治療前即得知 INH 抗藥、RMP 敏感（Hr-TB），建議處方為？', ['2HRZE／4HR', '6 個月 (H)REZ + levofloxacin', '9HRE', '18 個月二線藥'], 1, '使用 LFX 前應排除 RMP 抗藥（含 borderline RIF resistance）。', c('第十二章', '12.3.1')),
  single('drug-resistance', CL, 2, 'BPaLM 處方的治療時間為？', ['4 個月', '固定 6 個月', '9 個月', '18–20 個月'], 1, '6 BDQ-Pa-LZD-MFX，治療時間固定為 6 個月。', c('第十二章', '12.3.2-3')),
  multi('drug-resistance', CL, 3, 'BPaLM／BPaL 處方的排除對象包括？（複選）', ['14 歲以下兒童', '懷孕及哺乳婦女', '嚴重肺外結核（粟粒性、中樞神經、骨關節結核）', '糖尿病病人'], [0, 1, 2], '糖尿病不是排除條件。', c('第十二章', '12.3.2-3.2、4.2')),
  single('drug-resistance', CL, 3, 'BPaLM 處方中 bedaquiline 的給法為？', ['200 mg 每日，全程', '400 mg 每日 × 2 週，接著 200 mg 一週 3 次', '100 mg 每日', '600 mg 每週 1 次'], 1, 'Pa 200 mg/day、LZD 600 mg/day、MFX 400 mg/day。', c('第十二章', '12.3.2-3.1')),
  single('drug-resistance', CP, 2, '快速分子檢測為 rifampin 抗藥之結核病（RR-TB），治療原則為？', ['18 個月一線藥治療', '採與多重抗藥性結核病相同處理方式，轉介 TMTC', '標準 6 個月處方', '只加一種 fluoroquinolone'], 1, '指引不再建議對 RR-TB 給予 18 個月的一線藥物治療。', c('第十二章', '12.2、12.3.2')),

  // ───── 潛伏結核感染 ─────
  single('ltbi-test', CP, 1, '未滿 2 歲的接觸者，LTBI 檢驗工具為？', ['IGRA', '結核菌素皮膚測驗（TST）', '胸部電腦斷層', '痰 NAAT'], 1, '未滿 2 歲以 TST；2 歲（含）以上以 IGRA；2 歲至未滿 5 歲無法執行 IGRA 者得用 TST。', c('第十章', '10.4.2')),
  single('ltbi-test', CP, 2, '接種過卡介苗、免疫功能正常的幼兒接觸者，TST 陽性判讀標準為？', ['≥ 5 mm', '≥ 10 mm', '≥ 15 mm', '≥ 20 mm'], 1, '接種過卡介苗者維持 10 mm；未接種卡介苗、愛滋感染者、接受免疫抑制治療者以 5 mm。', c('第十章', '10.2.3')),
  single('ltbi-test', CL, 3, 'IGRA 結果為 indeterminate，且 Nil 值 > 8 IU/mL，建議？', ['視為陽性並治療', '視為陰性', '通常為人為操作不當，建議重新採檢', '改做痰培養'], 2, 'Nil ≤ 8 且 mitogen−nil < 0.5 則可能為免疫力不佳，排除發病後建議提供 LTBI 治療。', c('第十章', '10.2.3')),
  numeric('ltbi-regimen', ALL, 1, '3HP 處方總共需服用幾個劑次？', 12, '次', 0, { kind: 'product', a: 12, b: 1 }, '每週 1 次 INH + RPT，共 12 次，須都治。', c('第十章', '10.4.3-1')),
  numeric('ltbi-regimen', CP, 2, '50 kg 成人接受 3HP，INH 以 15 mg/kg 計算，每次劑量為多少 mg？', 750, 'mg', 0, { kind: 'mgkg', weightKg: 50, perKg: 15, max: 900, roundTo: 50 }, '12 歲（含）以上 15 mg/kg，計算至最靠近的 50 mg，最大 900 mg → 750 mg。', c('第十章', '10.4.3-1')),
  numeric('ltbi-regimen', CP, 3, '9 歲、22 kg 兒童接受 3HP，INH 以 25 mg/kg 計算，每次劑量為多少 mg？', 550, 'mg', 0, { kind: 'mgkg', weightKg: 22, perKg: 25, max: 900, roundTo: 50 }, '2–11 歲 25 mg/kg → 550 mg（最大 900 mg）。', c('第十章', '10.4.3-1')),
  single('ltbi-regimen', CP, 2, '30 kg 病人接受 3HP，rifapentine 每次劑量為？', ['300 mg', '450 mg', '600 mg', '900 mg'], 2, '25.1–32.0 kg：600 mg。', c('第十章', '10.4.3-1')),
  numeric('ltbi-regimen', PH, 2, '4R 處方（120 劑次）的最適完治期限為自開始治療日起幾天？', 160, '天', 0, { kind: 'lookup', table: 'ltbiDeadline', key: '4R' }, '表 10-5：3HP 120 天、3HR 120 天、4R 160 天、6H 240 天、9H 365 天、1HP 40 天。', c('第十章', '表 10-5')),
  numeric('ltbi-regimen', CP, 3, '接觸者已服 4R 60 次（全程 120 次）後因副作用轉換為 9H（全程 270 次）。依已服用比例，9H 需再服幾次？', 135, '次', 0, { kind: 'proportion', done: 60, total: 120, target: 270 }, '已完成 60/120 = 1/2，剩餘 1/2 × 270 = 135 次。', c('第十章', '10.4.4-3')),
  single('ltbi-regimen', CP, 2, '指標個案為單一 INH 抗藥，接觸者的 LTBI 處方應為？', ['9H', '3HP', '4R', '1HP'], 2, '單一 INH 抗藥 → 4R；單一 RMP 抗藥 → 6H／9H；MDR-TB → 6FQ／9FQ。', c('第十章', '表 10-3')),
  single('ltbi-regimen', CP, 2, '1HP 處方建議使用的最低年齡為？', ['2 歲', '5 歲', '13 歲', '18 歲'], 2, '1HP 推薦於 13 歲（含）以上；3HP 為 2 歲（含）以上。', c('第十章', '10.4.3')),
  single('ltbi-interruption', CP, 2, 'LTBI 治療中斷超過多久再接續治療者，須重新進行身體檢查與 1 個月內胸部 X 光？', ['1 週', '2 週', '1 個月', '3 個月'], 2, '中斷治療 1 個月以上者，務必再做胸部 X 光檢查及臨床評估，以排除活動性結核病。', c('第十章', '10.4.4-1、10.4.4-5')),
  multi('ltbi-regimen', CP, 2, 'LTBI 檢驗陽性的孕婦，可選擇的處方包括？（複選）', ['4R', '3HR', '6H／9H', '3HP', '1HP'], [0, 1, 2], '3HP 與 1HP 目前不建議孕婦使用；10.2.4：孕婦及哺乳婦女 LTBI 治療如使用 INH 者「可同時補充 pyridoxine」。', c('第十章', '10.2.4')),
  single('ltbi-special', CL, 2, '潛伏結核感染者在開始 TNF-alpha blocker 之前，須至少先接受多久的 LTBI 治療？', ['1 週', '2 週', '4 週以上', '完成全部療程'], 2, '潛伏結核感染者須至少先接受 4 週以上 LTBI 治療，方能開始 TNF-alpha blocker。', c('第十章', '10.3.5')),
  single('contact', PH, 2, '指標個案為痰塗片陰性、培養為結核分枝桿菌之肺結核。30 歲、非同住、無慢性病的同事接觸者，應安排？', ['胸部 X 光與 IGRA', '僅第 1 個月內胸部 X 光', 'TST', '不需任何檢查'], 1, '塗片陰性且培養為 MTBC 時，LTBI 檢驗對象為未滿 13 歲，或 13 歲以上共同居住或慢性病患者。', c('第十章', '表 10-2、10.4.1')),
  single('contact', PH, 2, '哪些接觸者需要於第 12 個月再做胸部 X 光追蹤？', ['LTBI 檢驗陰性者', '已完成 LTBI 治療者', '應檢驗未檢驗、應加入治療未加入或中斷治療者', '所有接觸者'], 2, '並應再次提醒完成檢驗或鼓勵加入治療，直至完成治療為止。', c('第十章', '表 10-2、備註 6')),
  single('contact', PH, 3, 'MDR／RR-TB 指標個案的接觸者（未完成 LTBI 治療、檢驗未陰性），胸部 X 光追蹤頻率與期限為？', ['每月一次共 6 個月', '每半年一次，至終止有效暴露後滿 2 年', '每年一次共 5 年', '僅第 1 個月'], 1, '日後每隔半年進行 1 次追蹤檢查，至終止有效暴露滿 8 週之 LTBI 檢驗陰性、陽性者完成治療，或終止有效暴露後滿 2 年。', c('第十章', '表 10-2 註')),
  single('ltbi-regimen', CP, 2, '50 kg 成人接受 1HP，rifapentine 每日劑量為？', ['300 mg', '450 mg', '600 mg', '900 mg'], 2, '1HP 指引原文：< 35 kg 300 mg；35-45 kg 450 mg；≥ 45 kg 600 mg（兩級距在 45 kg 重疊，原文未釐清）；INH 每日 300 mg，共 28 次。50 kg 明確屬 ≥ 45 kg。', c('第十章', '10.4.3-5')),
  single('dot', PH, 1, '抗結核藥物是否適合開立慢性病連續處方箋？', ['適合', '不宜', '僅持續期適合', '僅 LTBI 適合'], 1, '抗結核藥物，不宜開立慢性病連續處方箋。', c('第五章', '5.1.2-1-3')),
  single('ltbi-special', CP, 2, 'LTBI 治療對象於結核病診斷未確定前，已接受 INH + RMP 處方多久以上，即等同已完成 LTBI 治療？', ['1 個月', '2 個月', '3 個月', '6 個月'], 2, '含 RMP+PZA 處方 2 個月以上，或 INH+RMP 處方 3 個月以上，即等同已完成 LTBI 治療。', c('第十章', '10.4.4-7')),
  // ───── 排序題（補充） ─────
  order('adverse', CL, 3, '嚴重血球細胞減少恢復後，漸進式給藥試驗的加藥順序（由先到後）？', ['PZA', 'INH', 'EMB'], [1, 2, 0], 'INH → EMB → PZA（最常見的引發藥物為 rifabutin，其次為 RMP）。', c('第五章', '5.2.2-5')),
  order('regimen-adjust', CL, 2, '因不良反應需選用替代藥物時，指引建議的選擇順序（由優先到其次）？', ['針劑（SM、KM、amikacin 或 capreomycin）', '其他第二線用藥（prothionamide、cycloserine 等）', 'fluoroquinolone（levofloxacin 或 moxifloxacin）'], [2, 0, 1], '9-1 FQ → 9-2 針劑 → 9-3 其他第二線用藥（原則上優先選用 prothionamide）。', c('第五章', '5.3.1-9')),
  order('hepatitis', CS, 2, '表 5-1 藥物性肝炎漸進式給藥試驗中，INH 第 1 天、第 2 天、第 3–5 天的劑量依序為？', ['full dose', '100 mg/day', '200 mg/day'], [1, 2, 0], '第 1 天 100 mg、第 2 天 200 mg、第 3–5 天 full dose。', c('第五章', '表 5-1')),
  order('rash', CS, 2, '表 5-2 皮疹減敏試驗中，INH 第 1、2、3 天的劑量依序為？', ['300 mg/day', '50 mg/day', '100 mg/day'], [1, 2, 0], '第 1 天 50 mg、第 2 天 100 mg、第 3 天 300 mg。', c('第五章', '表 5-2')),
  order('diagnosis', CS, 2, '胸部 X 光高度懷疑肺結核、但塗片與 NAAT 皆陰性的病人，圖 3-1 的處置順序（由先到後）？', ['抗生素治療 1 星期（不含 FQ 及 aminoglycoside）', '胸部 X 光檢查', '複查胸部 X 光並比較', '痰塗片、培養及 NAAT'], [1, 3, 0, 2], '胸部 X 光 → 痰塗片、培養及 NAAT → 皆陰性時抗生素 1 星期 → 複查胸部 X 光（改善：非肺結核；未改善：審慎評估是否為肺結核）。', c('第三章', '3.4.2-2-1、圖 3-1')),
  order('monitoring', ALL, 1, '標準 6 個月治療中，下列追蹤項目依時間先後排列？', ['約 5 個月驗痰', '第 2 週血液及生化檢查', '完治時驗痰與胸部 X 光', '約 2 個月驗痰'], [1, 3, 0, 2], '治療後第 2、4、8 週考慮安排血液生化檢查；至少在治療約 2 個月、5 個月及完治時驗痰。', c('第五章', '5.1.2-2、5.1.2-5')),
  order('ltbi-regimen', CP, 2, '請將 LTBI 處方依「總劑次」由少到多排列。', ['4R', '3HP', '9H', '1HP', '3HR'], [1, 3, 4, 0, 2], '3HP 12 次 < 1HP 28 次 < 3HR 90 次 < 4R 120 次 < 9H 270 次。', c('第十章', '表 10-5')),
  order('ltbi-regimen', PH, 3, '請將 LTBI 處方依「最適完治期限」由短到長排列。', ['6H', '1HP', '9H', '3HP', '4R'], [1, 3, 4, 0, 2], '1HP 40 天 < 3HP 120 天 < 4R 160 天 < 6H 240 天 < 9H 365 天。', c('第十章', '表 10-5')),
  order('contact', CP, 3, '出生 30 日至 2 歲、未接種卡介苗的嬰兒接觸者，第 1 次 TST < 5 mm 時，表 8-4 的處置順序（由先到後）？', ['與第 1 次間隔 8 週後執行第 2 次 TST', '暴露後儘速執行第 1 次 TST（最晚 1 個月內）', '依第 2 次結果：≥ 5 mm 繼續完成 LTBI 治療；< 5 mm 停止治療', '進行預防性治療（prophylaxis）'], [1, 3, 0, 2], '第 1 次 TST 陰性者先預防性治療，8 週後第 2 次 TST 再決定。', c('第八章', '表 8-4')),

  // ───── 配對題（補充） ─────
  match('fdc', CP, 2, '請將複方製劑與其每錠成分配對。', ['AKuriT-4／Trac 4', 'AKuriT-3／Trac 3', 'Rifater', 'Rifinah 300', 'Rifinah 150'], ['INH 150 mg + RMP 300 mg', 'INH 75 mg + RMP 150 mg + PZA 400 mg + EMB 275 mg', 'INH 100 mg + RMP 150 mg', 'INH 80 mg + RMP 120 mg + PZA 250 mg', 'INH 75 mg + RMP 150 mg + EMB 275 mg'], [1, 4, 3, 0, 2], '依 6.1.7 各複方成分。', c('第六章', '6.1.7')),
  match('ltbi-regimen', CP, 1, '請將 LTBI 處方與其總劑次配對。', ['3HP', '1HP', '3HR', '4R', '9H'], ['270 次', '12 次', '120 次', '28 次', '90 次'], [1, 3, 4, 2, 0], '3HP 12、1HP 28、3HR 90、4R 120、6H 180、9H 270。', c('第十章', '10.4.3、表 10-5')),
  match('ltbi-regimen', PH, 2, '請將 LTBI 處方與其最適完治期限配對。', ['1HP', '4R', '6H', '9H'], ['240 天', '365 天', '40 天', '160 天'], [2, 3, 0, 1], '表 10-5：1HP 40 天、3HP 與 3HR 120 天、4R 160 天、6H 與 6FQ 240 天、9H 與 9FQ 365 天。', c('第十章', '表 10-5')),
  match('ltbi-regimen', CP, 2, '請將指標個案藥敏情形與建議的 LTBI 處方配對。', ['全敏感', '單一 INH 抗藥', '單一 RMP 抗藥', 'MDR-TB'], ['6H／9H', '6FQ／9FQ（轉介 TMTC 團隊或約定院所）', '依處方而定之建議處方（短程優先）', '4R'], [2, 3, 0, 1], '依表 10-3。', c('第十章', '表 10-3')),
  match('duration', CL, 2, '請將臨床情境與臺灣指引建議的療程配對。', ['結核性腦膜炎（非 HIV 成人）', '骨結核', '愛滋感染者之肺結核（非多重抗藥）', '結核性淋巴腺炎'], ['9 個月', '與肺結核相同', '12–18 個月', '9–12 個月'], [2, 3, 0, 1], '7.9：結核性腦膜炎 12–18 個月、骨結核 9–12 個月、其餘肺外結核同肺結核；9.3.2：愛滋感染者 9 個月。', c('第七章', '7.9；第九章 9.3.2')),
  match('diagnosis', ALL, 1, '請將塗片（AFB）與 NAAT 結果組合和表 3-1 的判讀配對。', ['AFB(＋)且 NAAT(＋)', 'AFB(＋)但 NAAT(−)', 'AFB(−)但 NAAT(＋)', 'AFB(−)且 NAAT(−)'], ['高度懷疑為結核分枝桿菌', '審慎評估是否無結核分枝桿菌', '結核分枝桿菌', '審慎評估是否為非結核分枝桿菌'], [2, 3, 0, 1], '依表 3-1 判讀原則。', c('第三章', '表 3-1')),
  match('definitions', CL, 2, '請將抗藥性結核病分類與定義配對。', ['Hr-TB', 'MDR-TB', 'pre-XDR-TB', 'XDR-TB'], ['符合 RR／MDR-TB，且對任一 fluoroquinolone 抗藥', '對 INH 抗藥但對 RIF 敏感', '符合 pre-XDR-TB，且對 linezolid 或 bedaquiline 抗藥', '至少對 INH 及 RIF 抗藥'], [1, 3, 0, 2], '依 12.2 分類定義。', c('第十二章', '12.2')),
  match('dosing', ALL, 1, '請將一線藥與成人每日建議劑量（mg/kg，容許範圍）配對。', ['isoniazid', 'rifampin', 'pyrazinamide', 'ethambutol'], ['25（15–30）', '15（15–20）', '5（4–6）', '10（8–12）'], [2, 3, 0, 1], '表 6-1。', c('第六章', '表 6-1')),
  match('pediatric', CS, 2, '請將一線藥與兒童每日建議劑量（mg/kg，範圍）配對。', ['isoniazid（< 30 kg）', 'rifampicin', 'pyrazinamide', 'ethambutol'], ['35（30–40）', '20（15–25）', '10（7–15）', '15（10–20）'], [2, 3, 0, 1], '表 8-2；EMB 使用超過 2 個月建議 15 mg/kg，未滿 4 歲不建議使用。', c('第八章', '表 8-2')),
  match('renal', CP, 3, '肌酐酸廓清率 < 30 mL/min 時，請將藥物與調整方式配對。', ['isoniazid、rifampin', 'ethambutol、pyrazinamide', 'levofloxacin', 'rifabutin', 'cycloserine'], ['每週 3 次，每次 750–1000 mg', '劑量須減半', '不須改變劑量和頻率', '每週 3 次每次 500 mg，或每日 250 mg', '每次劑量不變，頻率改每週 3 次'], [2, 4, 0, 1, 3], '4.7、6.1.6、6.2.1、6.2.5。moxifloxacin 則不需因腎功能調整。', c('第四章', '4.7；第六章 6.1.6、6.2.1、6.2.5')),
];

export const QUIZ_TOPICS = [...new Set(QUIZ.map((q) => q.topic))];
export const AUDIENCE_LABELS = { clinician: '臨床醫師', public_health: '公衛人員', student: '學生' };

/** 篩選題目。 */
export function filterQuiz({ topic, audience, level, type } = {}) {
  return QUIZ.filter((q) => (!topic || q.topic === topic) && (!audience || q.audience.includes(audience)) && (!level || q.level === level) && (!type || q.type === type));
}

const sameSet = (a, b) => a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);
const sameSeq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * 批改單題。answer 形狀依題型：
 * single → number（選項索引）；multi → number[]；numeric → number；
 * order → number[]（items 索引依正確先後排列）；match → number[]（第 i 個 left 對應的 right 索引）
 * @returns {{correct:boolean, partial:number, expected:any, explanation:string, cite:object}}
 */
export function gradeAnswer(question, answer) {
  const q = typeof question === 'string' ? QUIZ.find((x) => x.id === question) : question;
  if (!q) throw new Error('Unknown question');
  let correct = false; let partial = 0;
  switch (q.type) {
    case 'single': correct = answer === q.answer; partial = correct ? 1 : 0; break;
    case 'multi': {
      const a = Array.isArray(answer) ? [...new Set(answer)] : [];
      correct = sameSet(a, q.answer);
      const hit = a.filter((x) => q.answer.includes(x)).length; const wrong = a.length - hit;
      partial = Math.max(0, (hit - wrong) / q.answer.length); break;
    }
    case 'numeric': {
      const v = typeof answer === 'number' ? answer : Number(String(answer).trim());
      correct = Number.isFinite(v) && Math.abs(v - q.answer) <= q.tolerance + 1e-9; partial = correct ? 1 : 0; break;
    }
    case 'order': case 'match': {
      const a = Array.isArray(answer) ? answer : [];
      correct = sameSeq(a, q.answer);
      partial = q.answer.filter((v, i) => a[i] === v).length / q.answer.length; break;
    }
    default: throw new Error(`Unknown question type: ${q.type}`);
  }
  return { correct, partial: correct ? 1 : Math.min(partial, 0.99), expected: q.answer, explanation: q.explanation, cite: q.cite };
}

/**
 * 批改整份測驗。responses：{ [questionId]: answer }
 * @returns {{total:number, answered:number, correct:number, percent:number, byTopic:Object<string,{total:number,correct:number}>, results:Array}}
 */
export function gradeQuiz(questions, responses = {}) {
  const byTopic = {}; const results = []; let correct = 0; let answered = 0;
  for (const q of questions) {
    byTopic[q.topic] ||= { total: 0, correct: 0 }; byTopic[q.topic].total++;
    if (!(q.id in responses)) { results.push({ id: q.id, answered: false, correct: false }); continue; }
    answered++;
    const g = gradeAnswer(q, responses[q.id]);
    if (g.correct) { correct++; byTopic[q.topic].correct++; }
    results.push({ id: q.id, answered: true, ...g });
  }
  return { total: questions.length, answered, correct, percent: questions.length ? Math.round((correct / questions.length) * 100) : 0, byTopic, results };
}

/** 以固定種子決定性地抽題（同種子同結果，便於測試與分享）。 */
export function pickQuiz({ count = 10, seed = 1, ...filter } = {}) {
  const pool = filterQuiz(filter); let s = (seed >>> 0) || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const arr = pool.slice();
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr.slice(0, Math.min(count, arr.length));
}
