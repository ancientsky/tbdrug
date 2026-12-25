// 以獨立推導的答案卷（scenarios.json）檢查抗藥性結核病引擎。
// 答案卷由未看過實作者依指引原文手工推導；本檔只負責把斷言對到引擎輸出。
import { readFileSync } from 'node:fs';
import * as E from '../../js/engine/index.js';

const file = new URL('./scenarios.json', import.meta.url);
const S = JSON.parse(readFileSync(file, 'utf8'));
// 答案卷修訂：驗收時逐題裁定後，認定為答案卷本身需修正者（理由見 docs/mdr/ACCEPTANCE.md）。
const AMEND = {
  'AGE-02': (e) => e.filter((a) => a.regimen !== 'BPAL'),   // FQ 敏感且可用 MFX 時 BPaL 不適用（應用 BPaLM），與年齡無關
  'AGE-03': (e) => e.filter((a) => a.regimen !== 'BPAL'),
  'FQ-03': (e) => e.filter((a) => a.type !== 'preferredBefore'),   // 非重症 pre-XDR：WHO 建議 BPaL 而非 BPaLC，BPaLC 不列入建議順序
  'PRF-01': (e) => e.filter((a) => a.b !== 'STREAM_ORAL'),   // 臨床研究處方不列入建議順序
  'REN-04': (e) => e.filter((a) => a.type !== 'optionStatus'),   // 契約 §8.13：腎功能不改變處方狀態，改以提示呈現
  'AUD-32': (e) => [{ type: 'anyOf', alternatives: [[{ type: 'ok', equals: false }, { type: 'noDoses' }], e] }],   // 重複輸入同一藥物：拒絕並請使用者更正亦可
};
for (const s of S) if (AMEND[s.id]) s.expect = AMEND[s.id](s.expect);
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const verbose = process.argv.includes('-v');

const ALIAS = { PA: 'Pa', PMD: 'Pa', TBN: 'PTO', ETO: 'PTO', HH: 'INH', H: 'INH', AM: 'AMK' };
const canon = (d) => { const u = String(d).toUpperCase(); return (ALIAS[u] || (u === 'PA' ? 'Pa' : u)).toUpperCase(); };
const NAMES = { BDQ: ['bedaquiline'], PA: ['pretomanid'], LZD: ['linezolid'], MFX: ['moxifloxacin'], LFX: ['levofloxacin'], CFZ: ['clofazimine'], CS: ['cycloserine'], DLM: ['delamanid'], PZA: ['pyrazinamide'], EMB: ['ethambutol'], INH: ['isoniazid'], PTO: ['prothionamide', 'ethionamide'], AMK: ['amikacin'], SM: ['streptomycin'], KM: ['kanamycin'], PAS: ['PAS', 'aminosalicyl'], IPM: ['imipenem'], MPM: ['meropenem'] };
const FREQ = (f) => { const s = String(f || '').toLowerCase(); if (['tiw', 'm/w/f', '3x/week'].includes(s) || /三次|3 次/.test(s) && /週/.test(s)) return 'tiw'; if (['bid', 'q12h'].includes(s)) return 'bid'; if (['tid', 'q8h'].includes(s)) return 'tid'; if (['daily', 'qd', 'od'].includes(s)) return 'daily'; return s; };
const perDay = { daily: 1, bid: 2, tid: 3 };

