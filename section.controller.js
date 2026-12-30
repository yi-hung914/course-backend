import prisma from "./prismaClient.js";

function pickPaging(req) {
  const positive = (v, fallback) => {
    const n = Number(v);
    return Number.isSafeInteger(n) && n > 0 ? n : fallback;
  };
  const page = Math.min(positive(req.query.page, 1), 1000000);
  const pageSize = Math.min(positive(req.query.pageSize, 20), 100);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

// 現行 Excel 匯入以起訖節次表示，單節的 start 與 end 相同。
function isTimeConflict(a, b) {
  return a.day === b.day && a.start <= b.end && b.start <= a.end;
}

export function listSectionCards(req, res) {
  return querySectionCards(req, res, prisma);
}

export async function querySectionCards(req, res, prisma) {
  try {
    const userId = req.userId;
    const q = String(req.query.q || "").trim();
    const { page, pageSize, skip, take } = pickPaging(req);

    // 1) 先抓登入者已選的 sections（用來判斷 isSelected / isConflict）
    let selected = [];
    if (userId) {
      selected = await prisma.plannerItem.findMany({
        where: { userId },
        select: {
          sectionId: true,
          section: {
            select: {
              id: true,
              course: { select: { name: true } },
              schedules: { select: { day: true, start: true, end: true, location: true } }, // ✅
            },
          },
        },
      });
    }

    // 2) 查詢 sections（可選 q）
    const where = q
      ? {
          course: {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { teacher: { contains: q, mode: "insensitive" } },
            ],
          },
        }
      : undefined;

    const [total, rows] = await Promise.all([
      prisma.section.count({ where }),
      prisma.section.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take,
        select: {
          id: true,
          code: true,
          quota: true,
          location: true, // ✅ section.location
          createdAt: true,

          course: {
            select: {
              id: true,
              code: true,
              name: true,
              teacher: true,
              credits: true,
              required: true,
              department: true,
              grade: true,
            },
          },

          schedules: { select: { day: true, start: true, end: true, location: true } }, // ✅ schedule.location
          _count: { select: { plannerItems: true } },
        },
      }),
    ]);

    // 3) 組成前端課程卡（CourseCard）
    const items = rows.map((sec) => {
      const rawDept = sec.course.department;
      const cleanDept = String(rawDept ?? "").replace(/\s+/g, " ").trim();

      const requiredText =
        sec.course.required === true ? "必修" :
        sec.course.required === false ? "選修" :
        "未知";

      const enrolled = sec._count.plannerItems;
      const remaining = sec.quota - enrolled;

      const isSelected = userId
        ? selected.some((x) => x.sectionId === sec.id)
        : false;

      let isConflict = false;
      const conflictWithSet = new Set();

      if (userId && !isSelected) {
        for (const picked of selected) {
          const pickedName = picked.section?.course?.name || "(unknown)";
          const pickedSchedules = picked.section?.schedules || [];

          for (const s1 of sec.schedules) {
            for (const s2 of pickedSchedules) {
              if (isTimeConflict(s1, s2)) {
                isConflict = true;
                conflictWithSet.add(pickedName);
              }
            }
          }
        }
      }

      const conflictWith = Array.from(conflictWithSet);

      return {
        courseId: sec.course.id,
        sectionId: sec.id,
        courseCode: sec.course.code ?? null,
        sectionCode: sec.code,

        name: sec.course.name,
        credits: sec.course.credits,
        teacher: sec.course.teacher,

        required: sec.course.required ?? null,
        requiredText,

        department: cleanDept || null,
        departmentText: cleanDept || "未知",

        grade: sec.course.grade ?? null,

        // ✅ 關鍵：把 schedules 原樣回傳（內含 location）
        schedules: sec.schedules,

        // ✅ section 的摘要地點（你也可以前端用它做 fallback）
        location: sec.location ?? null,

        quota: sec.quota,
        enrolled,
        remaining,

        isSelected,
        isConflict,
        conflictWith,
        canAdd: !isSelected && !isConflict && remaining > 0,
      };
    });

    return res.json({
      ok: true,
      q,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
      items,
    });
  } catch (err) {
    console.error("[SECTION-CARDS]", err?.name);
    return res.status(500).json({
      ok: false,
      error: "INTERNAL_ERROR",
    });
  }
}
