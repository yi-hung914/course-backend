import jwt from "jsonwebtoken";
import { getAccessSecret } from "./auth.middleware.js";
import {
  accessTtl, refreshTtlMs, generateRefreshToken, hashToken,
  setRefreshCookie, clearRefreshCookie,
} from "./lib/session.js";

function authError(res, code, message = "請重新登入", status = 401) {
  return res.status(status).json({ ok: false, code, message });
}

export function createAuthController({ prisma, bcrypt }) {
  async function register(req, res) {
    const { email, password, username } = req.body ?? {};
    if (!email || !password || password.length < 6) {
      return res.status(400).json({ ok: false, message: "註冊資料不完整" });
    }

    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) {
      return res.status(409).json({ ok: false, message: "Email 已被註冊" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { email, username: username ?? null, passwordHash },
      select: { id: true, email: true, username: true, createdAt: true },
    });

    res.json({ ok: true, data: user });
  }

  async function login(req, res) {
    const { email, password } = req.body ?? {};
    const secret = getAccessSecret();

    if (typeof email !== "string" || typeof password !== "string" || !email || !password || !secret) {
      return res.status(400).json({ ok: false, message: "登入失敗" });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return authError(res, "ACCESS_INVALID");

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return authError(res, "ACCESS_INVALID");

    const accessToken = jwt.sign({ sub: user.id }, secret, { expiresIn: accessTtl() });

    const refreshToken = generateRefreshToken();
    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + refreshTtlMs()),
      },
    });

    setRefreshCookie(res, refreshToken);

    res.json({
      ok: true,
      accessToken,
      user: { id: user.id, email: user.email, username: user.username, role: user.role || "student" },
    });
  }

  // 更新時輪替權杖，若已撤銷的權杖被重用，則撤銷該帳號其餘登入。
  async function refresh(req, res) {
    const secret = getAccessSecret();
    const rt = req.cookies?.refresh_token;

    if (!secret || !rt) {
      return authError(res, "REFRESH_MISSING");
    }

    const oldHash = hashToken(rt);

    const record = await prisma.refreshToken.findUnique({
      where: { tokenHash: oldHash },
    });

    if (!record) {
      clearRefreshCookie(res);
      return authError(res, "REFRESH_MISSING");
    }

    // ✅ Reuse detection：已被撤銷還拿來用
    if (record.revokedAt) {
      // 撤銷該 user 所有仍有效 refresh
      await prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      clearRefreshCookie(res);
      return authError(res, "REFRESH_INVALID");
    }

    // 過期
    if (record.expiresAt < new Date()) {
      clearRefreshCookie(res);
      return authError(res, "REFRESH_INVALID");
    }

    // rotation：產新 refresh
    const newRefreshToken = generateRefreshToken();
    const newHash = hashToken(newRefreshToken);

    await prisma.$transaction([
      prisma.refreshToken.update({
        where: { tokenHash: oldHash },
        data: { revokedAt: new Date(), replacedBy: newHash },
      }),
      prisma.refreshToken.create({
        data: {
          userId: record.userId,
          tokenHash: newHash,
          expiresAt: new Date(Date.now() + refreshTtlMs()),
        },
      }),
    ]);

    const newAccessToken = jwt.sign({ sub: record.userId }, secret, { expiresIn: accessTtl() });

    setRefreshCookie(res, newRefreshToken);
    res.json({ ok: true, accessToken: newAccessToken });
  }

  async function logout(req, res) {
    const rt = req.cookies?.refresh_token;
    clearRefreshCookie(res);

    if (rt) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(rt), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    res.json({ ok: true });
  }

  return { register, login, refresh, logout };
}
