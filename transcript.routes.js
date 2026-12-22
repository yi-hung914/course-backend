/* =========================================================
   【新增】修課紀錄（上傳歷年成績截圖 → 辨識 → 記錄已修學分）
   - 每個帳號一筆，課程清單用 JSON 存（資料量小，一次讀寫整份最簡單）
   - 截圖的文字辨識在瀏覽器做（Tesseract.js），後端只負責存檔和比對課程資料

   GET  /api/transcript          讀取我的修課紀錄
   PUT  /api/transcript          儲存整份修課紀錄 { items: [...] }
   POST /api/transcript/lookup   用課號查課程資料 { items: [{ code: "22140012501", semester: "1141" }] }
                                 成績單的課號 = 資料庫課號的前 11 碼（資料庫多了年級和班別）
========================================================= */
import { Router } from "express";
import { requireAuth } from "./admin.routes.js";

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const MAX_ITEMS = 400;
const str = (v, max) => String(v ?? "").trim().slice(0, max);

// 整理前端送來的一筆課程，擋掉奇怪的值
function cleanItem(x) {
  const credits = Number(x?.credits);
  const req = str(x?.req, 1);
  const category = str(x?.category, 4);
  return {
    year: str(x?.year, 4).replace(/\D/g, ""),
    term: str(x?.term, 1).replace(/[^123]/g, ""),
    req: req === "必" || req === "選" ? req : "",
    note: str(x?.note, 10),   // 課別註記（例如抵免、重修）
    code: str(x?.code, 20),
    name: str(x?.name, 60),
    credits: Number.isFinite(credits) ? Math.max(0, Math.min(20, credits)) : 0,
    score: str(x?.score, 10),
    category: ["專業", "通識", "其他"].includes(category) ? category : "專業",
  };
}

export function createTranscriptRouter({ prisma }) {
  const router = Router();
  router.use(requireAuth);

  router.get("/", wrap(async (req, res) => {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "items", "updatedAt" FROM "TranscriptRecord" WHERE "userId" = $1`, req.userId);
    res.json({ ok: true, items: rows[0]?.items || [], updatedAt: rows[0]?.updatedAt || null });
  }));

  router.put("/", wrap(async (req, res) => {
    const raw = req.body?.items;
    if (!Array.isArray(raw)) return res.status(400).json({ ok: false, message: "items 必須是陣列" });
    if (raw.length > MAX_ITEMS) return res.status(400).json({ ok: false, message: `最多 ${MAX_ITEMS} 門課` });
    const items = raw.map(cleanItem).filter(x => x.name || x.code);

    await prisma.$executeRawUnsafe(
      `INSERT INTO "TranscriptRecord" ("userId", "items", "updatedAt") VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT ("userId") DO UPDATE SET "items" = EXCLUDED."items", "updatedAt" = CURRENT_TIMESTAMP`,
      req.userId, JSON.stringify(items));
    res.json({ ok: true, saved: items.length });
  }));

  // 用課號找課程：回傳名稱、學分、必選修、通識或專業
  //   body: { items: [{ code: "22140012501", semester: "1141" }, ...] }
  //   優先用「成績單上那個學期」的課程資料比對；那學期沒有這門課，才用其他學期（最新的）
  //   （舊格式 { codes: [...] } 也可以，會直接用最新學期）
  router.post("/lookup", wrap(async (req, res) => {
    const raw = Array.isArray(req.body?.items) ? req.body.items
      : (Array.isArray(req.body?.codes) ? req.body.codes.map(code => ({ code })) : []);
    const wanted = raw
      .map(x => ({ code: String(x?.code || "").replace(/\D/g, ""), semester: String(x?.semester || "").replace(/\D/g, "").slice(0, 4) }))
      .filter(x => x.code.length >= 7 && x.code.length <= 14)
      .slice(0, MAX_ITEMS);
    const codes = [...new Set(wanted.map(x => x.code))];
    if (codes.length === 0) return res.json({ ok: true, items: {} });

    const courses = await prisma.course.findMany({
      where: { OR: codes.map(code => ({ code: { startsWith: code } })) },
      select: { code: true, name: true, credits: true, required: true, type: true, department: true, semester: true },
      orderBy: { semester: "desc" },
    });

    // 回傳的 key：「課號@學期」，例如 22140012501@1141
    const items = {};
    for (const { code, semester } of wanted) {
      const same = courses.filter(x => String(x.code || "").startsWith(code));
      const c = same.find(x => semester && x.semester === semester) || same[0];
      if (c) {
        items[`${code}@${semester}`] = {
          name: c.name, credits: c.credits, required: c.required,
          category: c.type === "general" ? "通識" : "專業", department: c.department,
          semester: c.semester, sameSemester: !!semester && c.semester === semester,
        };
      }
    }
    res.json({ ok: true, items });
  }));

  router.use((err, req, res, next) => {
    console.error("[transcript]", err);
    res.status(500).json({ ok: false, message: "修課紀錄發生錯誤，請稍後再試" });
  });

  return router;
}

// 啟動時確保資料表存在（雲端資料庫不用另外手動跑 migration）
export async function ensureTranscriptTable(prisma) {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "TranscriptRecord" (
      "userId"    TEXT         NOT NULL,
      "items"     JSONB        NOT NULL DEFAULT '[]'::jsonb,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "TranscriptRecord_pkey" PRIMARY KEY ("userId")
    )`);
}
