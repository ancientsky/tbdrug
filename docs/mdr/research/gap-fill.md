# Gap-fill for the DR-TB module: ATS/CDC/ERS/IDSA texts, WHO low-confidence cells, Taiwan supply and licensing

All sources were accessed on 2026-12-25 (UTC). Quotes are verbatim. The repository was not modified.
Downloads are in `/tmp/claude-0/-home-user-tbdrug/2878a2b0-fb0a-5c2f-a888-e334f3c508ab/scratchpad/mdr/dl2/`, one directory per source. Extracted text is in `.../mdr/work2/`.

Confidence labels:
- **HIGH**: read in full from the primary document.
- **MED**: primary document, but the layout or page reference is uncertain.
- **LOW**: indirect.
- **UNVERIFIED**: not readable in this session.

## 0. Reachability (what was actually readable)

| Host | Result |
|---|---|
| tbksp.who.int | **Not reachable.** Every path returns HTTP 302 to `https://hth-ksp.who.int/tb/consolidated-guidelines`, and the proxy blocks that host. Item 2 was therefore re-checked against the HB25/GL26 PDFs from iris.who.int instead, using 200–300 dpi page renders. |
| www.atsjournals.org | **Not reachable.** The DOI URL returns 301 to `https://academic.oup.com/atsjournals`, which is blocked. The PMC copies were used instead. |
| pmc.ncbi.nlm.nih.gov / www.ncbi.nlm.nih.gov | **Readable as HTML.** The full text of both guidelines and the 2019 erratum was read. PMC PDF downloads return a JavaScript/reCAPTCHA challenge page, so the PMC HTML has no printed page numbers. Citations below use section and table names. |
| lmspiq.fda.gov.tw (TFDA licence search) | **Reachable, but the search cannot be automated.** The licence-search API (`/api/public/sh/piq/1000/search`) answers `{"status":422,"message":"尚未輸入驗證碼"}` without an image CAPTCHA, so no licence numbers could be retrieved. I did not try to get around the CAPTCHA. |
| www.fda.gov.tw | **Intermittent.** Requests returned 200, 503 「此服務無法使用。」 or timeouts. The law index (`/TC/law.aspx?cid=55`) and 藥害救濟法 (`lawContent.aspx?cid=55&id=793`) were read. The search for 特定藥物… failed. See §3.4 and the addendum. |
| www.nhi.gov.tw | **Not readable.** It serves a Cloudflare 「Just a moment… Enable JavaScript and cookies」 challenge (HTTP 403). |
| www.cdc.gov.tw + sacdctwnprddata01.blob.core.windows.net | **Readable.** `www.cdc.gov.tw/Uploads/<uuid>.pdf` redirects to `https://sacdctwnprddata01.blob.core.windows.net/cdcuploads/<uuid>.pdf`. All PDFs listed below were downloaded and read. |
| iris.who.int | Readable. A search through the DSpace API confirms that no WHO operational handbook for Module 4 newer than HB25 (2025-04-17) exists on IRIS as of 2026-12-25. |

---

## 1. ATS/CDC/ERS/IDSA guidelines (2019 and 2025)

### 1.1 Sources

- **ATS19**: Nahid P, et al. "Treatment of Drug-Resistant Tuberculosis. An Official ATS/CDC/ERS/IDSA Clinical Practice Guideline." Am J Respir Crit Care Med 2019;200(10):e93–e142.
  - URL: https://pmc.ncbi.nlm.nih.gov/articles/PMC6857485/ (PMCID PMC6857485, PMID 31729908).
  - Local copy: `dl2/PMC6857485/article.html`; text in `work2/ats2019.txt`.
  - The PMC page notes: "This article has been corrected. See Am J Respir Crit Care Med. 2020 Feb 15;201(4):500."
- **ATS19-ERR**: the erratum, https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7049913/.
  - The erratum corrects only three things: "<15%" (printed as ">15%") on p. e124; the stratum "7.01 [not 7.1] to 15.0 months" on p. e103; and a reference number on p. e130. It states: "There are no changes in the executive summary of the guideline."
  - **No dose or recommendation was changed.** HIGH.
  - Note: the PMC HTML still shows the uncorrected "7.1 to 15.0 months".
- **ATS25**: Saukkonen JJ, Duarte R, Munsiff SS, et al. "Updates on the Treatment of Drug-Susceptible and Drug-Resistant Tuberculosis: An Official ATS/CDC/ERS/IDSA Clinical Practice Guideline." Am J Respir Crit Care Med 2025;211(1):e15–e33.
  - URL: https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11755361/ (PMCID PMC11755361, PMID 40693952).
  - Local copy: `dl2/PMC11755361/article2.html`; text in `work2/ats2025.txt`.

### 1.2 ATS25: regimen recommendations for MDR/RR and FQ-resistant TB (HIGH)

**BPaL** (ATS25, "Summary of Recommendations" and PICO Question 3 "Panel recommendation"):
> "In adolescents aged 14 years and older and adults with rifampin-resistant pulmonary TB who have resistance or patient intolerance to fluoroquinolones and either have had no previous exposure to bedaquiline and linezolid or have been exposed for less than 1 month, we recommend the use of the 6-month treatment regimen, composed of bedaquiline, pretomanid, and linezolid (BPaL), rather than more than 15-month regimens (strong recommendation, very low certainty of evidence; Table E3)."

**BPaLM** (PICO Question 4):
> "In adolescents aged 14 years and older and adults with rifampin-resistant, fluoroquinolone-susceptible pulmonary TB, we recommend the use of a 6-month treatment regimen, composed of bedaquiline, pretomanid, linezolid, and moxifloxacin (BPaLM), rather than the 15-month or longer regimens in patients with MDR/RR-TB (strong recommendation, very low certainty of evidence; Table E4)."

**Preference** (Discussion):
> "We recommend BPaLM as the first line for MDR/RR-TB without fluoroquinolone resistance or intolerance. Although BPaL is an alternative, the Joint Panel believed that BPaLM, with DOT and close monitoring, might safely add protection against the emergence of drug resistance and increase culture conversion at 2 months. The BPaL-based regimens can be considered to apply to those with intolerance of rifampin."

**Strength compared with WHO** (Discussion):
> "The Joint Panel offered a strong recommendation for BPaL/BPaLM for MDR-/RR-TB, whereas the WHO GDG provided a conditional recommendation."

**Dosing** (ATS25 Table 1, "Q3 … Recommended BPaL Regimen" and "Q4 … Recommended BPaLM Regimen"):
- Bedaquiline: "400 mg daily for 2 wk, then 200 mg three times/wk for subsequent 24 wk"
- Pretomanid: "200 mg daily for 26 wk"
- Linezolid: "600 mg daily for 26 wk"
- Moxifloxacin (BPaLM only): "400 mg daily for 26 wk"
- Footnote: "Medications should be administered 7 d/wk with food, avoiding milk, antacids, or other cationic items with DOT 5 of 7 days per week."
- **No daily bedaquiline scheme (200 mg × 8 wk then 100 mg) appears in ATS25.**

**Eligibility and age** (PICO 3, §4a "Patient selection"):
> "Individuals who have experienced rifampin intolerance would also potentially be eligible for BPaL, according to Joint Panel opinion and the FDA. Although the minimum age for eligibility was 15 years in TB-PRACTECAL and 14 years in ZeNix, the Joint Panel opinion was that BPaL could be used in individuals aged 14 years and older. Patients initiating treatment for MDR/RR-TB but ineligible for BPaL (e.g., resistance or intolerance to bedaquiline, pretomanid, or linezolid; severe extrapulmonary TB; pregnant; lactating; or aged <14 yr) can receive an individualized regimen based on the Joint Panel's 2019 DR-TB guidelines (7). For individuals treated with BPaL who have received more than 9 weeks of linezolid but are unable to tolerate it, expert opinion suggests that some individuals, after careful review, may continue the remaining medications without it (20)."

