# DR-TB engine: independent verification against primary sources

Scope: `js/engine/drtb-data.js`, `js/engine/drtb.js`, DR- rules in `js/engine/rules.js`.
Sources: Taiwan guideline 7th ed. PDFs (ch12 = raw/19-..., ch13 = raw/20-..., ch6 = raw/13-...), WHO HB25 (hb2025_main.pdf) and GL26 (gl2026_main.pdf).
Method:
- I compared every table cell against the PDF page images: ch12 pp. 9-11 and 17-19, ch13 pp. 4-5, ch6 p. 10, and HB25 PDF pp. 388-393 (printed pp. 372-377).
- I extracted all 221 verbatim `quote` strings from drtb.js and drtb-data.js and the 55 quotes in DR- rules, and compared each one, with whitespace removed, against the pdftotext output.
- I ran a node grid over `recommendDrTb` and `drTbCourseEvent`/audit logic (read in full).
- The repository was not modified.

HB25 page mapping: printed page = PDF page - 16. GL26: printed page 55 = PDF page 83, printed page 92 = PDF page 120.

## 1. Coverage

| Table / rule group | Cells or items checked | Match | Mismatch | Not verifiable |
|---|---|---|---|---|
| 表 12-1 (rows, max, renal footnotes a-c) | all rows (~20 drugs x 3 fields) + footnotes | all | 0 | 0 |
| 表 12-2 (BPaL/BPaLM fixed doses, daily BDQ scheme) | all rows | all | 0 | 0 |
| STREAM control / oral tables (3 bands) | 2 tables x ~9 drugs x 3 bands, band labels | all | 0 | 0 |
| STREAM 6m table (5 columns, merged cells) | all cells | all | 0 | 1 row (A19, documented) |
| 表 12-3 applicability matrix | all cells used by criteria | all | 0 | 0 |
| 表 13-1 / 13.3.4 | 6 rows | all | 0 | 0 |
| 表 13-2 (paediatric) | 18 rows + footnotes 1-3 | all | 0 | 0 |
| Ch6 adult text (6.1.x/6.2.x), TW_CH6_ADULT, TW_RENAL_OTHER | LFX, CS, PTO, EMB, PZA, AG, MFX, PAS, Pa | all values | 1 (SM renal uses KM/AMK range) | 0 |
| 表 6-3, 表 6-5 availability | strengths, asterisks, TMTC notes, 補充說明 1-3 | all | 0 | drug licences (AV-2, documented) |
| WHO Annex 4 Table A4.2 | 41 formulation rows x 11 bands, BDQ/DLM age sub-rows, 3 low-confidence cells | all | 0 | footnotes c/e/i not encoded (minor) |
| WHO Annex 1 adult doses + renal | 18 drugs | 17 | 1 (LZD maximum) | 0 |
| DR_PREGNANCY Taiwan column | 15 drugs | 12 | 3 (EMB, PZA, INH marked "not in TW") | 0 |
| Verbatim quotes, drtb.js + drtb-data.js | 221 | 214 exact; 4 more found once line breaks, footnotes and reference markers were allowed for | 3 citation problems (sections 2.7-2.8) | 0 |
| Verbatim quotes, rules.js DR- | 55 | 55 | 0 | 0 |
| Eligibility thresholds (Hb, PLT, ANC, BMI, QTc, ALT, neuropathy, age 14) | grid at each edge | all except BMI rounding | 1 | 0 |
| WHO severity / extensive definitions | GL26 p.55-56, p.87-88; HB25 footnotes 17-18 | match | 0 | "equivalent molecular result" not modelled |
| Durations / extensions (BPaL 26-39, BDLLfxC 24-36, ORAL9 4-6 + 5, STREAM +8 wk, BDQ end weeks) | all regimens | all | 0 | 0 |
| Course-event rules (BDQ gap 2/8 weeks, LZD 9/18 weeks, missed doses 7 days / 14 days / 4 weeks, 7/10/11 months) | all branches read | all match the cited text | 0 (1 source-conflict note) | 0 |
| DESIGN.md section 8 choices present in DR_LIMITATIONS | all | present | 0 (except the LZD WHO max, which is not a documented choice) | 0 |
| Engine grid: weights 3-120 kg at every band edge +/-0.1, ages 0.1/0.25/0.5/2/5/8/10/13.9/14/15/17.9/18/30/61/70, renal normal/ccr_lt30/HD | ~1,500 drug-dose outputs | all consistent with the tables | 0 dose errors | n/a |

## 2. Discrepancies

### 2.1 WHO Annex 1 linezolid maximum is wrong (wrong maximum, affects audit)
- Code:
  - drtb-data.js:285 has `LZD: fz({ text: '600 mg once daily for adults', maxMg: 600 })`.
  - drtb.js:1460 (auditLzd) says 'WHO 之每日上限為 600 mg'.
- Source: HB25 Annex 1, linezolid, printed p.276 (txt line 12557): "Adults: 600 mg, once daily, upper daily dose is 1.2 g."
  - The code's text actually comes from §4.2.2 (p.91): "Linezolid is dosed orally at 600 mg once daily for adults."
