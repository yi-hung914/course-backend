import test from "node:test";
import assert from "node:assert/strict";
import { parseGrid } from "./transcriptGrid.js";
import { parseTranscriptText, applyLookup, rowSemester, rowWarnings } from "./transcript.js";

const cell = (group,y,t,code="12345678901") => ({
  group, fields:[y,t,"必","",code,"測試課程","2","79"]
});

test("合計線隔開不同學期，局部多數修正誤讀，不跨段補值", () => {
  const rows = parseGrid([
    cell(1,"111","1"),cell(1,"111","1"),cell(1,"110","2"),
    cell(2,"111","2"),cell(2,"111","2"),cell(2,"",""),cell(3,"","")
  ]);
  assert.deepEqual(rows.map(rowSemester),["1111","1111","1111","1112","1112","1112",""]);
});

test("操行課號可復原課名，保留分數且不被課程比對覆寫", () => {
  const rows = parseGrid([cell(1,"111","2","44030522")]);
  const [r] = applyLookup(rows,{"44030522@1112":{credits:3,name:"錯誤"}});
  assert.deepEqual([r.name,r.category,r.credits,r.score],["操行","其他",0,"79"]);
  assert.deepEqual(rowWarnings(r),[]);
});

test("純文字備援支援學年學期連寫，多學期不混用合計", () => {
  const {rows,summary} = parseTranscriptText("1111 必 44030521 操 行 0 91\n學期平均 0 0\n111 2 必 12345678901 測試 2 75\n必 12345678902 測試 2 72");
  assert.deepEqual(rows.map(rowSemester),["1111","1112","1112"]);
  assert.equal(rows[0].name,"操行");
  assert.equal(summary,null);
});

test("課號讀不清保留核對列，不將一般零學分課當成操行", () => {
  const [r] = parseGrid([{group:1,fields:["112","1","必","","?","體育","0",""]}]);
  assert.equal(r.name,"體育");
  assert.deepEqual(rowWarnings(r),["課號","成績"]);
});

test("雙行課名的成績欄可改用整數倍率重試，保留有效成績", async () => {
  const { needsScoreRetry, scoreScales } = await import("./transcriptGrid.js");
  assert.deepEqual(scoreScales(578,32),[4.2,4,3]);
  assert.deepEqual(scoreScales(578,16),[4.2]);
  for (const raw of ["so","9o",""]) assert.equal(needsScoreRetry(raw),true);
  for (const raw of ["90","54*","通過","P","0"]) assert.equal(needsScoreRetry(raw),false);
});