**Extrapulmonary TB** (PICO 3 and PICO 4):
> "Trials included patients with nonsevere forms of EPTB, making such patients eligible for BPaL. Severe forms, such as disseminated central nervous system or bone/joint TB, were excluded. No clinical trial evidence supports their treatment with BPaL, although limited programmatic experience has been published (24)."

**Children and pregnancy:**
> "At this time, longer regimens are recommended (7) for children under 14 years old and for lactating and pregnant individuals until safety and efficacy data become available."

**HIV:**
> "Treatment recommendations for BPaL, based on Joint Panel opinion, may be applied to all patients with RR/MDR-TB, regardless of HIV infection and CD4 count." … "avoiding efavirenz in a BPaL-based regimen".

**Duration and extension.** The rule is identical for BPaL (PICO 3 §4f) and for BPaLM (PICO 4 §4f):
> "The Joint Panel acknowledges the 2-week difference in treatment duration between ZeNix and TB-PRACTECAL and recommends a treatment duration of 26 weeks, considering expert opinion and CDC guidance (3). … For such patients or suspected treatment failure, we recommend a complete reevaluation, including both molecular and phenotypic DST for resistance to components of BPaLM, and weighing the individualized risks and benefits of extending BPaLM to 39 weeks. Although at this time there is insufficient clinical trial evidence for or against such prolongation, expert opinion suggests consideration of treatment extension to 39 weeks if there is delayed treatment response (e.g., culture conversion >8 wk with clinical condition slow to improve) (3)."

**Linezolid dose and TDM** (§4g):
> "The preferred dose of linezolid is 600 mg daily throughout the regimen. Therapeutic drug monitoring may help guide linezolid dosing with a goal trough of less than 2 μg/ml to minimize adverse reactions (33). … If the trough level is elevated, the Joint Panel suggests the dosing interval should be increased or the dose lowered."

**ECG monitoring:**
- PICO 3 §4c: "For BPaL without additional QT-prolonging agents, ECG should be conducted at 2, 12, and 24 weeks after initiation (25, 26). With a concomitant QT-prolonging agent, including moxifloxacin, as below, monthly ECGs are recommended (3)."
- PICO 4 §4c: "During BPaLM treatment, baseline and follow-up monthly ECGs with QTc measurement are necessary".
- Table 8 footnote: "Obtain EKG (check QTcF) at baseline, 2, 12, and 24 weeks while on BDQ. Consider checking monthly if taking additional QT-prolonging agents (e.g., MFX, CFZ, other)."

**Post-treatment follow-up:**
- Text: "Post-treatment monitoring for at least 1–2 years is recommended to identify recurrence."
- Table 8 footnote †: "Recommend clinical assessment (including physical examination and symptom review), sputum collection (two or three specimens), and chest imaging at 3, 6, 12, 18, and 24 months after treatment completion."

**Laboratory monitoring** (Table 8 footnotes):
- "Obtain CBC every 1–2 weeks for the first 6–8 weeks, then monthly while on LZD. A decrease of hemoglobin of greater than 10% or more at 4 weeks of treatment may identify those at high risk for severe anemia."
- "Obtain TDM … of LZD after 1–2 weeks on therapy and if signs of toxicity develop."
- "Obtain ALT, AST, alkaline phosphatase, and bilirubin at baseline and then monthly while on BDQ and Pa."
- "Obtain K+, Ca2+, Mg2+, and bicarbonate at baseline and monthly while on BDQ."
- "Perform visual acuity (e.g., Snellen) + color discrimination (i.e., Ishihara) examinations at baseline and monthly while on LZD."

**Scope** (Discussion):
> "several newer regimens were out of scope of the selected PICO questions."
- ATS25 does not address BDLLfxC, BPaLC, the endTB regimens or the 9-month regimens.
- For other cases it says: "For patients who do not fit these categories, the Joint Panel's prior guidelines should be consulted (6, 7)". In other words, the 2019 guideline still applies.
- Research needs (Table 9): "Evaluating efficacy of adding clofazimine to BPaL in fluoroquinolone-resistant TB" and "Testing replacement of moxifloxacin with levofloxacin in newly recommended regimens".

### 1.3 ATS19: number of drugs, durations and drug choice (HIGH; "Summary of Recommendations")

1. "We suggest using at least five drugs in the intensive phase of treatment and four drugs in the continuation phase of treatment (conditional recommendation, very low certainty in the evidence)."
2. "We suggest an intensive-phase duration of treatment of between 5 and 7 months after culture conversion (conditional recommendation, very low certainty in the evidence)."
3. "We suggest a total treatment duration of between 15 and 21 months after culture conversion (conditional recommendations, very low certainty in the evidence)."
4. "In patients with pre–XDR-TB and XDR-TB, which are both subsets of MDR-TB, we suggest a total treatment duration of between 15 and 24 months after culture conversion (conditional recommendations, very low certainty in the evidence)."

Drug recommendations 5–19, quoted in short form:

| Rec | Drug | Wording | Strength / certainty |
|---|---|---|---|
| 5 | later-generation FQ (Lfx or Mfx) | "We recommend including" | strong, low certainty |
| 6 | bedaquiline | "We recommend including" | strong, very low |
| 7 | linezolid | "We suggest including" | conditional, very low |
| 8 | clofazimine | "We suggest including" | conditional, very low |
| 9 | cycloserine | "We suggest including" | conditional, very low |
| 10 | ethambutol | "only when other more effective drugs cannot be assembled to achieve a total of five drugs" | conditional, very low |
| 11 | pyrazinamide | include "when the M. tuberculosis isolate has not been found resistant to pyrazinamide" | conditional, very low |
| 12 | delamanid | "unable to make a clinical recommendation for or against"; the panel "concurs with … WHO … that delamanid may be included … aged ≥3 years on longer regimens" | (none) |
| 13 | amoxicillin–clavulanate | "We recommend NOT including …, with the exception of when the patient is receiving a carbapenem" | strong, very low |
| 14 | azithromycin / clarithromycin | "We recommend NOT including" | strong, very low |
| 15 | ethionamide / prothionamide | "We suggest NOT including … if more effective drugs are available to construct a regimen with at least five effective drugs" | conditional, very low |
| 16 | PAS | same wording as 15 | conditional, very low |
| 17 | amikacin / streptomycin | "We suggest including … when susceptibility to these drugs is confirmed" | conditional, very low |
| 18 | carbapenem | "We suggest including a carbapenem (always to be used with amoxicillin-clavulanic acid)" | conditional, very low |
| 19 | kanamycin / capreomycin | "We suggest NOT including" | conditional, very low |
| 20 | WHO 9–12-month shorter regimen | "the guideline committee cannot make a recommendation either for or against" | (none) |

**Regimen-building tool** (ATS19 Table 10, "Clinical Strategy to Build an Individualized Treatment Regimen for MDR-TB"):
- "Build a regimen using five or more drugs to which the isolate is susceptible (or has low likelihood of resistance), preferably with drugs that have not been used to treat the patient previously."
- Step 1: "Choose one later-generation fluoroquinolone" (Levofloxacin / Moxifloxacin).
- Step 2: "Choose both of these prioritized drugs" (Bedaquiline, Linezolid).
- Step 3: "Choose both of these prioritized drugs" (Clofazimine, Cycloserine/terizidone).
- Step 4: "If a regimen cannot be assembled with five effective oral drugs, and the isolate is susceptible, use one of these injectable agents" (Amikacin, Streptomycin).
- Step 5: "If needed or if oral agents preferred over injectable agents in Step 4, use the following drugs" (Delamanid‡, Pyrazinamide, Ethambutol). Footnote ‡: "Data on dosing and safety of delamanid are available in children ≥3 years of age."
- Step 6: "If limited options and cannot assemble a regimen of five effective drugs, consider use of the following drugs" (Ethionamide or prothionamide; Imipenem–cilastatin/clavulanate or meropenem/clavulanate; p-Aminosalicylic acid; High-dose isoniazid).
- "No longer recommended": "Capreomycin and kanamycin", "Amoxicillin/clavulanate (when used without a carbapenem)", "Azithromycin and clarithromycin".

