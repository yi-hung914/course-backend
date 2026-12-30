import crypto from "node:crypto";

export function accessTtl() {
  return process.env.ACCESS_TOKEN_TTL || "12h";
}

// 允許用 .env 控制（沒有就用 14 天）
export function refreshTtlMs() {
  const days = Number(process.env.REFRESH_DAYS || 14);
  return days * 24 * 60 * 60 * 1000;
}

// refresh token 本體：高熵隨機值（只給前端 cookie，不存 DB）
export function generateRefreshToken() {
  return crypto.randomBytes(48).toString("base64url");
}

// DB 只存 hash
export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function isProd() {
  return process.env.NODE_ENV === "production";
}

function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: isProd(), // ✅ production 才要求 https
    sameSite: "lax",
    path: "/api/auth/refresh",
    maxAge: refreshTtlMs(),
  };
}

export function setRefreshCookie(res, token) {
  res.cookie("refresh_token", token, refreshCookieOptions());
}

export function clearRefreshCookie(res) {
  // ✅ 清除 cookie 時要用「同一組 options 的關鍵欄位」
  res.clearCookie("refresh_token", {
    path: "/api/auth/refresh",
    sameSite: "lax",
    secure: isProd(),
  });
}
