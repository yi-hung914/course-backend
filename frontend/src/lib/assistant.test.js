// 智慧助理：上傳修課紀錄後，已拿到學分的課不會被推薦（node --test 執行）
import test from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage ??= { getItem: () => "", setItem() {}, removeItem() {} };
globalThis.location ??= { hostname: "example.com" };

const mk = (code, name, credits, type, [day, start, end]) => ({ id: code, code, name, credits, required: false, type,
  department: "22140", grade: 3, semester: "1151", teacher: "王", sections: [{ schedules: [{ day, start, end }] }] });
const COURSES = [
  mk("221400125012A0", "人工智慧程式設計", 3, "core", [3, 2, 4]),
  mk("221400999013A0", "資料庫管理", 3, "core", [3, 6, 8]),
  mk("21140106101221", "職場英文", 2, "general", [1, 5, 6]),
  mk("21140777701221", "英文寫作", 2, "general", [2, 5, 6]),
];
globalThis.fetch = async () => ({ ok: true, text: async () => JSON.stringify({ ok: true, total: COURSES.length, totalPages: 1, page: 1, items: COURSES }) });
const { asAnswer } = await import("./assistant.js");

const records = [
  { year: "114", term: "1", req: "必", code: "22140012501", name: "人工智慧程式設計", credits: 3, score: "98", category: "專業" },
  { year: "114", term: "1", req: "選", code: "22140099901", name: "資料庫管理", credits: 3, score: "45", category: "專業" },
];
const ctx = recs => ({ semester: "1151", depts: [], selected: [], records: recs });

test("興趣推薦排除已拿到學分的課，不及格的課照樣推薦", async () => {
  const before = await asAnswer("想加強程式能力", ctx([]));
  const after = await asAnswer("想加強程式能力", ctx(records));
  assert.ok(before.top.some(x => x.course.name === "人工智慧程式設計"));
  assert.ok(!after.top.some(x => x.course.name === "人工智慧程式設計"));
  assert.ok(after.top.some(x => x.course.name === "資料庫管理"));
  assert.ok(after.tags.includes("已排除你修過的 1 門課"));
});

test("沒有修課紀錄時結果不變", async () => {
  const r = await asAnswer("程式", ctx(undefined));
  assert.equal(r.top.length, 2);
  assert.ok(!r.tags.some(t => t.includes("排除")));
});