const opt = (r, id) => (r.options || []).find((o) => o.id === id);
const linesOf = (o) => (o?.phases || []).flatMap((p) => (p.drugs || []).map((d) => ({ ...d, _phase: p })));
const lineFor = (o, drug) => linesOf(o).filter((d) => canon(d.drug) === canon(drug));
const groupCLines = (o) => (o?.build?.groupC || []).flatMap((g) => [g.doseLine, ...(g.items || []).map((i) => i.doseLine)]).filter(Boolean);
const autoSel = (o) => (o?.build?.autoSelected || []).map((x) => canon(typeof x === 'string' ? x : x.drug));
const hasNumDose = (v) => { let hit = false; JSON.stringify(v, (k, x) => { if (k === 'doseMg' && typeof x === 'number') hit = true; return x; }); return hit; };
const within = (a, b) => Math.abs(a - b) <= 0.5;
function leveled(v) { const out = []; (function w(x) { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(w); if (x.level || x.result) out.push(x); Object.values(x).forEach(w); })(v); return out; }
const textOf = (x) => `${x.title || ''} ${x.detail || ''} ${x.label || ''}`;
const any = (t, list) => list.some((k) => t.toLowerCase().includes(String(k).toLowerCase()));
const mentions = (f, drug) => { const c = canon(drug); if (f.drug && canon(f.drug) === c) return true; const t = textOf(f); return any(t, NAMES[c] || [drug]) || new RegExp(`\\b${drug}\\b`, 'i').test(t); };
const lvl = (l) => (l === 'warning' ? ['warning', 'caution'] : [l]);
const levelOf = (x) => x.level || ({ caution: 'warning', fail: 'danger', unknown: 'warning' })[x.result];
const levelOk = (x, levelIn) => !levelIn || levelIn.some((l) => lvl(levelOf(x)).includes(l) || lvl(l).includes(levelOf(x)));

function doseSegs(line, weeks) {
  // 回傳此劑量行在指定週次的 {doseMg, frequency} 候選（主要值與 schedule 段）
  if (!weeks) return [{ doseMg: line.doseMg, frequency: line.frequency }, ...(line.schedule || [])];
  if (line.schedule) return line.schedule.filter((s) => s.weeks[0] <= weeks[0] && s.weeks[1] >= weeks[1]);
  return [{ doseMg: line.doseMg, frequency: line.frequency }];
}
function checkDose(r, a, ifPresent) {
  const o = opt(r, a.regimen);
  let lines = [...lineFor(o, a.drug), ...groupCLines(o).filter((d) => canon(d.drug) === canon(a.drug))];
  if (!o || !lines.length || (ifPresent && !lines.some((l) => typeof l.doseMg === 'number'))) return ifPresent ? null : `找不到 ${a.regimen} 的 ${a.drug} 劑量行`;
  const okSeg = (s) => {
    let ok = true;
    if ('doseMg' in a) ok &&= typeof s.doseMg === 'number' && within(s.doseMg, a.doseMg);
    if (a.doseMgIn) ok &&= a.doseMgIn.some((v) => (v === null ? s.doseMg == null : typeof s.doseMg === 'number' && within(s.doseMg, v)));
    if (a.doseMgRange) ok &&= typeof s.doseMg === 'number' && s.doseMg >= a.doseMgRange[0] - 0.5 && s.doseMg <= a.doseMgRange[1] + 0.5;
    if ('doseMgMax' in a) ok &&= s.doseMg == null || s.doseMg <= a.doseMgMax + 0.5;
    if (a.frequency) ok &&= FREQ(s.frequency) === FREQ(a.frequency);
    if (a.frequencyIn) ok &&= a.frequencyIn.map(FREQ).includes(FREQ(s.frequency));
    return ok;
  };
  const segs = lines.flatMap((l) => doseSegs(l, a.weeks));
  if (segs.some(okSeg)) return null;
  return `${a.regimen}/${a.drug} 期望 ${JSON.stringify({ ...a, type: undefined, regimen: undefined, drug: undefined })}，實得 ${JSON.stringify(segs.map((s) => [s.doseMg, s.frequency, s.weeks]))}`;
}

