// ===== 衝堂時的替代方案 =====
//   加課發生衝堂時，找出「可以改選、不會衝堂」的課：
//   1. 同一門課的其他班（課名相同）：學分、必選修都一樣，換班就好
//   2. 相似的課：類別相同（通識換通識、專業選修換專業選修），
//      再依課名相近程度、學分、系所、年級排序；必修只能換同一門課的其他班
//      專業選修只推「本系」課名或課程內容相近的課（外系的課只有同名的班才會列出）
//      課程內容 = 課程查詢系統的「課程中文摘要」，比對方式跟課名一樣（兩個字一組＋常見字不算）
//   都會排除：跟目前課表衝堂、已經在課表、沒有上課時間資料、已經修過拿到學分的課、
//   學制層級不同的課（大學部只推大學部，研究所只推研究所）、
//   外系開的專業課但修課限制沒有開放外系（例如只寫「本系四技一般生」）
import { hasTimeConflict, courseTypeLabel } from "./course.js";

// 課名裡太常見、不代表主題的詞（「心理學概論」和「經濟學概論」不算相似）
const GENERIC = ["概論", "導論", "實務", "專題", "應用", "實習", "課程", "基礎", "進階", "入門", "研究", "原理", "概說", "管理", "系統"];

function cleanName(name) {
  let s = String(name || "").toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, "")          // 去掉括號內容，例如「（一）」
    .replace(/[一二三四ⅠⅡⅢⅣivx\d]+$/i, "")     // 去掉結尾的級數
    .replace(/[\s、，,・·\-—:：]/g, "");
  for (const w of GENERIC) s = s.split(w).join("");
  return s;
}

