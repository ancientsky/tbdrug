# Taiwan availability of drug-resistant TB medicines (RR/MDR/pre-XDR/XDR)

Compiled 2026-12-25 (UTC). Research only. The repository was not modified.

## 0. Sources used and what each one means

| ID | Source | Date of source | Notes |
|---|---|---|---|
| G6 | Repo `/home/user/tbdrug/raw/text/TW-TB-7/13-第六章+結核病的藥物及藥物交互作用(含公費藥物申請).txt` (台灣結核病診治指引 第7版, ch.6) | 7th ed. (repo copy) | Table 6-5 at lines 1629–1860. Application form 附件6-1-2 at lines 2080–2257. Monographs at lines 426–697. Tables 6-1/6-3 at lines 845–1196. |
| G6-CDC | Same chapter as currently posted by Taiwan CDC: `https://www.cdc.gov.tw/File/Get/SVftx2m-QUgLg5Fl5JyxNw` (linked from the 結核病診治指引 block of `https://www.cdc.gov.tw/Category/MPage/YpPM4PxFx3b_6FKuMDYjew`, block "最後更新日期 2026/9/30"). Local copy: `.../scratchpad/mdr/dl-avail/ch6.pdf` and `ch6.txt` | PDF ModDate 2026-06-10 | **Table 6-5 matches the repo text word for word.** Lines 1104–1205 of ch6.txt. So the repo copy of Table 6-5 is the current CDC version. |
| G12 | Repo `19-第十二章+抗藥性結核病的治療.txt` | 7th ed. | |
| G13 | Repo `20-第十三章+兒童抗藥性結核病之診療+.txt` | 7th ed. | |
| G8 | Repo `15-第八章+兒童結核病之診療.txt` | 7th ed. | |
| CDC-SUPPLY | Taiwan CDC 「公費疫苗及傳染病用藥之供應」 `https://www.cdc.gov.tw/Category/MPage/jXFBxvo2vjZ8uHvVnR-S-Q`, section 「公費慢性傳染病用藥品項及供應情形」 | 最後更新日期 2025/10/29 | Saved as `dl-avail/supply.html` / `supply.txt` (lines 325–390). |
| CDC-CARE | Taiwan CDC 結核病「治療照護」 `https://www.cdc.gov.tw/Category/MPage/Wo_UwSs9W0_T2bqqRN942A` | TMTC block 2026/1/2; 公費藥申請 block 2026/6/10 | Saved as `dl-avail/care.html` / `care.txt` (lines 911–955). |
| CDC-310 | 疾病管制署致醫界通函第310號 `https://www.cdc.gov.tw/Bulletin/Detail/WGEwP5n2SkiG1-lJtSOj4A?typeid=48` | 2016-11-29 | Saved `dl-avail/bull310.txt` line 67–77. |
| CDC-EPI | 疫情報導 2019年 第35卷 第19期 `https://www.cdc.gov.tw/EpidemicTheme/Detail/wRe2wQO2JCW83hbs2HNztA?archiveId=mhJo1BfgdvVGIOYNNSGxDQ` | 2019 | Saved `dl-avail/epi.txt` line 116. |
| WS-* | WebSearch result snippets (third-party aggregators, hospital leaflets, search summaries). | as noted | **Search-result only.** These were not opened. TFDA licence hosts (lmspiq.fda.gov.tw, info.fda.gov.tw) and nhi.gov.tw are blocked from this session. |

**Legend for "Taiwan status category"** (from the brief): (a) licensed and marketed in Taiwan; (b) supplied by Taiwan CDC as a 公費 anti-TB drug; (c) 專案進口 by Taiwan CDC; (d) restricted to TMTC team hospitals; (e) not available in Taiwan. One drug can have several categories.

**Key rule from the guideline:** Table 6-5 marks project-imported items with "*" (G6 line 1630: 「（*為專案進口藥品）」, and line 1730). The application-form notes say some of these drugs have no Taiwan licence. As a result, patients **cannot claim under the drug-injury relief scheme (藥害救濟)** for them, and **written patient consent is required** (G6 lines 2252–2257: 「部分藥品尚未取得我國藥證，故不符合申請藥害救濟的範圍…應先向其清楚說明與告知，並取得病人同意書」).

