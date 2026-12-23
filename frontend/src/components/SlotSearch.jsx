import React, { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../AppContext.jsx";
import { apiFetch } from "../api.js";
import { DAY_NAMES, courseTypeLabel, formatCourseTime, semesterLabel, subjectCode } from "../lib/course.js";
import { fetchSlots, slotOptions } from "../lib/slots.js";

export default function SlotSearch({ slot, periods, close }) {
  const { semester, effectiveSemester, selected, records, loadState, homeDept, addCourse, favoriteIds, toggleFavorite } = useApp();
  const ref = useRef(null);
  const { day, start } = slot;
  const [end,setEnd] = useState(slot.end);
  const [kind,setKind] = useState("all");
  const [safe,setSafe] = useState(true);
  const [fresh,setFresh] = useState(true);
  const [strict,setStrict] = useState(false);
  const [courses,setCourses] = useState(null);
  const [retry,setRetry] = useState(0);
  const [error,setError] = useState(false);
  const source = effectiveSemester();

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setCourses(null);
    setError(false);
    fetchSlots(apiFetch, source, day, start, end, signal)
      .then(list => { if (!signal.aborted) setCourses(list); })
      .catch(() => { if (!signal.aborted) setError(true); });
    return () => controller.abort();
  }, [source, day, start, end, retry]);

  const options = useMemo(() => slotOptions(courses || [], { day, start, end, selected, records, homeDept }),
    [courses, day, start, end, selected, records, homeDept]);
  const shown = options.filter(o => (!safe || !o.conflict) && (!fresh || !o.done) && (!strict || o.fits)
    && (kind === "all" || kind === o.group || (kind === "general" && o.c.category === "general")));
  const kinds = [["all","全部"],["inside","系內選修"],["outside","系外選修"],["general","通識"]];
  return <dialog className="slot-dialog" ref={ref} aria-labelledby="slot-title"
    onCancel={close} onClick={e => { if (e.target === ref.current) close(); }}>
    <div className="slot-body">
      <header className="slot-top">
        <div>
          <small>{semesterLabel(semester)}{source !== semester && source && "（參考 " + source + " 課程）"}</small>
          <h3 id="slot-title">{DAY_NAMES[day]}空堂找課</h3>
        </div>
        <button className="slot-x" aria-label="關閉空堂搜尋" onClick={close}>×</button>
      </header>
      <div className="slot-range">第 {start} 節 至
        <select aria-label="結束節次" value={end} onChange={e => setEnd(Number(e.target.value))}>
          {periods.slice(start-1).map(([n]) => <option key={n} value={Number(n)}>第 {Number(n)} 節</option>)}
        </select>
        <span>{periods[start-1][1]} – {periods[end-1][2]}</span>
      </div>
      <div className="slot-tabs">
        {kinds.map(([key,label]) => <button key={key} aria-pressed={kind===key}
          disabled={!homeDept && ["inside","outside"].includes(key)} onClick={()=>setKind(key)}>{label}</button>)}
      </div>
      {!homeDept && <small>先到「學分分析」選擇科系，即可篩選系內、系外選修。</small>}
      <div className="slot-checks">
        <label><input type="checkbox" checked={safe} onChange={e=>setSafe(e.target.checked)} /> 排除衝堂</label>
        <label><input type="checkbox" disabled={loadState!=="ok"} checked={fresh && loadState==="ok"} onChange={e=>setFresh(e.target.checked)} /> 排除已修過</label>
        <label><input type="checkbox" checked={strict} onChange={e=>setStrict(e.target.checked)} /> 所有節次都在空堂內</label>
      </div>
      {loadState!=="ok" && <small>修課紀錄尚未載入，暫時無法排除已修課程。</small>}
      <div role="status" className="slot-status">
        {error ? <>課程載入失敗 <button onClick={()=>setRetry(retry+1)}>重試</button></> :
          !courses ? "正在尋找課程…" : shown.length ? "符合條件的課程 · " + shown.length + " 門" :
          options.length ? "沒有符合條件的課程，試試放寬篩選。" : "這個時段沒有其他課程，請試試其他節次。"}
      </div>
      <div className="slot-list">
        {shown.map(({ c, group, needed, done, conflict }) => <article key={c.id}>
          <div className="slot-info">
            <strong>{subjectCode(c.code)}　{c.name}</strong>
            <div>{c.credit} 學分 · {courseTypeLabel(c)}{group && (group==="inside" ? " · 系內選修" : " · 系外選修")}</div>
            <div>{formatCourseTime(c.time)}</div>
            <small>{c.dept} · {c.teacher} · {c.location}</small>
            {needed>0 && loadState==="ok" && <div className="slot-rec">推薦 · 可補足選修學分</div>}
            {(done || conflict) && <div className="slot-alert">{[done && "已修過", conflict && "與課表衝堂"].filter(Boolean).join(" · ")}</div>}
          </div>
          <div className="slot-actions">
            <button className="slot-star" aria-label={"收藏 "+c.name} aria-pressed={favoriteIds.has(c.id)}
              onClick={()=>toggleFavorite(c)}>{favoriteIds.has(c.id) ? "★" : "☆"}</button>
            <button className="slot-add" onClick={()=>{ if (addCourse(c)) close(); }}>加入課表</button>
          </div>
        </article>)}
      </div>
    </div>
  </dialog>;
}
