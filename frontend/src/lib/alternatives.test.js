import test from "node:test";
import assert from "node:assert/strict";
import { findAlternatives, nameSimilarity } from "./alternatives.js";

const t = (day, ...session) => ({ day, session });
const mk = (id, name, extra = {}) => ({ id, name, code: "C" + id, credit: 2, teacher: "王老師", type: "elective", category: "general",
  deptCode: "GE", grade: "1", semester: "1152", time: [t(2, 3, 4)], ...extra });
const topics = [{ name: "程式設計", alias: [], strong: ["程式", "python"], weak: ["資料"] }];

test("同一門課的其他班：只留不衝堂的班", () => {
  const busy = mk("x", "統計學", { time: [t(2, 3, 4)] });
  const target = mk("a1", "國文", { time: [t(2, 3, 4)] });
  const all = [target, mk("a2", "國文", { time: [t(4, 6, 7)], teacher: "李老師" }), mk("a3", "國文", { time: [t(2, 4)] })];
  const r = findAlternatives(target, all, { selected: [busy], topics });
  assert.deepEqual(r.sameCourse.map(x => x.course.id), ["a2"]);
  assert.ok(r.sameCourse[0].reasons.includes("授課教師：李老師"));
});

test("相似的課：類別相同、排除衝堂與已修，主題相近排前面", () => {
  const busy = mk("x", "統計學");
  const target = mk("t", "Python 程式入門");
  const all = [
    target,
    mk("s1", "程式設計與生活", { time: [t(5, 1, 2)] }),          // 主題相近
    mk("s2", "藝術欣賞", { time: [t(5, 3, 4)] }),               // 通識，可互換但排後面
    mk("s3", "資料程式分析", { time: [t(2, 3)] }),              // 衝堂
    mk("s4", "程式邏輯", { time: [t(1, 1)], type: "core" }),     // 類別不同
    mk("s5", "網頁程式", { time: [t(3, 1)] }),                  // 已修過
  ];
  const r = findAlternatives(target, all, { selected: [busy], topics, taken: c => c.id === "s5" });
  assert.deepEqual(r.similar.map(x => x.course.id), ["s1", "s2"]);
  assert.ok(r.similar[0].reasons.includes("課程主題相近"));
});

test("必修只找同一門課的其他班", () => {
  const target = mk("t", "資料庫管理", { type: "core", category: "major", deptCode: "IM" });
  const all = [target, mk("o", "資料庫實務", { type: "core", category: "major", deptCode: "IM", time: [t(1, 1)] })];
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")], topics });
  assert.equal(r.requiredOnly, true);
  assert.equal(r.similar.length, 0);
});

test("專業選修：無關又不同系的課不推", () => {
  const target = mk("t", "行銷管理", { category: "major", deptCode: "IM" });
  const all = [target, mk("o", "解剖學", { category: "major", deptCode: "NU", time: [t(1, 1)] }),
    mk("p", "數位行銷", { category: "major", deptCode: "HM", time: [t(1, 2)] })];
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")], topics });
  assert.deepEqual(r.similar.map(x => x.course.id), ["p"]);
});

test("課名相似度：去掉概論等常見詞", () => {
  assert.equal(nameSimilarity("心理學概論", "經濟學概論"), 0);
  assert.ok(nameSimilarity("資料庫管理", "資料庫系統") > 0.3);
});

test("沒有教師資料時，不顯示「同一位老師」", () => {
  const target = mk("a1", "休閒與生活", { teacher: "未提供" });
  const r = findAlternatives(target, [target, mk("a2", "休閒與生活", { teacher: "未提供", time: [t(1, 3, 4)] })], { selected: [mk("x", "程式設計")], topics });
  assert.deepEqual(r.sameCourse[0].reasons, ["同一門課的另一班"]);
});

test("同名課程：同系所開的班排前面，外系開的班提醒確認", () => {
  const target = mk("a1", "會計學", { deptCode: "IM" });
  const all = [target, mk("o1", "會計學", { deptCode: "HM", time: [t(1, 1)] }), mk("o2", "會計學", { deptCode: "IM", time: [t(1, 2)] })];
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")], topics });
  assert.deepEqual(r.sameCourse.map(x => x.course.id), ["o2", "o1"]);
  assert.ok(r.sameCourse[1].reasons.includes("不同開課單位，請確認能否選修"));
});
