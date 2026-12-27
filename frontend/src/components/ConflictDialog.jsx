// 加課時發生衝堂的視窗
//   列出跟哪門課衝堂，並找出可以改選、不會衝堂的課：
//   同一門課的其他班 → 相似的課（類別相同，依課名相近、學分、系所排序）
//   用 <dialog> 顯示，才能蓋在空堂找課等其他視窗上面
import React, { useEffect, useRef, useState } from "react";
import { useApp } from "../AppContext.jsx";
import { coursesOverlap, overlapText, formatCourseTime, courseTypeLabel } from "../lib/course.js";
import { recLoadAll } from "../lib/assistant.js";
import { loadCourseInfo } from "../lib/courseInfo.js";
import { findAlternatives } from "../lib/alternatives.js";
import { takenChecker } from "../lib/slots.js";

export default function ConflictDialog() {
  const { conflictReq, finishConflict, selected, records, effectiveSemester } = useApp();
  const course = conflictReq.course;
  const ref = useRef(null);
  const [alts, setAlts] = useState(null);   // null = 找替代課程中
  const [busy, setBusy] = useState(false);
  const clashes = selected.filter(s => coursesOverlap(course, s));

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const sem = course.semester || effectiveSemester();
        const [all, info] = await Promise.all([recLoadAll(sem), loadCourseInfo(sem)]);   // 摘要讀不到時當作沒有資料
        if (alive) setAlts({ ...findAlternatives(course, all, { selected, taken: takenChecker(records), info }), info });
      } catch (e) {
        if (alive) setAlts({ error: e.message });
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id]);

  async function choose(choice) {
    if (busy) return;
    setBusy(true);
    await finishConflict(choice);
    setBusy(false);
  }

  const nothing = alts && !alts.error && !alts.sameCourse.length && !alts.similar.length;
  return (
    <dialog ref={ref} className="conflict-dialog" aria-labelledby="cf-title"
      onCancel={e => { e.preventDefault(); choose(null); }}>
      <div className="cf-body">
        <h3 id="cf-title">⚠️ 時間衝突</h3>
        <p>「<b>{course.name}</b>」（{formatCourseTime(course.time)}）和課表裡的課衝堂：</p>
        <ul className="cf-clash">
          {clashes.map(s => <li key={s.id}><b>{s.name}</b>｜{overlapText(course, s)}</li>)}
        </ul>

        <h4>可以改選（都不會衝堂）</h4>
        {alts === null && <p className="cf-note">正在找替代的課…</p>}
        {alts?.error && <p className="cf-note">找替代課程失敗：{alts.error}</p>}
        {alts && !alts.error && <>
          <AltGroup title="同一門課的其他班" items={alts.sameCourse} info={alts.info} button="改加這班" busy={busy} onPick={choose} />
          {alts.requiredOnly
            ? <p className="cf-note">這是必修課，只能換同一門課的其他班。</p>
            : <AltGroup title="相似的課" items={alts.similar} info={alts.info} button="改加這門" busy={busy} onPick={choose} />}
          {nothing && <p className="cf-note">這學期找不到不衝堂的替代課程，可以考慮移除課表裡衝堂的那門課。</p>}
        </>}

        <div className="cf-actions">
          <button type="button" disabled={busy} onClick={() => choose(null)}>取消</button>
          <button type="button" className="cf-force" disabled={busy} onClick={() => choose(course)}>仍要加入（會衝堂）</button>
        </div>
      </div>
    </dialog>
  );
}

function AltGroup({ title, items, info, button, busy, onPick }) {
  if (!items.length) return null;
  return (
    <section className="cf-group">
      <h5>{title}</h5>
      {items.map(({ course: c, reasons }) => (
        <article key={c.id}>
          <div>
            <div className="cf-name">{c.name}</div>
            <small>{c.credit} 學分｜{courseTypeLabel(c)}｜{c.grade} 年級｜{c.teacher}</small>
            <small>開課：{c.dept || "未提供"}</small>
            <small>{formatCourseTime(c.time)}{c.location ? "｜" + c.location : ""}</small>
            {info?.[c.code]?.limit && <small className="cf-limit" title={info[c.code].limit}>修課限制：{info[c.code].limit}</small>}
            <div className="cf-tags">{reasons.map(r => <span key={r}>{r}</span>)}</div>
          </div>
          <button type="button" className="cf-pick" disabled={busy} onClick={() => onPick(c)}>{button}</button>
        </article>
      ))}
    </section>
  );
}
