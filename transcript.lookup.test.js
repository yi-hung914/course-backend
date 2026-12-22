import test from "node:test";
import assert from "node:assert/strict";
import { createTranscriptRouter } from "./transcript.routes.js";
import { parseTranscriptText, applyLookup } from "./frontend/src/lib/transcript.js";

test("查詢保留英數課號，回填通識體育課名與零學分", async () => {
  const catalog = [
    { code:"1D1201713011A0", semester:"1132", name:"體育-羽球2", credits:0, type:"general" },
    { code:"111401716013D0", semester:"1132", name:"體育-桌球2", credits:0, type:"general" },
  ];
  const prisma = {course:{findMany: async ({where}) =>
    catalog.filter(c => where.OR.some(o => c.code.startsWith(o.code.startsWith)))
  }};
  const router = createTranscriptRouter({prisma});
  const lookup = router.stack.find(l => l.route?.path === "/lookup").route.stack[0].handle;
  const items = catalog.map(c => ({code:c.code.slice(0,11), semester:c.semester}));
  const data = await new Promise((resolve,reject) => lookup({body:{items}}, {json:resolve}, reject));
  assert.deepEqual(Object.keys(data.items), ["1D120171301@1132","11140171601@1132"]);
  const {rows} = parseTranscriptText("113 2 必 1D120171301 BE-Tx2 0 90");
  const [r] = applyLookup(rows,data.items);
  assert.deepEqual([r.name,r.category,r.credits,r.score,r._sameSem],["體育-羽球2","通識",0,"90",true]);
});