### 1.4 ATS19 Table 9: adult (and child) doses, renal column (HIGH)

ATS19 Table 9 is "Doses of Drugs for Treatment of Adults and Children with Multidrug-Resistant Tuberculosis".
- Note under the table: "Updated and modified from References 11, 16, 343, and 344".
- **ATS19 uses no weight bands for adults; doses are given in mg or mg/kg.**
- Header footnote *: "Dosages may not apply to patients with severely decreased kidney function, including in the setting of dialysis, for which consultation with a nephrologist is advised."

| Step | Drug | Route | Adults | Children | Reduced renal function |
|---|---|---|---|---|---|
| 1 | Levofloxacin | p.o./i.v. | "750–1,000 mg daily†" | "15–20 mg/kg/d once daily†" | "3 times/wk" |
| 1 | Moxifloxacin | p.o./i.v. | "400 to (600–800 mg) daily‡" | "10–15 mg/kg/d once daily" | "No change needed" |
| 2 | Bedaquiline | p.o. | "400 mg daily × 14 d then 200 mg 3 times/wk" | "≥12 yr and ≥30 kg: adult dose" … "for children >6 yr and weight 15–30 kg, half the adult dose can be used (200 mg/d × 2 wk then 100 mg M/W/F for 22–24 wk)" | "No change needed" |
| 2 | Linezolid | p.o./i.v. | "600 mg daily" | "≥12 yr: 10 mg/kg once daily (300 or 600 mg)"; <12 yr: "5–9 kg: 15 mg/kg once daily", "10–23 kg: 12 mg/kg once daily", ">23 kg: 10 mg/kg once daily" | "No change needed" |
| 3 | Clofazimine | p.o. | "100 mg daily" | "2–5 mg/kg/d" | "No change needed" |
| 3 | Cycloserine/terizidone | p.o. | "250–750 mg daily§ to achieve serum 20–35 mg/L in plasma‖" | "15–20 mg/kg/d" | "Start with 250 mg daily and verify with TDM in setting of renal disease" |
| 4 | Amikacin | i.v./i.m. | "15 mg/kg daily. Some clinicians prefer 25 mg/kg 3 times/wk" | "15–20 mg/kg/d" | "Patients with decreased renal function may require the 15-mg/kg dose to be given only 2–3 times/wk to allow for drug clearance" |
| 4 | Streptomycin | i.v./i.m. | "15 mg/kg daily. Some clinicians prefer 25 mg/kg 3 times/wk" | "15–20 mg/kg daily or 25–30 mg/kg twice weekly¶" | same as amikacin |
| 5 | Delamanid | p.o. | "100 mg twice daily" | "≥35 kg: adult dose"; "≥6 yr and 20–34 kg: 50 mg twice daily"; ">3–5 yr and 10–20 kg: 25 mg twice daily" | "Mild to moderate renal insufficiency: no change. Severe insufficiency: limited data, use with caution" |
| 5 | Ethambutol | p.o./i.v. | "Low dose (companion drug): 15 mg/kg daily"; "High dose (bacteriostatic drug): 25 mg/kg daily" | "20–25 mg/kg/d" | "3 times/wk" |
| 5 | Pyrazinamide | p.o. | "25–40 mg/kg daily" | "30–40 mg/kg/d" | "3 times/wk" |
| 6 | Ethionamide / Prothionamide | p.o. | "15–20 mg/kg total (usually 250–500 mg once or twice daily)**" | "15–20 mg/kg total (divided 1–2 times/d)" | "No change needed" |
| 6 | Imipenem–cilastatin | i.v. | "1,000 mg 3–4 times/d" | "(imipenem component) 15–25 mg/kg/dose 4 times/d" | "May reduce frequency" |
| 6 | Meropenem | i.v. | "1,000 mg 3 times/d††" | "20–40 mg/kg/dose 3 times/d" | "May reduce frequency" |
| 6 | Clavulanate (as amoxicillin–clavulanate) with carbapenems | p.o./i.v. | "250 mg 3 times/d" | "25 mg/kg/dose of amoxicillin component 3 times/d" | "May reduce frequency to match carbapenem" |
| 6 | p-Aminosalicylic acid | p.o./i.v. | "4 g 2–3 times/d‡‡" | "200–300 mg/kg/d in two divided doses§§" | "No change needed" |
| 6 | High-dose isoniazid | p.o./i.v. | "15 mg/kg daily" | "15–20 mg/kg/d" | "No change needed" |

Footnotes (verbatim):
- † "Levofloxacin doses of up to 1,250 mg have been used safely when needed to achieve therapeutic concentrations."
- ‡ "Higher moxifloxacin doses have been used safely when the isolate is resistant to ofloxacin and the minimum inhibitory concentration for levofloxacin or moxifloxacin suggests higher doses may overcome resistance. Higher doses also are used in cases of malabsorption."
- § "Cycloserine doses can be divided if needed (typically twice daily). Doses >750 mg are difficult for many patients to tolerate."
- ‖ "Cycloserine dose may be lowered if serum concentrations exceed 35 μg/ml, even if patient is not experiencing toxicity, to prevent central nervous system toxicity."
- ** "Ethionamide can be given at bedtime or with a meal to reduce nausea. Experienced clinicians suggest starting with 250 mg once daily and gradually increasing the dose over 1 week. … Few patients tolerate 500 mg twice daily."
- †† "Studies are ongoing evaluating meropenem at higher doses".
- ‡‡ "Some experts prescribe p-aminosalicylic acid at 6 g, and up to12 g, administered once daily".

**Maxima.** Table 9 states no explicit upper daily doses, apart from the footnotes on levofloxacin (up to 1,250 mg) and cycloserine (>750 mg poorly tolerated). It gives no CrCl thresholds.

ATS19 linezolid section, "Harms":
> "Toxicity has been associated with trough levels of >2.0"

ATS19 linezolid section, "Additional considerations":
> "One randomized clinical trial demonstrated that lowering the dose from 600 mg/d to 300 mg/d after culture conversion reduced toxicity (195)." … "It is common practice for patients on linezolid to be prescribed vitamin B6 (16)."

### 1.5 ATS19's own list of differences from WHO 2019 ("Summary of Key Differences…" section; HIGH)

- "WHO recommendations are stated as applying to MDR and RR-TB. Our ATS/CDC/ERS/IDSA guidelines do not address management of rifampin resistance in the absence of isoniazid resistance."
- "The minimum number of medicines likely to be effective at the start of treatment is five in the ATS/CDC/ERS/IDSA guidelines and four in the WHO recommendations."
- "The duration of the injectable phase in the WHO recommendations relates to its total length (6–7 mo in 2019 update) rather than time after culture conversion as in these ATS/CDC/ERS/IDSA guidelines. … For the WHO guidelines, no separate recommendations are made for pre-XDR or XDR-TB."
- "For patients with isoniazid-resistant TB, the WHO recommendations do not provide for a reduction of duration of pyrazinamide use".
- "The ATS/CDC/ERS/IDSA guidance requires microbiological data to create a regimen suitable for the individual patient's strain of tuberculosis."

