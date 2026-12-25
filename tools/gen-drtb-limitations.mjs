#!/usr/bin/env node
// 由 DR_LIMITATIONS 與藥品可得性資料產生 docs/mdr/LIMITATIONS.md。
//
//   node tools/gen-drtb-limitations.mjs           寫入檔案
//   node tools/gen-drtb-limitations.mjs --check   只檢查檔案是否與資料同步（不同步時以非 0 結束）
//
// 文件內容只來自 js/engine/drtb-data.js 與 js/engine/drtb.js，請勿手動編輯產出之檔案。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../js/engine/drtb-data.js';
import { DR_AVAIL_LABEL, DR_TMTC_NOTE } from '../js/engine/drtb.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LIMITATIONS_FILE = path.join(ROOT, 'docs/mdr/LIMITATIONS.md');
const cell = (v) => String(v == null || v === '' ? '—' : v).replace(/\|/g, '｜').replace(/\*/g, '\\*').replace(/\n/g, ' ');

export function renderLimitations() {
  const out = [];
  out.push('# 抗藥性結核病模組：限制、但書與藥品取得管道', '');
  out.push('> 本檔由 `node tools/gen-drtb-limitations.mjs` 自 `js/engine/drtb-data.js` 產生，請勿手動編輯。', '');
  out.push('## 本工具的定位', '');
  out.push('- 本工具協助抗藥性結核病醫療照護體系（TMTC）之專家與公共衛生人員，把處方逐項對照台灣結核病診治指引第七版（第十二章、第十三章、第六章）；台灣指引未載之處，以 WHO 2025 操作手冊與 2026 指引補充，並以 ATS/CDC/ERS/IDSA 2025／2019 指引作為第三層參考，每一處皆標示來源。');
  out.push(`- ${DR_TMTC_NOTE}`);
  out.push('- **本工具無法保證內容正確。** 所有劑量、適用條件與檢核結果僅為逐項比對之結果，必須由具抗藥性結核病診治經驗之專科醫師覆核後才能用於病人；處方檢核之「逐項比對相符」不代表處方正確。');
  out.push('- 指引未規定、來源彼此不一致或本工具未能查證之處，本工具選擇說明而不代為決定；這些情形逐條列於下方。', '');
  for (const cat of D.DR_LIMITATION_CATEGORIES) {
    const items = D.DR_LIMITATIONS.filter((l) => l.category === cat.id);
    out.push(`## ${cat.label}（${items.length} 項）`, '');
    if (cat.id === 'internal') out.push('含指引各章節之間，以及指引與疾管署申請文件之間的不一致。', '');
    out.push('| 代碼 | 主題 | 內容 | 本工具的做法 | 依據 |', '|---|---|---|---|---|');
    for (const l of items) out.push(`| ${cell(l.code)} | ${cell(l.topic)} | ${cell(l.statement)} | ${cell(l.handling)} | ${cell(l.refs.join('；'))} |`);
    out.push('');
    if (cat.id === 'avail') {
      out.push('### 各藥物之可得性', '');
      out.push('| 藥物 | 可得性 | 藥證狀態 | 規格（mg） | 限 TMTC | 說明 | 取得管道 | 資料可信程度 | 健保收載（僅供參考） | 依據 |', '|---|---|---|---|---|---|---|---|---|---|');
      for (const code of [...D.DR_DRUG_CODES, 'ETO']) {
        const a = D.DR_AVAILABILITY[code], name = code === 'ETO' ? 'ethionamide' : D.DR_DRUGS[code].name;
        const src = [`指引 ${a.cite.chapter} ${a.cite.ref}`, a.cdc ? `${a.cdc.doc}（${a.cdc.date}）${a.cdc.ref}：「${a.cdc.quote}」 ${a.cdc.url}` : null].filter(Boolean).join('；');
        out.push(`| ${cell(name)}${a.product ? `<br>${cell(a.product)}` : ''} | ${cell(DR_AVAIL_LABEL[a.status])} | ${cell(D.DR_LICENCE_LABEL[a.licence])} | ${cell(a.strengths.join('、'))} | ${a.tmtcOnly ? '是' : '否'} | ${cell(a.note)} | ${cell(a.access)} | ${cell(a.confidence)}<br>${cell(a.licenceSummary)} | ${a.nhi.listed ? '有' : '無'}現行支付價大於 0 之品項<br>${cell(a.nhi.summary)} | ${cell(src)} |`);
      }
      const ds = D.DR_LICENCE_DATASET;
      out.push('', '### 藥品許可證（食藥署開放資料）', '');
      out.push(`資料來源：${ds.publisher}「${ds.name}」 ${ds.url} （資料檔日期 ${ds.fileDate}，${ds.downloaded} 下載；${ds.rows} 列、${ds.licences} 張許可證）。由 \`tools/build-drtb-licences.mjs\` 機械式篩選：以主成分比對、排除原料藥、只列與結核病治療相關之給藥途徑與單方（imipenem-cilastatin、amoxicillin-clavulanate 除外）；「未註銷」指註銷狀態欄為空。含量只取自品名；資料集為快照，請以食藥署系統確認現況。`, '');
      out.push('| 藥物 | 許可證字號 | 中文品名 | 英文品名 | 劑型 | 品名所載含量 | 申請商 | 有效日期 | 適應症欄載有結核病 |', '|---|---|---|---|---|---|---|---|---|');
      for (const code of [...D.DR_DRUG_CODES, 'ETO']) {
        const l = D.DR_LICENCES[code], name = code === 'ETO' ? 'ethionamide' : D.DR_DRUGS[code].name;
        if (!l.active.length) out.push(`| ${cell(name)} | 無未註銷之許可證${l.cancelledCount ? `（已註銷 ${l.cancelledCount} 張）` : ''} | ${cell(l.cancelled.map((c) => `${c.nameZh}（${c.licenceNo}，${c.cancelDate} 註銷：${c.reason}）`).join('；'))} | — | — | — | — | — | — |`);
        for (const a of l.active) out.push(`| ${cell(name)} | ${cell(a.licenceNo)} | ${cell(a.nameZh)} | ${cell(a.nameEn)} | ${cell(a.form)} | ${cell(a.strengthText)} | ${cell(a.holder)} | ${cell(a.validUntil)}${a.expired ? '（已過期、未註銷）' : ''} | ${a.tbIndication ? '是' : '否'} |`);
      }
      const nd = D.DR_NHI_DATASET;
      out.push('', '### 健保用藥品項（健保署開放資料；僅供參考）', '');
      out.push(`${D.DR_NHI_CAVEAT}`, '');
      out.push(`資料來源：${nd.publisher}「${nd.name}」（rId ${nd.rId}） ${nd.url} （${nd.provided} 由使用者提供檔案，因該網站自建置環境無法連線；${nd.rows} 列；以 ${nd.asOf} 為準）。由 \`tools/build-drtb-nhi.mjs\` 機械式篩選：以成分比對、劑型與單複方之限制同許可證表；只列現行（有效期間涵蓋該日）且支付價大於 0 之品項，現行支付價為 0 者只計數，其意義資料集未說明。許可證比對取健保資料所連結之許可證編號末 6 碼。`, '');
      out.push('| 藥物 | 藥品代號 | 英文品名 | 成分與規格 | 劑型 | 支付價 | 有效期間 | 藥商 | 給付規定章節（內容未查證） | 許可證比對 |', '|---|---|---|---|---|---|---|---|---|---|');
      for (const code of [...D.DR_DRUG_CODES, 'ETO']) {
        const n = D.DR_NHI[code], name = code === 'ETO' ? 'ethionamide' : D.DR_DRUGS[code].name;
        if (!n.items.length) out.push(`| ${cell(name)} | 無現行支付價大於 0 之品項${n.zeroPriceCount ? `（現行支付價為 0 者 ${n.zeroPriceCount} 項）` : ''} | — | — | — | — | — | — | — | — |`);
        for (const a of n.items) out.push(`| ${cell(name)} | ${cell(a.code)} | ${cell(a.nameEn)} | ${cell(a.ingredient)}${a.pack ? `；${cell(a.pack)}` : ''} | ${cell(a.form)} | ${a.price.toFixed(2)} | ${cell(a.validFrom)} 起${a.validTo ? `至 ${a.validTo}` : ''} | ${cell(a.holder)} | ${cell(a.chapters.join('、'))} | ${cell(D.DR_NHI_LICENCE_STATE_LABEL[a.licenceState])}${a.licenceNo ? `（${cell(a.licenceNo)}）` : ''} |`);
      }
      out.push('', '### 取得管道（通則）', '');
      out.push(`- 公費供應：${D.DR_ACCESS_ROUTES.programme}`);
      out.push(`- 台灣沒有之藥品：${D.DR_ACCESS_ROUTES.drug}`);
      out.push(`- 台灣沒有之劑型：${D.DR_ACCESS_ROUTES.formulation}`);
      out.push(`- 知情同意與藥害救濟：${D.DR_ACCESS_ROUTES.consent}`);
      const r = D.DRUG_INJURY_RELIEF_ACT;
      out.push(`- ${r.doc}${r.ref}：「${r.quote}」（${r.url}；${r.date}）`, '');
    }
  }
  out.push('## 來源文件', '');
  out.push('- 台灣結核病診治指引第七版：`raw/text/TW-TB-7/`；逐條抽取見 `docs/mdr/research/tw-spec.md`。');
  out.push('- WHO 2025 操作手冊與 2026 指引：`docs/mdr/research/intl-spec.md`。');
  out.push(`- ATS/CDC/ERS/IDSA 2025：${D.ATS_URLS.ATS25} ；2019：${D.ATS_URLS.ATS19} （\`docs/mdr/research/gap-fill.md\` §1）。`);
  out.push('- 疾管署文件與藥害救濟法：`docs/mdr/research/gap-fill.md` §3 與附錄；藥品可得性之先前整理見 `docs/mdr/research/availability.md`。', '');
  return out.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = renderLimitations();
  if (process.argv.includes('--check')) {
    const cur = fs.existsSync(LIMITATIONS_FILE) ? fs.readFileSync(LIMITATIONS_FILE, 'utf8') : '';
    if (cur !== text) { console.error('docs/mdr/LIMITATIONS.md 與資料不同步：請執行 node tools/gen-drtb-limitations.mjs'); process.exit(1); }
    console.log('docs/mdr/LIMITATIONS.md 已是最新。');
  } else { fs.writeFileSync(LIMITATIONS_FILE, text); console.log(`已寫入 ${path.relative(ROOT, LIMITATIONS_FILE)}（${D.DR_LIMITATIONS.length} 項限制、${D.DR_DRUG_CODES.length + 1} 種藥物）`); }
}
