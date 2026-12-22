// ===== 修課紀錄：解析成績單文字、統計學分（沒有畫面，純計算） =====

// 學校「歷年成績」的欄位：學年｜學期｜課程類別｜課別註記｜課程代碼｜課程名稱｜開課班級｜學分｜成績
// 辨識出來一列長這樣（會有一些雜訊，例如表格線變成 |）：
//   114  1  必        22140012501  人工智慧程式設計  2 年級 B0 組  3  98
//   學年 學期 類別 註記  課程代碼      課程名稱          開課班級      學分 成績
const CODE_RE = /(?<![A-Za-z0-9])(\d[A-Za-z]\d{9}|\d{7,12})(?![A-Za-z0-9])/;
const TEXT_SCORE = /^(通過|抵免|免修|及格|不通過|未通過|不及格|停修|撤選|棄修|二退|P|F)$/;
const FAIL_SCORE = /^(不通過|未通過|不及格|停修|撤選|棄修|二退|F)$/;
const CJK = "\\u4e00-\\u9fff";

let uid = 0;
export const newRowId = () => `r${Date.now().toString(36)}${(uid++).toString(36)}`;

export function emptyRow(defaults = {}) {
  return { id: newRowId(), year: "", term: "", req: "", note: "", code: "", name: "", credits: 0, score: "", category: "專業", ...defaults };
}

// 課別註記：只留中文字和英數（表格線、辨識雜點去掉），太短的雜訊不要
function cleanNote(s) {
  const t = s.replace(new RegExp(`[^${CJK}A-Za-z0-9]`, "g"), "");
  return t.length >= 2 ? t.slice(0, 10) : "";
}

