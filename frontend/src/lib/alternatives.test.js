import test from "node:test";
import assert from "node:assert/strict";
import { findAlternatives, nameSimilarity } from "./alternatives.js";

const t = (day, ...session) => ({ day, session });
const mk = (id, name, extra = {}) => ({ id, name, code: "C" + id, credit: 2, teacher: "王老師", type: "elective", category: "general",
  deptCode: "GE", grade: "1", semester: "1152", time: [t(2, 3, 4)], ...extra });

test("同一門課的其他班：只留不衝堂的班", () => {
  const busy = mk("x", "統計學", { time: [t(2, 3, 4)] });
  const target = mk("a1", "國文", { time: [t(2, 3, 4)] });
  const all = [target, mk("a2", "國文", { time: [t(4, 6, 7)], teacher: "李老師" }), mk("a3", "國文", { time: [t(2, 4)] })];
  const r = findAlternatives(target, all, { selected: [busy] });
  assert.deepEqual(r.sameCourse.map(x => x.course.id), ["a2"]);
  assert.ok(r.sameCourse[0].reasons.includes("授課教師：李老師"));
});

test("相似的課：類別相同、排除衝堂與已修，課名相近排前面", () => {
  const busy = mk("x", "統計學");
  const target = mk("t", "Python程式設計");
  const all = [
    target,
    mk("s1", "網頁程式設計", { time: [t(5, 1, 2)] }),            // 課名相近
    mk("s2", "藝術欣賞", { time: [t(5, 3, 4)] }),               // 通識，可互換但排後面
    mk("s3", "資料程式設計", { time: [t(2, 3)] }),              // 衝堂
    mk("s4", "程式邏輯設計", { time: [t(1, 1)], type: "core" }), // 類別不同
    mk("s5", "網路程式設計", { time: [t(3, 1)] }),              // 已修過
  ];
  const r = findAlternatives(target, all, { selected: [busy], taken: c => c.id === "s5" });
  assert.deepEqual(r.similar.map(x => x.course.id), ["s1", "s2"]);
  assert.ok(r.similar[0].reasons.includes("課名相近"));
});

test("必修只找同一門課的其他班", () => {
  const target = mk("t", "資料庫管理", { type: "core", category: "major", deptCode: "IM" });
  const all = [target, mk("o", "資料庫實務", { type: "core", category: "major", deptCode: "IM", time: [t(1, 1)] })];
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")] });
  assert.equal(r.requiredOnly, true);
  assert.equal(r.similar.length, 0);
});

test("專業選修：只推本系課名相近的課；外系只列同名的班", () => {
  const im = { category: "major", deptCode: "22140", dept: "四年制資訊管理系" };
  const target = mk("t", "行銷管理", im);
  const all = [target,
    mk("a", "數位行銷", { ...im, time: [t(1, 2)] }),                                          // 本系、相近 → 推
    mk("b", "二技數位行銷", { ...im, deptCode: "22120", dept: "二年制資訊管理系", time: [t(1, 3)] }), // 同系二技、相近 → 推
    mk("c", "網路行銷", { category: "major", deptCode: "21140", dept: "四年制健康事業管理系", time: [t(1, 4)] }), // 外系 → 不推
    mk("d", "資料庫管理", { ...im, time: [t(1, 5)] }),                                         // 本系但不相近（只有「管理」）→ 依相似度
    mk("e", "行銷管理", { category: "major", deptCode: "21140", dept: "四年制健康事業管理系", time: [t(1, 6)] }), // 外系同名 → 同一門課
  ];
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")] });
  assert.ok(r.similar.every(x => x.course.deptCode.startsWith("221")));
  assert.ok(!r.similar.some(x => x.course.id === "c"));
  assert.ok(r.similar.some(x => x.course.id === "a") && r.similar.some(x => x.course.id === "b"));
  assert.deepEqual(r.sameCourse.map(x => x.course.id), ["e"]);
  assert.ok(r.similar[0].reasons.includes("本系開課"));
});

test("大學部只推大學部，研究所只推研究所", () => {
  const ug = { category: "major", deptCode: "22140", dept: "四年制資訊管理系" };
  const gr = { category: "major", deptCode: "22160", dept: "資訊管理系碩士班" };
  const target = mk("t", "資料探勘", ug);
  const all = [target,
    mk("g1", "資料探勘", { ...gr, time: [t(1, 1)] }),       // 碩士班同名 → 不列
    mk("g2", "資料探勘研究", { ...gr, time: [t(1, 2)] }),   // 碩士班相近 → 不列
    mk("u1", "資料探勘實務", { ...ug, time: [t(1, 3)] }),   // 大學部相近 → 列
  ];
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")] });
  assert.equal(r.sameCourse.length, 0);
  assert.deepEqual(r.similar.map(x => x.course.id), ["u1"]);
  const r2 = findAlternatives({ ...all[1], id: "gt" }, all, { selected: [mk("x", "統計學")] });
  assert.deepEqual(r2.sameCourse.map(x => x.course.id), ["g1"]);
});

