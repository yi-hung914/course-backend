import test from 'node:test';
import assert from 'node:assert/strict';
import { querySectionCards } from '../section.controller.js';

function card(id, day, start, end) {
  return {
    id, quota: 2, _count: {plannerItems: 1},
    course: {id: 'course-' + id, name: '課程' + id},
    schedules: [{day, start, end}],
  };
}

test('班別卡片以驗證身分判定已選課程與重疊節次，匿名查詢只取公開資料', async t => {
  const rows = [card('A',1,2,3), card('B',1,3,3), card('C',1,4,5), card('D',2,2,3)];
  const plans = t.mock.fn(async () => [
    {sectionId:'A', section:rows[0]},
  ]);

  const list = t.mock.fn(async () => rows);
  const db = {plannerItem:{findMany:plans}, section:{count:async()=>rows.length,findMany:list}};
  const listSectionCards = (req,res) => querySectionCards(req,res,db);
  const res = {json: value => value};
  const anon = await listSectionCards({query:{page:'-1',pageSize:'1000'}},res);
  assert.equal(plans.mock.callCount(),0);
  assert.equal(anon.page,1);
  assert.equal(list.mock.calls[0].arguments[0].take,100);
  const result = await listSectionCards({query:{page:'2',pageSize:'4'},userId:'local-test'},res);
  assert.deepEqual(plans.mock.calls[0].arguments[0].where,{userId:'local-test'});
  assert.equal(list.mock.calls[1].arguments[0].skip,4);
  assert.deepEqual(result.items.map(x=>x.canAdd),[false,false,true,true]);
  assert.equal(result.items[0].isSelected,true);
  assert.deepEqual(result.items[1].conflictWith,['課程A']);
});