// 課名清理：去掉中文字之間的空白、表格線和標點雜訊
function cleanName(s) {
  return s
    .replace(new RegExp(`(?<=[${CJK}])\\s+(?=[${CJK}])`, "g"), "")
    .replace(/[~～]/g, "-")
    .replace(/^[\s\-_.,。、:：;；'"`*]+|[\s\-_.,。、:：;；'"`*]+$/g, "")
    .trim();
}

// 「2 年級 B0 組」從哪裡開始（年級前面的數字、或辨識錯的單一雜字也算班級欄）
function classStart(s) {
  const i = s.indexOf("年級");
  if (i <= 0) return -1;
  let j = i;
  while (j > 0 && s[j - 1] === " ") j--;
  if (/\d/.test(s[j - 1] || "")) j--;              // 「2 年級」
  else if (j === i && j > 1 && s[j - 2] === " ") j--; // 「 上年級」這種辨識雜字
  return j;
}

export const isScore = s => /^\d{1,3}(\.\d+)?$/.test(s) || TEXT_SCORE.test(s);

export function normalizeConduct(row) {
  if (/^44\d{2}052[12]$/.test(row.code) || row.name === "操行") {
    Object.assign(row, { name: "操行", credits: 0, category: "其他", req: row.req || "必", _creditsMissing: false });
  }
  return row;
}

// 一整段辨識文字 → { rows: [...], summary: { credits, avg } | null }
export function parseTranscriptText(text) {
  const rows = [];
  const groups = [[]];
  let summary = null;

  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw
      .replace(/[|｜¦]/g, " ")
      .replace(/[「」『』【】[\]()（）]/g, " ")
      .replace(/\u3000/g, " ");
    if (!line.trim()) continue;

    // 最下面的合計列：「實得學分數與學期平均成績 17 92.12」→ 拿來核對
    if (/實得學分|平均成績|學期平均/.test(line)) {
      groups.push([]);
      const nums = line.match(/\d+(?:\.\d+)?/g) || [];
      if (nums.length >= 2) summary = { credits: Number(nums[nums.length - 2]), avg: Number(nums[nums.length - 1]) };
      continue;
    }

    const m = line.match(CODE_RE);
    if (!m) continue;   // 沒有課號 = 標題列或雜訊
    const before = line.slice(0, m.index);
    const after = line.slice(m.index + m[1].length);

    // 課號前面：學年（1xx）、學期（1~3）、必／選
    const prefix = before.replace(/^(\s*1\d{2})([123])(?!\d)/, "$1 $2");
    const yearM = prefix.match(/(?<!\d)(1\d{2})(?!\d)/);
    const afterYear = yearM ? prefix.slice(yearM.index + 3) : "";
    const termM = afterYear.match(/(?<!\d)([123])(?!\d)/);
    // 課程類別（必／選）是學期後面第一個「必」或「選」；再後面的字是課別註記（例如抵免、重修，通常是空的）
    const afterTerm = termM ? afterYear.slice(termM.index + 1) : (yearM ? afterYear : before);
    const reqM = afterTerm.match(/[必選]/) || before.match(/[必選]/);
    const req = reqM ? reqM[0] : "";
    const note = cleanNote(reqM && reqM.input === afterTerm ? afterTerm.slice(reqM.index + 1) : "");

    // 課號後面：最後兩個是「學分、成績」，剩下的是「課名 + 班級」
    //   學分欄的「0*」就是 0（星號是學校的標記，不影響數字），先把數字後面的星號拿掉
    const tokens = after.replace(/(\d)\s*[*＊※]+/g, "$1").replace(/(^|\s)[*＊※]+(?=\s|$)/g, " ")
      .trim().split(/\s+/).filter(Boolean);
    let score = "";
    let credits = null;
    if (tokens.length && (/^\d{1,3}(\.\d+)?$/.test(tokens[tokens.length - 1]) || TEXT_SCORE.test(tokens[tokens.length - 1]))) {
      score = tokens.pop();
    }
    if (tokens.length && /^\d{1,2}(\.\d)?$/.test(tokens[tokens.length - 1])) credits = Number(tokens.pop());

    // 班級欄從「N 年級」或「資四二B」這種班名開始，前面的才是課名
    let rest = tokens.join(" ");
    const classAt = [classStart(rest), rest.search(new RegExp(`\\s[${CJK}]{1,2}[一二三四五六七八九]{1,2}[A-Za-z]\\b`))]
      .filter(i => i > 0);
    if (classAt.length) rest = rest.slice(0, Math.min(...classAt));
    const name = cleanName(rest);

    rows.push(emptyRow({
      year: yearM?.[1] || "",
      term: termM?.[1] || "",
      req,
      code: m[1].toUpperCase(),
      name,
      credits: credits ?? 0,
      score,
      note,
      category: /通識/.test(note) ? "通識" : guessCategory(m[1], name),
      _creditsMissing: credits === null,
    }));
    groups.at(-1).push(normalizeConduct(rows.at(-1)));
  }

  for (const group of groups) {
    const keys = new Set(group.map(rowSemester).filter(Boolean));
    if (keys.size !== 1) continue;
    const [key] = keys;
    for (const r of group) {
      if ((r.year && r.year !== key.slice(0,3)) || (r.term && r.term !== key[3])) continue;
      if (!r.year || !r.term) {
        r.year = key.slice(0,3);
        r.term = key[3];
        r._guessedSem = true;
      }
    }
  }
  return { rows, summary: groups.filter(g => g.length).length > 1 ? null : summary };
}

// 沒比對到課程資料時，用課名粗略猜是通識還是專業
export function guessCategory(code, name) {
  if (/^44/.test(code) || /操行|導師時間|班會/.test(name)) return "其他";
  if (/體育|國文|英文|英語|日語|全民國防|通識|服務學習|生命教育|歷史|哲學|藝術/.test(name)) return "通識";
  return "專業";
}

// 成績單上的學年學期 → 資料庫的學期代碼，例如 114、1 → "1141"
export const rowSemester = r => (/^\d{3}$/.test(r.year) && /^[123]$/.test(r.term) ? `${r.year}${r.term}` : "");
export const lookupKey = r => `${r.code.toUpperCase()}@${rowSemester(r)}`;

// 用資料庫的課程資料修正辨識結果（課名、學分最容易辨識錯）
//   found 的 key 是「課號@學期」；優先用同一學期的資料，那學期沒開才用其他學期
export function applyLookup(rows, found) {
  return rows.map(r => {
    if (r.name === "操行" && !r.credits) return r;
    const f = found[lookupKey(r)];
    if (!f) return { ...r, _matched: false };
    return {
      ...r,
      name: f.name || r.name,
      credits: Number.isFinite(f.credits) ? f.credits : r.credits,
      req: r.req || (f.required === true ? "必" : f.required === false ? "選" : ""),   // 必選修以成績單為準
      category: f.category || r.category,
      _matched: true,
      _matchedSem: f.semester || "",
      _sameSem: !!f.sameSemester,
      _creditsMissing: false,
    };
  });
}

// 這一列可能需要人工確認
export function rowWarnings(r) {
  const w = [];
  if (!r.year || !r.term) w.push("學年學期");
  if (!r.req) w.push("必選修");
  if (!r.code) w.push("課號");
  if (!r.name) w.push("課名");
  if (r._creditsMissing) w.push("學分");
  if (r.score === "" || (/^\d/.test(r.score) && !(Number(r.score) >= 0 && Number(r.score) <= 100))) w.push("成績");
  if (r._matched === false) w.push("課程資料比對不到");
  return w;
}

// ===== 統計 =====
export const semKey = r => `${r.year}-${r.term}`;
export const semLabel = key => {
  const [y, t] = key.split("-");
  return y && t ? `${y} 學年度 第 ${t} 學期` : "學期未填";
};

// 有沒有拿到學分：數字成績 60 分以上；「通過、抵免」這類算通過；還沒有成績也先算
export function isPassed(r) {
  if (/停修|撤選|棄修|二退/.test(r.note || "")) return false;   // 課別註記寫停修之類的，不算學分
  const s = String(r.score ?? "").trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s) >= 60;
  return !FAIL_SCORE.test(s);
}