- Effect:
  - `sourceMaxima` lists WHO's maximum for LZD as 600, and the audit text states a WHO limit that does not exist.
  - Doses above 600 mg are already handled by the Taiwan 1200 limit, so verdicts are mostly unchanged, but the displayed WHO maximum is false.
- Fix: set `maxMg: 1200` and quote the Annex 1 sentence. Change the auditLzd text to say that WHO recommends 600 mg daily, with an Annex 1 upper limit of 1.2 g.

### 2.2 Streptomycin renal regimen borrows the KM/AMK range (wording / citation)
- Code:
  - drtb-data.js:112 defines `AG_RENAL` (6.2.2 2-5, KM/AMK, "15（12-15）mg/kg").
  - drtb.js:424 (doseAg) and drtb.js:1289 (audit) apply it to SM as well.
- Source: ch6 §6.1.5 2-5 (SM), layout txt line 265: "腎功能不全者，需調整給藥頻率為一週 2-3 次，每次劑量則可維持 15（12-18）mg/kg 不變；血液透析病人，於透析後使用".
- Note: the general module's rule DOSE-AG-RENAL already states "SM 12–18". The DR module is inconsistent with it.
- Fix: add an SM-specific renal entry citing 6.1.5 2-5, with range 12-18.

### 2.3 DR_LIMITATIONS A18 claims a KM typo that is not in the guideline (wording)
- Code: drtb-data.js:616, A18: "KM 腎劑量「15（1215）mg/kg」".
- Source: ch6 PDF p.10 (printed p.58), page image checked: "每次劑量則可維持 15 （12-" followed by a line break and "15）mg/kg 不變". The printed text is 12-15.
- The "1215" exists only in raw/text/TW-TB-7/13-...txt line 506, where text extraction dropped the hyphen at the line break.
- Fix: remove the KM item from A18, or reword it as a text-extraction artefact.

### 2.4 Taiwan pregnancy and renal statements wrongly reported as absent (wording / citation)
- Code:
  - drtb-data.js:363, 364 and 367 set `tw: null` for EMB, PZA and INH in DR_PREGNANCY, so the output says that Taiwan's guideline is silent.
  - TW_RENAL_OTHER (drtb-data.js:337 onwards) has no INH entry.
- Sources: ch6 layout txt lines 46, 163 and 200 each say "孕婦可以使用":
  - §6.1.1 3-4 (INH)
  - §6.1.3 3-3 (PZA)
  - §6.1.4 3-3 (EMB)
  - INH renal: §6.1.1 says "腎功能不全者，不需調整劑量". Rule DOSE-RENAL-NOCHANGE in rules.js already cites this.
- Fix: fill in the tw entries (avoid:'no', with the quote) and add INH to TW_RENAL_OTHER.
- Note: B4 in DR_LIMITATIONS correctly lists only BDQ, LZD, CFZ, DLM, carbapenems and FQ as the drugs on which Taiwan is silent, so the data contradicts the limitation text.

### 2.5 BMI <17 test uses a rounded BMI (wrong eligibility at the edge)
- Code:
  - drtb.js:137: `const bmi = heightCm ? round1(...) : null;`
  - drtb.js:895 and drtb.js:1040 then test `cx.bmi < 17`.
- Source: ch12 §12.4.1 2 (layout txt line 506): "(3) BMI<17 Kg/m2".
- Effect: a true BMI from 16.95 to 16.99 rounds to 17.0 and is not flagged.
  - Grid example: 46.2 kg / 165 cm is BMI 16.97. The engine still gives "eligible" for every LZD-containing regimen. At 45.9 kg the regimens are excluded, as expected.
- Fix: compare the unrounded BMI, and round only for display.

### 2.6 GL26 p.92 cited for a phrase that is not on that page (citation only)
- Code: drtb.js:1529 quotes `HB25('Table 2.4.2（p. 83）；GL26 p. 92', 'ideally it should not be omitted')`.
- Source:
  - The phrase occurs only in HB25 Table 2.4.2 (PDF p.99 = printed p.83), and is split across table columns.
  - The word "omitted" appears once in GL26, at printed p.91 (txt line 5336): "...or omitted (while other medicines in the regimen are continued) for a maximum total of 8 weeks throughout the treatment course."
- Fix: cite GL26 p.91 separately for the 8-week sentence, which the code's detail text already paraphrases. Drop "GL26 p. 92" from the citation of this quote.

### 2.7 BPaLC / BDLLfx/C recommendation quotes: page and wording mixed (citation only)
- drtb-data.js:429 (BPALC) quotes Rec B1.1b and cites "p. 55".
  - At printed p.55 (txt line 3530) the text reads "...(BPaLC) in patients with severe pulmonary pre-XDR-TB (see remarks) rather than the BPaL regimen (NEW)."
  - The quoted wording, without "(see remarks)", matches the summary table on printed p. xx (PDF p.22).
