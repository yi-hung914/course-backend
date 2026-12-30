// section.routes.js
import { Router } from "express";
import { listSectionCards } from "./section.controller.js";
import { requireAuth } from "./auth.middleware.js";

const router = Router();

// SECTION-CARDS（課程卡）
router.get("/cards", (req, res, next) => {
  if (req.headers.authorization) return requireAuth(req, res, next);
  next();
}, listSectionCards);

export default router;
