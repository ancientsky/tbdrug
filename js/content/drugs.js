// 抗結核藥物卡（資料來源：指引第六章；兒童劑量第八章表 8-2；LTBI 劑量第十章）
// 純資料 + 查詢函式，無 DOM。
const c = (chapter, ref) => ({ chapter, ref });

/**
 * @typedef {Object} DrugCard
 * @property {string} id            穩定識別碼
 * @property {string} abbr          指引縮寫
 * @property {string} name          英文學名
 * @property {string} zh            中文說明用名稱
 * @property {'first'|'second'|'ltbi'} line      （複方製劑另列於 FDC_CARDS，其 line 為 'fdc'）
 * @property {string} mechanism
 * @property {{adult:string, pediatric:string|null, max:string|null, notes:string[]}} dose
 * @property {string} renal
 * @property {string} pregnancy
 * @property {{common:string[], rare:string[]}} adverse
 * @property {string[]} monitoring
 * @property {string[]} interactions
 * @property {string[]} pearls
 * @property {string} food
 * @property {{chapter:string, ref:string}} cite
 * @property {string} source
 */

/** @type {DrugCard[]} */
export const DRUG_CARDS = [
  {
    id: 'INH', abbr: 'INH (H)', name: 'isoniazid', zh: '異菸鹼醯胺', line: 'first',
    mechanism: '前體藥物，經結核菌 catalase-peroxidase（katG）活化後干擾 mycolic acid 合成、抑制細胞壁；早期殺菌力（EBA）最強，滅菌力次於 RMP 與 PZA；血腦屏障穿透力良好。抗藥與 katG、inhA 突變有關。',
    dose: { adult: '5（4–6）mg/kg，每日一次', pediatric: '< 30 kg：10（7–15）mg/kg；≥ 30 kg：4–6 mg/kg，每日一次', max: '300 mg/日',
      notes: ['一般用法：50 kg 以下 100 mg × 2–3 顆；50 kg（含）以上 100 mg × 3 顆', 'LTBI：成人 5 mg/kg、兒童 10 mg/kg（7–15），最大 300 mg；3HP 每週一次，≥ 12 歲 15 mg/kg、2–11 歲 25 mg/kg，最大 900 mg；1HP 每日 300 mg', '300 mg/顆劑型為公費藥，僅限潛伏結核感染使用'] },
    renal: '腎功能不全不需調整劑量；CCr < 30 mL/min 時應加開 pyridoxine。',
    pregnancy: '孕婦可以使用（6.1.1）。治療結核病的孕婦「服用 INH 時，應同時開給她 pyridoxine」（4.6.2-1）；LTBI 治療之孕婦及哺乳婦女使用 INH 者「可同時補充 pyridoxine」（10.2.4）。',
    adverse: { common: ['肝炎（10–20% 轉胺酶暫時輕微升高；嚴重肝炎發生率與年齡有關：35 歲以下約 0.3%、35–49 歲 1.2%、50–64 歲 2.3%）', '周邊神經炎（與劑量有關）', '皮疹'], rare: ['痙攣、毒性腦病變、視神經炎及萎縮、記憶障礙、精神病症', '類狼瘡症候群（< 1%）', '發熱、Stevens-Johnson syndrome、溶血性貧血、血管炎、白血球偏低'] },
    monitoring: ['治療前及第 2、4、8 週考慮檢驗 AST、ALT、bilirubin（有肝炎或 HIV 者更密集）', '留意肢端麻木或刺痛'],
    interactions: ['抑制併用藥代謝：phenytoin、carbamazepine 血中濃度升高，應監測濃度並調整劑量', '與 PAS 併用有協同效應，INH 血中濃度升高', '與 cycloserine 併用易有神經系統副作用', '服用後 2 小時才投予制酸劑'],
    pearls: ['pyridoxine：6.1.1 指出「一般不建議常規使用」，但孕婦或合併糖尿病、尿毒症、癲癇、酗酒或營養不良者「最好同時投予」', '4.2-4 列舉「可以考慮」給予 pyridoxine（50 mg）的情形：糖尿病、腎功能不全、營養不良、慢性肝病、酗酒、感染 HIV、末梢神經炎、懷孕、哺乳、使用 cycloserine／高劑量 isoniazid', '各章措辭強度不同：結核病治療中的孕婦為「應」（4.6.2-1）；CCr < 30 mL/min 為「應加開」（4.7）；LTBI 孕婦及哺乳婦女為「可同時補充」（10.2.4）', '不良反應後逐一加藥時先加 INH（EBA 最高，並保護 RMP）'],
    food: '宜避免與食物併用（酸性環境吸收較佳）；為配合作息與 DOT，指引 4.2 亦指出不必強調空腹，但時間最好固定。',
    cite: c('第六章', '6.1.1、表 6-1；第四章 4.2-4、4.6.2-1、4.7；第十章 10.2.4'), source: 'TW',
  },
  {
    id: 'RMP', abbr: 'RMP (R)', name: 'rifampicin (rifampin)', zh: '立汎黴素', line: 'first',
    mechanism: '抑制結核菌 RNA polymerase（rpoB），胞內胞外皆具殺菌性；滅菌力極佳，為短程治療中最重要的藥物。腦膜炎時腦脊髓液濃度為血中 12–25%。抗藥與 rpoB 突變有關。',
    dose: { adult: '10（8–12）mg/kg，每日一次', pediatric: '15（10–20）mg/kg，每日一次', max: '600 mg/日',
      notes: ['一般用法：50 kg 以下 150 mg × 3 顆（450 mg）；50 kg（含）以上 300 mg × 2 顆（600 mg）', 'LTBI（4R、3HR）：成人 10 mg/kg、兒童 15 mg/kg（10–20），最大 600 mg'] },
    renal: '腎功能不全不需調整劑量。',
    pregnancy: '孕婦可以使用。',
    adverse: { common: ['尿液、眼淚、痰呈橘紅色（需先告知病人）', '食慾不振、噁心、嘔吐、胃痛、下痢', '皮疹', '肝炎（與 INH 併用時轉胺酶更易暫時升高）'], rare: ['血小板減少（間歇治療或曾服用者，劑量 > 10 mg/kg 時）', '類似感冒症狀', '溶血性貧血', '急性腎衰竭'] },
    monitoring: ['肝功能', '全血球計數', '腎功能（creatinine 上升超過 0.5 mg/dL 須處理）'],
    interactions: ['加速肝臟代謝（CYP450、UGT1A1 誘導）：口服避孕藥失效，應改用其他避孕方法或提高 estrogen 劑量（50 μg）', '降低 coumadin 類抗凝血劑、口服糖尿病藥、類固醇、抗黴菌藥、毛地黃、抗癲癇藥、降血脂藥等之作用', '抗愛滋病毒藥物（表 9-1）：所有蛋白酶抑制劑都不建議併用（PI 濃度下降約 75%）；rilpivirine、doravirine、elvitegravir/cobicistat 不能併用；etravirine、bictegravir 不建議併用', '可併用但須調整（表 9-2）：dolutegravir 由 50 mg QD 改為 50 mg BID；raltegravir 由 400 mg BID 改為 800 mg BID', '使用口服抗凝血劑（warfarin 或 NOAC）者可考慮以 rifabutin 取代'],
    pearls: ['因不良反應無法使用 RMP 時，除非有其他禁忌，應先嘗試以 rifabutin 取代', '器官移植病人不建議刻意避開 rifamycin，可依抗排斥藥血中濃度調整劑量'],
    food: '宜避免與食物併服。',
    cite: c('第六章', '6.1.2、表 6-1；第九章 表 9-1、表 9-2'), source: 'TW',
  },
  {
    id: 'PZA', abbr: 'PZA (Z)', name: 'pyrazinamide', zh: '吡嗪醯胺', line: 'first',
    mechanism: 'nicotinamide 類似物，對巨噬細胞內酸性環境中生長緩慢的結核菌最具殺菌力，具滅菌功能；治療前兩個月使用效果最佳並減少復發。對 M. bovis（含卡介苗菌株）無效。抗藥與 pncA 突變有關。',
    dose: { adult: '25（15–30）mg/kg，每日一次', pediatric: '35（30–40）mg/kg，每日一次', max: '2000 mg/日',
      notes: ['一般用法（500 mg/顆）：40–55 kg 2 顆（1000 mg）；56–75 kg 3 顆（1500 mg）；≥ 76 kg 4 顆（2000 mg）', '指引表 6-1 之體重級距為 40–55、56–75、≥ 76 kg，未定義介於兩級之間的體重（如 55.5 kg）及未滿 40 kg 者；本工具之劑量引擎在達到下一級距下限前沿用較低級距，未滿 40 kg 則依 mg/kg 計算'] },
    renal: '腎功能不全（CCr < 30 mL/min）：頻率改為每週 3 次，每次劑量不變；含 PZA 之複方（AKT-4、Rifater）不應開立。',
    pregnancy: '孕婦可以使用。',
    adverse: { common: ['肝毒性（2–20%，< 25 mg/kg 時低於 5%）', '高尿酸血症', '腸胃不適（第一線藥物中最常引起）'], rare: ['多關節痛', '血糖升高（糖尿病人須監測血糖）', '皮疹'] },
    monitoring: ['肝功能', '尿酸', '糖尿病人之血糖'],
    interactions: ['與其他藥物無明顯交互作用', '不可用 allopurinol 治療 PZA 引起之高尿酸（增加 pyrazinoic acid 濃度）；需長期使用時可考慮 benzbromarone'],
    pearls: ['尿酸 ≤ 13 mg/dL 且無關節炎症狀：多喝水、低普林飲食，不停藥也不使用降尿酸藥', '足夠水分及低普林飲食後尿酸仍 > 13 mg/dL、嚴重無法緩解之痛風或高尿酸併急性腎功能惡化：停用 PZA', '加強期未全程使用 PZA 者，持續期應延長為 7 個月', '嚴重藥物性肝炎或合併黃疸者，成功重新使用 INH 及 RMP 後不建議再加 PZA'],
    food: '不受食物影響。',
    cite: c('第六章', '6.1.3、表 6-1；第五章 5.2'), source: 'TW',
  },
  {
    id: 'EMB', abbr: 'EMB (E)', name: 'ethambutol', zh: '乙胺丁醇', line: 'first',
    mechanism: '抑制結核菌細胞壁合成（embA、embB），一般劑量為抑菌；合併使用可避免抗藥性產生，尤其在原發性 INH 抗藥時可減少 RMP 抗藥產生。CNS 穿透力差，主要經腎排泄。',
    dose: { adult: '15（15–20）mg/kg，每日一次', pediatric: '20（15–25）mg/kg；使用超過 2 個月建議 15 mg/kg；未滿 4 歲不建議使用', max: '1600 mg/日',
      notes: ['一般用法（400 mg/顆）：40–55 kg 2 顆（800 mg）；56–75 kg 3 顆（1200 mg）；≥ 76 kg 4 顆（1600 mg）', '指引表 6-1 之體重級距為 40–55、56–75、≥ 76 kg，未定義介於兩級之間的體重（如 55.5 kg）及未滿 40 kg 者；本工具之劑量引擎在達到下一級距下限前沿用較低級距，未滿 40 kg 則依 mg/kg 計算'] },
    renal: '約 80% 由腎臟排除；CCr < 30 mL/min：頻率改為每週 3 次，每次劑量不變。',
    pregnancy: '孕婦可以使用。',
    adverse: { common: ['視神經病變（視力模糊、視野缺損、辨色異常；與劑量及使用時間有關，通常發生於使用超過 4–5 個月；腎衰竭者較易發生）'], rare: ['高尿酸血症', '過敏反應、皮膚炎、關節痛、腸胃不適、頭痛、頭暈、精神混亂'] },
    monitoring: ['每月檢查視力及辨色力；加入都治者關懷員每週協助視力評估', '臺灣男性 5–8% 有色弱，必要時會診眼科', '視力一有改變立即告知醫師'],
    interactions: ['不宜與制酸劑一起使用', '與 INH 併用時注意視神經病變'],
    pearls: ['視力惡化須停藥；輕微視力模糊可先停 EMB 並密切觀察、照會眼科', 'INH 與 RMP 均敏感且臨床改善者，持續期可停用 EMB；高風險（老年、腎功能不佳）確定全敏感後可考慮停用', 'LHON／DOA 帶因者（約每萬人一人）可能在 2 個月內快速誘發視力缺損'],
    food: '不受食物影響（空腹吸收較好）。',
    cite: c('第六章', '6.1.4、表 6-1；第五章 5.1.2-6、5.2.2-3；第八章 表 8-1、8-2'), source: 'TW',
  },
  {
    id: 'SM', abbr: 'SM (S)', name: 'streptomycin', zh: '鏈黴素', line: 'second',
    mechanism: 'aminoglycoside，干擾 ribosome 影響蛋白質合成；對細胞外鹼性病灶（特別是空洞）之結核菌具殺菌性。不易通過血腦屏障。抗藥與 rrs、rpsL 突變有關。',
    dose: { adult: '15（15–20）mg/kg，肌肉或靜脈注射', pediatric: '20–40 mg/kg，每日一次肌肉注射', max: '1000 mg（表 6-3：< 50 kg 750 mg；≥ 50 kg 1000 mg）',
      notes: ['累積總劑量建議小於 120 g', '大於 60 歲或體重小於 50 kg：可考慮 10 mg/kg 或每日 500–750 mg'] },
    renal: '腎功能不全：頻率改為一週 2–3 次，每次 15（12–18）mg/kg；血液透析者於透析後使用。',
    pregnancy: '孕婦為禁忌症（聽神經障礙、重症肌無力亦同）。',
    adverse: { common: ['注射處疼痛、肌肉僵硬', '耳毒性、暈眩、聽力或平衡障礙', '腎毒性'], rare: ['阻斷神經肌肉傳導', '注射後頭暈或嘴周圍感覺異常'] },
    monitoring: ['用藥前及治療中追蹤聽力與平衡功能', '腎功能', '累積劑量'],
    interactions: ['與 loop diuretics 併用增加耳毒性', '與 non-depolarizing muscle relaxants 併用可能呼吸抑制', '與 amphotericin B、foscarnet、cidofovir 併用需密切監測腎功能'],
    pearls: ['處方中其他藥物為一線藥時選用 SM；含二線藥（特別是 FQ）時建議 KM，若藥敏確定 SM 敏感可用 SM 取代', '發生聽力、平衡功能障礙即停用針劑'],
    food: '注射劑。',
    cite: c('第六章', '6.1.5、表 6-3；第五章 5.3.1'), source: 'TW',
  },
  {
    id: 'RFB', abbr: 'RFB (B)', name: 'rifabutin', zh: '立復布汀', line: 'first',
    mechanism: 'rifamycin 衍生物；每日 5 mg/kg（最高 300 mg）療效與 RMP 10 mg/kg（最高 600 mg）相當。酵素誘導作用較 RMP 弱。半衰期 12–18 小時。',
    dose: { adult: '5 mg/kg，每日一次', pediatric: '未滿 1 歲：10–20 mg/kg；1 歲以上：5–10 mg/kg，每日一次（兒童及孕婦劑量與安全性資料相對缺乏）', max: '300 mg/日',
      notes: ['一般用法（150 mg/顆）：≤ 30 kg 1 顆；31–45 kg 1.5 顆；≥ 46 kg 2 顆', '9.3.1 內文：必須與含 ritonavir 或 cobicistat 之抗愛滋病毒藥併用時，rifabutin 減為 150 mg 每日一次', '但表 9-1 與表 9-2 註二：rifabutin 與 darunavir/cobicistat（Prezcobix）「不建議同時使用」；表註並指出 ritonavir 及需併用 ritonavir 的蛋白酶抑制劑在臺灣已無法取得——內文與表格不一致，實務上以表列組合（併用 DTG 或 RAL）為準並諮詢專家'] },
    renal: '輕中度腎功能不全不需調整；CCr < 30 mL/min 劑量須減半。',
    pregnancy: '孕婦劑量及安全性資料相對缺乏。',
    adverse: { common: ['體液橘紅色', '皮疹／搔癢、腸胃不適、關節痛、肝毒性', '白血球減少（臺灣資料 5.9%）'], rare: ['眼葡萄膜炎（高劑量或併用 clarithromycin、fluconazole、蛋白酶抑制劑時，8%）', '嗜伊紅血球增多、支氣管痙攣、休克', '眼角膜沈積物'] },
    monitoring: ['全血球計數', '肝功能', '視力（葡萄膜炎）'],
    interactions: ['交互作用較 RMP 少但仍須監測', '蛋白酶抑制劑使 rifabutin 濃度升高 2–4 倍（ritonavir、cobicistat 可達 4 倍）', '抗愛滋病毒藥物（表 9-1）：dolutegravir 50 mg QD、raltegravir 400 mg BID 併用時皆不需調整；etravirine 可維持 rifabutin 300 mg QD（若 etravirine 併 darunavir/ritonavir 則不應選用 rifabutin）', '需調整併用藥劑量：rilpivirine 由 25 mg QD 調至 50 mg QD；doravirine 由 100 mg QD 增為 100 mg 每日兩次', '不建議同時使用：darunavir/cobicistat、elvitegravir/cobicistat、bictegravir'],
    pearls: ['與 RMP 交叉抗藥極高（臺灣 87%）；僅建議用於：使用 PI／NNRTI 之 HIV 病人、使用口服抗凝血劑者、確認可避免 RMP 副作用者、RMP 抗藥但藥敏證實 rifabutin 有效者'],
    food: '不太受食物影響，但高脂肪食物可能降低吸收。',
    cite: c('第六章', '6.1.6、表 6-1；第四章 4.2-5；第九章 9.3.1、表 9-1、表 9-2'), source: 'TW',
  },
  {
    id: 'RPT', abbr: 'RPT (P)', name: 'rifapentine', zh: '利福噴汀', line: 'ltbi',
    mechanism: '長效 rifamycin，用於 LTBI 短程處方 3HP（每週一次共 12 次）與 1HP（每日一次共 28 次）；對 CYP3A4 之誘導效果較 rifabutin 強。',
    dose: { adult: '3HP：每週一次，依體重 10.0–14.0 kg 300 mg；14.1–25.0 kg 450 mg；25.1–32.0 kg 600 mg；32.1–49.9 kg 750 mg；≥ 50.0 kg 900 mg。1HP：每日一次，指引原文為「< 35 kg 300 mg；35-45 kg 450 mg；≥ 45 kg 600 mg」', pediatric: '3HP 適用 2 歲（含）以上；1HP 適用 13 歲（含）以上', max: '3HP 900 mg／次；1HP 600 mg／日',
      notes: ['HP 複方（INH 300 mg + RPT 300 mg）：限體重 50 kg（含）以上，固定每次 3 顆共 12 次', '單方 150 mg 劑型', '1HP 之體重級距「35-45 kg」與「≥ 45 kg」在 45 kg 重疊，指引原文即如此，剛好 45 kg 者應給 450 或 600 mg 在原文中並不明確；本工具之劑量引擎於剛好 45 kg 時採 600 mg', '3HP 之級距（10.0–14.0、14.1–25.0、25.1–32.0、32.1–49.9、≥ 50.0 kg）以小數一位銜接，無重疊'] },
    renal: '指引第十章未列腎功能調整建議。',
    pregnancy: '3HP 與 1HP 目前不建議孕婦使用。',
    adverse: { common: ['3HP：類流感症狀、疲倦、噁心、頭痛', '1HP：皮疹、蕁麻疹'], rare: ['肝炎（發生率低於 9H）', '骨髓抑制（極少數）', '過敏反應'] },
    monitoring: ['每月回診；肝功能監測依圖 10-2', '有肝病或血液問題者治療前檢驗 CBC/DC'],
    interactions: ['coumadin、methadone、phenytoin 等（附件 10-1）須評估是否適用含 rifapentine 處方', '抗愛滋病毒藥物（表 9-1）——不能併用：rilpivirine、doravirine；不建議同時使用：etravirine、darunavir/cobicistat、elvitegravir/cobicistat', 'raltegravir：400 mg BID 併每週一次 rifapentine 900 mg（3HP）不需調整劑量；但不建議與每日 rifapentine 600 mg（1HP）同時使用（RAL Cmin 下降 41%）', 'dolutegravir：3HP 併 DTG 50 mg QD 使 DTG 濃度減少 29%，病毒量仍可維持檢測不到；1HP 併雙倍劑量 DTG 亦能維持高比例病毒量低於 50 copies/ml', 'bictegravir：rifapentine 會顯著降低 BIC 濃度；表 9-1 引述之研究中，1HP 或 3HP 併用 TAF/FTC/BIC 於治療過程及結束時仍維持高比例病毒量受抑制——需留意監測病毒量', '9.6 內文另列 3HP 可併用 efavirenz 600 mg，惟表 9-2 註一指出臺灣藥品市場已無 efavirenz'],
    pearls: ['3HP、1HP 必須接受都治', '指標個案 INH 或 RMP 抗藥時不可使用 HP 處方', '符合過敏定義者不建議同處方 re-challenge'],
    food: '最好與食物一起服用。',
    cite: c('第十章', '10.4.3、表 10-5；第六章 6.4；第九章 9.6、表 9-1'), source: 'TW',
  },
  {
    id: 'FQ', abbr: 'LFX / MFX', name: 'levofloxacin / moxifloxacin', zh: '新一代 fluoroquinolone', line: 'second',
    mechanism: '抑制結核菌 DNA gyrase（gyrA、gyrB），具殺菌與滅菌力；單獨使用很快引發抗藥，須搭配多種有效藥物。',
    dose: { adult: 'LFX 500–1000 mg/日（通常 750 mg/日；表 6-3：7.5–10 mg/kg）；MFX 400 mg/日', pediatric: 'LFX 未滿 5 歲 7.5–10 mg/kg bid；5 歲（含）以上 15–20 mg/kg qd；MFX 10–15 mg/kg qd', max: 'LFX 1000 mg（兒童 750 mg）；MFX 400 mg',
      notes: ['LTBI（6FQ／9FQ，限 TMTC 團隊或約定院所）：LFX 成人 10–15 mg/kg、兒童 15–20 mg/kg，最大 750 mg；MFX 成人 400 mg、兒童 10–15 mg/kg'] },
    renal: 'CCr < 30 mL/min：LFX 改為每週 3 次，每次 750–1000 mg；MFX 不需調整。',
    pregnancy: '哺乳婦女除非必要否則不建議使用（考慮幼兒關節病變）。',
    adverse: { common: ['腸胃不適、倦怠、頭痛、頭暈、失眠', '過敏、皮膚搔癢、光照敏感'], rare: ['肌腱斷裂', '關節痛', 'QT 間期延長', '低血糖', '主動脈剝離、主動脈瘤'] },
    monitoring: ['心電圖（QTc > 500 msec 應立即停藥觀察）', '血糖（併用降血糖藥者）', '肝功能（FQ 亦可能造成肝炎）'],
    interactions: ['避免與 class Ia、III 抗心律不整藥併用', '不可與制酸劑、sucralfate 併用', '可能誘發重症肌無力'],
    pearls: ['使用 FQ 時務必確認處方中有足夠種類的有效藥物，以免產生續發性 FQ 抗藥', '疑似肺結核之試驗性抗生素治療不可使用 FQ', 'Hr-TB 建議 6 個月 (H)REZ + LFX，使用前須先排除 RMP 抗藥'],
    food: '不受食物影響。',
    cite: c('第六章', '6.2.1、表 6-3；第十章 10.4.3；第十二章 12.3.1'), source: 'TW',
  },
  {
    id: 'KM_AMK', abbr: 'KM / AMK', name: 'kanamycin / amikacin', zh: '二線針劑', line: 'second',
    mechanism: '作用同 SM；KM 與 AMK 交互抗藥性高，但對 SM 抗藥者可能仍有效。',
    dose: { adult: '15 mg/kg，肌肉或靜脈注射', pediatric: '15–30 mg/kg，每日一次肌肉注射', max: '1000 mg',
      notes: ['累積總劑量通常建議小於 120 g（治療 MDR／XDR-TB 可能超過）', '大於 60 歲或體重小於 50 kg：可考慮每日 500–750 mg 或 10 mg/kg'] },
    renal: '腎功能不全：一週 2–3 次，每次 15（12–15）mg/kg；血液透析者於透析後使用。',
    pregnancy: '孕婦為禁忌症（聽神經障礙、重症肌無力亦同）。',
    adverse: { common: ['注射處疼痛', '耳毒性（第八對腦神經損傷）', '腎毒性'], rare: ['過敏反應（aminoglycosides 間可交叉過敏）', '暫時性顆粒性白血球缺乏症'] },
    monitoring: ['聽力與平衡功能', '腎功能'],
    interactions: ['loop diuretics 增加耳毒性', 'non-depolarizing muscle relaxants 可能呼吸抑制', 'amphotericin B、foscarnet、cidofovir 併用需監測腎功能'],
    pearls: ['處方含 FQ 時建議以 KM 保護 FQ'],
    food: '注射劑。',
    cite: c('第六章', '6.2.2、表 6-3'), source: 'TW',
  },
  {
    id: 'TBN', abbr: 'TBN / PTO', name: 'prothionamide', zh: '丙硫異菸胺', line: 'second',
    mechanism: '對結核菌具抑菌／殺菌作用（依濃度而定），可透過血腦屏障。國內無 ethionamide，需使用時以 prothionamide 取代。',
    dose: { adult: '每日 500–750 mg（15–20 mg/kg），一次或分次服用，必要時可從小劑量開始', pediatric: '15–20 mg/kg/日，分 2–3 次', max: '1000 mg/日',
      notes: ['建議同時補充 vitamin B6：成人 100 mg/日；兒童 1–2 mg/kg/日', '不可為補上錯過的劑量而使用雙倍劑量'] },
    renal: '腎臟病人無須調整劑量。',
    pregnancy: '會經過胎盤並有致畸胎性，不建議孕婦使用。',
    adverse: { common: ['胃腸道不良反應（最常見）', '肝功能障礙（1–3%）', '唾液金屬味', '皮膚過敏'], rare: ['男性女乳症、禿髮、甲狀腺功能低下', '低血糖', '神經及精神系統症狀、視神經炎'] },
    monitoring: ['肝功能', '甲狀腺功能（尤其併用 PAS）', '糖尿病人之血糖'],
    interactions: ['與 CS 併用可能增加神經毒性', '與 PAS 併用增加肝毒性及甲狀腺功能低下風險'],
    pearls: ['替代藥物選擇順序：FQ → 針劑 → 其他二線（優先 prothionamide）'],
    food: '二線藥建議空腹服用，無法適應再與輕食併服。',
    cite: c('第六章', '6.2.3、表 6-3；第五章 5.3.1-9'), source: 'TW',
  },
  {
    id: 'PAS', abbr: 'PAS', name: 'para-aminosalicylate', zh: '對氨基水楊酸', line: 'second',
    mechanism: '抑菌劑；單獨使用療效差，須與其他藥併用以延緩抗藥發生。',
    dose: { adult: '150 mg/kg/日，分 2–3 次，飯後服用', pediatric: '200–300 mg/kg/日，分 2–4 次', max: '12 g/日', notes: [] },
    renal: '劑量不變，但不建議用於嚴重腎功能不全者。',
    pregnancy: '曾有致畸胎性報告，不建議孕婦使用。',
    adverse: { common: ['胃腸道反應'], rare: ['肝毒性（0.3–0.5%）', '過敏性皮膚炎、藥物熱', '低血鉀', '凝血時間延長、溶血性貧血', '甲狀腺腫或甲狀腺功能低下（併用 TBN）', '急性腎衰竭'] },
    monitoring: ['肝功能', '甲狀腺功能', '電解質'],
    interactions: ['使用 digoxin 者須監測 digoxin 濃度', '會減低 RMP 血清濃度，除非不得已不宜併用', '與 INH 有協同效應', 'G6PD 缺乏者小心使用'],
    pearls: ['合併 INH／PAS（pasiniazid）可用於低濃度 INH 抗藥結核病人'],
    food: '最好與食物一起服用。',
    cite: c('第六章', '6.2.4、表 6-3'), source: 'TW',
  },
  {
    id: 'CS', abbr: 'CS / TRD', name: 'cycloserine / terizidone', zh: '環絲胺酸', line: 'second',
    mechanism: 'D-alanine 類似物，抑制細胞壁合成；與其他抗結核藥無交互抗藥。',
    dose: { adult: '10–15 mg/kg/日，通常每日 500–750 mg，分 2 次（耐受良好可一次）', pediatric: '10–20 mg/kg/日，分 2 次', max: '1000 mg/日',
      notes: ['治療期間必須補充 vitamin B6（每 250 mg CS／TRD 補 50 mg B6）'] },
    renal: 'CCr < 30 mL/min：改為每週 3 次每次 500 mg，或每日 250 mg。',
    pregnancy: '安全性仍不確定，僅在必要時使用；哺乳婦女可用，但嬰兒須同時補充 vitamin B6。',
    adverse: { common: ['中樞神經毒性（頭昏、嗜睡、記憶力減退、驚厥、精神失常、自殺意念）——每日 > 500 mg 時容易出現', '胃腸道不適'], rare: ['精神病、周邊神經病變、癲癇', '皮疹、發熱、白血球減少'] },
    monitoring: ['精神與神經症狀'],
    interactions: ['與 INH 或 TBN 併用易造成神經系統副作用', '增加 phenytoin 血中濃度'],
    pearls: ['精神疾病、癲癇症及酗酒為禁忌症'],
    food: '二線藥建議空腹服用，無法適應再與輕食併服。',
    cite: c('第六章', '6.2.5、表 6-3'), source: 'TW',
  },
  {
    id: 'LZD', abbr: 'LZD', name: 'linezolid', zh: '利奈唑胺', line: 'second',
    mechanism: 'oxazolidinone 類，與 50S 核糖小體之 23S rRNA 結合，抑制蛋白質合成；WHO Group A 藥物。',
    dose: { adult: '600 mg/日（口服或靜脈注射）', pediatric: '< 12 歲：10 mg/kg bid；≥ 12 歲：10 mg/kg qd', max: '600 mg／次', notes: ['兒童建議補充 vitamin B6'] },
    renal: '指引第六章未列腎功能調整建議。',
    pregnancy: '指引第六章未個別說明；抗藥結核孕婦處方請由 TMTC 團隊決定。',
    adverse: { common: ['貧血、白血球偏低、血小板減少', '周邊神經病變、視神經病變', '腹瀉、噁心、頭痛'], rare: ['橫紋肌溶解症', '念珠菌病、高血壓、舌頭變色'] },
    monitoring: ['全血球計數', '周邊神經與視力症狀'],
    interactions: ['避免併用血清素作用劑／抗憂鬱劑（MAOI、SSRI、三環抗鬱劑、鋰鹽）'],
    pearls: ['BPaLM／BPaL 處方中 LZD 劑量為每日 600 mg'],
    food: '含脂肪食物會影響吸收。',
    cite: c('第六章', '6.2.6；第八章 表 8-2；第十二章 12.3.2'), source: 'TW',
  },
];

