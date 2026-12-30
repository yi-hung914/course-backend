import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createApp } from "../app.js";

// Each test runs a loopback server with disposable credentials and in-memory data.
async function fixture(t, db = {}) {
  const old = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString("hex");
  const server = createApp({ prisma: db }).listen(0, "127.0.0.1");
  t.after(async () => {
    if (old === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = old;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  return (path, body, headers = {}) => fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("健康檢查與首頁維持相同內容", async t => {
  const request = await fixture(t);
  assert.equal(await (await request("/health")).text(), "ok");
  assert.equal(await (await request("/")).text(), "選課系統後端正在運作中 🚀");
});

test("註冊、重複註冊、登入、個人帳號、更新與登出", async t => {
  let user;
  const sessions = new Map();
  const request = await fixture(t, {
    user: {
      findUnique: async ({select}) => select ? {id:user.id} : user,
      create: async ({data}) => {
        user = {id:"test-user", ...data};
        return {id:user.id, email:user.email};
      },
    },
    refreshToken: {
      create: async ({data}) => sessions.set(data.tokenHash, data),
      findUnique: async ({where}) => sessions.get(where.tokenHash),
      update: async ({where, data}) => Object.assign(sessions.get(where.tokenHash), data),
      updateMany: async ({where, data}) => Object.assign(sessions.get(where.tokenHash), data),
    },
    $transaction: operations => Promise.all(operations),
  });
  const account = {email:"student@example.invalid", password:randomBytes(16).toString("hex")};
  const registration = await request("/api/auth/register", account);
  assert.equal(registration.status, 200);
  assert.equal((await registration.json()).data.id, user.id);
  assert.equal((await request("/api/auth/register", account)).status, 409);
  const login = await request("/api/auth/login", account);
  const {accessToken, user:profile} = await login.json();
  assert.equal(profile.role, "student");
  assert.equal(profile.id, user.id);
  const me = await request("/api/auth/me", undefined, {Authorization:"Bearer " + accessToken});
  assert.equal(me.status, 200);
  const cookie = login.headers.get("set-cookie");
  assert.ok(cookie.includes("HttpOnly") && cookie.includes("Path=/api/auth/refresh"));
  const refresh = await request("/api/auth/refresh", {}, {Cookie:cookie.split(";")[0]});
  assert.equal(refresh.status, 200);
  assert.ok((await refresh.json()).accessToken);
  assert.equal(sessions.size, 2);
  const [first, second] = [...sessions.values()];
  assert.equal(first.replacedBy, second.tokenHash);
  assert.ok(first.revokedAt);
  const logout = await request("/api/auth/logout", {});
  assert.deepEqual(await logout.json(), {ok:true});
  assert.ok(logout.headers.get("set-cookie").includes("refresh_token=;"));
});

test("缺少必要資料時回傳原有狀態與代碼", async t => {
  const request = await fixture(t);
  assert.equal((await request("/api/auth/register", {})).status, 400);
  assert.equal((await request("/api/auth/login", {})).status, 400);
  const missing = await request("/api/auth/refresh", {});
  assert.equal(missing.status, 401);
  assert.equal((await missing.json()).code, "REFRESH_MISSING");
  for (const path of ["/api/planner", "/api/favorites", "/api/transcript", "/api/auth/me"]) {
    const res = await request(path);
    assert.equal(res.status, 401);
    assert.equal((await res.json()).code, "ACCESS_INVALID");
  }
});

test("更新登入資料時若儲存失敗，清除 Cookie 並維持錯誤回應格式", async t => {
  const request = await fixture(t, {
    refreshToken: {findUnique: async () => { throw new Error("simulated storage failure"); }},
  });
  const res = await request("/api/auth/refresh", {}, {Cookie:"refresh_token=" + randomBytes(16).toString("hex")});
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), {ok:false, message:"SERVER_ERROR"});
  assert.ok(res.headers.get("set-cookie").includes("refresh_token=;"));
});

test("舊版匯入端點保留計數、跳過重複及完成通知行為", async t => {
  const old = process.env.IMPORT_SECRET;
  process.env.IMPORT_SECRET = randomBytes(24).toString("hex");
  t.after(() => {
    if (old === undefined) delete process.env.IMPORT_SECRET;
    else process.env.IMPORT_SECRET = old;
  });
  const items = [{semester:"1151", subjectCode:"0001"}];
  const request = await fixture(t, {
    rawCourse: {
      createMany: async args => {
        assert.deepEqual(args, {data:items, skipDuplicates:true});
        return {count:1};
      },
      count: async () => 1,
    },
    course: {count: async () => 2},
    section: {count: async () => 3},
    schedule: {count: async () => 4},
  });
  const headers = {"x-import-secret":process.env.IMPORT_SECRET};
  const imported = await request("/api/admin/import/raw-courses", {items}, headers);
  assert.deepEqual(await imported.json(), {ok:true, inserted:1});
  const counts = await request("/api/admin/debug-counts", undefined, headers);
  assert.deepEqual(await counts.json(), {ok:true, raw:1, course:2, section:3, schedule:4});
  const done = await request("/api/admin/migrate", {}, headers);
  assert.deepEqual(await done.json(), {ok:true});
});

test("本機前端跨來源預檢及 JSON 格式錯誤沿用原有回應", async t => {
  const request = await fixture(t);
  const url = (await request("/health")).url;
  const origin = "http://localhost:5173";
  const endpoint = new URL("/api/auth/login", url);
  const preflight = await fetch(endpoint, {
    method: "OPTIONS",
    headers: {Origin:origin, "Access-Control-Request-Method":"POST"},
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
  const invalid = await fetch(endpoint, {
    method: "POST", headers: {"Content-Type":"application/json"}, body:"{",
  });
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), {error:"REQUEST_ERROR"});
});
