// ===== 衝堂時的替代方案 =====
//   加課發生衝堂時，找出「可以改選、不會衝堂」的課：
//   1. 同一門課的其他班（課名相同）：學分、必選修都一樣，換班就好
//   2. 相似的課：類別相同（通識換通識、專業選修換專業選修），
//      再依課名相近程度、學分、系所、年級排序；必修只能換同一門課的其他班
//      專業選修只推「本系」課名相近的課（外系的課只有同名的班才會列出）
//   都會排除：跟目前課表衝堂、已經在課表、沒有上課時間資料、已經修過拿到學分的課、
//   學制層級不同的課（大學部只推大學部，研究所只推研究所）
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

// 課名相似度（0～1）：兩個字一組比對有多少相同
export function nameSimilarity(a, b) {
  const A = bigrams(cleanName(a)), B = bigrams(cleanName(b));
  if (!A.size || !B.size) return 0;
  let same = 0;
  for (const x of A) if (B.has(x)) same++;
  return (2 * same) / (A.size + B.size);
}

// 課名屬於哪些主題（沿用智慧助理的主題詞庫）
function topicsOf(name, topics) {
  const n = String(name || "").toLowerCase();
  return topics.filter(tp => [...tp.strong, ...tp.weak].some(w => n.includes(w.toLowerCase())));
}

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
export function findAlternatives(target, all, { selected = [], taken = null, topics = [], limit = 5 } = {}) {
  const usable = (all || []).filter(c =>
    c.id !== target.id &&
    (!target.semester || !c.semester || c.semester === target.semester) &&
    !selected.some(s => s.id === c.id) &&
    c.time?.length > 0 &&
    !hasTimeConflict(c, selected) &&
    ((target.category === "general" && c.category === "general") || isGraduate(c) === isGraduate(target)));   // 通識不分學制

  // 1. 同一門課的其他班
  const sameCourse = usable
    .filter(c => c.name === target.name)
    .sort((a, b) => Number(b.deptCode === target.deptCode) - Number(a.deptCode === target.deptCode))   // 同系所開的班排前面
    .slice(0, limit)
    .map(c => {
      const reasons = ["同一門課的另一班"];
      if (c.deptCode !== target.deptCode) reasons.push("不同開課單位，請確認能否選修");
      const known = t => t && t !== "未提供";   // 沒有教師資料時不比較
      if (known(c.teacher)) reasons.push(c.teacher === target.teacher ? "同一位老師" : `授課教師：${c.teacher}`);
      return { course: c, reasons };
    });

  // 2. 相似的課（必修課不能用別的課代替）
  const requiredOnly = target.type === "core";
  if (requiredOnly) return { sameCourse, similar: [], requiredOnly };

  const myTopics = topicsOf(target.name, topics);
  const picked = new Map();   // 同名的課只留一班
  for (const c of usable) {
    if (c.name === target.name || !sameKind(c, target)) continue;
    if (taken && taken(c)) continue;
    const shared = topicsOf(c.name, myTopics).length;
    const sim = nameSimilarity(target.name, c.name);
    const relevance = shared * 6 + Math.round(sim * 12);
    const sameDept = target.deptCode && c.deptCode === target.deptCode;
    // 通識課彼此都能互換；專業選修只推本系、課名相近的課
    if (target.category !== "general" && (relevance === 0 || !sameDeptFamily(c, target))) continue;

    const sameCredit = c.credit === target.credit;
    const score = relevance + (sameCredit ? 4 : 0) + (sameDept ? 2 : 0) + (c.grade === target.grade ? 1 : 0);
    const reasons = [];
    if (relevance > 0) reasons.push(shared ? "課程主題相近" : "課名相近");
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
