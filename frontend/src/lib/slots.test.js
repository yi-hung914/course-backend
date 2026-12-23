import test from "node:test";
import assert from "node:assert/strict";
import { fetchSlots, slotOptions } from "./slots.js";

const window = {day:7,start:3,end:4,selected:[],records:[],homeDept:"資訊管理系"};
const time = (day,...session) => ({day,session});
const course = { id:1, code:"22140022901110", name:"測試", credit:2, type:"elective", category:"major", time:[time(7,3,4)] };

test("週日空堂只匹配同日同節，檢查所有上課時段的衝堂",()=>{
  const other = { ...course,id:2,time:[time(7,1),time(1,3)] };
  const multi = { ...course,id:3,time:[time(7,3),time(1,3)] };
  const rows = slotOptions([course,other,multi],{...window,selected:[other]});
  assert.deepEqual(rows.map(o=>[o.c.id,o.fits,o.conflict]),[[1,true,false],[3,false,true]]);
  assert.equal(slotOptions([other],window).length,0);
  assert.equal(slotOptions([course],{...window,selected:[course]}).length,0);
});

test("同課不同班已通過才排除，未通過可推薦，未選系所不推算需求",()=>{
  const record = {code:"22140022901",score:"80",credits:2,req:"選",category:"專業"};
  const [passed] = slotOptions([course],{...window,records:[record]});
  assert(passed.done && !passed.needed);
  const [failed] = slotOptions([course],{...window,records:[{...record,score:"59"}]});
  assert(!failed.done && failed.needed===19 && failed.group==="inside");
  assert.equal(slotOptions([course],{...window,homeDept:""})[0].needed,0);
});

test("資管系外系必修與跨系共同必修依原規則分類",()=>{
  const required = {...course,category:"major",type:"core",code:"111200302011B0"};
  assert.equal(slotOptions([required],window)[0].group,"outside");
  assert(!slotOptions([{...required,code:"231401621011B0"}],window)[0].group);
});

test("搜尋傳遞學期、星期、連續節次並取得每頁資料",async()=>{
  const pages=[];
  const rows=await fetchSlots(async url=>{
    const q = new URL(url,"https://example.org").searchParams;
    assert.equal(q.get("semester"),"1151");
    assert.equal(q.get("day"),"6");
    assert.equal(q.get("period"),"3,4,5");
    pages.push(q.get("page"));
    return {totalPages:2,items:[{id:pages.length}]};
  },"1151",6,3,5);
  assert.deepEqual(pages,["1","2"]);
  assert.equal(rows.length,2);
});
