// 結核病處方（#/treatment）— 排程前的處方選擇（擇一藥物、選用藥物、受警示限制之藥物）。
// 是否可排程完全由引擎 phasesFromRegimen(regimen, 'min', selection) 判定；本檔只收集選擇並呈現引擎的理由。
import { h, icon, Badge, radioGroup, checkboxGroup, toggle } from '../../ui/index.js';
import * as ENG from '../../engine/index.js';
import { doseWording } from './result.js';

const name = (rec, drug) => {
  for (const ph of rec.phases) {
    const d = ph.drugs.find((x) => x.drug === drug) || ph.choices.flatMap((c) => c.options).find((x) => x.drug === drug);
    if (d) return `${d.drug} ${d.name}${d.doseMg != null ? `（${doseWording(d)}）` : ''}`;
  }
  return drug;
};
const alertTitle = (rec, code) => rec.alerts.find((a) => a.code === code)?.title
  || (code === 'EXPERT_CONSULT_REQUIRED' ? '此處方須與結核病專家討論（需專家諮詢或含個別化劑量）' : code);

/** 預設選擇：無（選用藥物需明確勾選；擇一藥物需明確選定）。 */
export const emptySelection = () => ({ optional: {}, choices: {}, acknowledgedAlerts: [], confirmedByExpert: false });

/** 轉為引擎 selection（移除空值）。 */
export function engineSelection(sel) {
  const out = { optional: {}, choices: { ...sel.choices }, acknowledgedAlerts: [...sel.acknowledgedAlerts] };
  Object.entries(sel.optional).forEach(([k, v]) => { if (v.length) out.optional[k] = v; });
  if (sel.confirmedByExpert) out.confirmedByExpert = true;
  return out;
}

/** 依目前選擇呼叫引擎，回傳 { ok, phases, errors, excluded }。 */
export function evaluate(rec, sel) {
  if (typeof ENG.phasesFromRegimen !== 'function') return { ok: false, phases: [], errors: [{ message: '排程模組不可用' }], excluded: [] };
  const r = ENG.phasesFromRegimen(rec, 'min', engineSelection(sel));
  return { ok: r.ok !== false && r.length > 0, phases: [...r], errors: r.errors || [], excluded: r.excluded || [], partial: !!r.partial };
}

/**
 * selectionPanel(rec, sel, onChange) → Node | null
 * 只有在引擎標示有擇一／選用／受限藥物或需專家確認時才出現。
 */
