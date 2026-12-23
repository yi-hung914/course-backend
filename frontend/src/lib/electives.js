import { DEPT_MAP, deptLabel } from "../data/departments.js";
import { isPassed, isScore } from "./transcript.js";

export const TARGET = 19;

// 同系不同學制合併，例如資訊管理系四技與碩士班。
function department(code) {
  if (!Object.hasOwn(DEPT_MAP, code)) return "";
  const label = deptLabel(code).replace(/^進修部/, "");
  return label.match(/^.+?系/)?.[0] || label;
}
// 四系日間部四技共同必修。保留原科系值，讓既有選擇對應日間部四技。
const sharedPrograms = ["21140", "22140", "23140", "25140"];
const sharedHomes = new Set(sharedPrograms.map(department));
const programHomes = new Map();
for (const code of Object.keys(DEPT_MAP)) {
  const home = department(code);
  const key = sharedHomes.has(home) && !sharedPrograms.includes(code) ? DEPT_MAP[code] : home;
  programHomes.set(key, home);
}
export const departments = [...programHomes.keys()];
export const programLabel = key => sharedHomes.has(key) ? key + "（日間部四技）" : key;

function isHealthTech(c) {
  const code = String(c.code || "").trim().toUpperCase();
  return /^[A-Z0-9]{5}1621\d{2}(?:[A-Z0-9]{3})?$/.test(code)
    || String(c.name || "").replace(/\s/g, "") === "健康科技導論";
}

function offering(c) {
  if (c.deptCode) return department(c.deptCode);
  const code = String(c.code || "").trim().toUpperCase();
  return /^[A-Z0-9]{5}\d{6}(?:[A-Z0-9]{3})?$/.test(code) ? department(code.slice(0,5)) : "";
}

export function electiveSummary(program, records, selected) {
  const home = programHomes.get(program) || program;
  const bucket = () => ({ earned: 0, planned: 0, items: [] });
  const result = { inside: bucket(), outside: bucket(), unknown: bucket(), pending: bucket() };
  function add(c, planned) {
    const credit = Number(planned ? c.credit : c.credits);
    if (!Number.isFinite(credit) || credit <= 0) return;
    const general = c.category === (planned ? "general" : "通識");
    const major = c.category === (planned ? "major" : "專業");
    const dept = offering(c);
    const elective = planned ? c.type === "elective" : c.req === "選";
    const required = planned ? c.type === "core" : c.req === "必";
    // 共同課依學生學制認定，不能單看開課單位或成績單標記。
    const healthTech = isHealthTech(c);
    if (healthTech && sharedHomes.has(program)) return;
    const externalRequired = healthTech || (program === "資訊管理系" && required && major && dept && dept !== home);
    if (!elective && !externalRequired) return;
    const score = String(c.score ?? "").trim();
    let group;
    if (!planned && (!isScore(score) || Number(score) > 100)) group = result.pending;
    else if (externalRequired || general) group = result.outside;
    else if (!major || !dept) group = result.unknown;
    else group = dept === home ? result.inside : result.outside;
    group[planned ? "planned" : "earned"] += credit;
    group.items.push({ name: c.name || c.code, credit, planned,
      label: externalRequired ? (dept || "跨系課程") + "・外系必修" : general ? "通識" : !major ? "其他" : dept || "系所不明" });
  }
  for (const r of records) if (isPassed(r)) add(r, false);
  for (const c of selected) add(c, true);
  return result;
}