### 1.6 Differences between ATS (2019/2025) and WHO 2025/2026 as recorded in intl-spec.md

| Topic | ATS/CDC/ERS/IDSA | WHO (intl-spec.md: GL26 / HB25) |
|---|---|---|
| Strength of BPaLM/BPaL | Strong, very low certainty (ATS25) | Conditional, very low (GL26 B1.1, B1.1a/b) |
| Pre-XDR | BPaL for all "resistance or patient intolerance to fluoroquinolones". No severity split, no BPaLC; adding CFZ is listed only as a research need | 2026: BPaL only if non-severe (B1.1a); BPaLC if severe (B1.1b); BDLC if non-severe |
| FQ intolerance / rifampin intolerance as indications | Yes (ATS25) | Not named in intl-spec's quotes |
| Extrapulmonary | Non-severe EPTB "eligible"; severe forms (CNS, bone/joint, disseminated) excluded | All EPTB except CNS, osteoarticular, disseminated multi-organ |
| BPaLM extension | **Can be extended to 39 weeks** after re-evaluation if response is delayed (ATS25 PICO 4 §4f) | BPaLM "largely standardized for 6 months (26 weeks)", no extension (HB25 Fig. 2.4.1; GL26 p. 91 "continued throughout the regimen without any prolongation (unless there is a need to make up the missed doses)") |
| BPaL extension trigger | "culture conversion >8 wk with clinical condition slow to improve" or positive cultures in months 4–6 | culture positive between months 4 and 6, or clinical judgement (GL26 p. 91) |
| Bedaquiline schedule | Only 400 mg × 2 wk then 200 mg TIW (ATS25 Table 1; ATS19 Table 9) | Either that or 200 mg daily × 8 wk then 100 mg daily |
| Linezolid | 600 mg throughout; TDM trough <2 μg/mL; dropping LZD after >9 weeks if intolerant (expert opinion) | 600 mg; HB25 dose-reduction/omission rules |
| ECG | BPaL: baseline, 2, 12, 24 wk; monthly if MFX/CFZ/other QT drug | HB25 Table 2.9.2 (monthly conditional); bedaquiline sheet "ideally" monthly |
| Post-treatment follow-up | "at least 1–2 years"; Table 8 to 24 months | 12 months (intl-spec D2) |
| Delamanid adult dose | "100 mg twice daily" (ATS19 Table 9) | BEAT schedule 100 mg bd × 8 wk then 200 mg od (HB25 §4.2.2); Annex 4 100 mg bd; Annex 1 "200 mg daily" |
| Minimum number of effective drugs (longer regimen) | 5 in intensive phase, 4 in continuation (ATS19) | 4 at start (WHO longer regimen) |
| Longer-regimen duration | 15–21 months after culture conversion (15–24 for pre-XDR/XDR); intensive phase 5–7 months after conversion | 18–20 months total |
| 9-month / shorter regimens, BDLLfxC, endTB | No recommendation for or against (2019); out of scope (2025) | Recommended (BDLLfxC, BLMZ etc., 7-drug 9-month) |
| Levofloxacin adult dose | 750–1,000 mg daily (up to 1,250 mg) | Weight bands: 750 mg at 30–<46 kg, 1000 mg at ≥46 kg; Annex 1 "750–1125 mg/day … upper daily dose is 1.5 g" |
| Pyrazinamide | 25–40 mg/kg daily | 20–30 mg/kg/day, upper 2000 mg |
| Amikacin | 15 mg/kg daily or 25 mg/kg TIW | 15–20 mg/kg/day, upper 1 g |
| Imipenem–cilastatin | 1,000 mg 3–4 times/d | 1000 mg twice daily (upper 2000 mg) |
| Clavulanate | 250 mg 3 times/d | 125 mg with each carbapenem dose |
| Cycloserine | 250–750 mg daily guided by serum 20–35 mg/L | 10–15 mg/kg/day, upper 1 g |
| High-dose isoniazid | 15 mg/kg daily | 10–15 mg/kg (Annex 1) or 15–20 mg/kg (HB25 p. 112) |
| Renal | LFX, EMB, PZA "3 times/wk"; CS "Start with 250 mg daily and verify with TDM"; AMK/SM 15 mg/kg 2–3 times/wk; carbapenems "May reduce frequency"; BDQ/LZD/MFX/CFZ "No change needed" | HB25 Annex 1 (intl-spec C1): broadly the same direction; WHO adds CS 500 mg TIW option and numeric carbapenem doses by CrCl |

---

## 2. WHO low-confidence items (intl-spec §B6 / §F)

Method: tbksp.who.int is unreachable (redirects to a blocked host). The items were therefore re-read from the WHO PDFs already downloaded from iris.who.int:
- HB25: `https://iris.who.int/server/api/core/bitstreams/3556af0b-860f-432d-a50d-8349ef636309/content`
- GL26: `https://iris.who.int/server/api/core/bitstreams/fb7951ad-797f-4382-9792-c5a0b3136100/content`

HB25 Annex 4 pages were rendered at 200 dpi and read cell by cell. Page renders: `work2/img/a4-389.png`, `a4-390.png`, `a4-392.png`, `qt-364.png`.