- drtb-data.js:435 (BDLLFXC) quotes Rec B1.2 with "linezolid (600 mg)" and cites "p. 92".
  - At printed p.92 (PDF p.120, txt line 5346) the text is "...delamanid, linezolid, levofloxacin and clofazimine (BDLLfx/C) in MDR/RR-TB patients with or without fluoroquinolone resistance (UPDATED)." It has no "(600 mg)".
  - The "(600 mg)" wording is on p.51 (Table 2.2) and on p. xx.
- Fix: cite the page where the quoted wording occurs (p. xx or p.51), or quote p.55/p.92 exactly.

### 2.8 Missed doses in BPaLM/BPaL: GL26's stricter wording not shown (wording; source conflict)
- Code: drtb.js:1574 returns 'continue' (no extension) for 7 days or fewer, citing HB25 ("any interruption of longer than 7 days should be made up...").
- GL26 printed p.91 (txt lines 5329-5331): "consecutive treatment interruption (of all medicines in the regimen) of up to 2 weeks should be made up and added to the treatment duration; non-consecutive missed doses ... up to a cumulative total of 4 weeks should be made up".
  - GL26 p.90 (txt lines 5312-5313) also repeats the ">7 days" wording, so the 2026 document is internally inconsistent.
- Fix: mention the GL26 p.91 wording in the event detail, or add it to DR_LIMITATIONS (B6/F3-2). This is a documentation issue, not a logic error under HB25.

### 2.9 Minor omissions (wording)
- WHO A4.2 footnotes c, e and i are not encoded. Footnote e: for children 16-<24 kg, clinicians may use 1.5 dt, or 4 mL of the 600 mg tablet dissolved in 10 mL, for linezolid. This does not change the chosen dose, but it is an alternative that is not shown.
- The WHO severity definition also counts "an equivalent result on WHO-recommended molecular tests" (GL26 p.55-56, p.87-88). The engine uses only cavity plus smear grade, and this restriction is not listed in DR_LIMITATIONS.
- WHO_RENAL DLM (drtb-data.js:323) uses "..." in place of "Initially," before "delamanid is not recommended". The ellipsis is acceptable; no fix needed.

## 3. Could not verify
- Drug licence status (AV-2) and whether PAS is still supplied (AV-1). These need CDC web sources outside the allowed hosts.
- STREAM 6m "(加強期) Daily for first 14 days, then thrice weekly" row (A19). The page images suggest it is the wrapped continuation of the "Isoniazid(加強期)" label, but this cannot be proven. The code treats the row as unattributable, which is documented, so it is not a discrepancy.
- ATS/CDC documents (F1) were not used by the code, so there was nothing to verify.

## 4. Clinically surprising grid outputs (all consistent with the tables)
1. **STREAM_6M at exactly 40 or 50 kg:**
   - At 50 kg the engine outputs no dose for LFX or PZA, because the two columns that contain 50 kg give different values.
   - INH is never dosed (A19).
   - At 40 kg, LFX (750) and PZA (1500) are output because both columns agree.
   - The regimen is reference-only. This is documented (A27).
2. **BDQ, child under 3 months at 10-<16 kg:** null dose. A4.2 has no row for that age and weight, and the reason is shown. At 16 kg a 1-month-old gets 200/100 mg, because the table has no age split there.
3. **Adolescent 15 y, 24 kg, BPaLM is "eligible"** with adult fixed doses: BDQ 400→200 tiw, Pa 200, LZD 600 (25 mg/kg).
   - WHO lists Pa only from 30 kg, and WHO LZD at this weight is 300 mg.
   - The engine warns (DR_DOSE_SOURCES_DIFFER), but there is no weight-based eligibility gate.
4. **EMB at 70 kg or more:** 1200 mg (capped at the 表 12-1 maximum of 1200), while WHO gives 1600 and ch6 allows 1600. Documented (A5).
5. **LFX for under-18s at 46 kg or more:** 750 mg (表 13-2 maximum of 750), while adults at the same weight get 1000. Also, the 表 13-2 range note reads "690–690 mg" (15 mg/kg x 46), and the 750 output is above 15 mg/kg.
6. **Adult 24-<30 kg, LONG regimen:** LZD 600 (Taiwan fixed dose), while BLMZ at the same weight gives LZD 300 (WHO alternative row).
7. **DLM at 16-<30 kg:** the structured fields are `doseMg=50, frequency='bid'`, but the actual regimen is 50 mg morning and 25 mg evening (75 mg/day). doseText and `L.split`/`L.dailyMg` are correct. Any consumer that reads doseMg x frequency would compute 100 mg/day.
8. **CFZ 50 mg (STREAM, under 33 kg):** Taiwan has no 50 mg product. DR_NEEDS_COMPOUNDING is raised.
9. **LZD alternative row at 24-<30 kg ("0.5" od):** gives the same 300 mg as the standard row. Verified as correct.
10. **Renal (CCr <30 / HD), checked against 表 12-1 footnote a:**
    - LFX 750-1000 tiw, CS 250 daily, EMB same dose tiw, PZA 25 mg/kg tiw (1000/1500/2000 at 40/60/80 kg): all correct.
    - BDLLfxC stays "eligible" with a WHO warning for DLM in severe renal impairment. The WHO text says "not recommended", so a stronger level could be argued.
