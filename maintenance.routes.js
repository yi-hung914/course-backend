import { Router } from "express";
import { fail } from "./lib/http.js";

async function migrateCourseData() {
  const { default: migration } = await import("./scripts/migrate_raw_to_course.cjs");
  await migration.run();
}

function requireImportSecret(req, res, next) {
  const secret = process.env.IMPORT_SECRET || "";
  const got = req.headers["x-import-secret"] || "";
  if (!secret || got !== secret) {
    return res.status(401).json({ ok: false, message: "UNAUTHORIZED_IMPORT" });
  }
  next();
}

export function registerDatabaseInfo(app) {
  app.get("/api/admin/debug-db", requireImportSecret, (req, res) => {
    try {
      const url = process.env.DATABASE_URL || "";
      // 只回傳 host / db，不回傳帳密
      const m = url.match(/@([^:/]+).*\/([^?]+)/);
      const host = m?.[1] || null;
      const db = m?.[2] || null;

      res.json({ ok: true, host, db });
    } catch (e) {
      return fail(res, 500, "SERVER_ERROR");
    }
  });
}

export function createMaintenanceRouter({ prisma, migrateCourse = migrateCourseData }) {
  const router = Router();

  router.post("/api/admin/import/raw-courses", requireImportSecret, async (req, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      if (!items.length) return res.status(400).json({ ok: false, message: "EMPTY_ITEMS" });

      const created = await prisma.rawCourse.createMany({ data: items, skipDuplicates: true });
      res.json({ ok: true, inserted: created.count });
    } catch (e) {
      console.error("[maintenance]", e?.name);
      return fail(res, 500, "IMPORT_FAILED");
    }
  });

  router.get("/api/admin/debug-sample-raw", requireImportSecret, async (req, res) => {
    try {
      const one = await prisma.rawCourse.findFirst({
        orderBy: { createdAt: "desc" },
      });
      res.json({ ok: true, one });
    } catch (e) {
      console.error("[maintenance]", e?.name);
      return fail(res, 500, e.message);
    }
  });

  router.post("/api/admin/clear/raw-courses", requireImportSecret, async (req, res) => {
    try {
      const r = await prisma.rawCourse.deleteMany({});
      res.json({ ok: true, deleted: r.count });
    } catch (e) {
      console.error("[maintenance]", e?.name);
      return fail(res, 500, "CLEAR_FAILED");
    }
  });

  router.post("/api/admin/migrate-course", requireImportSecret, async (req, res) => {
    try {
      await migrateCourse();
      res.json({ ok: true });
    } catch (e) {
      console.error("[maintenance]", e?.name);
      return fail(res, 500, "MIGRATE_COURSE_FAILED");
    }
  });

  // 保留舊上傳器的完成通知。這個端點不執行資料轉換。
  router.post("/api/admin/migrate", requireImportSecret, (req, res) => {
    res.json({ ok: true });
  });

  router.get("/api/admin/debug-counts", requireImportSecret, async (req, res) => {
    try {
      const raw = await prisma.rawCourse.count();
      const course = await prisma.course.count();
      const section = await prisma.section.count();
      const schedule = await prisma.schedule.count();
      res.json({ ok: true, raw, course, section, schedule });
    } catch (e) {
      console.error("[maintenance]", e?.name);
      return fail(res, 500, "SERVER_ERROR");
    }
  });

  router.get("/api/raw-courses", async (req, res) => {
    try {
      const items = await prisma.course.findMany({ take: 50 });
      res.json({ ok: true, items });
    } catch (e) {
      console.error("[maintenance]", e?.name);
      return fail(res, 500, "SERVER_ERROR");
    }
  });
  return router;
}
