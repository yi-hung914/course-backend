// 修課紀錄：上傳學校「歷年成績」截圖 → 辨識成課程清單 → 確認後存起來 → 統計已修學分（必修／選修、專業／通識）
import React, { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api.js";
import { useApp } from "../AppContext.jsx";
import { semesterLabel, totalCredits } from "../lib/course.js";
import { recognizeTranscript } from "../lib/ocr.js";
import {
  applyLookup, emptyRow, isPassed, mergeItems, newRowId, rowSemester, rowWarnings, sortItems, summarize, toSaved,
} from "../lib/transcript.js";

const withIds = list => list.map(r => ({ ...r, id: r.id || newRowId() }));

export default function TranscriptPage({ active }) {
  const { selected, semester } = useApp();

  // 已存的修課紀錄
  const [records, setRecords] = useState([]);
  const [loadState, setLoadState] = useState("loading");   // loading | ok | error
  const [editing, setEditing] = useState(null);             // 編輯紀錄時的暫存清單

  // 這次上傳的截圖與辨識結果
  const [images, setImages] = useState([]);   // [{ id, name, url, status, message, summary, rowCount }]
  const [review, setReview] = useState([]);   // 待確認的課程列
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef(null);
  const queue = useRef(Promise.resolve());

  // ---------- 讀取紀錄 ----------
  async function loadRecords() {
    setLoadState("loading");
    try {
      const data = await apiFetch("/api/transcript");
      setRecords(sortItems(withIds(data.items || [])));
      setLoadState("ok");
    } catch (e) {
      console.warn("讀取修課紀錄失敗：", e);
      setLoadState("error");
    }
  }
  useEffect(() => { loadRecords(); }, []);

  async function saveRecords(next) {
    await apiFetch("/api/transcript", { method: "PUT", body: { items: next.map(toSaved) } });
    setRecords(sortItems(next));
  }

  // ---------- 上傳截圖 ----------
  function addFiles(fileList) {
    const files = [...(fileList || [])].filter(f => /^image\//.test(f.type));
    if (files.length === 0) return;
    const added = files.map(f => ({ id: newRowId(), file: f, name: f.name || "貼上的截圖", url: URL.createObjectURL(f), status: "waiting", message: "等待辨識" }));
    setImages(prev => [...prev, ...added]);
    // 一張一張辨識（同時跑會很慢）
    for (const img of added) queue.current = queue.current.then(() => runOcr(img));
  }

  const patchImage = (id, patch) => setImages(prev => prev.map(x => (x.id === id ? { ...x, ...patch } : x)));

  async function runOcr(img) {
    setBusy(true);
    patchImage(img.id, { status: "running", message: "準備中…" });
    try {
      const { rows, summary } = await recognizeTranscript(img.file, msg => patchImage(img.id, { message: msg }));
      let fixed = rows;
      if (rows.length) {
        patchImage(img.id, { message: "比對課程資料…" });
        try {
          // 每一列用成績單上的學年學期去比對「那個學期」的課程資料
          const data = await apiFetch("/api/transcript/lookup", { method: "POST", body: { items: rows.map(r => ({ code: r.code, semester: rowSemester(r) })) } });
          fixed = applyLookup(rows, data.items || {});
        } catch (e) {
          console.warn("比對課程資料失敗：", e);   // 比對失敗還是可以用辨識結果，自己確認就好
        }
      }
      fixed = fixed.map(r => ({ ...r, _img: img.id }));
      setReview(prev => [...prev, ...fixed]);
      patchImage(img.id, {
        status: rows.length ? "done" : "empty",
        message: rows.length ? `辨識出 ${rows.length} 門課` : "沒有辨識到課程，請確認截圖是成績表格",
        summary, rowCount: rows.length,
      });
    } catch (e) {
      console.error("辨識失敗：", e);
      patchImage(img.id, { status: "error", message: `辨識失敗：${e.message || e}` });
    } finally {
      setBusy(false);
    }
  }

  // 在這個分頁時，可以直接 Cmd+V / Ctrl+V 貼上截圖
  useEffect(() => {
    if (!active) return;
    const onPaste = e => {
      const files = [...(e.clipboardData?.items || [])].filter(i => i.kind === "file").map(i => i.getAsFile()).filter(Boolean);
      if (files.length) { e.preventDefault(); addFiles(files); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  function removeImage(id) {
    setImages(prev => prev.filter(x => x.id !== id));
    setReview(prev => prev.filter(r => r._img !== id));
  }

  function clearReview() {
    images.forEach(x => URL.revokeObjectURL(x.url));
    setImages([]);
    setReview([]);
  }

  async function confirmReview() {
    const rows = review.filter(r => r.name || r.code);
    if (rows.length === 0) { alert("沒有要加入的課程"); return; }
    const warn = rows.filter(r => rowWarnings(r).some(w => w !== "課程資料比對不到")).length;
    if (warn && !confirm(`有 ${warn} 列標成黃色、可能辨識錯誤，確定都檢查過了嗎？\n\n按「確定」加入紀錄，按「取消」回去檢查。`)) return;
    const { items, added, updated } = mergeItems(records, rows.map(r => ({ ...toSaved(r), id: newRowId() })));
    try {
      await saveRecords(items);
      clearReview();
      alert(`✅ 已加入修課紀錄：新增 ${added} 門${updated ? `、更新 ${updated} 門（同學期同課號以新的為準）` : ""}`);
    } catch (e) {
      alert(`儲存失敗：${e.message}`);
    }
  }

  // ---------- 編輯已存的紀錄 ----------
  async function saveEditing() {
    try {
      await saveRecords(editing.filter(r => r.name || r.code));
      setEditing(null);
    } catch (e) {
      alert(`儲存失敗：${e.message}`);
    }
  }

  async function clearAll() {
    if (!confirm("確定要清空所有修課紀錄嗎？這個動作無法復原。")) return;
    try { await saveRecords([]); setEditing(null); } catch (e) { alert(`清空失敗：${e.message}`); }
  }

  const stats = summarize(records);
  const planned = semester ? totalCredits(selected) : 0;

  return (
    <>
      <div className="card">
        <h2>上傳成績截圖</h2>
        <div
          className={`tr-drop ${dragOver ? "over" : ""}`}
          onClick={() => fileInput.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}
        >
          <div className="tr-drop-icon">📷</div>
          <div className="tr-drop-title">點這裡選擇截圖，或把圖片拖進來</div>
          <div className="tr-drop-sub">也可以直接按 Cmd+V（Windows：Ctrl+V）貼上；可以一次放好幾張</div>
          <input ref={fileInput} type="file" accept="image/*" multiple hidden
            onChange={e => { addFiles(e.target.files); e.target.value = ""; }} />
        </div>
        <div className="hint-message">
          💡 到學校系統的「歷年成績」，把成績表格截圖下來上傳就好（包含學年、學期、必選修、課號、課名、學分、成績）。
          截圖只在你的瀏覽器裡辨識，不會上傳到其他網站；辨識完會用課號比對課程資料，自動修正課名與學分。
        </div>

        {images.length > 0 && (
          <div className="tr-images">
            {images.map(img => (
              <div key={img.id} className={`tr-image ${img.status}`}>
                <a href={img.url} target="_blank" rel="noreferrer" title="點開看大圖"><img src={img.url} alt={img.name} /></a>
                <div className="tr-image-info">
                  <div className="tr-image-msg">{img.status === "running" && <span className="tr-spin" />}{img.message}</div>
                  {img.status === "done" && <MatchInfo rows={review.filter(r => r._img === img.id)} />}
                  {img.status === "done" && <SummaryCheck img={img} rows={review.filter(r => r._img === img.id)} />}
                  <button className="tr-link-btn" disabled={img.status === "running"} onClick={() => removeImage(img.id)}>移除這張</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {(review.length > 0 || images.some(x => x.status !== "waiting" && x.status !== "running")) && (
          <div className="tr-review">
            <h3>確認辨識結果</h3>
            <p className="tr-review-tip">請對照截圖檢查一次，<span className="tr-warn-chip">黃色</span>的欄位可能辨識錯誤；每一格都可以直接修改。</p>
            <RowsEditor rows={review} onChange={setReview} showWarnings />
            <div className="button-group tr-actions">
              <button className="tr-btn-light" onClick={() => setReview(prev => [...prev, emptyRow(prev.length ? { year: prev[prev.length - 1].year, term: prev[prev.length - 1].term } : {})])}>＋ 手動新增一列</button>
              <button className="tr-btn-light" onClick={clearReview}>取消</button>
              <button className="tr-btn-main" disabled={busy || review.length === 0} onClick={confirmReview}>
                {busy ? "辨識中…" : `確認，加入修課紀錄（${review.length} 門）`}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <h2>已修學分統計</h2>
        {loadState === "loading" && <p>讀取中…</p>}
        {loadState === "error" && <p style={{ color: "#d32f2f" }}>讀取修課紀錄失敗，<a href="#" onClick={e => { e.preventDefault(); loadRecords(); }}>重新讀取</a></p>}
        {loadState === "ok" && records.length === 0 && (
          <div className="tr-empty">還沒有修課紀錄。上傳成績截圖後，這裡會顯示已修學分的分佈。<br />
            <button className="tr-btn-light" style={{ marginTop: 12 }} onClick={() => setReview(prev => [...prev, emptyRow()])}>不用截圖，手動輸入</button>
          </div>
        )}
        {loadState === "ok" && records.length > 0 && (
          <Stats stats={stats} active={active} planned={planned} plannedLabel={semester ? semesterLabel(semester) : ""} />
        )}
      </div>

      {loadState === "ok" && records.length > 0 && (
        <div className="card">
          <h2>修課紀錄</h2>
          {editing ? (
            <>
              <RowsEditor rows={editing} onChange={setEditing} />
              <div className="button-group tr-actions">
                <button className="tr-btn-light" onClick={() => setEditing(prev => [...prev, emptyRow()])}>＋ 新增一列</button>
                <button className="tr-btn-light" onClick={() => setEditing(null)}>取消</button>
                <button className="tr-btn-main" onClick={saveEditing}>儲存修改</button>
              </div>
            </>
          ) : (
            <>
              {stats.semesters.map(sem => (
                <div key={sem.key} className="tr-sem">
                  <div className="tr-sem-head">
                    <strong>{sem.label}</strong>
                    <span>實得 {sem.earned} 學分（必修 {sem.required}・選修 {sem.elective}）{sem.avg !== null ? `｜平均 ${sem.avg}` : ""}</span>
                  </div>
                  <div className="tr-table-wrap">
                    <table className="tr-table">
                      <thead><tr><th>課號</th><th>課程名稱</th><th>必選</th><th>類別</th><th>學分</th><th>成績</th></tr></thead>
                      <tbody>
                        {sem.items.map(r => (
                          <tr key={r.id} className={isPassed(r) ? "" : "tr-failed"}>
                            <td className="tr-code">{r.code}</td>
                            <td>{r.name}{r.note && <span className="tr-note">{r.note}</span>}</td>
                            <td><span className={`tr-req ${r.req === "必" ? "req" : r.req === "選" ? "ele" : ""}`}>{r.req || "?"}</span></td>
                            <td>{r.category}</td>
                            <td>{r.credits}</td>
                            <td>{r.score}{!isPassed(r) && <span className="tr-fail-tag">未通過</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
              <div className="button-group tr-actions">
                <button className="tr-btn-light" onClick={() => setEditing(records.map(r => ({ ...r })))}>編輯紀錄</button>
                <button className="tr-btn-danger" onClick={clearAll}>清空所有紀錄</button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

// 跟資料庫課程比對的結果：幾門對到、對照哪些學期
function MatchInfo({ rows }) {
  const tried = rows.filter(r => r._matched !== undefined);
  if (tried.length === 0) return null;
  const matched = tried.filter(r => r._matched);
  const sems = [...new Set(matched.filter(r => r._sameSem).map(r => r._matchedSem))].sort().map(semShort);
  const other = matched.filter(r => !r._sameSem).length;
  const miss = tried.length - matched.length;
  return (
    <div className={`tr-check ${miss ? "bad" : "ok"}`}>
      {matched.length > 0 ? `✓ 已對照課程資料 ${matched.length}/${tried.length} 門` : "⚠ 課程資料裡找不到這些課號"}
      {sems.length > 0 && `（${sems.join("、")} 學期）`}
      {other > 0 && `；${other} 門那學期沒有資料，改用其他學期`}
      {miss > 0 && matched.length > 0 && `；${miss} 門找不到（例如操行），請自己確認`}
    </div>
  );
}
const semShort = sem => (/^\d{4}$/.test(sem) ? `${sem.slice(0, 3)}-${sem.slice(3)}` : sem);

// 截圖最下面的「實得學分、平均」跟辨識結果對不對得起來
function SummaryCheck({ img, rows }) {
  if (!img.summary) return null;
  const s = summarize(rows);
  const okCredits = s.earned === img.summary.credits;
  const okAvg = s.avg === null || Math.abs(s.avg - img.summary.avg) < 0.02;
  return okCredits && okAvg
    ? <div className="tr-check ok">✓ 跟截圖的合計一致（{img.summary.credits} 學分、平均 {img.summary.avg}）</div>
    : <div className="tr-check bad">⚠ 截圖合計 {img.summary.credits} 學分、平均 {img.summary.avg}；目前辨識結果 {s.earned} 學分、平均 {s.avg ?? "-"}，請檢查哪一列有誤</div>;
}

// 可以直接修改的課程表格（確認辨識結果、編輯紀錄共用）
function RowsEditor({ rows, onChange, showWarnings }) {
  const update = (id, patch) => onChange(rows.map(r => (r.id === id ? { ...r, ...patch, ...(patch.credits !== undefined ? { _creditsMissing: false } : {}) } : r)));
  const remove = id => onChange(rows.filter(r => r.id !== id));
  const cls = (warns, key) => (showWarnings && warns.includes(key) ? "tr-warn" : "");

  if (rows.length === 0) return <p className="tr-review-tip">目前沒有課程，按「手動新增一列」可以自己輸入。</p>;
  return (
    <div className="tr-table-wrap">
      <table className="tr-table tr-edit">
        <colgroup>
          <col style={{ width: 66 }} /><col style={{ width: 64 }} /><col style={{ width: 64 }} /><col style={{ width: 76 }} /><col style={{ width: 132 }} />
          <col /><col style={{ width: 86 }} /><col style={{ width: 68 }} /><col style={{ width: 72 }} /><col style={{ width: 40 }} />
        </colgroup>
        <thead>
          <tr><th>學年</th><th>學期</th><th>必選</th><th>註記</th><th>課號</th><th>課程名稱</th><th>類別</th><th>學分</th><th>成績</th><th></th></tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const warns = rowWarnings(r);
            return (
              <tr key={r.id}>
                <td><input className={`w-year ${cls(warns, "學年學期")}`} value={r.year} inputMode="numeric" onChange={e => update(r.id, { year: e.target.value.replace(/\D/g, "").slice(0, 3) })} /></td>
                <td>
                  <select className={cls(warns, "學年學期")} value={r.term} onChange={e => update(r.id, { term: e.target.value })}>
                    <option value="">?</option><option value="1">1</option><option value="2">2</option><option value="3">暑</option>
                  </select>
                </td>
                <td>
                  <select className={cls(warns, "必選修")} value={r.req} onChange={e => update(r.id, { req: e.target.value })}>
                    <option value="">?</option><option value="必">必</option><option value="選">選</option>
                  </select>
                </td>
                <td><input value={r.note || ""} placeholder="—" title="課別註記（例如抵免、重修；寫停修不計學分）" onChange={e => update(r.id, { note: e.target.value.trim().slice(0, 10) })} /></td>
                <td><input className="w-code" value={r.code} onChange={e => update(r.id, { code: e.target.value.trim(), _matched: undefined })} /></td>
                <td>
                  <div className="tr-name-cell">
                    <input className={`w-name ${cls(warns, "課名")}`} value={r.name} onChange={e => update(r.id, { name: e.target.value })} />
                    {showWarnings && r._matched === true && (
                      <span className={`tr-matched ${r._sameSem ? "" : "other"}`}
                        title={`已對照 ${semShort(r._matchedSem)} 學期的課程資料，自動修正課名與學分${r._sameSem ? "" : "（成績單那學期沒有這門課的資料）"}`}>✓</span>
                    )}
                  </div>
                </td>
                <td>
                  <select value={r.category} onChange={e => update(r.id, { category: e.target.value })}>
                    <option value="專業">專業</option><option value="通識">通識</option><option value="其他">其他</option>
                  </select>
                </td>
                <td><input className={`w-num ${cls(warns, "學分")}`} type="number" min="0" max="20" value={r.credits} onChange={e => update(r.id, { credits: e.target.value === "" ? "" : Number(e.target.value) })} /></td>
                <td><input className={`w-num ${cls(warns, "成績")}`} value={r.score} onChange={e => update(r.id, { score: e.target.value.trim() })} /></td>
                <td><button className="tr-del" title="刪除這一列" onClick={() => remove(r.id)}>✕</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// 統計數字＋圖表
function Stats({ stats: s, active, planned, plannedLabel }) {
  const pieRef = useRef(null);
  const barRef = useRef(null);

  // 只在這個分頁顯示時畫圖（隱藏時畫會變成 0 大小）
  useEffect(() => {
    if (!active || !window.Chart) return;
    const charts = [];
    if (pieRef.current) {
      charts.push(new window.Chart(pieRef.current, {
        type: "doughnut",
        data: {
          labels: ["專業必修", "通識必修", "專業選修", "通識選修"],
          datasets: [{ data: [s.majorRequired, s.generalRequired, s.majorElective, s.generalElective], backgroundColor: ["#007d66", "#00a896", "#ff6b6b", "#ff9e6d"], borderWidth: 1 }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: c => `${c.label}: ${c.parsed || 0} 學分` } } },
        },
      }));
    }
    if (barRef.current) {
      const sems = [...s.semesters].reverse();   // 圖表由舊到新
      charts.push(new window.Chart(barRef.current, {
        type: "bar",
        data: {
          labels: sems.map(x => x.key),
          datasets: [
            { label: "必修", data: sems.map(x => x.required), backgroundColor: "#007d66" },
            { label: "選修", data: sems.map(x => x.elective), backgroundColor: "#ff9e6d" },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } },
          plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.parsed.y} 學分` } } },
        },
      }));
    }
    return () => charts.forEach(c => c.destroy());
  }, [active, JSON.stringify([s.majorRequired, s.generalRequired, s.majorElective, s.generalElective, s.semesters.map(x => [x.key, x.required, x.elective])])]);

  return (
    <>
      <div className="tr-stats">
        <div className="tr-stat main"><div className="n">{s.earned}</div><div className="l">已修學分</div></div>
        <div className="tr-stat"><div className="n">{s.required}</div><div className="l">必修</div></div>
        <div className="tr-stat"><div className="n">{s.elective}</div><div className="l">選修</div></div>
        <div className="tr-stat"><div className="n">{s.avg ?? "-"}</div><div className="l">平均成績</div></div>
      </div>
      {(s.unknownReq > 0 || s.failed > 0) && (
        <div className="hint-message">
          {s.unknownReq > 0 && <>有 {s.unknownReq} 學分沒有標必修或選修，請到下方「編輯紀錄」補上。</>}
          {s.failed > 0 && <> 有 {s.failed} 門課未通過（不計入已修學分）。</>}
        </div>
      )}
      {plannedLabel && planned > 0 && (
        <div className="tr-plan">📅 {plannedLabel}課表擬排 {planned} 學分，修完後累計約 <b>{s.earned + planned}</b> 學分</div>
      )}

      <div className="distribution-grid">
        <div className="distribution-category">
          <div className="category-title">必修課程</div>
          <div className="category-credits">{s.majorRequired + s.generalRequired}</div>
          <div className="subcategory"><div>專業必修: <span>{s.majorRequired}</span></div><div>通識必修: <span>{s.generalRequired}</span></div></div>
        </div>
        <div className="distribution-category">
          <div className="category-title">選修課程</div>
          <div className="category-credits">{s.majorElective + s.generalElective}</div>
          <div className="subcategory"><div>專業選修: <span>{s.majorElective}</span></div><div>通識選修: <span>{s.generalElective}</span></div></div>
        </div>
      </div>

      <div className="tr-charts">
        <div className="tr-chart"><h3>學分分佈</h3><div className="chart-container"><canvas ref={pieRef}></canvas></div></div>
        <div className="tr-chart"><h3>各學期學分</h3><div className="chart-container"><canvas ref={barRef}></canvas></div></div>
      </div>

      <div className="tr-table-wrap">
        <table className="tr-table tr-sem-table">
          <thead><tr><th>學期</th><th>必修</th><th>選修</th><th>實得學分</th><th>平均成績</th></tr></thead>
          <tbody>
            {s.semesters.map(x => (
              <tr key={x.key}><td>{x.label}</td><td>{x.required}</td><td>{x.elective}</td><td><b>{x.earned}</b></td><td>{x.avg ?? "-"}</td></tr>
            ))}
            <tr className="tr-total"><td>合計</td><td>{s.required}</td><td>{s.elective}</td><td><b>{s.earned}</b></td><td>{s.avg ?? "-"}</td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
