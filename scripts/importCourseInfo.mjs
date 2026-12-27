/**
 * 【新增】把 data/raw/<學期>/ 裡的課程查詢 Excel 的「課程摘要、課表備註」補進資料庫（CourseInfo 資料表）
 *
 *   node scripts/importCourseInfo.mjs           先檢查（不寫入），列出每學期能對應到幾門課
 *   node scripts/importCourseInfo.mjs --write   確認沒問題後，真的寫入
 *   node scripts/importCourseInfo.mjs --write 1152 1151   只處理指定學期
 *
 * 只會寫入 CourseInfo 資料表，不會改動課程、班別、課表等原本的資料。
 */
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { parseCourseWorkbook } from "../lib/courseImport.js";
import { extractCourseInfo, saveCourseInfo, parseLimits } from "../lib/courseInfo.js";

dotenv.config();
const args = process.argv.slice(2);
const write = args.includes("--write");
const only = args.filter(a => /^\d{4}$/.test(a));
const root = path.resolve("data/raw");

const prisma = new PrismaClient();
try {
  const semesters = fs.readdirSync(root).filter(d => /^\d{4}$/.test(d) && (!only.length || only.includes(d))).sort();
  if (!semesters.length) throw new Error("data/raw 底下找不到學期資料夾");
  console.log(write ? "【寫入模式】" : "【檢查模式】（不會寫入，確認沒問題後加上 --write）");
  let total = 0;
  for (const sem of semesters) {
    const file = fs.readdirSync(path.join(root, sem)).find(f => /\.xlsx?$/i.test(f));
    if (!file) { console.log(`${sem}：資料夾裡沒有 Excel，略過`); continue; }
    const parsed = parseCourseWorkbook(fs.readFileSync(path.join(root, sem, file)));
    if (parsed.detectedSemester && parsed.detectedSemester !== sem) {
      console.log(`${sem}：⚠️ 檔案裡的學期是 ${parsed.detectedSemester}，跟資料夾不同，略過`);
      continue;
    }
    const info = extractCourseInfo(parsed.rows, parsed.IDX.subjectCode, parsed.IDX.info);
    const codes = new Set((await prisma.course.findMany({ where: { semester: sem }, select: { code: true } })).map(c => c.code));
    const matched = [...info.keys()].filter(c => codes.has(c)).length;
    const withSummary = [...info.values()].filter(v => v.summary).length;
    const closed = [...info.values()].filter(v => !parseLimits(v.note).openToOthers).length;
    let msg = `${sem}：${file}｜系統課程 ${codes.size} 門｜有資料 ${info.size} 門（對應到 ${matched} 門）｜有摘要 ${withSummary}｜不開放外系 ${closed}`;
    if (write) msg += `｜已寫入 ${await saveCourseInfo(prisma, sem, info)} 筆`;
    console.log(msg);
    total += info.size;
  }
  console.log(write ? `完成，共寫入 ${total} 筆。` : `共 ${total} 筆可以寫入。`);
} catch (e) {
  console.error("失敗：", e?.message || e);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