| # | Item | Finding | Source | Confidence |
|---|---|---|---|---|
| 2.1 | Pretomanid start weight band | **Confirmed 30–<36 kg.** In Table A4.2 "Other medicines", Pretomanid (Pa) 200 mg tab shows "–" merged across 3–<5 to 24–<30 kg and "1" merged across 30–<36 to ≥70 kg. The cell border falls exactly on the 24–<30 / 30–<36 column boundary. Comment: "Currently only used as part of the BPaLM/BPaL regimens." | HB25 Annex 4, printed p. 376 (PDF p. 392) | HIGH |
| 2.2 | Carbapenem adult start band | **Confirmed 30–<36 kg for both drugs.** Imipenem–cilastatin: "Not used in patients aged <15 years (use meropenem)" spans 3–<5 to 24–<30 kg; "2 vials (1 g + 1 g) bd" spans 30–<36 to ≥70 kg. Meropenem: "11 mL tid" in 24–<30 kg; "1 vial tid or 2 vials bd" spans 30–<36 to ≥70 kg. Comment for both: "Only to be used with clavulanic acid." | HB25 Annex 4, printed p. 374 (PDF p. 390) | HIGH |
| 2.3 | Linezolid alternative row, 24–<30 kg | **Confirmed "0.5" in the 24–<30 kg column only.** Row "600 mg tab (alternative dosing strategy for modified 9 months regimens)": "–" spans 3–<5 to 16–<24 kg; "0.5" in 24–<30 kg; "1 od for 16 weeks followed by 0.5 od or 1 M/W/F until the end of treatment" spans 30–<36 to ≥70 kg. Comment: "This applies to modified 9-month regimens (BLMZ, BLLCZ, BLLfxCZ)." | HB25 Annex 4, printed p. 373 (PDF p. 389) | HIGH |
| 2.4 | QTcF Grade 1–2 action cells | **Confirmed blank in the PDF.** The "Action" row has text only under Grade 3 and Grade 4. **Correction to intl-spec D3:** the Grade 4 cell continues past where intl-spec stops. The full text is "The whole regimen needs to be stopped (e.g. interupt BPaLM); hospitalize and replete electrolytes as necessary; ensure that the patient is not taking any other QT-prolonging drugs; and exclude hypothyrodism". | HB25 Annex 2 Table A2.6, printed p. 348 (PDF p. 364) | HIGH |
| 2.4b | Other HB25 guidance usable for QTcF ≤500 ms | Annex 2 general QT row: "Repeat ECG when the patient is relaxed and at rest." "Measure levels of serum electrolytes (potassium, magnesium and calcium) and TSH, and correct these if necessary." "For patients with a QTcF >500 ms, perform close ECG monitoring, and withhold all QT-prolonging TB medications…" "QT-prolonging drugs that are essential to the TB regimen may be rechallenged sequentially, with close ECG monitoring, once the QTcF improves to ≤500 ms." Bedaquiline sheet (Annex 1 p. 253): "Bedaquiline should be stopped if the QTc >500 msec". **WHO gives no specific action for 450–500 ms.** | HB25 Annex 2 (printed p. 337–338); Annex 1 p. 253 | HIGH |
| 2.5 | BPaLC extension rule | **Still no explicit extension rule for BPaLC in GL26.** p. 91 states "The BPaLM, BPaLC and BPaL regimens have been studied as the standardized courses of treatment." and "In the TB-PRACTECAL trial, patients received 24 weeks of BPaLM and BPaLC." The extension sentence names BPaL only: "When the regimen is BPaL from the start or is changed to BPaL, it can be extended to a total of 39 weeks (counting from the start of the therapy with BPaLM/BPaL)." **New indirect evidence:** the GL26 Annex 5 BPaLC evidence-to-decision table (printed p. 443, PDF p. 471) states "Treatment duration is reduced by 12–18 months, i.e. to 1/3 to 1/2 of duration of comparator regimen (6–9 months vs 18–24 months)". This implies the GDG envisaged BPaLC lasting 6–9 months, but it is not an operational rule. | GL26 p. 91 (PDF p. 119); Annex 5 p. 443 (PDF p. 471) | HIGH (text); the clinical rule remains an open question |
| 2.6 | Delamanid adult schedule | **The discrepancy is real and unchanged.** HB25 §4.2.2: "Delamanid is administered orally twice daily, at a dose of 100 mg for adults for the first 8 weeks, followed by 200 mg once daily for the rest of the treatment. This was the dosing schedule used in both strategies in the BEAT Tuberculosis trial and in the BEAT-India cohort study." HB25 Annex 4 (p. 374): 50 mg tab "1 bd" at 30–<46 kg and "2 bd" at ≥46 kg (i.e. 100 mg bd throughout). HB25 Annex 1: "Adults: 200 mg daily (upper daily dose is 200 mg)." GL26 main text gives no adult delamanid schedule. GL26 Annex 5 EtD cost notes (printed p. 389 and p. 407; PDF p. 417, 435) list "Delamanid 100 mg twice daily x 8 weeks, then 200 mg daily x 16 weeks". ATS19 Table 9 gives "100 mg twice daily". The Taiwan CDC TMTC application form (§3.2) gives "100mg (BID)，持續 24 週". Total daily dose is 200 mg in every source; only the split differs. | as cited | HIGH |
| 2.7 | Newer WHO handbook? | None. On IRIS, the latest "operational handbook … module 4" is dated 2025-04-17 (handle 10665/381095). GL26 is 10665/387622 (2026-09-21). | `https://iris.who.int/server/api/discover/search/objects?query=dc.title:(operational handbook tuberculosis)…` | HIGH |

---

## 3. Taiwan availability

### 3.1 Taiwan CDC documents read

| ID | Document | URL | Date |
|---|---|---|---|
| CDC-CARE | 結核病「治療照護」 page, block 「抗結核公費藥申請」 | https://www.cdc.gov.tw/Category/MPage/Wo_UwSs9W0_T2bqqRN942A | block 最後更新 2026/6/10 |
| CDC-SUPPLY | 「公費慢性傳染病用藥品項及供應情形」 | https://www.cdc.gov.tw/Category/MPage/jXFBxvo2vjZ8uHvVnR-S-Q | block 最後更新日期 2025/10/29 (unchanged since the earlier session) |
| SMIS-TMTC | 「衛生福利部疾病管制署抗結核公費藥品管理作業規範(TMTC 版)」 | https://www.cdc.gov.tw/Uploads/4f41a941-523f-4b85-8ea1-fa7ced7bfaf3.pdf (blob) | 「114 年 3 月 6 日訂定並自 114 年 4 月 1 日起實施」 |
| SMIS-HOSP | Same, 醫療院所版 | https://www.cdc.gov.tw/Uploads/f3f3f56c-4b58-487c-a68f-11055a09b8c7.pdf | same |
| SMIS-QA | 「2025年4月1日實施之抗結核公費藥品管理暨智慧防疫物資管理資訊系統(SMIS)操作問答集」 | https://www.cdc.gov.tw/Uploads/e777e468-1ceb-4cf1-8a57-b792c0f4ba57.pdf | 「2025/3/31更新」 |
| APPEAR | 「抗結核公費藥品外觀辨識圖」 | https://www.cdc.gov.tw/Uploads/f19b271c-5221-4e8a-9aab-74050f392bd0.pdf | 「113 年 7 月」 |
| FORM-TMTC | 「衛生福利部疾病管制署抗結核公費藥申請單」 (TMTC) | https://www.cdc.gov.tw/Uploads/f8934785-4792-4153-9e5a-cf2e3db3763d.pdf | 「112 年 03 月」 |
| FORM-GEN | 同上 (區管中心／一般醫院) | https://www.cdc.gov.tw/Uploads/a7a9c469-40be-4d95-8420-a755dbe10853.pdf | PDF 2019-01-07 |
| MAN14 | 結核病防治工作手冊 第十四章 防治資源及診療諮詢小組 (115.12.14更新) | https://www.cdc.gov.tw/Uploads/cf064c01-366e-4849-aa2a-fc8e814b35f7.pdf | PDF 2026-12-14 |
| MAN14-ATT | 同章附件 (附件14-1 … 14-6D) | https://www.cdc.gov.tw/Uploads/a7d6c8cd-684d-4d12-b930-bd950d01db51.pdf | PDF ModDate 2026-12-14 |
| MAN10 | 工作手冊 第十章 抗藥性結核病照護與管理 (112.05.16更新) + 附件 | https://www.cdc.gov.tw/Uploads/1856af87-c1cb-41fc-9297-d67ed05ebc78.pdf ; …/32d995ed-742e-4789-96b7-f18d07221936.pdf | 2023 |
| TMTC-115 | 115年抗藥性結核病醫療照護體系醫院名單 | https://www.cdc.gov.tw/Uploads/0f46c3cc-6b52-4f85-9cb4-d900d264c4cc.pdf | 2026-01-02 |

### 3.2 Is PAS still supplied by Taiwan CDC?

The evidence, newest first:

1. **MAN14-ATT 附件14-6D 「疾病管制署抗結核公費藥申請須知」 (PDF dated 2026-12-14, PDF p. 24)** — HIGH. The TMTC-only list now reads:
   > 「二、限TMTC團隊醫院申請的藥物 … （一） terizidone 250 mg*、clofazimine 100 mg*、bedaquiline 100mg（備註1）」
   >
   > 「（二） bedaquiline 20mg、delamanid 50mg*、pretomanid 200 mg *、BPaL(M)處方」
   - **PAS 4g\* is no longer listed.** The guideline's Table 6-5 (ch. 6 PDF 2026-06-10) still lists 「PAS 4g\*、terizidone 250mg\*、clofazimine 100mg\*、bedaquiline 100mg」.
   - The same document also changes 「BPaL處方」 to 「BPaL(M)處方」.
   - The rest of 14-6D matches Table 6-5: section 一(一)/(二), section 三 「linezolid 600mg、meropenem 1000mg」 as TMTC self-purchase, and 補充說明 1–4.
