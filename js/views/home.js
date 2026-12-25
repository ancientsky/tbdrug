// 首頁：依角色的入口、工具原則與免責聲明。
import { h, icon, Card, Alert, Badge } from '../ui/index.js';

const link = (href, ico, label, desc) => h('li', h('a', { href }, icon(ico), h('span', label, h('span.desc', desc)), (() => { const a = icon('arrow'); a.classList.add('arrow'); return a; })()));

function heroArt() {
  return h('svg.hero-art', { viewBox: '0 0 300 260', 'aria-hidden': 'true', focusable: 'false' },
    h('circle', { class: 'b', cx: 190, cy: 130, r: 96 }),
    h('circle', { class: 'a', cx: 190, cy: 130, r: 120 }),
    h('circle', { class: 'a', cx: 190, cy: 130, r: 64 }),
    h('g', { transform: 'rotate(-38 190 130)' },
      h('rect', { class: 'c', x: 120, y: 104, width: 140, height: 52, rx: 26 }),
      h('line', { class: 'a', x1: 190, y1: 104, x2: 190, y2: 156 })),
    h('circle', { class: 'c', cx: 70, cy: 60, r: 14 }),
    h('circle', { class: 'a', cx: 96, cy: 214, r: 9 }));
}

export default {
  title: '首頁',
  hideHeader: true,
  render(container) {
    container.append(h('div.stack-lg',
      h('section.hero',
        heroArt(),
        h('p.eyebrow', icon('book', { size: 18 }), '台灣結核病診治指引 第七版'),
        h('h1', '把指引變成', h('em', '看得見推理過程'), '的診治輔助'),
        h('p.lead', '依病人的年齡、體重、共病與藥敏結果，試算結核病與潛伏結核感染的處方、複方顆數與療程日期；每一項建議都附上指引出處與決策邏輯，方便臨床開立與公衛審核。'),
        h('div.row',
          h('a.btn.btn-primary', { href: '#/treatment' }, icon('pill'), '開始試算處方'),
          h('a.btn', { href: '#/audit' }, icon('audit'), '審核一張處方'),
          h('a.btn.btn-ghost', { href: '#/learn' }, icon('learn'), '互動教學'))),

      Alert({
        level: 'warning',
        title: '本工具是決策輔助，不能取代臨床判斷',
        detail: '所有輸出僅供醫療與公共衛生專業人員參考。處方開立、調整與停藥仍須由診治醫師依病人實際狀況決定；遇抗藥性、嚴重不良反應或指引未涵蓋的情境，請與疾病管制署推薦之結核病專家討論或轉介專責團隊。',
        cite: { chapter: 4, ref: '前言' },
      }, { headingLevel: 2 }),

      h('section', { 'aria-labelledby': 'roles-h' },
        h('h2#roles-h', '依您的角色開始'),
        h('div.grid-3',
          Card({ title: '臨床醫師', subtitle: '診斷、開方、處理例外', icon: 'doctor', level: 3, class: 'role-card', tone: 'primary' },
            h('ul.role-links',
              link('#/diagnosis', 'diagnosis', '診斷輔助', '疑似肺結核與 LTBI 的檢查步驟'),
              link('#/treatment', 'pill', '結核病處方', '劑量、複方顆數、療程長度'),
              link('#/ltbi', 'shield', '潛伏結核感染', '處方選擇與劑量'),
              link('#/adverse', 'warning', '不良反應', '肝炎判定、再給藥流程、替代處方'),
              link('#/drtb', 'doctor', '抗藥性結核', 'RR／MDR／XDR 處方選項、劑量與但書（TMTC 輔助）'))),
          Card({ title: '公衛人員', subtitle: '個案管理與處方審核', icon: 'people', level: 3, class: 'role-card', tone: 'primary' },
            h('ul.role-links',
              link('#/audit', 'audit', '處方審核', '比對處方是否符合指引'),
              link('#/drtb?tab=audit', 'doctor', '抗藥性結核處方檢核', 'RR／MDR／XDR 處方逐項比對'),
              link('#/schedule', 'calendar', '療程與行事曆', '精算日期、匯出 Google 日曆'),
              link('#/interruption', 'pause', '中斷與例外', '中斷後接續或重啟的判定'),
              link('#/rules', 'logic', '決策邏輯', '查詢每條規則與出處'))),
          Card({ title: '學習者', subtitle: '住院醫師、護理與藥事人員', icon: 'learn', level: 3, class: 'role-card', tone: 'primary' },
            h('ul.role-links',
              link('#/learn', 'learn', '互動教學', '案例演練與測驗'),
              link('#/rules', 'logic', '決策邏輯', '從規則反查指引章節'),
              link('#/about', 'info', '關於與限制', '資料來源、適用範圍'))))),

      h('section', { 'aria-labelledby': 'principles-h' },
        h('h2#principles-h', '設計原則'),
        h('div.grid-2',
          Card({ level: 3, title: '可查詢的決策邏輯', icon: 'logic' },
            h('p', '凡是產生處方或判定的功能，都會列出「用了哪些資料、觸發哪條規則、得到什麼結論」，並連到規則總覽與指引章節。'),
            h('p', Badge('指引 第四章 4.2', null, 'book'), ' ', Badge('補充來源：WHO', 'accent', 'external')),
            h('p.small.muted', '以台灣指引為主；僅在指引未涵蓋時引用 WHO 或 ATS/CDC/IDSA，並明確標示為補充來源。')),
          Card({ level: 3, title: '安全優先', icon: 'shield' },
            h('ul.principles',
              h('li', icon('success'), h('span', '超出指引涵蓋範圍時不外推數字，改為提示個別化處方或轉介。')),
              h('li', icon('success'), h('span', '嚴重度以圖示、文字與顏色同時標示，不只靠顏色。')),
              h('li', icon('success'), h('span', '一個月以 30 天計算，與指引一致。')))),
          Card({ level: 3, title: '資料不離開您的裝置', icon: 'lock' },
            h('p', '本工具是純靜態網頁，沒有伺服器、帳號或追蹤。輸入的資料只儲存在這台裝置的瀏覽器，可隨時從選單「清除資料」。'),
            h('p.small.muted', '請勿輸入姓名、身分證字號等可識別個人的資訊。')),
          Card({ level: 3, title: '無障礙', icon: 'people' },
            h('p', '依網站無障礙規範 AA 等級設計：可全程使用鍵盤操作、支援螢幕報讀、深淺色主題與 200% 放大。'),
            h('p.small.muted', '快速鍵：Alt+U 上方區塊、Alt+C 主要內容、Alt+Z 下方區塊。')))),

      h('section', { 'aria-labelledby': 'src-h' },
        h('h2#src-h', '資料來源'),
        Card({ tone: 'sunken' },
          h('p', h('strong', '《結核病診治指引》第七版'), '，衛生福利部疾病管制署（第十二章為 2024/10/18 修訂版）。'),
          h('p.muted.small', '本工具非疾病管制署官方產品。指引若有更新，請以疾病管制署公告為準。詳見「', h('a', { href: '#/about' }, '關於與免責聲明'), '」。')))));
  },
};
