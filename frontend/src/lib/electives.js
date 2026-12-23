import { DEPT_MAP, deptLabel } from "../data/departments.js";
import { isPassed, isScore } from "./transcript.js";

export const TARGET = 19;

// 同系不同學制合併，例如資訊管理系四技與碩士班。
function department(code) {
  if (!Object.hasOwn(DEPT_MAP, code)) return "";
  const label = deptLabel(code).replace(/^進修部/, "");
  return label.match(/^.+?系/)?.[0] || label;
}
export const departments = [...new Set(Object.keys(DEPT_MAP).map(department))];

function offering(c) {
  if (c.deptCode) return department(c.deptCode);
  const code = String(c.code || "").trim().toUpperCase();
  return /^[A-Z0-9]{5}\d{6}(?:[A-Z0-9]{3})?$/.test(code) ? department(code.slice(0,5)) : "";
}

export function electiveSummary(home, records, selected) {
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
    // 只調整資管系畢業進度，不改動成績單的原始必選修。
    const externalRequired = home === "資訊管理系" && required && major && dept && dept !== home;
    if (!elective && !externalRequired) return;
    const score = String(c.score ?? "").trim();
    let group;
    if (!planned && (!isScore(score) || Number(score) > 100)) group = result.pending;
    else if (general) group = result.outside;
    else if (!major || !dept) group = result.unknown;
    else group = dept === home ? result.inside : result.outside;
    group[planned ? "planned" : "earned"] += credit;
    group.items.push({ name: c.name || c.code, credit, planned,
      label: externalRequired ? dept + "・外系必修" : general ? "通識" : !major ? "其他" : dept || "系所不明" });
  }
  for (const r of records) if (isPassed(r)) add(r, false);
  for (const c of selected) add(c, true);
  return result;
}
