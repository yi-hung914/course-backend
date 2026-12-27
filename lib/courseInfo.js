/* =========================================================
   【新增】課程摘要與修課限制
   - 來源：課程查詢系統 Excel 的「課程中文摘要」「課表備註」「科目英文名稱」欄位
   - 另外存在 CourseInfo 資料表（學期 + 課號），不改動原本的 Course 資料表
     伺服器啟動時自動建立，不用跑 prisma migrate
   - 管理者後台匯入 Excel 時會一起更新；舊學期可以用 scripts/importCourseInfo.mjs 補進來

   GET /api/course-info?semester=1152            整學期的摘要與修課限制
   GET /api/course-info?semester=1152&code=...   單一門課
========================================================= */
import { Router } from "express";

const OPTIONAL_COLUMNS = { summary: "課程中文摘要", note: "課表備註", nameEn: "科目英文名稱" };
const MAX_SUMMARY = 1500, MAX_NOTE = 600, MAX_NAME_EN = 200;

// 備註裡的「修課限制：本系四技一般生、外系二技一般生、跨校」→ 限制文字，以及外系學生能不能選
export function parseLimits(note) {
  const m = String(note || "").match(/修課限制[:：]\s*([^\n]*)/);
  const text = m ? m[1].replace(/[。；;]\s*$/, "").trim() : "";
  return { text, openToOthers: !text || /外系|外所|跨校|跨域/.test(text) };
}

// Excel 欄位位置（選用欄位：舊檔案沒有也不會失敗）
export function infoColumns(header) {
  const IDX = {};
  for (const [key, name] of Object.entries(OPTIONAL_COLUMNS)) IDX[key] = header.indexOf(name);
  return IDX;
}

// rows = Excel 表頭以下的每一列；codeIdx = 「科目代碼(新碼全碼)」欄位
//   同一門課有好幾列（每個上課時段一列）時，取第一個有內容的值
export function extractCourseInfo(rows, codeIdx, IDX) {
  const get = (r, i) => (i >= 0 && r?.[i] != null ? String(r[i]).trim() : "");
  const map = new Map();
  for (const r of rows || []) {
    const code = get(r, codeIdx);
    if (!code) continue;
    const old = map.get(code) || { summary: "", note: "", nameEn: "" };
    map.set(code, {
      summary: old.summary || get(r, IDX.summary).slice(0, MAX_SUMMARY),
      note: old.note || get(r, IDX.note).slice(0, MAX_NOTE),
      nameEn: old.nameEn || get(r, IDX.nameEn).slice(0, MAX_NAME_EN),
    });
  }
  for (const [code, v] of map) if (!v.summary && !v.note && !v.nameEn) map.delete(code);
  return map;
}

export async function ensureCourseInfoTable(prisma) {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "CourseInfo" (
      "semester"  TEXT NOT NULL,
      "code"      TEXT NOT NULL,
      "summary"   TEXT NOT NULL DEFAULT '',
      "note"      TEXT NOT NULL DEFAULT '',
      "nameEn"    TEXT NOT NULL DEFAULT '',
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY ("semester", "code")
    )`);
}

// 學期 → { at, items }（讀取很頻繁、內容只在匯入時變動）
//   最多暫存 10 分鐘：用 scripts/importCourseInfo.mjs 在別台電腦補資料時，線上伺服器也會在 10 分鐘內讀到新資料
//   查不到資料（0 筆）不暫存，補完資料馬上就看得到
const cache = new Map();
const CACHE_MS = 10 * 60 * 1000;

// 用 Excel 的內容「取代」這個學期的摘要資料（一個交易內完成）
export async function saveCourseInfo(prisma, semester, infoMap) {
  await ensureCourseInfoTable(prisma);
  const entries = [...infoMap.entries()];
  const ops = [prisma.$executeRawUnsafe(`DELETE FROM "CourseInfo" WHERE "semester" = $1`, semester)];
  for (let i = 0; i < entries.length; i += 300) {
    const chunk = entries.slice(i, i + 300);
    const values = chunk.map((_, k) => `($${k * 5 + 1}, $${k * 5 + 2}, $${k * 5 + 3}, $${k * 5 + 4}, $${k * 5 + 5})`).join(", ");
    const params = chunk.flatMap(([code, v]) => [semester, code, v.summary, v.note, v.nameEn]);
    ops.push(prisma.$executeRawUnsafe(`INSERT INTO "CourseInfo" ("semester", "code", "summary", "note", "nameEn") VALUES ${values}`, ...params));
  }
  await prisma.$transaction(ops);
  cache.delete(semester);
  return entries.length;
}

async function loadSemester(prisma, semester) {
  const hit = cache.get(semester);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.items;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT "code", "summary", "note", "nameEn" FROM "CourseInfo" WHERE "semester" = $1`, semester);
  const items = {};
  for (const r of rows) {
    const lim = parseLimits(r.note);
    items[r.code] = { summary: r.summary, note: r.note, nameEn: r.nameEn, limit: lim.text, openToOthers: lim.openToOthers };
  }
  if (rows.length) cache.set(semester, { at: Date.now(), items });
  return items;
}

export function createCourseInfoRouter({ prisma }) {
  const router = Router();
  router.get("/", async (req, res) => {
    const semester = String(req.query.semester || "").trim();
    if (!/^\d{4}$/.test(semester)) return res.status(400).json({ ok: false, message: "請指定學期，例如 semester=1152" });
    try {
      const items = await loadSemester(prisma, semester);
      const code = String(req.query.code || "").trim();
      res.set("Cache-Control", Object.keys(items).length ? "public, max-age=300" : "no-store");   // 沒資料時不讓瀏覽器暫存
      if (code) return res.json({ ok: true, semester, item: items[code] || null });
      res.json({ ok: true, semester, count: Object.keys(items).length, items });
    } catch (e) {
      console.error("[course-info]", e?.message || e);
      res.status(500).json({ ok: false, message: "讀取課程摘要失敗" });
    }
  });
  return router;
}
