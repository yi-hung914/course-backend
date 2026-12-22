// ===== 截圖文字辨識（Tesseract.js，在瀏覽器裡跑，不用 API 金鑰、截圖也不會上傳到別的地方） =====
//   第一次使用要下載中文辨識資料（約 10～20 秒），之後瀏覽器會記住，就很快了
import { parseTranscriptText } from "./transcript.js";

import { readGrid, parseGrid } from "./transcriptGrid.js";

const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
let loading = null;
let workerPromise = null;

function loadScript() {
  if (window.Tesseract) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = TESSERACT_URL;
      s.onload = resolve;
      s.onerror = () => { loading = null; reject(new Error("辨識元件載入失敗，請確認網路連線後再試一次")); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

// 進度訊息（Tesseract 的英文狀態 → 中文）
let progressHandler = null;
function describe(m) {
  const pct = Math.round((m.progress || 0) * 100);
  if (/loading language|loaded language/.test(m.status)) return `下載中文辨識資料 ${pct}%（第一次比較久）`;
  if (/initializ|loading tesseract/.test(m.status)) return "準備辨識程式…";
  if (/recognizing/.test(m.status)) return `辨識文字中 ${pct}%`;
  return "處理中…";
}

async function getWorker() {
  await loadScript();
  if (!workerPromise) {
    workerPromise = window.Tesseract.createWorker("chi_tra+eng", 1, {
      logger: m => progressHandler && progressHandler(describe(m)),
    }).catch(e => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

// 辨識一張截圖 → { rows, summary, text }
export async function recognizeTranscript(file, onProgress) {
  progressHandler = onProgress;
  try {
    onProgress?.("載入辨識程式…");
    const worker = await getWorker();

    if (typeof createImageBitmap === "function") {
      const img = await createImageBitmap(file);
      try {
        if (img.width * img.height <= 16000000) {
          const cells = await readGrid(img, worker);
          if (cells) {
            const rows = parseGrid(cells);
            if (rows.length) {
              let summary = null;
              if (new Set(cells.map(c => c.group)).size === 1) {
                const scan = await worker.recognize(file);
                summary = parseTranscriptText(scan.data.text).summary;
              }
              return { rows, summary, text: cells.map(c => c.fields.join(" ")).join("\n") };
            }
          }
        }
      } finally {
        img.close();
      }
    }

    // 第 4 種版面模式（單欄、一行一行讀）最適合成績單表格；保留欄位間的空白方便切欄位
    await worker.setParameters({ tessedit_pageseg_mode: "4", preserve_interword_spaces: "1" });
    const { data } = await worker.recognize(file);
    const result = parseTranscriptText(data.text);

    // 最下面「實得學分數與學期平均成績」的數字是深色底白字，換一種模式再讀一次拿來核對
    if (!result.summary && result.rows.length) {
      await worker.setParameters({ tessedit_pageseg_mode: "6" });
      const second = await worker.recognize(file);
      result.summary = parseTranscriptText(second.data.text).summary;
    }
    return { ...result, text: data.text };
  } finally {
    progressHandler = null;
  }
}