2. **CDC-SUPPLY (2025/10/29)**: PAS is absent from the TB list. HIGH.
3. **SMIS-QA (2025/3/31)**, item 2 — HIGH. It lists the drugs that must be managed in SMIS and still includes PAS 4g:
   > 「抗結核公費藥品包含amikacin 250mg、amikacin 500mg、bedaquiline 100mg、bedaquiline 20mg、clofazimine 100mg、cycloserine 250mg、delamanid 50mg、kanamycin 1g、levofloxacin 100mg、levofloxacin 500mg、levofloxacin 750mg、moxifloxacin 400mg、PAS 4g、pretomanid 200mg、prothionamide 250mg、RH (75/50mg)、RHZ (75/50/150mg)、streptomycin 1g、terizidon 250mg、water for Inj 10ml 注射用水」
   - SMIS-TMTC (effective 2025-04-01) lists 「PAS 4g 包」 among 「疾管署所供應之抗結核公費藥品」.
4. **FORM-TMTC (112年03月)** still has a 「PAS 4gm 包 口服」 row, with dosing 「150mg/kg (BID 或 TID)」, maximum 「12gm」, pack 「25 包/盒」.
5. **APPEAR (113年7月)** pictures 15 products and has **no PAS entry**. It also omits the injectables, so this is only weak evidence.

**Conclusion (MED-HIGH).** PAS was still a formal CDC 公費 item in March–April 2025. It is absent from the October 2025 supply list. It is removed from the newest application rules (Work Manual ch. 14, 14-6D, 2026-12-14).
- The tool should treat PAS as **"no longer listed as a CDC 公費 drug since the 2026-12 rules; confirm with TMTC/CDC 慢性傳染病組"**.
- No explicit discontinuation notice was found.

### 3.3 Licence status (許可證字號, strengths, licence holder)

**TFDA licence search could not be queried** (lmspiq.fda.gov.tw requires an image CAPTCHA, see §0). **No 許可證字號 was verified in this session.**

What the Taiwan CDC documents establish is listed below. APPEAR names 「藥證申請商」 for licensed products and 「藥品來源：專案進口」 for imported ones.

| Drug | Taiwan CDC evidence (verbatim) | Licence status (inference) | Confidence |
|---|---|---|---|
| Bedaquiline | APPEAR p. 2: 「Bedaquiline 100mg (斯耐瑞錠，Sirturo 100) … 藥證申請商：嬌生股份有限公司 製造商：Recipharm Pharmaservices Pvt. Ltd.」 and 「Bedaquiline 20mg (斯耐瑞錠，Sirturo 20) … 藥證申請商：嬌生股份有限公司」 | **Licensed** (holder 嬌生股份有限公司 = Johnson & Johnson Taiwan) for both 100 mg and 20 mg. Licence numbers not verified. | HIGH for licensed status and holder; licence number UNVERIFIED |
| Delamanid | APPEAR p. 3: 「Delamanid 50mg (Deltyba) … 藥品來源：專案進口 製造商：R-Pharm Germany GmbH」; 14-6D 「delamanid 50mg*」 | **Not licensed; CDC 專案進口** | HIGH |
| Pretomanid | APPEAR p. 2: 「Pretomanid 200mg (Dovprela) … 藥品來源：專案進口 製造商：Mylan Laboratories Limited」 | Not licensed; 專案進口 | HIGH |
| Clofazimine | APPEAR p. 2: 「Clofazimine 100mg (Lamprene) … 形狀：橢圓軟膠囊 … 藥品來源：專案進口 製造商：Catalent Germany, Eberbach GmbH」 | Not licensed; 專案進口; product is Lamprene 100 mg soft capsule | HIGH |
| Linezolid | Not a CDC-stocked item. 14-6D: 「（三）linezolid 600mg、meropenem 1000mg」, TMTC 自購 | Licensed status not verified here | UNVERIFIED |
| Levofloxacin | APPEAR p. 1: 750 mg 「平福樂欣膜衣錠 … 藥證申請商：平廷實業有限公司 製造商：培力藥品工業股份有限公司」; 500 mg 「佐淨菌膜衣錠，Leflodal … 藥證申請商：中國化學製藥股份有限公司」; 100 mg 「培力雷弗欣膜衣錠，Levocin … 藥證申請商：培力藥品工業股份有限公司」 | **Licensed** (100, 500, 750 mg CDC products) | HIGH (status); numbers UNVERIFIED |
| Moxifloxacin | APPEAR p. 1: 「Moxifloxacin 400mg (福樂星膜衣錠，Floxsafe) 藥證申請商：上亞科技股份有限公司 製造商：MSN LABORATORIES PRIVATE LIMITED」 and 「(摩克星膜衣錠，Moxetero) … 藥證申請商：凱沛爾藥品有限公司 製造商：HETERO LABS LIMITED, UNIT V」 | **Licensed** | HIGH (status) |
| Cycloserine | APPEAR p. 2: 「Cycloserine 250mg (培力立環素膠囊，Cyclocin) 藥證申請商：培力藥品工業股份有限公司」 | **Licensed** (domestic, 培力) | HIGH (status) |
| Terizidone | APPEAR p. 3: 「Terizidon 250mg (Terizidon) … 藥品來源：專案進口 製造商：SW Pharma GmbH」 | Not licensed; 專案進口 | HIGH |
| Prothionamide | APPEAR p. 3: 「Prothionamide 250mg (Peteha) … 藥品來源：專案進口 製造商：SW Pharma GmbH」 | Not licensed; 專案進口 | HIGH |
| PAS | No product information found | (see §3.2) | UNVERIFIED |
| Amikacin | SMIS lists 「Amikacin 250mg 瓶」 **and** 「Amikacin 500mg 瓶」; 14-6D and Table 6-5 list amikacin 500mg without * | Licence not verified (no * suggests licensed) | LOW |
| Kanamycin | 14-6D 「kanamycin 1g*」 | 專案進口 | HIGH (import status) |
| Streptomycin | 14-6D 「streptomycin 1g」 (no *) | Licence not verified | LOW |
| Meropenem | TMTC 自購 (14-6D) | Licence not verified | UNVERIFIED |
| Imipenem-cilastatin | Not in any CDC document read | Licence not verified | UNVERIFIED |
| Amoxicillin-clavulanate | Not in CDC documents | Licence not verified | UNVERIFIED |
| Rifabutin | Not in CDC documents | Licence not verified | UNVERIFIED |
| RH / RHZ dispersible | APPEAR p. 3: 「藥品來源：專案進口 製造商：OXALIS LABS」; MAN14-ATT p. 16: 「本藥品尚未取得我國食品藥物管理署之藥證，由疾管署專案進口購置」 | 專案進口 | HIGH |

Official wording for the three procurement classes (MAN14 §肆 八(一), PDF p. 18), HIGH:
> 「疾管署統一採購的具藥品許可證之藥品、專案進口藥品及 TMTC 團隊醫院自行採購藥品 3 大類」

Warning attached to every 「*」 item (14-6D):
> 「（*為專案進口藥品，應加強不良反應監測，若出現嚴重藥物不良反應，請立即通報全國藥物不良反應通報中心，保障病人權益）」

Note under the RHZ/RH dosing table in 附件14-6A (MAN14-ATT p. 16), on informed consent:
> 「2. 為確保病人監護人知情同意之權利，藥品在使用前應先向其清楚說明與告知，並取得病人(或法定代理人)同意；惟若情況緊急，亦應註於病歷，以供查考。」

### 3.4 Procedure and legal basis for unlicensed drugs (專案進口)

- **Taiwan CDC programme route (HIGH).** The legal basis CDC cites for 公費藥 is MAN14 §肆 一:
  > 「依據：衛生福利部結核病防治費用補助要點（附件 14-1）」 — 111年7月25日衛授疾字第1110300383號
