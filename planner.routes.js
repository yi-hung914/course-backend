import { Router } from "express";
import { addPlannerItem, savePlanner, getPlanner } from "./planner.controller.js";
import { requireAuth } from "./admin.routes.js";

const router = Router();

// 【修改】課表要先驗證登入憑證（JWT），才知道是哪個使用者；
//   原本只看前端傳的 x-user-id，知道別人的 ID 就能改別人的課表
router.use(requireAuth);

router.post("/", addPlannerItem);

// 【新增】讀取 / 整份儲存使用者的擬排課表
//   這兩條會比 server.js 下面的 app.get("/api/planner", requireAuth, ...) 先被比對到
router.get("/", getPlanner);
router.put("/", savePlanner);

export default router;
