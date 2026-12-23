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

test("資管系將外系專業必修計入系外選修，保留原始必修標記", () => {
  const course = {code:"11120030201",name:"關懷與溝通",category:"專業",req:"必",credits:2,score:"80"};
  const base = [row("23140",10),row("22140",2,{category:"通識"})];
  const s = electiveSummary(home,[...base,course,{...course,category:"通識"},
    {...course,score:"58"},{...course,code:"22140030201"},{...course,code:""}],[]);
  assert.equal(electiveSummary(home,base,[]).outside.earned,12);
  assert.equal(s.outside.earned,14);
  assert.equal(s.inside.earned,0);
  assert.equal(course.req,"必");
  assert.equal(electiveSummary("健康事業管理系",[course],[]).outside.earned,0);
});
test("擬排的外系專業必修只列入擬排學分", () => {
  const c = {deptCode:"11120", type:"core",category:"major",credit:2};
  const s = electiveSummary(home,[],[c,{...c,category:"general"},{...c,deptCode:"22140"}]);
  assert.deepEqual([s.outside.earned,s.outside.planned],[0,2]);
});

test("健康科技導論依學生學制認定，不受開課單位影響", () => {
  const course = row("23140",2,{name:"健康科技導論", code:"23140162101", req:"必"});
  const plan = {deptCode:"21140", code:"211401621011B0", type:"core",category:"major",credit:2};
  for (const program of ["資訊管理系","健康事業管理系","休閒產業與健康促進系","語言治療與聽力學系"]) {
    const s = electiveSummary(program,[course,{...course,req:"選"}],[plan]);
    assert.equal(s.inside.items.length + s.outside.items.length,0);
  }
  for (const program of ["護理系","二年制健康事業管理系","資訊管理系碩士班"]) {
    assert(departments.includes(program));
    const s = electiveSummary(program,[course,{...course,score:"50"}],[plan]);
    assert.deepEqual([s.outside.earned,s.outside.planned],[2,2]);
  }
  assert.equal(electiveSummary(home,[row("11120",2,{req:"必"}),course],[]).outside.earned,2);
  assert.equal(electiveSummary("護理系",[{...course,code:""}],[]).outside.earned,2);
});