// 學分加權平均（跟學校成績單算法相同：0 學分的課不算）
export function weightedAvg(list) {
  let sum = 0, w = 0;
  for (const r of list) {
    const s = String(r.score ?? "").trim();
    const c = Number(r.credits) || 0;
    if (c > 0 && /^\d+(\.\d+)?$/.test(s)) { sum += Number(s) * c; w += c; }
  }
  return w ? Math.round((sum / w) * 100) / 100 : null;
}

export function summarize(items) {
  const passed = items.filter(isPassed);
  const sum = list => list.reduce((s, r) => s + (Number(r.credits) || 0), 0);
  const pick = (req, cat) => sum(passed.filter(r => r.req === req && r.category === cat));

  const bySem = {};
  for (const r of items) (bySem[semKey(r)] ||= []).push(r);
  const semesters = Object.keys(bySem)
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
    .map(key => {
      const list = bySem[key];
      const ok = list.filter(isPassed);
      return {
        key,
        label: semLabel(key),
        items: list,
        required: sum(ok.filter(r => r.req === "必")),
        elective: sum(ok.filter(r => r.req === "選")),
        earned: sum(ok),
        failed: list.filter(r => !isPassed(r)).length,
        avg: weightedAvg(list),
      };
    });

  return {
    count: items.length,
    earned: sum(passed),
    required: sum(passed.filter(r => r.req === "必")),
    elective: sum(passed.filter(r => r.req === "選")),
    unknownReq: sum(passed.filter(r => r.req !== "必" && r.req !== "選")),
    majorRequired: pick("必", "專業"),
    generalRequired: pick("必", "通識"),
    majorElective: pick("選", "專業"),
    generalElective: pick("選", "通識"),
    other: sum(passed.filter(r => r.category === "其他")),
    failed: items.filter(r => !isPassed(r)).length,
    avg: weightedAvg(items),
    semesters,
  };
}

// 新辨識的課合併進原本的紀錄：同學年、學期、課號的會被新的取代
export function mergeItems(existing, incoming) {
  const key = r => (r.code ? `${r.year}-${r.term}-${r.code}` : null);
  const incomingKeys = new Set(incoming.map(key).filter(Boolean));
  const kept = existing.filter(r => !incomingKeys.has(key(r)));
  const updated = existing.length - kept.length;
  return { items: sortItems([...kept, ...incoming]), added: incoming.length - updated, updated };
}

export function sortItems(list) {
  return [...list].sort((a, b) =>
    b.year.localeCompare(a.year, "en", { numeric: true }) ||
    b.term.localeCompare(a.term) ||
    (a.req === b.req ? 0 : a.req === "必" ? -1 : 1) ||
    a.code.localeCompare(b.code));
}

// 存到後端前拿掉畫面用的欄位
export function toSaved(r) {
  const { year, term, req, note, code, name, credits, score, category } = r;
  return { year, term, req, note: note || "", code, name, credits: Number(credits) || 0, score: String(score ?? ""), category };
}