test("課名相似度：去掉概論等常見詞", () => {
  assert.equal(nameSimilarity("心理學概論", "經濟學概論"), 0);
  assert.ok(nameSimilarity("資料庫管理", "資料庫系統") > 0.3);
});

test("沒有教師資料時，不顯示「同一位老師」", () => {
  const target = mk("a1", "休閒與生活", { teacher: "未提供" });
  const r = findAlternatives(target, [target, mk("a2", "休閒與生活", { teacher: "未提供", time: [t(1, 3, 4)] })], { selected: [mk("x", "程式設計")] });
  assert.deepEqual(r.sameCourse[0].reasons, ["同一門課的另一班"]);
});

test("同名課程：同系所開的班排前面，外系開的班提醒確認", () => {
  const target = mk("a1", "會計學", { deptCode: "IM" });
  const all = [target, mk("o1", "會計學", { deptCode: "HM", time: [t(1, 1)] }), mk("o2", "會計學", { deptCode: "IM", time: [t(1, 2)] })];
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")] });
  assert.deepEqual(r.sameCourse.map(x => x.course.id), ["o2", "o1"]);
  assert.ok(r.sameCourse[1].reasons.includes("不同開課單位，請確認能否選修"));
});

test("很多課名都有的字（例如「健康照護」）不算相似", () => {
  const im = { category: "major", deptCode: "22140", dept: "四年制資訊管理系" };
  const target = mk("t", "健康照護物聯網導論", im);
  const fillers = Array.from({ length: 60 }, (_, i) => mk("f" + i, `健康照護主題${"甲乙丙丁戊己庚辛壬癸".at(i % 10)}${"子丑寅卯辰巳午未申酉戌亥".at(Math.floor(i / 10))}`, { category: "major", deptCode: "99940", dept: "其他系", time: [t(6, 1)] }));
  const all = [target, ...fillers,
    mk("m", "健康照護行銷管理學", { ...im, time: [t(1, 1)] }),   // 只有「健康照護」相同 → 不推
    mk("n", "物聯網應用實作", { ...im, time: [t(1, 2)] }),       // 「物聯網」相同 → 推
  ];
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")] });
  assert.deepEqual(r.similar.map(x => x.course.id), ["n"]);
});

test("課名不像但課程內容相近，也會推薦", () => {
  const im = { category: "major", deptCode: "22140", dept: "四年制資訊管理系" };
  const target = mk("t", "Python入門", im);
  const all = [target, mk("d", "資料科學導論", { ...im, time: [t(1, 1)] }), mk("e", "會計學原理", { ...im, time: [t(1, 2)] })];
  const info = {
    Ct: { summary: "學習 Python 程式語言，進行資料分析與視覺化，撰寫爬蟲程式" },
    Cd: { summary: "以 Python 進行資料分析、資料視覺化與機器學習" },
    Ce: { summary: "介紹會計循環、財務報表與借貸原則" },
  };
  const r = findAlternatives(target, all, { selected: [mk("x", "統計學")], info });
  assert.deepEqual(r.similar.map(x => x.course.id), ["d"]);
  assert.ok(r.similar[0].reasons.includes("課程內容相近"));
});

test("外系開的專業課：修課限制沒開放外系就不推；有開放的會標示", () => {
  const im = { category: "major", deptCode: "22140", dept: "四年制資訊管理系", type: "core" };
  const target = mk("t", "統計學", im);
  const hm = { category: "major", deptCode: "21140", dept: "四年制健康事業管理系", type: "core" };
  const all = [target, mk("a", "統計學", { ...hm, time: [t(1, 1)] }), mk("b", "統計學", { ...hm, time: [t(1, 2)] })];
  const info = { Ca: { limit: "本系四技一般生", openToOthers: false }, Cb: { limit: "本系四技一般生、外系四技一般生", openToOthers: true } };
  const r = findAlternatives(target, all, { selected: [mk("x", "會計")], info });
  assert.deepEqual(r.sameCourse.map(x => x.course.id), ["b"]);
  assert.ok(r.sameCourse[0].reasons.includes("外系開課，修課限制有開放外系"));
});
