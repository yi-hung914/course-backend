// ===== 課程摘要與修課限制（後端 /api/course-info，資料來自課程查詢系統 Excel） =====
//   回傳 { 課號: { summary, note, nameEn, limit, openToOthers } }
//   同一學期只抓一次；讀取失敗不影響其他功能（當作沒有資料）
import { apiFetch } from "../api.js";

const cache = new Map();   // 學期 → Promise

export function loadCourseInfo(semester) {
  const sem = String(semester || "");
  if (!/^\d{4}$/.test(sem)) return Promise.resolve({});
  if (!cache.has(sem)) {
    const p = apiFetch(`/api/course-info?semester=${sem}`)
      .then(d => d.items || {})
      .catch(e => { cache.delete(sem); console.warn("讀取課程摘要失敗：", e); return {}; });
    cache.set(sem, p);
  }
  return cache.get(sem);
}

export function clearCourseInfoCache() { cache.clear(); }
