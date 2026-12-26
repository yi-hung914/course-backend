import { hasTimeConflict, subjectCode, normalizeCourseFromApi } from "./course.js";
import { electiveSummary, TARGET } from "./electives.js";
import { isPassed, isScore } from "./transcript.js";

export async function fetchSlots(request, semester, day, start, end, signal) {
  const q = new URLSearchParams({ day, period: Array.from({length:end-start+1}, (_,i)=>start+i).join(","), pageSize:200 });
  if (semester) q.set("semester", semester);
  const courses = [];
  let page = 1;
  while (true) {
    const data = await request("/api/courses?" + q + "&page=" + page, {signal});
    courses.push(...data.items.map(normalizeCourseFromApi));
    if (page >= (data.totalPages || 1)) return courses;
    page++;
  }
}

function completed(r, c) {
  const code = String(r.code || "").trim().toUpperCase();
  const full = String(c.code || "").toUpperCase();
  return (code.length >= 7 && (full === code || (code.length === 11 && full.startsWith(code)))) ||
    (code && subjectCode(code) === subjectCode(full) && r.name === c.name);
}

// 修課紀錄裡「已經拿到學分」的課 → 回傳判斷函式（智慧助理和空堂找課用同一套比對規則）
//   沒有修課紀錄時回傳 null，代表不用排除
export function takenChecker(records) {
  const passed = (records || []).filter(r => isScore(String(r.score ?? "").trim()) && isPassed(r));
  return passed.length ? c => passed.some(r => completed(r, c)) : null;
}

export function slotOptions(courses, { day, start, end, selected, records, homeDept }) {
  const passed = records.filter(r => isScore(String(r.score ?? "").trim()) && isPassed(r));
  const totals = electiveSummary(homeDept, records, selected);
  const options = [];
  for (const c of courses) {
    if (selected.some(s => s.id === c.id)) continue;
    const within = n => n >= start && n <= end;
    if (!c.time.some(t => t.day === day && t.session.some(within))) continue;
    const fits = c.time.every(t => t.day === day && t.session.every(within));
    const conflict = hasTimeConflict(c,selected);
    const done = passed.some(r => completed(r,c));
    const groups = homeDept && electiveSummary(homeDept, [], [c]);
    const group = groups && ["inside","outside"].find(key => groups[key].items.length);
    const needed = group && homeDept === "資訊管理系" && !done && !conflict
      ? Math.max(0,TARGET - totals[group].earned - totals[group].planned) : 0;
    options.push({ c, fits, conflict, done, group, needed });
  }
  return options.sort((a,b) => b.needed-a.needed || Number(b.fits)-Number(a.fits));
}
