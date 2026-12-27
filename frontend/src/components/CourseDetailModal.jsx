// 課程詳細資料彈窗（點旁邊灰色區域也會關閉）
import React, { useEffect, useState } from "react";
import { useApp } from "../AppContext.jsx";
import { subjectCode, courseTypeLabel, formatCourseTime, semesterLabel } from "../lib/course.js";
import { loadCourseInfo } from "../lib/courseInfo.js";

export default function CourseDetailModal() {
  const { detailCourse: c, setDetailCourse, semester } = useApp();
  const [info, setInfo] = useState(undefined);   // undefined = 讀取中；null = 沒有資料
  const sem = c ? (c.semester || semester) : "";

  // 【新增】課程摘要與修課限制（來自課程查詢系統 Excel）
  useEffect(() => {
    if (!c) return;
    let alive = true;
    setInfo(undefined);
    loadCourseInfo(sem).then(items => { if (alive) setInfo(items[c.code] || null); });
    return () => { alive = false; };
  }, [c?.code, sem]);

  if (!c) return null;
  const close = () => setDetailCourse(null);
  const summary = info?.summary || c.desc || "";
  return (
    <div id="course-detail-modal" className="modal" style={{ display: "flex" }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal-content">
        <span className="close-modal" onClick={close}>&times;</span>
        <h3>{subjectCode(c.code)} {c.name}</h3>
        <div>
          <p><strong>課程名稱：</strong>{c.name}{info?.nameEn ? `（${info.nameEn}）` : ""}</p>
          <p><strong>完整課程代碼：</strong>{c.code}</p>
          <p><strong>學分數：</strong>{c.credit}</p>
          <p><strong>課程類型：</strong>{courseTypeLabel(c)}</p>
          {semester && <p><strong>開課學期：</strong>{semesterLabel(sem)}</p>}
          <p><strong>適合年級：</strong>{c.grade}</p>
          <p><strong>開課系所：</strong>{c.dept}</p>
          <p><strong>授課教師：</strong>{c.teacher}</p>
          <p><strong>上課時間：</strong>{formatCourseTime(c.time)}</p>
          <p><strong>上課地點：</strong>{c.location || "未提供"}</p>
          <p><strong>修課限制：</strong>{info === undefined ? "讀取中…" : info?.limit || "未提供"}</p>
          <p className="course-summary"><strong>課程簡介：</strong>{info === undefined && !summary ? "讀取中…" : summary || "未提供"}</p>
        </div>
      </div>
    </div>
  );
}