/** 固定成分複方製劑（6.1.7、表 6-2、表 8-3）。 */
const FDC_RAW = [
  { id: 'AKT4', names: ['AKuriT-4', 'Trac 4'], components: { INH: 75, RMP: 150, PZA: 400, EMB: 275 },
    dosing: [{ range: '30–37 kg', tablets: 2 }, { range: '38–54 kg', tablets: 3 }, { range: '55–70 kg', tablets: 4 }, { range: '≥ 71 kg', tablets: 5, note: '可考慮' }],
    notes: ['50 kg 以上可考慮依肝腎功能調整至每日 4 錠（表 6-2）', '每日劑量超過 5 錠或體重小於 30 kg 不建議使用，須單方開立', '腎功能不全者不應開立（避免 PZA 過量）', '指引之體重分級為 30–37、38–54、55–70、≥ 71 kg，未定義介於兩級之間的體重（如 37.5 kg）；本工具之劑量引擎在達到下一級距下限前沿用較低級距'], cite: c('第六章', '6.1.7、表 6-2') },
  { id: 'AKT3', names: ['AKuriT-3', 'Trac 3'], components: { INH: 75, RMP: 150, EMB: 275 },
    dosing: [{ range: '30–37 kg', tablets: 2 }, { range: '38–54 kg', tablets: 3 }, { range: '55–70 kg', tablets: 4 }, { range: '≥ 71 kg', tablets: 5, note: '可考慮' }],
    notes: ['50 kg 以上可考慮依肝腎功能調整至每日 4 錠（表 6-2）', '每日劑量超過 5 錠或體重小於 30 kg 不建議使用，須單方開立', '指引之體重分級為 30–37、38–54、55–70、≥ 71 kg，未定義介於兩級之間的體重（如 37.5 kg）；本工具之劑量引擎在達到下一級距下限前沿用較低級距'], cite: c('第六章', '6.1.7、表 6-2') },
  { id: 'RFT', names: ['Rifater'], components: { INH: 80, RMP: 120, PZA: 250 },
    dosing: [{ range: '每 10 kg', tablets: 1, note: '每日最多 5 錠' }],
    notes: ['每日劑量超過 5 錠或體重小於 40 kg 不建議使用，須單方開立', '腎功能不全者不應開立（避免 PZA 過量）'], cite: c('第六章', '6.1.7、表 6-2') },
  { id: 'RFN300', names: ['Rifinah 300', 'RINA', 'Macox Plus 300'], components: { INH: 150, RMP: 300 },
    dosing: [{ range: '≥ 50 kg', tablets: 2 }], notes: ['腎功能不全者劑量相同'], cite: c('第六章', '6.1.7、表 6-2') },
  { id: 'RFN150', names: ['Rifinah 150'], components: { INH: 100, RMP: 150 },
    dosing: [{ range: '< 50 kg', tablets: 3 }], notes: ['腎功能不全者劑量相同'], cite: c('第六章', '6.1.7、表 6-2') },
  { id: 'RHZ_PEDS', names: ['兒童複方可溶錠 RHZ 75/50/150'], components: { RMP: 75, INH: 50, PZA: 150 },
    dosing: [{ range: '4–7 kg', tablets: 1 }, { range: '8–11 kg', tablets: 2 }, { range: '12–15 kg', tablets: 3 }, { range: '16–24 kg', tablets: 4 }],
    notes: ['加強期使用', '滿 4 歲以上病灶嚴重者可考慮加強期加上 ethambutol'], cite: c('第八章', '表 8-3') },
  { id: 'RH_PEDS', names: ['兒童複方可溶錠 RH 75/50'], components: { RMP: 75, INH: 50 },
    dosing: [{ range: '4–7 kg', tablets: 1 }, { range: '8–11 kg', tablets: 2 }, { range: '12–15 kg', tablets: 3 }, { range: '16–24 kg', tablets: 4 }],
    notes: ['持續期使用'], cite: c('第八章', '表 8-3') },
  { id: 'HP_FDC', names: ['HP FDC（INH 300 mg + RPT 300 mg）'], components: { INH: 300, RPT: 300 },
    dosing: [{ range: '≥ 50 kg', tablets: 3, note: '每週一次共 12 次（3HP）' }],
    notes: ['限體重 50 kg（含）以上，固定每次 3 顆，不依體重或年齡調整'], cite: c('第十章', '10.4.3-1') },
];

/** 固定成分複方製劑卡；每張皆帶 line:'fdc' 與 source:'TW'。 */
export const FDC_CARDS = FDC_RAW.map((f) => ({ line: 'fdc', source: 'TW', ...f }));

export function getDrugCard(id) { return DRUG_CARDS.find((d) => d.id === id) || null; }
export function getFdcCard(id) { return FDC_CARDS.find((d) => d.id === id) || null; }
/** 以關鍵字搜尋藥物卡（縮寫、學名、不良反應、交互作用）。 */
export function searchDrugCards(text) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return DRUG_CARDS.slice();
  return DRUG_CARDS.filter((d) => JSON.stringify(d).toLowerCase().includes(t));
}