export function selectionPanel(rec, sel, onChange, { focusField } = {}) {
  const s = rec.scheduling;
  if (!s || rec.referral) return null;
  const pending = pendingDrugsOf(rec);
  const preKey = (phaseId, drug) => pending.some((p) => p.phaseId === phaseId && p.drug === drug);
  const preCodes = new Set((s.gatedDrugs || []).filter((g) => g.gateKind === 'precondition').map((g) => g.gatedBy));
  // 逐項確認：引擎列出之全部代碼＋可由確認解除之受限藥物代碼
  const required = typeof ENG.requiredAcknowledgements === 'function' ? ENG.requiredAcknowledgements(rec, engineSelection(sel)) : (s.requiresAcknowledgement || []);
  const ackCodes = [...new Set([...required,
    ...(s.gatedDrugs || []).filter((g) => g.gateKind !== 'precondition').map((g) => g.gatedBy),
    ...(s.requiresChoice || []).flatMap((c) => c.options.filter((o) => o.gatedBy && o.gateKind !== 'precondition').map((o) => o.gatedBy))].filter(Boolean))];
  const nothing = !(s.requiresChoice?.length || s.optionalDrugs?.length || ackCodes.length || pending.length || s.requiresExpertConfirmation?.length);
  if (nothing) return null;
  const acked = (code) => !preCodes.has(code) && (sel.acknowledgedAlerts.includes(code) || sel.confirmedByExpert);
  const parts = [];

  // 0) 有臨床前提之藥物：任何勾選皆無法解除，只能更新輸入
  if (pending.length) {
    parts.push(h('div.tx-gate.tx-precondition', { dataset: { gate: 'precondition' } },
      h('p.tx-gate-k', icon('lock'), `待排除 RMP 抗藥後加入：${pending.map((p) => p.drug).join('、')}`),
      h('ul', pending.map((p) => h('li', p.message || `${p.drug} 須先滿足前提（${p.precondition}）`))),
      h('p.small', '此處方在加入前為不完整處方；確認警示或專家確認皆無法解除此限制。'),
      focusField ? h('button.btn.btn-sm', { type: 'button', onclick: () => focusField(pending.some((p) => /recent/.test(p.precondition || '')) ? 'rmpMolecularRecent' : 'rmpMolecular') }, icon('arrow'), '前往 RMP 檢測欄位') : null));
  }

  // 1) 逐項確認（每項各自一個、預設未勾選）
  if (ackCodes.length) {
    parts.push(h('p.tx-gate-k', icon('danger'), `排程前須逐項確認 ${ackCodes.length} 項（內容見下方「提醒與警示」）`));
    ackCodes.forEach((code) => {
      const drugs = [...new Set([...(s.gatedDrugs || []).filter((g) => g.gatedBy === code && g.gateKind !== 'precondition').map((g) => g.drug)])];
      const t = toggle({ label: `我已閱讀並確認：${alertTitle(rec, code)}（${code}）`, name: `tx-ack-${code}`, value: sel.acknowledgedAlerts.includes(code),
        hint: drugs.length ? `未確認前 ${drugs.join('、')} 暫不可使用。` : null });
      t.on((v) => { sel.acknowledgedAlerts = v ? [...new Set([...sel.acknowledgedAlerts, code])] : sel.acknowledgedAlerts.filter((x) => x !== code); onChange(drugs.length > 0); });
      parts.push(h('div.tx-gate', { dataset: { gate: code } }, t));
    });
  }

  // 2) 必要之擇一藥物
  (s.requiresChoice || []).forEach((c) => {
    const ph = rec.phases.find((p) => p.id === c.phaseId);
    const g = radioGroup({
      label: `${c.label}${ph ? `（${ph.label}）` : ''}`, name: `tx-choice-${c.choiceId}`, required: !!c.mandatory, vertical: true,
      value: sel.choices[c.choiceId] ?? null,
      hint: c.mandatory ? '必要：須選定其一才可排入療程行事曆' : '選填',
      options: c.options.map((o) => {
        const pre = o.gateKind === 'precondition' || preCodes.has(o.gatedBy) && o.gateKind !== 'acknowledge';
        const blocked = !!o.gatedBy && (pre || !acked(o.gatedBy));
        return { value: o.drug, label: name(rec, o.drug), disabled: blocked,
          description: o.gatedBy ? (pre ? '待排除 RMP 抗藥後加入（目前不可選）' : acked(o.gatedBy) ? `已確認「${alertTitle(rec, o.gatedBy)}」` : `暫不可使用：須先確認「${alertTitle(rec, o.gatedBy)}」`) : null };
      }),
    });
    g.on((v) => { if (v == null) delete sel.choices[c.choiceId]; else sel.choices[c.choiceId] = v; onChange('selection'); });
    parts.push(g.el);
  });

  // 3) 選用藥物：明確勾選才加入；有前提之藥物不可勾選
  const byPhase = {};
  (s.optionalDrugs || []).forEach((o) => { (byPhase[o.phaseId] ||= []).push(o); });
  Object.entries(byPhase).forEach(([pid, list]) => {
    const ph = rec.phases.find((p) => p.id === pid);
    const g = checkboxGroup({
      label: `加入選用藥物（${ph ? ph.label : pid}）`, name: `tx-opt-${pid}`, value: (sel.optional[pid] || []).filter((d) => !preKey(pid, d)),
      hint: '選用藥物預設不排入；勾選即表示您決定使用。',
      options: list.map((o) => {
        const d = ph?.drugs.find((x) => x.drug === o.drug);
        const pre = preKey(pid, o.drug);
        const blocked = pre || (!!o.gatedBy && !acked(o.gatedBy));
        return { value: o.drug, label: name(rec, o.drug), disabled: blocked,
          description: pre ? '待排除 RMP 抗藥後加入（目前不可選）' : (o.gatedBy && !acked(o.gatedBy) ? `暫不可使用：須先確認「${alertTitle(rec, o.gatedBy)}」` : (d?.roleNote || null)) };
      }),
    });
    g.on((v) => { sel.optional[pid] = v.filter((d) => !preKey(pid, d)); onChange('selection'); });
    parts.push(g.el);
  });

  // 4) 需專家確認
  if (s.requiresExpertConfirmation?.length) {
    const t = toggle({ label: '已與結核病專家確認此處方', name: 'tx-expert', value: sel.confirmedByExpert,
      hint: `引擎要求專家確認：${s.requiresExpertConfirmation.map((c) => `${alertTitle(rec, c)}（${c}）`).join('、')}` });
    t.on((v) => { sel.confirmedByExpert = v; onChange(true); });
    parts.push(t.el);
  }
  return h('section.tx-sec.tx-select', { 'aria-labelledby': 'tx-sel-h' },
    h('h3#tx-sel-h.tx-sec-title', icon('check'), '排程前確認處方'),
    h('p.small.muted', '以下項目需由您逐項確認或明確選定；未選定者不會排入療程行事曆或送去審核。'),
    parts);
}

export function ackList(rec, sel) {
  return typeof ENG.requiredAcknowledgements === 'function' ? ENG.requiredAcknowledgements(rec, engineSelection(sel)) : (rec.scheduling?.requiresAcknowledgement || []);
}
export function pendingDrugsOf(rec) { return rec.pendingDrugs || rec.scheduling?.pendingDrugs || []; }

/** 可排程狀態（引擎理由）。 */
export function statusNode(ev, rec) {
  const pending = rec.scheduling?.pendingPhases?.length;
  if (ev.ok) {
    return h('div.tx-sched-ok', { role: 'status' }, icon('success'),
      h('div', h('p', h('strong', '可排入療程行事曆：'), ev.phases.map((p) => `${p.label} ${p.drugs.map((d) => d.drug).join('、')}`).join('；')),
        pending ? h('p.small', '待定階段（依藥敏與專家建議）不會排入；行事曆結束日並非完治日。') : null,
        pendingDrugsOf(rec).length ? h('p.small', h('strong', '處方未完整：'), `${pendingDrugsOf(rec).map((p) => p.drug).join('、')} 待排除 RMP 抗藥後加入。`) : null));
  }
  return h('div.tx-sched-blocked', { role: 'status' }, icon('lock'),
    h('div', h('p', h('strong', '尚不可排入療程行事曆：')), h('ul', ev.errors.map((e) => h('li', e.message)))));
}
