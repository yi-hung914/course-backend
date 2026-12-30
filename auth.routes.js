import { Router } from "express";
import { createAuthController } from "./auth.controller.js";
import { clearRefreshCookie } from "./lib/session.js";
import { fail } from "./lib/http.js";

export function createAuthRouter(dependencies) {
  const router = Router();
  const auth = createAuthController(dependencies);
  router.post("/register", auth.register);
  router.post("/login", auth.login);
  router.post("/refresh", auth.refresh);
  router.post("/logout", auth.logout);

  // Express 5 會將非同步處理函式的例外轉交給錯誤中介層。
  router.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    console.error("[auth]", err?.name);
    if (["/refresh", "/logout"].includes(req.route?.path)) clearRefreshCookie(res);
    return fail(res, 500, "SERVER_ERROR");
  });
  return router;
}
