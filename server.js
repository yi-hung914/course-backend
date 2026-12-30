import dotenv from "dotenv";
import bcrypt from "bcrypt";
import prisma from "./prismaClient.js";
import { createApp } from "./app.js";
import { ensureAdminSetup } from "./admin.routes.js";
import { ensureFavoriteTable } from "./favorite.routes.js";
import { ensureTranscriptTable } from "./transcript.routes.js";
import { ensureCourseInfoTable } from "./lib/courseInfo.js";

dotenv.config();
const app = createApp({ prisma });
const PORT = Number(process.env.PORT || 3000);
const server = app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

ensureAdminSetup({ prisma, bcrypt }).catch(e => console.error("[admin] 初始化失敗：", e?.name));
ensureFavoriteTable(prisma).catch(e => console.error("[favorites] 建立資料表失敗：", e?.name));
ensureTranscriptTable(prisma).catch(e => console.error("[transcript] 建立資料表失敗：", e?.name));
ensureCourseInfoTable(prisma).catch(e => console.error("[course-info] 建立資料表失敗：", e?.name));

process.on("SIGINT", async () => {
  await prisma.$disconnect();
  server.close(() => process.exit(0));
});