function check(r, a, sc) {
  const o = a.regimen && a.regimen !== '*' ? opt(r, a.regimen) : null;
  switch (a.type) {
    case 'ok': return r.ok === a.equals ? null : `ok=${r.ok}（${(r.errors || []).map((e) => e.message || e.field || JSON.stringify(e)).join('；')}）`;
    case 'notOk': return r.ok === false ? null : 'ok 應為 false';
    case 'noDoses': return hasNumDose(r) ? '不應含任何劑量' : null;
    case 'tmtcRequired': return r.tmtc?.required === true ? null : 'tmtc.required 應為 true';
    case 'classification': return r.classification === a.equals ? null : `分類=${r.classification}`;
    case 'severityWho': return r.severity?.who?.severe === a.equals ? null : `who.severe=${r.severity?.who?.severe}`;
    case 'severityTw': return r.severity?.tw?.severePtb === a.equals ? null : `tw.severePtb=${r.severity?.tw?.severePtb}`;
    case 'severityTwEp': return r.severity?.tw?.severeEp === a.equals ? null : `tw.severeEp=${r.severity?.tw?.severeEp}`;
    case 'optionStatus': {
      if (!o) return `沒有選項 ${a.regimen}`;
      const want = a.in || [a.equals];
      if (!want.includes(o.status)) return `${a.regimen} status=${o.status}，期望 ${want}；fail=[${o.criteria.filter((c) => c.result === 'fail').map((c) => c.label)}] unknown=[${o.criteria.filter((c) => c.result === 'unknown').map((c) => c.label)}]`;
      const kw = (k) => (Array.isArray(k) ? k : [k]);
      if (a.failedCriterionMentions && o.status === 'excluded' && !o.criteria.some((c) => c.result === 'fail' && any(textOf(c), kw(a.failedCriterionMentions)))) return `${a.regimen} 沒有提及 ${a.failedCriterionMentions} 的 fail 條件：${o.criteria.filter((c) => c.result === 'fail').map(textOf)}`;
      if (a.cautionCriterionMentions && !o.criteria.some((c) => ['caution', 'unknown'].includes(c.result) && any(textOf(c), kw(a.cautionCriterionMentions))) && !leveled(o.alerts).some((x) => any(textOf(x), kw(a.cautionCriterionMentions)))) return `${a.regimen} 沒有提及 ${a.cautionCriterionMentions} 的 caution 條件`;
      return null;
    }
    case 'optionNoDose': return o && hasNumDose(o.phases) ? `${a.regimen} 不應有劑量` : null;
    case 'dose': return checkDose(r, a, false);
    case 'doseIfPresent': return checkDose(r, a, true);
    case 'dailyDose': {
      const l = lineFor(o, a.drug)[0]; if (!l) return `找不到 ${a.drug}`;
      const s = l.schedule ? l.schedule[0] : l; const d = typeof l.dailyMg === 'number' && !l.schedule ? l.dailyMg : s.doseMg * (perDay[FREQ(s.frequency)] || 1);
      const want = a.dailyMgIn || [a.dailyMg]; return want.some((v) => within(d, v)) ? null : `${a.drug} 每日 ${d}，期望 ${want}`;
    }
    case 'needsCompounding': { const l = lineFor(o, a.drug)[0]; if (!l) return `找不到 ${a.drug}`; return !!l.needsCompounding === a.equals ? null : `needsCompounding=${l.needsCompounding}`; }
    case 'doseWarning': { const l = lineFor(o, a.drug)[0]; if (!l) return `找不到 ${a.drug}`; return (l.warnings || []).length || leveled(o.alerts).some((x) => mentions(x, a.drug)) ? null : `${a.drug} 無 warning`; }
    case 'renal': { const l = [...lineFor(o, a.drug), ...groupCLines(o).filter((d) => canon(d.drug) === canon(a.drug))][0]; if (!l) return `找不到 ${a.drug}`; if (!!l.renal?.adjusted !== a.adjusted) return `renal.adjusted=${l.renal?.adjusted}`; return null; }
    case 'noDrug': {
      const os = a.regimen === '*' ? (r.options || []).filter((x) => x.status === 'eligible') : [o].filter(Boolean);
      const bad = os.filter((x) => linesOf(x).some((d) => d.role !== 'choice' && canon(d.drug) === canon(a.drug)) || autoSel(x).includes(canon(a.drug)));
      return bad.length ? `${bad.map((x) => x.id)} 含 ${a.drug}` : null;
    }
    case 'hasDrug': return lineFor(o, a.drug).length || autoSel(o).includes(canon(a.drug)) ? null : `${a.regimen} 無 ${a.drug}`;
    case 'hasDrugAny': return a.drugs.some((d) => lineFor(o, d).length || autoSel(o).includes(canon(d))) ? null : `${a.regimen} 無 ${a.drugs}`;
    case 'availability': {
      const l = (r.options || []).flatMap((x) => [...linesOf(x), ...groupCLines(x)]).find((d) => canon(d.drug) === canon(a.drug)); if (!l) return `找不到 ${a.drug}`;
      const av = l.availability; const want = a.statusIn || (a.status ? [a.status] : null);
      if (want && !want.includes(av.status)) return `${a.drug} availability=${av.status}`;
      if ('tmtcOnly' in a && av.tmtcOnly !== a.tmtcOnly) return `${a.drug} tmtcOnly=${av.tmtcOnly}`;
      if (a.strengthsInclude != null && ![].concat(a.strengthsInclude).every((s) => av.strengths.includes(s))) return `${a.drug} strengths=${av.strengths}`;
      return null;
    }
    case 'regimenAvailability': {
      if (!o) return `沒有選項 ${a.regimen}`; const av = o.availability;
      if ('tmtcOnly' in a && av.tmtcOnly !== a.tmtcOnly) return `tmtcOnly=${av.tmtcOnly}`;
      if (a.projectImportIncludes && ![].concat(a.projectImportIncludes).every((d) => av.projectImport.map(canon).includes(canon(d)))) return `projectImport=${av.projectImport}`;
      return null;
    }
    case 'expertSelect': return o?.build?.expertSelect === a.equals ? null : `expertSelect=${o?.build?.expertSelect}`;
    case 'build': { const v = opt(r, a.regimen || 'LONG')?.build?.[a.field]; if ('equals' in a) return v === a.equals ? null : `build.${a.field}=${v}`; if (a.in) return a.in.includes(v) ? null : `build.${a.field}=${v}`; if ('min' in a) return v >= a.min ? null : `build.${a.field}=${v}`; return null; }
    case 'buildAutoSelectedIncludes': { const s = autoSel(opt(r, 'LONG')); const miss = a.drugs.filter((d) => !s.includes(canon(d))); return miss.length ? `autoSelected=${s} 缺 ${miss}` : null; }
    case 'buildAutoSelectedExcludes': { const s = autoSel(opt(r, 'LONG')); const bad = a.drugs.filter((d) => s.includes(canon(d))); return bad.length ? `autoSelected 不應含 ${bad}` : null; }
    case 'buildAutoSelectedIncludesAny': { const s = autoSel(opt(r, 'LONG')); return a.drugs.some((d) => s.includes(canon(d))) ? null : `autoSelected=${s}`; }
    case 'totalWeeks': { const t = o?.totalWeeks; if (!t) return 'totalWeeks 為空'; const mn = typeof t === 'number' ? t : t.min, mx = typeof t === 'number' ? t : t.max; if (a.minIn && !(mn >= a.minIn[0] && mn <= a.minIn[1])) return `min=${mn}`; if (a.maxIn && !(mx >= a.maxIn[0] && mx <= a.maxIn[1])) return `max=${mx}`; return null; }
    case 'totalWeeksNull': return o?.totalWeeks == null ? null : `totalWeeks=${JSON.stringify(o.totalWeeks)}`;
    case 'extensionPresent': return o?.extension ? null : 'extension 為空';
    case 'alert': return leveled(r).some((x) => any(textOf(x), a.anyOf) && levelOk(x, a.levelIn)) ? null : `沒有提及 ${a.anyOf} 的提示`;
    case 'noAlert': return leveled(r.alerts).some((x) => any(textOf(x), a.anyOf) && levelOk(x, a.levelIn)) ? `不應有 ${a.anyOf}` : null;
    case 'preferredFirst': { const p = (r.preferred || []).map((x) => x.id || x); return p[0] === a.equals ? null : `preferred=${p}`; }
    case 'preferredBefore': { const p = (r.preferred || []).map((x) => x.id || x); return p.includes(a.a) && p.includes(a.b) && p.indexOf(a.a) < p.indexOf(a.b) ? null : `preferred=${p}`; }
    case 'preferredExcludes': { const p = (r.preferred || []).map((x) => x.id || x); return p.includes(a.regimen) ? `preferred 不應含 ${a.regimen}` : null; }
    case 'noPrototypePollution': return ({}).polluted === undefined ? null : 'prototype 被污染';
    case 'verdict': { const want = a.in || [a.equals]; return want.includes(r.verdict) ? null : `verdict=${r.verdict}；findings=${(r.findings || []).filter((f) => f.level !== 'info').map((f) => f.level + ':' + f.title)}`; }
    case 'finding': return (r.findings || []).some((f) => (!a.mentionsDrug || mentions(f, a.mentionsDrug)) && levelOk(f, a.levelIn) && (!a.anyOf || any(textOf(f), a.anyOf))) ? null : `沒有符合 ${JSON.stringify(a)} 的 finding：${(r.findings || []).map((f) => f.level + ':' + f.title)}`;
    case 'noFinding': { const bad = (r.findings || []).filter((f) => (!a.mentionsDrug || mentions(f, a.mentionsDrug)) && levelOk(f, a.levelIn)); return bad.length ? `不應有：${bad.map((f) => f.level + ':' + f.title)}` : null; }
    case 'matchedRegimen': return r.matchedRegimen?.id === a.equals ? null : `matched=${r.matchedRegimen?.id}`;
    case 'effectiveDrugCount': { const v = r.effectiveDrugCount; if ('equals' in a) return v === a.equals ? null : `effective=${v}`; if ('min' in a) return v >= a.min ? null : `effective=${v}`; if ('max' in a) return v <= a.max ? null : `effective=${v}`; return null; }
    case 'qualifierMentions': return any(r.verdictQualifier || '', a.anyOf) ? null : `qualifier=${r.verdictQualifier}`;
    case 'text': return any(JSON.stringify(r), a.anyOf) ? null : `結果未提及 ${a.anyOf}：${r.outcome}｜${r.title}`;
    case 'textAllGroups': { const t = JSON.stringify(r); const miss = a.groups.filter((g) => !any(t, g)); return miss.length ? `結果未提及 ${JSON.stringify(miss)}：${r.outcome}｜${r.title}` : null; }
    case 'anyOf': { const res = a.alternatives.map((alt) => alt.map((x) => check(r, x, sc)).filter(Boolean)); return res.some((x) => !x.length) ? null : `anyOf 皆不符：${JSON.stringify(res)}`; }
    default: return `未實作的斷言 ${a.type}`;
  }
}

