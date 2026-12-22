import { emptyRow, guessCategory, normalizeConduct, isScore } from "./transcript.js";

// 國北護歷年成績的藍色表格。由分隔線定位欄位，避免把側欄或學號當成課程。
function bands(counts, threshold) {
  const out = [];
  counts.forEach((n, i) => {
    if (n < threshold) return;
    const last = out.at(-1);
    if (last && i - last.end <= 2) last.end = i;
    else out.push({ start: i, end: i });
  });
  return out;
}

export function locateGrid(ctx, w, h) {
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const vertical = new Uint32Array(w);
  const blue = i => pixels[i + 2] - pixels[i] > 32;
  for (let i = 0; i < w * h; i++) if (blue(i * 4)) vertical[i % w]++;
  const peaks = bands(vertical, vertical.reduce((a,b) => Math.max(a,b), 0) * 0.68)
    .map(b => Math.round((b.start + b.end) / 2));
  const fractions = [0, .053, .146, .234, .35, .493, .696, .825, .913, 1];
  for (let i = 0; i + 9 < peaks.length; i++) {
    const x = peaks.slice(i, i + 10);
    const width = x[9] - x[0];
    if (width < 300 || x.some((v,j) => Math.abs((v - x[0]) / width - fractions[j]) > .025)) continue;
    const horizontal = new Uint32Array(h);
    for (let y = 0; y < h; y++) {
      for (let col = x[0]; col < x[9]; col++) if (blue((y*w + col)*4)) horizontal[y]++;
    }
    const lines = bands(horizontal, width * .68);
    const rows = [];
    let group = 0;
    for (let j = 1; j < lines.length; j++) {
      const prev = lines[j-1], top = prev.end + 1, height = lines[j].start - top;
      if (prev.end - prev.start > width * .012) group++;
      if (height < width * .016 || height > width * .065) continue;
      // 合計與排名列沒有學分欄的直線。
      let hits = 0;
      for (let y = top; y < top + height; y++) if (blue((y*w + x[7])*4)) hits++;
      if (hits >= height * .6) rows.push({top, height, group});
    }
    if (rows.length) return { x, rows, width };
  }
}

export function needsScoreRetry(raw) {
  return !isScore(raw.replace(/[°＊*※]+$/, ""));
}

export function scoreScales(width, height) {
  const scale = Math.round(24000 / width) / 10;
  if (height <= width * .04) return [scale];
  return [...new Set([scale, Math.max(1, Math.round(scale)), Math.max(1, Math.round(scale * .75))])];
}

