import { fileURLToPath } from "node:url";
import { createAuthRouter } from "./auth.routes.js";
import { createMaintenanceRouter, registerDatabaseInfo } from "./maintenance.routes.js";
import { handleRequestError } from "./lib/http.js";
import courseRoutes from "./course.routes.js";
import cookieParser from "cookie-parser";
import cors from "cors";
import bcrypt from "bcrypt";
import express from "express";
import plannerRoutes from "./planner.routes.js";
import sectionRoutes from "./section.routes.js";
import { createAdminRouter, createAccountRouter } from "./admin.routes.js";
import { createFavoriteRouter } from "./favorite.routes.js";
import { createTranscriptRouter } from "./transcript.routes.js";
import { createCourseInfoRouter } from "./lib/courseInfo.js";

const serverFile = fileURLToPath(new URL("./server.js", import.meta.url));

export function createApp({ prisma }) {
  const app = express();
  const allowedOrigins = [
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://yi-hung914.github.io",
    ...String(process.env.FRONTEND_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean),
  ];

  app.use(cors({
    origin: function(origin, callback) {
      // 允許沒有 origin 的請求（像 curl / Postman）
      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("CORS blocked: " + origin), false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-user-id"],
  }));

  app.options(/.*/, cors());

  app.get("/__version", (req, res) => {
    res.send("backend-version: 2026-01-22-debugdb-A");
  });

  registerDatabaseInfo(app);

  // 保留舊版 CORS_ORIGIN 的回應標頭設定。
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : true,
      credentials: true,
    })
  );

  app.use(express.json({ limit: "20mb" }));
  app.use(cookieParser());
  app.use("/api/courses", courseRoutes);
  app.use("/api/sections", sectionRoutes);

  app.use((req, res, next) => {
    console.log("REQ:", req.method, req.path);
    next();
  });

  app.get("/health", (req, res) => res.send("ok"));

  app.use("/api/planner", plannerRoutes);

  app.get("/", (_, res) => res.send("選課系統後端正在運作中 🚀"));
  app.get("/__whoami", (_, res) =>
    res.json({ file: serverFile, time: new Date().toISOString() })
  );

  app.use(createMaintenanceRouter({ prisma }));

  app.use("/api/auth", createAuthRouter({ prisma, bcrypt }));
  app.use("/api/auth", createAccountRouter({ prisma, bcrypt }));
  app.use("/api/admin", createAdminRouter({ prisma, bcrypt }));
  app.use("/api/favorites", createFavoriteRouter({ prisma }));
  app.use("/api/transcript", createTranscriptRouter({ prisma }));
  app.use("/api/course-info", createCourseInfoRouter({ prisma }));

  app.use(handleRequestError);
  return app;
}