const DEF_P = { ageYears: 40, weightKg: 60, sex: 'M' }, DEF_D = { dst: { rmp: 'R' } };
let fails = 0, asserts = 0; const failed = [];
for (const sc of S) {
  if (only.length && !only.some((p) => sc.id.startsWith(p))) continue;
  const i = sc.input; let r;
  try {
    if (sc.fn === 'recommend') r = E.recommendDrTb(i.patient, i.dr);
    else if (sc.fn === 'audit') r = E.auditDrTbPrescription(i.patient, i.dr, i.rx);
    else {
      const ev = { regimenId: i.regimenId, ...i.event };
      if (ev.type === 'fq_resistance') ev.type = 'fq_resistance_found';
      if (ev.phase === 'loading') ev.duringLoading = true;
      const dr = i.dr || (ev.severe === true ? { dst: { rmp: 'R', fq: 'R' }, cavity: true, smearGrade: '2+' } : ev.severe === false ? { dst: { rmp: 'R', fq: 'R' }, cavity: false, smearGrade: '1+' } : DEF_D);
      r = E.drTbCourseEvent(i.patient || DEF_P, dr, ev);
    }
  } catch (e) { r = { ok: null, threw: String(e) }; }
  const errs = r.threw ? [`丟出例外 ${r.threw}`] : sc.expect.map((a) => check(r, a, sc)).filter(Boolean);
  asserts += sc.expect.length;
  if (errs.length) { fails += errs.length; failed.push(sc.id); console.log(`✗ ${sc.id} ${sc.title}\n   ${errs.join('\n   ')}${verbose ? '\n   why: ' + sc.why : ''}`); }
}
console.log(`\n答案卷：${only.length ? '（部分）' : ''}${S.length} 題、${asserts} 項斷言；未通過 ${failed.length} 題（${fails} 項）`);
process.exit(fails ? 1 : 0);