**General supply rule:** CDC 公費 anti-TB drugs go only to TMTC team hospitals and to patients enrolled in DOTS (都治). Source: G6 line 1891 「疾病管制署抗結核公費藥僅供應 TMTC 團隊醫院及加入都治計畫之結核病病人使用」, repeated at line 2231.

---

## 1. Main table

Confidence levels: **GL** = confirmed from guideline text; **CDC-web** = confirmed from a Taiwan CDC web page fetched this session; **search** = search-result only (not opened); **unverified** = from memory.

| Drug | Taiwan status category | Strengths / formulations in Taiwan | Who may prescribe/apply and conditions | Source | Confidence |
|---|---|---|---|---|---|
| **Levofloxacin (LFX)** | (b) 公費. Also (a) is likely, but the licence was not checked this session | 100 mg, 500 mg, 750 mg tablets (公費). The form gives 500 mg as 100 tabs/box | **General and TMTC hospitals** may apply. Indications: DR-TB; first-line failure or adverse effects in non-DR-TB; other; BCG adverse reaction. MDR/RR cases must be on DOTS-plus. Other TB patients must be on DOTS. Not project-imported (no *). | G6 L1631, L1645–1691, L2100, L2198–2205; CDC-SUPPLY (LFX 100/500/750 mg 「正常」, 2025/10/29) | GL + CDC-web (公費); licence: unverified |
| **Moxifloxacin (MFX)** | (b). (a) likely, not checked | 400 mg tablet (form says 5#/盒) | Same rules as LFX: general/TMTC hospitals | G6 L1631, L2102, L2206–2212; CDC-SUPPLY | GL + CDC-web; licence unverified |
| **Bedaquiline (BDQ)** | (b) + (d). Not marked * (not project-imported). (a) licensed per search | **100 mg tablet**, and **20 mg tablet** (the paediatric strength) | **100 mg:** TMTC team hospitals only, **only for cases enrolled in the TMTC programme** (Table 6-5 二(一) 備註1). The TMTC team receives the application. **20 mg:** group 二(二). TMTC hospitals only, TMTC-enrolled cases only. Indications: MDR-TB, RR-TB, pre-XDR-TB, XDR-TB, or other (e.g. severe adverse effects). The hospital applies **in writing to CDC 慢性傳染病組** on the 抗結核公費藥申請單 (免備文). DOTS-plus is required. Monthly ECG is required (補充說明1). | G6 L1731, L1766–1767, L1774–1812, L1851–1852; CDC-SUPPLY (Bedaquiline 20 mg and 100 mg 「正常」); licence: WS (search summary citing TFDA page: 斯耐瑞錠100毫克 SIRTURO, 衛部藥輸字第026692號, 發證 2016-03-22; opendrug/aggregator: 20 mg 衛部藥輸字第028210號). Taiwan first introduced BDQ in 2014 (CDC-EPI L116) | GL + CDC-web (公費/TMTC); licence numbers: search-result only |
| **Linezolid (LZD)** | (a) licensed and marketed. For DR-TB it is **"TMTC 團隊醫院自購藥品"** (d). It is **not** a CDC-stocked 公費 drug: the TMTC buys it and CDC reimburses at year-end | 600 mg tablet (Table 6-5). Other products (IV bags, generics) per search | TMTC team hospitals only, TMTC-enrolled cases only. Used after the team's prescription-review mechanism approves it. Cost is claimed by formal letter at year-end (附件6-3 經費申請表). DOTS-plus is required. Non-TMTC prescribing under NHI for TB was not checked. | G6 L1814–1848 (G6-CDC L1181–1194); licence: WS (ZYVOX 600 mg 衛署藥輸字第023181號; Linetero 衛部藥輸字第027156號; generics "Linzid 600mg" and "Linezolid Tablets 600mg" on the NHI price list at NT$575 effective 115/07/01; IV 200/400/600 mg bags per Pfizer TW leaflet) | GL (TMTC self-purchase); licence: search-result only |
| **Clofazimine (CFZ)** | (b) + (c) * + (d) | 100 mg (capsule per international products; Taiwan dosage form not confirmed). **No 50 mg** in any Taiwan source | TMTC team hospitals only. Table 6-5 二(一): TMTC team receives the application. Cases enrolled or not enrolled in TMTC are allowed (only BDQ 100 mg is limited to enrolled cases). MDR/RR must be on DOTS-plus, others on DOTS. Project-imported, so patient consent is required and drug-injury relief does not apply. Monthly ECG. | G6 L1731, L1751–1772, L1851; CDC-SUPPLY (Clofazimine 100 mg 「正常」) | GL + CDC-web |
| **Cycloserine (CS)** | (b). Not marked *. Licence not confirmed | 250 mg capsule (form: 膠囊, 500#/瓶) | General and TMTC hospitals (Table 6-5 一(一)) | G6 L1631, L2106–2108, L2221–2226; CDC-SUPPLY | GL + CDC-web; licence: not confirmed (no TW result found) |
| **Terizidone (TRD)** | (b) + (c) * + (d) | 250 mg | TMTC team hospitals only (Table 6-5 二(一)). The CDC list spells it "Terizidon 250mg". | G6 L1731; CDC-SUPPLY | GL + CDC-web |
| **Delamanid (DLM)** | (b) + (c) * + (d) | 50 mg. G13 L298 calls it 「DLM 50mg 顆粒劑型剝半後應於 12 小時內服用」 (the 50 mg form may be split; use within 12 h). **No 25 mg dispersible** listed in any Taiwan source | TMTC hospitals only, TMTC-enrolled cases only. Written application to CDC 慢性傳染病組 (Table 6-5 二(二)). DOTS-plus. Project-imported, so consent is required. | G6 L1774–1812; CDC-SUPPLY (Delamanid 50 mg 「正常」); G13 L298 | GL + CDC-web |
| **Pretomanid (Pa)** | (b) + (c) * + (d) | 200 mg tablet | Same as DLM: TMTC-enrolled cases only, written application to CDC 慢性傳染病組. "BPaL處方" is listed as an applicable regimen. Monthly ECG for BPaL. Not for <14 y, pregnancy or lactation (G12 L215–218, L239–242). | G6 L1774–1812, L1851; CDC-SUPPLY (Pretomanid 200 mg 「正常」); WS: 113年度 (2024) CDC tender 「公費抗結核藥品pretomanid」 | GL + CDC-web |
| **Ethambutol (EMB)** | (a) first-line drug in routine use. Licence not checked | 400 mg tablet (Table 6-1). Also in FDCs: AKuriT-4/Trac 4 (EMB 275 mg), AKuriT-3/Trac 3 (EMB 275 mg) | Any physician (first-line). Not in Table 6-5 | G6 L942–949, L397–415 | GL (formulation); licence: unverified |
| **Pyrazinamide (PZA)** | (a) first-line, same as above | 500 mg tablet (Table 6-1). Also in FDCs: AKT-4/Trac 4 (400 mg), Rifater (250 mg). **Child-friendly:** RHZ 75/50/150 dispersible (公費, project-imported via GDF, see below) | Any physician | G6 L936–940, L397–410 | GL; licence: unverified |
| **High-dose isoniazid (Hh)** | (a) INH 100 mg (first-line). INH 300 mg is on the CDC 公費 list, but **the guideline restricts 300 mg to LTBI** | 100 mg tablet (Table 6-1). 300 mg tablet: G6 L61 「短程處方採用 INH 劑型為 300 mg/顆，僅限潛伏結核感染使用」 | Any physician (INH 100 mg). Hh dosing must use 100 mg tablets unless CDC agrees otherwise (see open questions) | G6 L61, L864–876; CDC-SUPPLY (Isoniazid 300 mg 「正常」, listed under "TB或LTBI治療相關藥物"); WS: CDC LTBI consent form says INH/rifapentine products are special-imported from the WHO GDF, are unlicensed, and are excluded from drug-injury relief | GL + CDC-web; GDF origin: search-result only |
| **Prothionamide (PTO / TBN)** | (b) + (c) *. General hospitals: **children <18 y only** | 250 mg tablet (form: 1000#/瓶) | TMTC hospitals: any indication in Table 6-5 一(一). **General hospitals: only for TB in children under 18** (備註1). Project-imported, so consent is required. **PTO is Taiwan's substitute for ETO.** | G6 L1631–1632, L1672–1674, L2099, L2191–2197; CDC-SUPPLY | GL + CDC-web |
| **Ethionamide (ETO)** | **(e) not available** | – | Substitute with PTO | G12 L161–162 and L269: 「由於國內並沒有藥物 ETO，當需使用該藥物請以 Prothionamide (PTO)取代」 | GL |
| **PAS (para-aminosalicylic acid)** | Table 6-5 lists it as (b) + (c) * + (d). **But it is NOT on the current CDC supply list (2025/10/29).** Current availability is uncertain | 4 g (granules sachet. A search snippet of an older CDC page listed a 「PASER Granules」 consent form) | TMTC team hospitals only (Table 6-5 二(一)). Project-imported | G6 L1731; CDC-SUPPLY (absent from list); WS (consent-form list on older CDC page version) | GL for the rule; CDC-web shows it **absent**; must confirm with CDC |
| **Amikacin (AMK)** | (b). (a) likely, not checked | 500 mg vial (form: 25瓶/盒; the form's "250gm" is evidently a typo) | General and TMTC hospitals (Table 6-5 一(一)). Monthly audiometry (補充說明2) | G6 L1631, L2118–2120, L2227–2230, L1853–1854; CDC-SUPPLY | GL + CDC-web; licence unverified |
| **Streptomycin (SM)** | (b). Not marked *. Licence not confirmed | 1 g vial (10瓶/盒) | General and TMTC hospitals | G6 L1631, L2114, L2213–2216; CDC-SUPPLY | GL + CDC-web; licence not confirmed |
| **Kanamycin (KM)** | (b) + (c) * | 1 g vial (10瓶/盒) | General and TMTC hospitals. Project-imported, so consent is required. Note: G12 L136–141 says AM/SM outcomes are better than KM/CM | G6 L1631–1632, L2110–2112, L2217–2220; CDC-SUPPLY | GL + CDC-web |
| **Capreomycin (CM)** | **(e) not currently supplied** (absent from Table 6-5 and from the CDC supply list). Formerly CDC project-imported 1 g | (formerly 1 g vial) | – | Absent from G6 Table 6-5 and CDC-SUPPLY; WS: CDC PDF titled 「抗結核公費藥(專案進口)病人同意書 治療藥品：capreomycin 1gm」 (`https://www.cdc.gov.tw/Uploads/2412bfd2-9a6d-457e-9f47-62fc4f862f7f.pdf`, not openable: blob host blocked); G12 L136–138 | GL/CDC-web (absence); historical status: search-result only |
| **Imipenem-cilastatin (IPM-CLN)** | (a) per search. **Not** in Table 6-5 (neither 公費 nor TMTC self-purchase) | IV vials. A search found a Taiwan leaflet for 「信東」沛能 IV with imipenem/cilastatin 250/250 and 500/500 mg. Licence number not found | Hospital formulary or NHI (financing for TB use not specified in the guideline) | G12 L702–704; G13 L261–278; WS (802 Hospital leaflet) | search-result only |
| **Meropenem (MPM)** | (a). For DR-TB: **TMTC self-purchase** (d) | 1000 mg vial (Table 6-5) | Same as LZD: TMTC-enrolled cases, team review, year-end reimbursement. Must be given with clavulanate | G6 L1814–1848; G12 L706–709 | GL (TMTC self-purchase); licence: unverified |
| **Amoxicillin-clavulanate** | (a) | Augmentin 1 g film-coated tablet = amoxicillin 875 mg + clavulanate 125 mg (named in the guideline). Licence 衛署藥輸字第022612號 per GSK TW leaflet in search | Any physician (routine antibiotic). Used only as the clavulanate source with a carbapenem | G12 L742–743; G13 L299–300; WS (`https://tw.gsk.com/media/6180/augmentin-1g-fc-tablets_20230331.pdf`, leaflet dated 2023-03-29) | GL (formulation named) + search (licence) |
| **Rifabutin (RFB)** | (a) | 150 mg capsule (Table 6-1: 150 mg, 1–2 caps by weight) | Any physician. Guideline: cross-resistance with RMP is high, but RFB may work in about 13% of RMP-resistant isolates in Taiwan | G6 L898–913, L329–348; WS (淨核膠囊150毫克 / Mycobutin, 衛署藥輸字第020999號: Taipei City Govt PDF; 國軍802醫院 sheet dated 2024-04-15) | GL (formulation) + search (licence) |
| **Gatifloxacin (GFX)** | (e) for systemic use: no Taiwan source shows availability | – | – | Mentioned only historically (Bangladesh regimen), G12 L168–171 | No Taiwan source; see unverified |
| **Thioacetazone** | (e): not mentioned anywhere in the 7th-ed. guideline | – | – | Absence in TW-TB-7 text (grep) | No Taiwan source; see unverified |
| *(child FDCs, for context)* RHZ 75/50/150, RH 75/50 dispersible | (b) + (c) *. Procured from the **WHO Global Drug Facility** | Dispersible tablets, fruit-flavoured | General and TMTC hospitals. For TB patients <25 kg, or patients unable to swallow tablets whole. RH also for BCG adverse reactions | G6 L1708–1726, L2123, L2144, L2153–2156; G8 L547–579; CDC-310 (2016-11-29: 「向全球藥物基金引進…此二款藥品為專案進口藥品…尚未取得我國藥證，無法申請藥害救濟」); CDC-SUPPLY | GL + CDC-web |

### Paediatric / dose-rounding notes
- Taiwan sources list **no** child-friendly dispersible second-line formulations, apart from BDQ 20 mg (the strength is listed; whether the Taiwan product is the dispersible/scored type was not confirmed) and DLM 50 mg (split). LFX 100 mg is the smallest FQ strength.
- **Not found in any Taiwan source:** LFX 100 mg dispersible, MFX 100 mg dispersible, DLM 25 mg dispersible, CFZ 50 mg, LZD 150 mg dispersible, or oral suspensions. Treat these as **not available** unless CDC confirms otherwise.
- PZA 500 mg and EMB 400 mg are the single-drug strengths given in Table 6-1. Other strengths may exist on the market (not checked).

---

## 2. Drugs not available in Taiwan, and how to obtain them

| Drug | Recommended route(s) | Source |
|---|---|---|
| Ethionamide | Use **prothionamide** (CDC 公費, project-imported; general hospitals: <18 y only). The guideline instructs this substitution explicitly. | G12 L161–162, L269; G6 L1672–1674 |
| PAS (if CDC stock really has lapsed) | 1) Ask the **TMTC team / CDC 慢性傳染病組** whether PAS can still be supplied. Table 6-5 still lists PAS 4g* as a TMTC-only project-imported item. 2) If not, a hospital-level **藥事法第48條之2** special import, described in the 48-2 row below. 3) International source: WHO GDF catalogue (via CDC). | G6 L1731; CDC-SUPPLY; 48-2 refs below |
| Capreomycin, kanamycin-alternatives, gatifloxacin, thioacetazone | Not recommended in current WHO regimens (CM/KM: G12 L136–141 says AM/SM are preferred). Do **not** offer an access route in the tool. Say "not available in Taiwan / not recommended". | G12 L136–141 |
| Paediatric dispersibles (DLM 25 mg, CFZ 50 mg, LFX/MFX 100 mg dispersible, LZD 150 mg dispersible) | Ask CDC/TMTC for import through the **WHO Global Drug Facility**. CDC already buys TB drugs from GDF as 專案進口: child RHZ/RH since 2016, and LTBI INH/rifapentine per search. | CDC-310; WS (LTBI consent form) |
| Any WHO-recommended drug with no Taiwan licence and no CDC supply | **Route A, CDC programme import (preferred):** the patient is referred to a TMTC team (the 6 teams are listed in CDC-CARE). The team asks CDC 慢性傳染病組 / the regional control centre. CDC procures as 專案進口 (precedents: KM, PTO, CFZ, TRD, PAS, DLM, Pa, RHZ/RH all carry * in Table 6-5). **Route B, hospital application under 藥事法第48條之2:** a regional-level or higher teaching hospital applies to MOHW/TFDA under the 「特定藥品專案核准製造及輸入辦法」. It must attach a diagnosis certificate, IRB approval, a full treatment plan, patient consent, the quantity calculation, and the package insert. Approval requires that no suitable domestic drug or alternative therapy exists, for life-threatening or seriously disabling disease. **Route C, manufacturer compassionate use / expanded access:** historically used by Janssen (BDQ) and Otsuka (DLM) before licensing. In Taiwan this still has to come in through Route B or a clinical trial. | CDC-CARE (TMTC teams, 2026/1/2); G6 Table 6-5; WS: law.moj.gov.tw `pcode=L0030084` (辦法 based on 藥事法第48條之2第3項; version amended 民國111年7月27日 per search) and MOHW explanation pages; Route C: **unverified** |

TMTC teams (CDC-CARE, updated 2026/1/2): 臺北市立萬芳醫院團隊 (台北區), 衛生福利部桃園醫院團隊 (北區), 衛生福利部彰化醫院團隊 (中區), 衛生福利部胸腔病院團隊 (南區), 高雄醫學大學附設中和紀念醫院 (高屏區), 中華民國防癆協會團隊 (東區). The 115年 hospital list PDF could not be opened (blob host blocked).

TMTC enrolment categories (CDC-CARE):
1. MDR-TB, or RR plus FQ resistance.
2. RR-TB.
3. Cases needing kanamycin/amikacin injections because of resistance or adverse effects.
4. Resistance to any three first-line drugs other than RMP, or INH resistance plus another first-line resistance with FQ use.
5. Difficult cases approved by public-health case conferences.
6. LTBI treatment of contacts of MDR (FQ-susceptible) index cases.

---

## 3. Table 6-5, reconstructed in full

Source: G6 lines 1629–1860. Verified identical to the current CDC PDF G6-CDC ch6.txt lines 1104–1205 (PDF ModDate 2026-06-10). The cells are re-assembled from flattened text, so row/column assignments come from the layout version (`pdftotext -layout`).

**表 6-5 疾病管制署抗結核公費藥申請須知**

### 一、可提供一般/TMTC團隊醫院申請的藥物（*為專案進口藥品）

**(一) Levofloxacin 750/500/100mg、moxifloxacin 400mg、Streptomycin 1gm、cycloserine 250mg、amikacin 500mg、kanamycin 1gm\*、prothionamide 250mg\* (備註1)**

| 申請原因 | 診治醫院 | 個案是否納入TMTC計畫 | 受理申請單位 | 都治種類 | 備註 |
|---|---|---|---|---|---|
| 1. 抗藥性結核病個案 | TMTC團隊醫院 | 是 | TMTC團隊 | V (DOTS-plus) | 1. prothionamide 250mg 一般醫院限18歲以下兒童結核病申請使用。 2. 無論是否納入TMTC計畫之MDR/RR-TB等抗藥個案，務必執行DOTS-plus，其餘一般結核病個案使用本公費藥者，皆需加入都治計畫。 |
| 2. 一線藥治療效果不良或副作用等非抗藥性結核病個案; 3. 其他 | TMTC團隊醫院 | 否 | 疾病管制署各區管中心 | V (備註2) | (same) |
| (same reasons 1–3) | 一般醫院 | 否 | 疾病管制署各區管中心 | V (備註2) | (same) |
| BCG 不良反應者 | 一般/TMTC團隊醫院 | 不需納入 | 疾病管制署各區管中心 | 不需執行 | 應每月回診，最多每次開立1個月藥量，以維護用藥安全。 |

Reconstruction caveat: in the layout text, the "是" tick for reason 1 sits in the TMTC-team-hospital row with 受理 = TMTC團隊. The "否" ticks map to 各區管中心 for TMTC hospitals (non-enrolled) and for general hospitals. This reading is consistent with the 備註 text and with sections 二/三.

**(二) RHZ 75/50/150mg/tab\*、RH 75/50mg/tab\***

| 申請原因 | 診治醫院 | 個案是否納入TMTC計畫 | 受理申請單位 | 都治種類 | 備註 |
|---|---|---|---|---|---|
| 1. 體重未滿 25kg 之 (1) 兒童結核病個案 (2) BCG不良反應者; 2. 無法整粒吞服藥物之結核病個案 | 一般/TMTC團隊醫院 | 不需納入 | 疾病管制署各區管中心 | V (備註1、2) | 1. 結核病個案使用本公費藥者皆需加入都治計畫。 2. BCG不良反應使用本藥物者，應每月回診，最多每次開立1個月藥量，以維護用藥安全。 |

### 二、限TMTC團隊醫院申請的藥物（*為專案進口藥品）

**(一) PAS 4g\*、terizidone 250mg\*、clofazimine 100mg\*、bedaquiline 100mg (備註1)**

| 申請原因 | 診治醫院 | 個案是否納入TMTC計畫 | 受理申請單位 | 都治種類 | 備註 |
|---|---|---|---|---|---|
| 1. 抗藥性結核病個案; 2. 一線藥治療效果不良或副作用等非抗藥性結核病個案; 3. 其他 | TMTC團隊醫院 | 是 → V (DOTS-plus); 否 → V (備註2) | TMTC團隊 | see left | 1. bedaquiline 100mg，限納入TMTC計畫之個案申請。 2. 無論是否納入TMTC計畫之MDR/RR-TB等抗藥個案，務必執行DOTS-plus，其餘一般結核病個案使用本公費藥者，皆需加入都治計畫。 |

**(二) Bedaquiline 20mg、delamanid 50mg\*、pretomanid 200mg\*、BPaL處方**

| 申請原因 | 診治醫院 | 個案是否納入TMTC計畫 | 受理申請單位 | 都治種類 | 備註 |
|---|---|---|---|---|---|
| 1. MDR-TB、RR-TB、preXDR-TB、XDR-TB; 2. 其他(如嚴重副作用等) | TMTC團隊醫院 | 是 (only) | 疾病管制署慢性傳染病組 | V (DOTS-plus) | 1. 本項公費藥，限納入TMTC計畫之個案申請。 2. 申請方式：醫院事先填具疾病管制署抗結核公費藥申請單，以書面申請(免備文)。 |

### 三、TMTC 團隊醫院自購藥品

**Linezolid 600mg、meropenem 1000mg**

| 申請原因 | 診治醫院 | 個案是否納入TMTC計畫 | 受理申請單位 | 都治種類 | 備註 |
|---|---|---|---|---|---|
| 1. 抗藥性結核病個案; 2. 其他(如：嚴重副作用) | TMTC團隊醫院 | 是 (only) | TMTC團隊 | V (DOTS-plus) | 1. 本項公費藥，限納入TMTC計畫之個案申請。 2. 申請方式：依團隊處方審查機制通過後使用，於每年年底正式函文請款(如附件6-3經費申請表)。 |

### 補充說明 (verbatim, G6 L1850–1859)
1. Fluoroquinolone、clofazimine、bedaquiline 及使用 BPaL 處方組合，用藥期間可能發生 QTc 間期延長、心律不整等嚴重不良反應，針對持續使用前揭藥品之個案，請 TMTC 團隊至少每個月追蹤一次心電圖直到停藥為止。
2. Aminoglycoside 類藥物可能造成耳毒性，用藥期間若未進行聽力評估，容易低估聽力損傷情形，甚至可能造成永久性聽力損傷。若個案持續使用該藥物，請至少每個月追蹤一次聽力檢查直到停藥為止。
3. 為保障抗藥性結核病個案用藥之有效性及安全性，TMTC 團隊應掌握結核病個案之抗結核藥物血中濃度，目前檢測藥品有 kanamycin、levofloxacin、moxifloxacin、cycloserine、linezolid 等品項。
4. 為落實藥物安全主動監測，請務必依用藥種類量測用藥前基礎值及定期執行用藥期間之血液生化檢驗、每月心電圖或聽力檢查等，以及抗結核藥物血中濃度檢測，並將資料登打至結核病追蹤管理系統，如未執行者，依契約書規定每案補助經費核減 1 萬元或不予專案補助經費。

### Related application-procedure facts (G6)
- Application is made through the 結核病追蹤管理系統 「結核用藥申請管理」 (附件6-1, L1865–1876).
- Processing takes about one week. Re-apply early to avoid interruption (L1890).
- The general-hospital form (附件6-1-2) lists only PTO 250, LFX 750/500/100, MFX 400, CS 250, KM 1 g, SM 1 g, AMK 500, RHZ, RH (L2095–2144).
- First application is capped at 30 days. Repeat applications follow, and stable patients may receive up to 60 days, with at least monthly visits (L2157–2161).
- The form's 「公費藥建議劑量及用法」 table (L2178–2230) gives the packaging: PTO 1000#/瓶; LFX 100#/盒; MFX 5#/盒; SM 10瓶/盒; KM 10瓶/盒; CS 500#/瓶; AMK 25瓶/盒.
- CDC-CARE (2026/6/10) has separate application forms for 「區管中心／一般醫院」 and 「TMTC」, plus a new drug-management system from 2025-04-01. The PDFs could not be opened (blob host blocked).

---

## 4. Open questions (need confirmation from CDC / TMTC / TFDA)

1. **PAS:** Table 6-5 (guideline PDF dated 2026-06-10) lists PAS 4g* as TMTC-only. The CDC supply-status list (updated 2025/10/29) does **not** include PAS. Is PAS still obtainable? Until confirmed, the tool should show PAS as "availability uncertain – confirm with TMTC/CDC".
2. **Licence status not confirmed this session:** LFX, MFX, CS, SM, AMK, MPM, IPM-CLN, EMB, PZA, INH. TFDA and NHI hosts are blocked. The BDQ 100 mg / 20 mg, LZD, RFB and amox-clav licence numbers come from search snippets only. Note that "not marked *" in Table 6-5 does not by itself prove a Taiwan licence. (CS and SM licences in particular are unconfirmed.)
3. **Bedaquiline 20 mg:** is the Taiwan product the scored/dispersible paediatric tablet? Is it licensed (028210 per aggregator) or imported? Table 6-5 has no * on it.
4. **Delamanid "50mg 顆粒劑型"** (G13 L298): the internationally marketed 50 mg form is a film-coated tablet, and a 25 mg dispersible exists. Confirm which product CDC supplies, and whether splitting or dispersing is allowed.
5. **INH 300 mg:** the CDC lists it under "TB或LTBI治療相關藥物", while the guideline restricts the 300 mg tablet to LTBI. Should high-dose INH (10–15 mg/kg) in DR-TB be rounded with 100 mg tablets only?
6. **Imipenem-cilastatin** is in the WHO Group C and Taiwan guideline dosing tables (G12 L702; G13 L261) but not in Table 6-5. How is it financed for TB in Taiwan (NHI vs TMTC self-purchase)?
7. **Linezolid outside TMTC:** can non-TMTC hospitals prescribe LZD for DR-TB under NHI, or is DR-TB use effectively TMTC-only? Table 6-5 only describes TMTC self-purchase.
8. **CDC TB 工作手冊 第十章 抗藥性結核病照護與管理** (112.05.16) and the TMTC/general application forms could not be read. Their links go to `sacdctwnprddata01.blob.core.windows.net`, which this session's network blocks. Allowing that host would let these be checked: the 115年 TMTC hospital list, the application forms, and the drug appearance chart.
9. **Capreomycin:** confirm that it has been formally discontinued from CDC supply. It is absent from the current lists; only an old consent-form PDF title was found.
10. **Ethionamide:** confirm no current Taiwan licence or CDC import. The guideline says 「國內並沒有藥物 ETO」, but the guideline date is earlier than today.

---

## 5. Unverified (from memory only; do not use in the tool without confirmation)

- Gatifloxacin oral/IV (Tequin) was withdrawn worldwide around 2006 because of dysglycaemia. In Taiwan it is believed to exist only as ophthalmic drops. WHO no longer recommends it for DR-TB.
- Thioacetazone is not recommended by WHO (severe cutaneous reactions, especially in HIV). It is not believed to be available in Taiwan.
- Capreomycin and kanamycin were removed from WHO-recommended longer regimens in 2018–2019. Manufacturers of capreomycin (e.g. Akorn/Lilly) discontinued it.
- Before Taiwan licensing, BDQ (Janssen) and DLM (Otsuka) had manufacturer compassionate-use/expanded-access programmes. Pretomanid is held by TB Alliance/Viatris. GDF supplies BDQ, DLM, Pa, CFZ, CS, TRD, PAS, PTO/ETO, LZD, and paediatric dispersibles (LFX 100 mg, MFX 100 mg, CFZ 50 mg, DLM 25 mg, LZD 150 mg, BDQ 20 mg) to national programmes, normally via a programme (not an individual hospital) request.
- Internationally, clofazimine is a 50/100 mg soft capsule (Lamprene, Novartis) or a Dong-A 100 mg capsule. Novartis Lamprene is not believed to be marketed in Taiwan.
- Kanamycin: a domestic Taiwan injection licence may have existed historically. The * in Table 6-5 indicates current supply is a project import.
