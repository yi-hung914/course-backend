/**
 * 測試後端 API 是否正常回應。
 * 用於快速檢查服務健康狀態。
 */

const BASE = "http://127.0.0.1:3000";
const { TEST_EMAIL, TEST_PASSWORD } = process.env;
if (!TEST_EMAIL || !TEST_PASSWORD) throw new Error("請先設定 TEST_EMAIL 和 TEST_PASSWORD");

// Node 18+ 有內建 fetch
let accessToken = "";

async function request(method, path, body, auth = false) {
  const headers = { "Content-Type": "application/json" };
  if (auth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }

  console.log(`\n[${method}] ${path}`);
  console.log("Status:", res.status);

  if (!res.ok && !(path === "/api/auth/register" && res.status === 409)) {
    throw new Error("Local API test failed");
  }
  return json;
}

async function run() {
  console.log("🚀 API 測試開始");

  // 1️⃣ Health check
  await request("GET", "/health");

  // 2️⃣ Register（重複註冊失敗是正常的）
  await request("POST", "/api/auth/register", {
    email: TEST_EMAIL,
    password: TEST_PASSWORD,
  });

  // 3️⃣ Login
  const login = await request("POST", "/api/auth/login", {
    email: TEST_EMAIL,
    password: TEST_PASSWORD,
  });

  accessToken = login?.accessToken;
  if (!accessToken) {
    console.error("❌ 沒拿到 accessToken，測試中止");
    process.exitCode = 1;
    return;
  }

  console.log("✅ accessToken OK");

  // 4️⃣ Courses list
  await request("GET", "/api/courses");

  // 5️⃣ Course search
  await request("GET", "/api/courses/search?q=英文&page=1&pageSize=5");

  // 6️⃣ Planner list（需要登入）
  await request("GET", "/api/planner", null, true);

  // 指定測試課程才會寫入本機課表。
  if (process.env.TEST_COURSE_ID) {
    await request("POST", "/api/planner", { courseId: process.env.TEST_COURSE_ID }, true);
  }

  // 8️⃣ 再看一次 planner
  await request("GET", "/api/planner", null, true);

  console.log("\n🎉 API 測試結束");
}

run().catch(() => {
  console.error("🔥 測試過程發生錯誤");
  process.exitCode = 1;
});