export async function readGrid(img, worker) {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const grid = locateGrid(ctx, img.width, img.height);
  if (!grid) return;
  const { x, rows, width } = grid;
  const scale = 1920 / width;
  const cols = [0,1,2,3,4,5,7,8];
  const starts = cols.map((col,j) => (x[col]-x[0]) * scale + 60*j + 30);
  const pitch = 96;
  const result = [];
  await worker.setParameters({tessedit_pageseg_mode:"6", preserve_interword_spaces:"1"});
  for (let offset = 0; offset < rows.length; offset += 32) {
    const batch = rows.slice(offset, offset + 32);
    canvas.width = 2460;
    canvas.height = pitch * batch.length;
    ctx.fillStyle = "white";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    batch.forEach(({top,height},i) => {
      cols.forEach((col,j) => {
        const pad = Math.max(1, Math.round(width / 400));
        const sw = x[col+1]-x[col]-2*pad-1;
        ctx.drawImage(img,x[col]+pad+1,top,sw,height,starts[j],i*pitch+12,sw*scale, Math.min(72,height*scale));
      });
    });
    const frame = ctx.getImageData(0,0,canvas.width,canvas.height);
    const d = frame.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = d[i+1] = d[i+2] = (d[i+1]-155)*3+110;
    }
    ctx.putImageData(frame,0,0);
    const {data} = await worker.recognize(canvas);
    const cells = batch.map(() => cols.map(() => ""));
    for (const {text,bbox} of data.words) {
      const row = cells[Math.floor((bbox.y0+bbox.y1)/2/pitch)];
      const col = starts.findLastIndex(s => s <= (bbox.x0+bbox.x1)/2);
      if (row && col >= 0) row[col] += text;
    }
    // 另讀窄小的課號欄，減少連續的 0 被當成英文字母。
    const numeric = document.createElement("canvas");
    numeric.width = 360;
    numeric.height = canvas.height;
    const nc = numeric.getContext("2d");
    nc.fillStyle = "white";
    nc.fillRect(0,0,numeric.width,numeric.height);
    nc.drawImage(canvas, starts[4]-25, 0, 340, canvas.height, 5, 0, 340, canvas.height);
    await worker.setParameters({tessedit_char_whitelist:"0123456789D"});
    try {
      const scan = await worker.recognize(numeric);
      for (const {text,bbox} of scan.data.words) {
        const fields = cells[Math.floor((bbox.y0+bbox.y1)/2/pitch)];
        if (fields && /^[0-9D]{11}$/.test(text) && !/^(?:\dD\d{9}|\d{7,12})$/.test(fields[4])) fields[4] = text;
      }
      numeric.width = 190;
      numeric.height = 100;
      await worker.setParameters({tessedit_pageseg_mode:"7",tessedit_char_whitelist:"0123456789"});
      for (const [i, fields] of cells.entries()) {
        if (!needsScoreRetry(fields[7])) continue;
        const {top,height} = batch[i];
        const center = Math.round((x[8]+x[9])/2);
        // 換行課名會拉高整列。改用整數倍率重讀中央分數，減少小字重採樣失真。
        for (const zoom of scoreScales(width, height)) {
          nc.fillStyle = "white";
          nc.fillRect(0,0,numeric.width,numeric.height);
          nc.drawImage(img,center-65/zoom,top,130/zoom,height,30,50-height*zoom/2,130,height*zoom);
          const patch = nc.getImageData(0,0,190,100);
          const pixels = patch.data;
          for (let j=0; j<pixels.length; j+=4) {
            pixels[j] = pixels[j+1] = pixels[j+2] = (pixels[j+1]-155)*2+110;
          }
          nc.putImageData(patch,0,0);
          const score = (await worker.recognize(numeric)).data.text.trim();
          if (/^(?:\d{2}|100)$/.test(score)) {
            fields[7] = score;
            break;
          }
        }
      }
    } finally {
      await worker.setParameters({tessedit_pageseg_mode:"6",tessedit_char_whitelist:""});
    }
    cells.forEach((fields,i) => result.push({fields, group:batch[i].group}));
  }
  return result;
}

// 只在同一個合計區段內投票，學年和學期成對計算。
export function parseGrid(cells) {
  const rows = [];
  const votes = new Map();
  for (const {fields, group} of cells) {
    const [y,t,kind,note,rawCode,name,credit,rawScore] = fields;
    const year = /^1\d\d$/.test(y) ? y : "";
    const term = /^[123]$/.test(t) ? t : "";
    const digits = rawCode.replace(/^[^0-9]+|[^0-9]+$/g,"").replace(/[Oo]/g,"0");
    const code = /^[0-9D]{7,12}$/.test(digits) ? digits : "";
    const score = rawScore.replace(/[°＊*※]+$/, "");
    const validCredit = /^\d{1,2}(\.\d)?$/.test(credit);
    if (!code && !/操行/.test(name) && !(validCredit && (year || name))) continue;
    const row = normalizeConduct(emptyRow({
      year, term, code, name: name.trim(), req: kind.match(/[必選]/)?.[0] || "",
      note: note.match(/[\u4e00-\u9fff]{2,}/)?.[0] || "",
      credits: validCredit ? Number(credit) : 0, _creditsMissing: !validCredit,
      score: isScore(score) ? score : "",
      category: /通識/.test(note) ? "通識" : guessCategory(code,name),
    }));
    if (!votes.has(group)) votes.set(group, new Map());
    const counts = votes.get(group);
    if (year && term) counts.set(year+term, (counts.get(year+term)||0)+1);
    rows.push({row,group});
  }
  return rows.map(({row,group}) => {
    const counts = votes.get(group);
    const total = [...counts.values()].reduce((a,b)=>a+b,0);
    const winner = [...counts].find(([,n]) => n >= 2 && n > total/2);
    if (winner && row.year+row.term !== winner[0]) {
      row.year = winner[0].slice(0,3);
      row.term = winner[0].slice(3);
      row._guessedSem = true;
    }
    return row;
  });
}