- Application channels (MAN14 §肆 二, 六, 七):
  > 「醫院申請之類別分為一般醫院、TMTC 團隊醫院以及大宗醫院等 … TMTC 團隊醫院請參照工作手冊第十章「抗藥性結核病照護與管理」」
- The 公費藥管理單位 is 「現為衛生福利部胸腔病院」 (MAN14 §肆 六(一)).
- Drugs for TMTC alliance hospitals are approved through the TMTC lead hospital (SMIS-TMTC 一(一)):
  > 「須依 TMTC 主責醫院之公費抗結核藥品申請及審核機制，審核通過後始得撥發藥品」
- Since 2025-04-01, drug flow is tracked in SMIS (「智慧防疫物資管理資訊系統」 「愛滋結核藥劑」子系統), under 「114年3月10日疾管慢字第1140300190號函」 (SMIS-QA item 1).
- **藥事法第48條之2 and 「特定藥物專案核准製造及輸入辦法」: actual text NOT obtained.**
  - www.fda.gov.tw lists these laws (index `law.aspx?cid=55`), but links 藥事法 and its subsidiary regulations to law.moj.gov.tw, which is blocked.
  - Repeated attempts to search the TFDA law list for 「特定藥物」 timed out or returned 503. See the addendum at the end of this file for the final status.
  - The name of the regulation and the article number remain **UNVERIFIED (search-result level only, from the earlier session)**.
  - The precise official title is uncertain between 「特定藥物專案核准製造及輸入辦法」 and 「特定藥品專案核准製造及輸入辦法」. The latter is what availability.md uses.

### 3.5 NHI payment rules for linezolid / bedaquiline

- **UNVERIFIED.** www.nhi.gov.tw serves a Cloudflare JavaScript challenge; no 藥品給付規定 text could be read.
- Related CDC text (MAN10 line ~675, 2023), on financing after the programme period: 「用則轉為一般健保給付（請參見工作手冊第十四章「防治資源及診療諮詢小組」）」. This does not concern specific drug payment rules.
- For DR-TB in TMTC, linezolid and meropenem are funded as TMTC 自購 with year-end claims (14-6D section 三: 「申請方式：依團隊處方審查機制通過後使用，於每年年底正式函文請款（如附經費申請表）」).

### 3.6 Dosing printed on the Taiwan CDC application forms (new facts, HIGH)

**FORM-TMTC (112年03月) 「公費藥建議劑量及用法」** (p. 2):

| Drug | 每日劑量 | 每日最大劑量 | 包裝 |
|---|---|---|---|
| Prothionamide 250mg | 15-20 mg/kg (BID 或 TID) | 1000 mg | 100 錠/瓶 |
| PAS 4gm | 150mg/kg (BID 或 TID) | 12gm | 25 包/盒 |
| Levofloxacin 750mg/500mg/100mg | 7.5-10mg/kg (QD) | 1000 mg | 100 錠/盒、500 錠/盒 |
| Moxifloxacin 400mg | 400mg (QD) | 400mg | 30 錠/盒 |
| Streptomycin 1gm (IM) | 15-20 mg/kg (QD) | 1000 mg | 10 瓶/盒 |
| Kanamycin 1gm (IM) | 15-20 mg/kg (QD) | 1000 mg | 10 瓶/盒 |
| Amikacin 「500gm」 (sic) | 15-20 mg/kg (QD) | 1000 mg | 10 瓶/盒 |
| Cycloserine 250mg | 10-15 mg/kg (BID 或 TID) | 1000 mg | 100 錠/瓶 |
| Terizidone 250mg | 15-20mg/kg (BID 或 TID) | 1000 mg | 50 錠/盒 |
| Clofazimine 100mg | 100mg (QD) | 100mg | 100 錠/瓶 |
| Bedaquiline 20mg/100mg | 「體重 15-30kg 第 1-2 週:200mg (QD)；第 3-24 週:100 mg (TIW)；體重 30kg 以上兒童或成人第 1-2 週:400 mg (QD)；第 3-24 週:200 mg (TIW)」 | – | 60 錠/瓶、188 錠/瓶 |
| Delamanid 50mg | 100mg (BID)，持續 24 週 | 200mg | 48 錠/盒 |
| Pretomanid 200mg | 200 mg (QD)，持續 26 週 | 200mg | 26 錠/瓶 |

Footnote on the form: 「註：本公費藥僅供應 TMTC 醫療照護體系及加入都治計畫病患使用。」

**MAN14-ATT 附件14-6A (2026-12 version)** has these rows (general hospitals):
- 「Levofloxacin 500 mg 7.5-10mg/ kg （500~1000 mg） 1#（qd） [50公斤以下] 1.5#（qd） 500~1000 mg [50公斤以上]」
- 「SM 1g（IM / IV） 15-20 mg/kg（≧50kg:1 gm/day；<50kg:750mg/day）」
- 「Amikacin 500 mg （IM / IV） 15-20 mg/kg（1 g/day） … 25瓶/盒」

---

## 4. Contradictions with tw-spec.md, intl-spec.md and availability.md