function bigrams(s) {
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

// 每組字的權重：越少見的字越能代表課程主題
//   整學期超過 5% 的課名都有（例如「健康」「照護」），或原本那門課的系所裡超過 15% 的課名都有
//   （例如資管系的「資訊」），就分辨不出主題，權重 = 0，不列入比對
export function bigramWeights(all, target) {
  const count = list => {
    const names = [...new Set(list.map(c => c.name))];
    const df = new Map();
    for (const n of names) for (const b of bigrams(cleanName(n))) df.set(b, (df.get(b) || 0) + 1);
    return { df, n: names.length };
  };
  const whole = count(all || []);
  const family = target?.deptCode ? count((all || []).filter(c => sameDeptFamily(c, target))) : { df: new Map(), n: 0 };
  return b => {
    const d = whole.df.get(b) || 0;
    if (whole.n >= 50 && d / whole.n > 0.05) return 0;
    if (family.n >= 8 && (family.df.get(b) || 0) / family.n > 0.15) return 0;
    return Math.log(1 + whole.n / (1 + d));   // 越少見權重越高（平滑過，不會變成 0）
  };
}

// 課名相似度（0～1）：兩個字一組比對，只看有代表性的字（權重 > 0）
//   至少要有 2 組相同；或其中一門課有代表性的字全部出現在另一門（例如「行銷管理」和「數位行銷」）
export function nameSimilarity(a, b, weight = () => 1) {
  const A = [...bigrams(cleanName(a))].filter(x => weight(x) > 0);
  const B = [...bigrams(cleanName(b))].filter(x => weight(x) > 0);
  if (!A.length || !B.length) return 0;
  const shared = A.filter(x => B.includes(x));
  const smaller = Math.min(A.length, B.length);
  if (!shared.length || (shared.length < 2 && shared.length < smaller)) return 0;
  const sum = list => list.reduce((t, x) => t + weight(x), 0);
  return (2 * sum(shared)) / (sum(A) + sum(B));
}

// ---------- 課程摘要比對 ----------
// 摘要切成「兩個中文字一組」，英文字（例如 Python、R）整個字算一組
function summaryTokens(text) {
  const set = new Set();
  const s = String(text || "").toLowerCase();
  for (const w of s.match(/[a-z][a-z+#]+/g) || []) set.add(w);
  for (const part of s.split(/[^\u4e00-\u9fff]+/)) for (let i = 0; i < part.length - 1; i++) set.add(part.slice(i, i + 2));
  return set;
}

// 整學期的摘要：每門課的字組，以及每組字的權重（超過 8% 的摘要都有的字，例如「本課」「學生」「課程」，權重 = 0）
export function summaryIndex(all, info) {
  const docs = new Map();
  for (const c of all || []) {
    const text = info?.[c.code]?.summary;
    if (text && !docs.has(c.code)) docs.set(c.code, summaryTokens(text));
  }
  const df = new Map();
  for (const set of docs.values()) for (const t of set) df.set(t, (df.get(t) || 0) + 1);
  const n = docs.size;
  const weight = t => { const d = df.get(t) || 0; return n >= 50 && d / n > 0.08 ? 0 : Math.log(1 + n / (1 + d)); };
  const total = new Map();
  for (const [code, set] of docs) { let w = 0; for (const t of set) w += weight(t); total.set(code, w); }
  return { docs, weight, total };
}

// 兩門課的摘要相似度（0～1）
export function summarySimilarity(index, codeA, codeB) {
  const A = index?.docs.get(codeA), B = index?.docs.get(codeB);
  if (!A || !B) return 0;
  const wa = index.total.get(codeA), wb = index.total.get(codeB);
  if (!wa || !wb) return 0;
  let shared = 0;
  for (const t of A) if (B.has(t)) shared += index.weight(t);
  return (2 * shared) / (wa + wb);
}
const SUMMARY_MIN = 0.1;   // 摘要相似度至少要到 0.1 才算「內容相近」（用真實資料測過：不相關的課大多在 0.05 以下）

// 外系學生能不能選：外系開的專業課，修課限制沒有開放外系就不推（沒有限制資料時不擋）
const blockedForOutsider = (c, target, info) =>
  c.category !== "general" && !sameDeptFamily(c, target) && info?.[c.code]?.openToOthers === false;

const sameKind = (a, b) => a.type === b.type && (a.category === "general") === (b.category === "general");

// 研究所（碩士班、博士班）的課：先看系所名稱，名稱查不到再看系所代碼第 4 碼（6 碩士、7 博士）
export function isGraduate(c) {
  const name = String(c.dept || "");
  if (/碩士|博士|研究所/.test(name)) return true;
  if (/學士|四年制|二年制|進修部|專班/.test(name)) return false;
  return /^...[67]/.test(String(c.deptCode || ""));
}

// 同一個系（四技、二技算同一系）：系所代碼前 3 碼相同，例如 22140 四年制資管、22120 二年制資管
export const sameDeptFamily = (a, b) => !!a.deptCode && !!b.deptCode && a.deptCode.slice(0, 3) === b.deptCode.slice(0, 3);

// target = 想加但會衝堂的課；all = 同一學期的全部課程；selected = 目前課表
//   回傳 { sameCourse: [{course, reasons}], similar: [{course, reasons}], requiredOnly }
//   info = 課程摘要與修課限制 { 課號: { summary, openToOthers, limit } }（沒有也可以，只是少了內容比對和限制過濾）
export function findAlternatives(target, all, { selected = [], taken = null, limit = 5, info = {} } = {}) {
  const usable = (all || []).filter(c =>
    c.id !== target.id &&
    (!target.semester || !c.semester || c.semester === target.semester) &&
    !selected.some(s => s.id === c.id) &&
    c.time?.length > 0 &&
    !hasTimeConflict(c, selected) &&
    ((target.category === "general" && c.category === "general") || isGraduate(c) === isGraduate(target)) &&   // 通識不分學制
    !blockedForOutsider(c, target, info));

  // 1. 同一門課的其他班
  const sameCourse = usable
    .filter(c => c.name === target.name)
    .sort((a, b) => Number(b.deptCode === target.deptCode) - Number(a.deptCode === target.deptCode))   // 同系所開的班排前面
    .slice(0, limit)
    .map(c => {
      const reasons = ["同一門課的另一班"];
      if (c.deptCode !== target.deptCode) {
        const openNote = c.category !== "general" && info?.[c.code]?.limit && !sameDeptFamily(c, target);
        reasons.push(openNote ? "外系開課，修課限制有開放外系" : "不同開課單位，請確認能否選修");
      }
      const known = t => t && t !== "未提供";   // 沒有教師資料時不比較
      if (known(c.teacher)) reasons.push(c.teacher === target.teacher ? "同一位老師" : `授課教師：${c.teacher}`);
      return { course: c, reasons };
    });

  // 2. 相似的課（必修課不能用別的課代替）
  const requiredOnly = target.type === "core";
  if (requiredOnly) return { sameCourse, similar: [], requiredOnly };

  const weight = bigramWeights(all, target);
  const sumIndex = summaryIndex(all, info);
  const picked = new Map();   // 同名的課只留一班
  for (const c of usable) {
    if (c.name === target.name || !sameKind(c, target)) continue;
    if (taken && taken(c)) continue;
    const nameRel = Math.round(nameSimilarity(target.name, c.name, weight) * 12);
    const sumSim = summarySimilarity(sumIndex, target.code, c.code);
    const sumRel = sumSim >= SUMMARY_MIN ? Math.max(1, Math.round(sumSim * 12)) : 0;
    const relevance = nameRel + sumRel;
    const sameDept = target.deptCode && c.deptCode === target.deptCode;
    // 通識課彼此都能互換；專業選修只推本系、課名相近的課
    if (target.category !== "general" && (relevance === 0 || !sameDeptFamily(c, target))) continue;

    const sameCredit = c.credit === target.credit;
    // 課名或內容相近最重要（乘 3），學分、系所、年級只是同分時的排序依據
    const score = relevance * 3 + (sameCredit ? 4 : 0) + (sameDept ? 2 : 0) + (c.grade === target.grade ? 1 : 0);
    const reasons = [];
    if (nameRel > 0) reasons.push("課名相近");
    if (sumRel > 0) reasons.push("課程內容相近");
    reasons.push(`同為${courseTypeLabel(c)}`);
    reasons.push(sameCredit ? `同樣 ${c.credit} 學分` : `${c.credit} 學分（原本 ${target.credit} 學分）`);
    if (target.category !== "general") reasons.push("本系開課");

    const old = picked.get(c.name);
    if (!old || score > old.score) picked.set(c.name, { course: c, reasons, score });
  }
  const similar = [...picked.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ course, reasons }) => ({ course, reasons }));
  return { sameCourse, similar, requiredOnly };
}
