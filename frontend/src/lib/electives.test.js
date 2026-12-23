import test from "node:test";
import assert from "node:assert/strict";
import { electiveSummary, departments } from "./electives.js";

const row = (prefix, credits, patch = {}) => ({
  code: prefix + "012301", req:"選", category:"專業", score:"80", credits, ...patch
});
const home = "資訊管理系";
test("同系跨學制，通識一律系外，兩項分開累計", () => {
  assert(departments.includes(home));
  const rows = [row("22140",16), row("22160",3,{code:"221600123011A0"}), row("23140",15),
    row("22140",2,{category:"通識"}), row("",2,{category:"通識"})];
  const s = electiveSummary(home,rows,[]);
  assert.equal(s.inside.earned,19);
  assert.equal(s.outside.earned,19);
  assert.equal(electiveSummary("休閒產業與健康促進系",rows,[]).inside.earned,15);
});
test("排除必修、未過與停修，未出分及未知系所另列", () => {
  const s = electiveSummary(home,[row("22140",2,{req:"必"}),row("22140",2,{score:"59"}),
    row("22140",2,{note:"停修"}),row("22140",3,{score:""}),row("99999",2),
    row("22140",1,{score:"抵免"})],[]);
  assert.deepEqual([s.inside.earned,s.outside.earned,s.pending.earned,s.unknown.earned],[1,0,3,2]);
});
test("課表擬排另列，通識不依系所", () => {
  const c = {deptCode:"22140",category:"major",type:"elective",credit:3};
  const s = electiveSummary(home,[],[c,{...c,category:"general"},{...c,type:"core"}]);
  assert.deepEqual([s.inside.earned,s.outside.earned,s.inside.planned,s.outside.planned],[0,0,3,3]);
});

test("非標準課號不依前綴推斷，超修不抵另一項門檻", () => {
  const s = electiveSummary(home,[row("22140",20),row("22140",2,{code:"221400012301"})],[]);
  assert.deepEqual([s.inside.earned,s.outside.earned,s.unknown.earned],[20,0,2]);
});
