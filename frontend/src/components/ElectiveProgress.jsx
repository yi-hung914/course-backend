import React from "react";
import { useApp } from "../AppContext.jsx";
import { departments, programLabel, electiveSummary, TARGET } from "../lib/electives.js";

function Breakdown({ group, title }) {
  if (!group.items.length) return null;
  return <details>
    <summary>{title}（{group.items.length} 門）</summary>
    {group.items.map(({ name, label, credit, planned }, i) => (
      <div className="el-row" key={i}>
        <span>{planned && "擬排 · "}{name} <small>／{label}</small></span>
        <b>{credit} 學分</b>
      </div>
    ))}
  </details>;
}

function Goal({ title, group, target }) {
  return <div className="el-goal">
    <div className="el-row"><strong>{title}</strong>{target && group.earned >= target && <b>已達標</b>}</div>
    <div><span className="el-number">{group.earned}</span>{target && " / " + target} 學分</div>
    {target && <progress aria-label={title} max={target} value={Math.min(target, group.earned)} />}
    <div>目前課表擬排 {group.planned} 學分</div>
    <Breakdown title="查看課程" group={group} />
  </div>;
}

export default function ElectiveProgress() {
  const { homeDept, changeHomeDept, records, loadState, selected } = useApp();
  const { inside, outside, unknown, pending } = electiveSummary(homeDept, records, selected);
  const target = homeDept === "資訊管理系" ? TARGET : null;
  return <section className="el-panel">
    <div className="el-row">
      <h3>{target ? "選修畢業進度" : "選修學分統計"}</h3>
      <select aria-label="選擇科系" value={homeDept} onChange={e => changeHomeDept(e.target.value)}>
        <option value="">請選擇科系</option>
        {departments.map(d => <option key={d} value={d}>{programLabel(d)}</option>)}
      </select>
    </div>
    {!homeDept ? <p>選擇科系後，查看系內與系外選修學分。</p>
      : loadState !== "ok" ? <p>{loadState === "error" ? "修課紀錄讀取失敗，請至修課紀錄重新讀取。" : "讀取修課紀錄中…"}</p>
      : <>
        <div className="el-grid">
          <Goal target={target} title="系內選修" group={inside} />
          <Goal target={target} title="系外選修" group={outside} />
        </div>
        <Breakdown title="系所或類別待確認，暫不計入" group={unknown} />
        <Breakdown title="成績待確認，暫不計入" group={pending} />
        <p>通識選修列入系外選修。{homeDept === "資訊管理系" && "外系專業必修也列入系外選修，通識必修除外。"}只累計已通過的課程，擬排課程另列。</p>
      </>}
  </section>;
}
