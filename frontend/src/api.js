// ===== 呼叫後端 API =====
//   - 在自己電腦開（localhost / 127.0.0.1）→ 連本機後端 http://localhost:3000
//   - 在 GitHub Pages 開 → 連雲端後端（Render）
const CLOUD_API_BASE = "https://ntunhs-course-planner.onrender.com";
const IS_LOCAL_PAGE = ["localhost", "127.0.0.1", ""].includes(location.hostname);
export const API_BASE = IS_LOCAL_PAGE ? "http://localhost:3000" : CLOUD_API_BASE;

// 登入狀態（token 和 userId）；重新整理後從 localStorage 讀回
export const auth = {
  accessToken: localStorage.getItem("accessToken") || "",
  userId: localStorage.getItem("userId") || "",
};

export function setAuth(token, userId) {
  auth.accessToken = token;
  auth.userId = userId;
  if (token) {
    localStorage.setItem("accessToken", token);
    localStorage.setItem("userId", userId);
  } else {
    localStorage.removeItem("accessToken");
    localStorage.removeItem("userId");
  }
}

// ===== 登入過期處理 =====
//   登入憑證有期限，過期後後端回 401（code: ACCESS_INVALID）。
//   這時跳出「重新輸入密碼」視窗，登入成功後自動重送剛才的請求，畫面上的資料不會不見。
//   App.jsx 會用 setReauthHandler 註冊顯示視窗的函式；回傳 true = 已重新登入，false = 使用者選擇登出
let reauthHandler = null;
let reauthPromise = null;   // 同時有好幾個請求過期時，只跳一次視窗
export function setReauthHandler(fn) { reauthHandler = fn; }
function reauth() {
  if (!reauthHandler) return Promise.resolve(false);
  if (!reauthPromise) reauthPromise = reauthHandler().finally(() => { reauthPromise = null; });
  return reauthPromise;
}

// 統一的 API 呼叫函式：自動帶登入憑證（token），錯誤時丟出後端的訊息
export async function apiFetch(path, { method = "GET", body, signal, headers = {} } = {}) {
  const send = () => fetch(`${API_BASE}${path}`, {
    method, signal,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(auth.accessToken ? { Authorization: `Bearer ${auth.accessToken}` } : {}),
      // 舊版後端用 x-user-id 認人；新版改看 token、不採用這個欄位。保留是為了部署交接那幾分鐘也能用
      ...(auth.userId ? { "x-user-id": auth.userId } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  let res = await send();
  let text = await res.text();

  // 登入過期 → 請使用者重新輸入密碼，成功後重送一次（登入、註冊本身不用）
  if (res.status === 401 && auth.accessToken && !path.startsWith("/api/auth/login") && !path.startsWith("/api/auth/register")) {
    let code = "";
    try { code = JSON.parse(text)?.code || ""; } catch { /* 不是 JSON */ }
    if (code === "ACCESS_INVALID" && await reauth()) {
      res = await send();
      text = await res.text();
    }
  }

  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }

  if (!res.ok) {
    throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
  }
  return data;
}

// 解開 JWT 中間那段，拿到 userId
export function parseJwtPayload(token) {
  try {
    const base64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(
      atob(base64).split("").map(c => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2)).join("")
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}
