import jwt from "jsonwebtoken";
import { fail } from "./lib/http.js";

export function getAccessSecret() {
  return process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET || null;
}

// 驗證 Authorization: Bearer <accessToken>，成功後 req.userId = 使用者 id
export function requireAuth(req, res, next) {
  const secret = getAccessSecret();
  const [type, token] = String(req.headers.authorization || "").split(" ");
  if (!secret || type !== "Bearer" || !token) {
    return fail(res, 401, "請先登入", { code: "ACCESS_INVALID" });
  }
  try {
    req.userId = jwt.verify(token, secret).sub;
  } catch {
    return fail(res, 401, "登入已過期，請重新登入", { code: "ACCESS_INVALID" });
  }
  next();
}