| # | Existing statement | New evidence | Severity |
|---|---|---|---|
| C1 | availability.md §1 / §4 Q1 says PAS is (b)+(c)+(d) per Table 6-5, with current availability "uncertain" | Work Manual ch. 14 附件14-6D (2026-12-14) **drops PAS 4g\*** from the TMTC-only list. SMIS rules (2025-04) still listed it. The supply page (2025-10) omits it. The guideline's Table 6-5 (2026-06-10) is therefore **outdated on PAS** relative to CDC's newest rules. | High (availability shown to the user) |
| C2 | availability.md: cycloserine "Licence not confirmed (no TW result found)" | APPEAR names the licensed product 「培力立環素膠囊，Cyclocin」, 藥證申請商 培力藥品工業股份有限公司 | Medium (status now known; number still missing) |
| C3 | availability.md: LFX/MFX licence "likely, not checked" | APPEAR names licensed products and 藥證申請商 for LFX 100/500/750 mg and MFX 400 mg (two brands) | Low (confirms) |
| C4 | availability.md: Bedaquiline 20 mg "is it licensed (028210 per aggregator) or imported?" | APPEAR: Sirturo 20, 藥證申請商 嬌生股份有限公司 → licensed (number still unverified) | Low (resolves question 3, except the number) |
| C5 | availability.md / tw-spec.md §8 A18: the general form's amikacin "250gm" (and 「Amikacin 250mg」) treated as a typo for 500 mg | SMIS rules (2025) list **both** 「Amikacin 250mg 瓶」 and 「Amikacin 500mg 瓶」 as CDC 公費 items; the 2019 general form lists 「Amikacin 250mg」. 250 mg is a real CDC item. Only 「500gm」 on the TMTC form and 「250gm」 are unit typos. The 2026 附件14-6A lists only 「Amikacin 500 mg」. | Medium (wording) |
| C6 | availability.md: CFZ "100 mg (capsule per international products; Taiwan dosage form not confirmed)"; §5 "Novartis Lamprene is not believed to be marketed in Taiwan" | CDC supplies **Lamprene 100 mg soft capsule** (manufacturer Catalent Germany) as a 專案進口 item. It is not marketed under a licence, but it is the product used. SMIS lists the unit as 「錠」; FORM-TMTC says 「膠囊」. | Low |
| C7 | availability.md: delamanid "50mg 顆粒劑型" open question | CDC product is **Deltyba 50 mg 「圓形錠劑」**, R-Pharm Germany, 專案進口 (APPEAR p. 3). It is a tablet, not granules. | Low-medium (resolves question 4 on form) |
| C8 | tw-spec.md Table 12-1: LFX "750-1000mg/day, max: 1500mg/day" | CDC forms say LFX 「7.5-10mg/kg (QD)」 with daily maximum **1000 mg** (FORM-TMTC) / 「500~1000 mg」 (附件14-6A). This is an internal Taiwan inconsistency between guideline and CDC form. WHO Annex 1 upper limit is 1.5 g; ATS19 is 750–1,000 mg (up to 1,250 mg). | Medium (maximum-dose audit) |
| C9 | tw-spec.md: TRD dose. Table 12-1 groups CS/TRD at 10-15 mg/kg max 1000; table 13-2 gives TRD 10-20 mg/kg QD | FORM-TMTC: Terizidone 「15-20mg/kg (BID 或 TID)」, max 1000 mg | Low (another source variant) |
| C10 | tw-spec.md: Table 12-1 DLM "200mg daily"; intl-spec F3-4 delamanid schedule | FORM-TMTC: 「100mg (BID)，持續 24 週」. Consistent with ATS19 and WHO Annex 4; differs from HB25 §4.2.2 (BEAT: 200 mg od after week 8) | Low (documented discrepancy) |
| C11 | tw-spec.md / Table 6-5: 「BPaL處方」 in 二(二) | 附件14-6D (2026-12) reads 「BPaL(M)處方」. CDC's application rules now explicitly cover BPaLM. | Medium (regimen eligibility under 公費) |
| C12 | intl-spec.md A8: "the US wording limits BPaLM/BPaL to pulmonary disease" | ATS25 text: non-severe EPTB patients are "eligible for BPaL[M]". Only severe forms are excluded. The formal recommendation wording says "pulmonary TB". | Low-medium |
| C13 | intl-spec.md A8: "it sets 2 years of post-treatment monitoring" | ATS25: "at least 1–2 years"; Table 8 schedule to 24 months. The CDC summary page says 2 years. | Low |
| C14 | intl-spec.md (implicit, E3 / A1): BPaLM has no extension | ATS25 explicitly allows considering **BPaLM** extension to 39 weeks. This is a real ATS vs WHO difference, not an error in intl-spec. It should be recorded in A8. | Medium (if the tool displays ATS) |
| C15 | intl-spec.md D3: QTcF Grade 4 action quote | The quote is truncated. The PDF continues "…as necessary; ensure that the patient is not taking any other QT-prolonging drugs; and exclude hypothyrodism". | Low (quote completeness) |
| C16 | intl-spec.md F2 (from memory): ATS19 renal cycloserine "250 mg daily or 500 mg three times weekly" | ATS19 Table 9 says only "Start with 250 mg daily and verify with TDM in setting of renal disease". The 500 mg TIW option is WHO's, not ATS's. Other F2 recollections are confirmed: 5/4 drugs; 5–7 months; 15–21 / 15–24 months; LFX renal 3 times/wk (Table 9 gives "3 times/wk" without restating the dose); LZD trough <2; ATS25 BPaLM strong / very low. | Low (corrects a memory item) |
| C17 | availability.md §2: Route B legal name 「特定藥品專案核准製造及輸入辦法」, pcode L0030084 | Not checked (law.moj.gov.tw blocked; TFDA search failed). Unchanged. | — |
| C18 | availability.md: the general-hospital form lists 「LFX 750/500/100 … KM 1 g, SM 1 g, AMK 500」 | Matches the 2026 附件14-6A, except that the 2019 form had 「Amikacin 250mg」 | Low |

No contradiction was found for: BDQ/DLM/Pa TMTC-only rules; LZD/MPM TMTC 自購; the six TMTC regions; 補充說明 1–4; first application capped at 30 days and repeat at 60 days.
- MAN14 §肆 四(一) wording: 「原則上初次申請以 1 個月為上限，再次申請以 2 個月為上限」.
- New detail from MAN14 §肆 四(三): 「INH 抗藥個案若欲採(H)REZ+LFX 處方進行治療進而申請 FQ 藥品，在確認無 FQ 抗藥後，得於下次申請完整療程之藥量。」

---

## 5. Still unverified / unreachable

1. **TFDA 許可證字號, licensed strengths and holders**, from the TFDA register itself, for all 18 drugs. lmspiq.fda.gov.tw needs a CAPTCHA. Holder names are known from CDC only for BDQ, LFX, MFX and CS.
   - A person can look these up at https://lmspiq.fda.gov.tw/ (西藥許可證查詢; search by 英文品名 or 成分, then enter the 驗證碼).
2. **Linezolid, amikacin, streptomycin, kanamycin, meropenem, imipenem-cilastatin, amoxicillin-clavulanate, rifabutin**: Taiwan licence status not confirmed from any primary source in this session.
3. **藥事法第48條之2 and the 特定藥物/藥品專案核准製造及輸入辦法**: verbatim text not obtained (law.moj.gov.tw blocked; www.fda.gov.tw unstable). See the addendum.
4. **NHI 藥品給付規定** for linezolid or bedaquiline in TB: nhi.gov.tw is behind a Cloudflare challenge.
5. **Formal CDC notice discontinuing PAS**: not found. The inference rests on the list changes in §3.2.
6. **tbksp.who.int** online versions: unreachable. The PDF re-check in §2 substitutes for them.
7. **ATS journal pages and supplements** (Tables E1–E4, evidence-to-decision tables; atsjournals.org): unreachable. Printed page numbers for ATS quotes are not available; the PMC HTML was used.
8. **BPaLC extension rule**: no WHO operational rule exists (GL26 p. 91). It remains an expert question.
9. 申請抗結核公費藥流程圖 (2022, 18 pages): downloaded, but its text layer has no relevant content (largely graphics). It was not used.

---

## Addendum: TFDA law-text retrieval (final status)

**特定藥物專案核准製造及輸入辦法 / 藥事法第48條之2: still NOT obtained.**
- Six POST searches of the TFDA law list for 「特定藥物」 timed out or returned 503.
- TFDA links 藥事法 itself to law.moj.gov.tw, which is blocked.
- Item 5.3 stands.

**Obtained instead: 藥害救濟法 (Drug Injury Relief Act)** — HIGH.
- Source: TFDA, https://www.fda.gov.tw/TC/lawContent.aspx?cid=55&id=793, page 「發布日期：2023-04-14」.
- Local copy: `dl2/fda/q2/law793.html`.
- This is the statutory basis for the CDC statement that unlicensed 專案進口 drugs are outside drug-injury relief.

Article 1:
> 「第 1 條 為使正當使用合法藥物而受害者，獲得及時救濟，特制定本法。」

Article 3(2):
> 「第 3 條 本法用詞定義如下：… 二、合法藥物：指領有主管機關核發藥物許可證，依法製造、輸入或販賣之藥物。」

Article 4:
> 「第 4 條 因正當使用合法藥物所生藥害，得依本法規定請求救濟。」

Article 13(8):
> 「第 13 條 有下列各款情事之一者，不得申請藥害救濟：… 八、未依藥物許可證所載之適應症或效能而為藥物之使用。但符合當時醫學原理及用藥適當性者，不在此限。…」

Implications for the tool:
- **Unlicensed** CDC 專案進口 drugs fall outside 「合法藥物」 (Art. 3(2)). This applies to DLM, Pa, CFZ, TRD, PTO, KM and RH/RHZ according to APPEAR and 14-6D.
- **Licensed drugs used outside their labelled indication** come under Art. 13(8). Relief is excluded unless the use 「符合當時醫學原理及用藥適當性」. Linezolid for TB, if its Taiwan licence covers only other infections, would be such a case.
- Whether linezolid's Taiwan licence covers TB was **not verified**. The exception in Art. 13(8) may apply, but the decision rests with the review committee; this was not verified.
