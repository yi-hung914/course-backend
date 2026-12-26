// 登入過期時跳出的「重新輸入密碼」視窗
//   用 <dialog> 顯示，才能蓋在空堂找課等其他視窗上面
//   重新登入成功後，剛才失敗的動作（收藏、儲存修課紀錄……）會自動重送，畫面上的資料都保留
import React, { useEffect, useRef, useState } from "react";
import { apiFetch, auth, parseJwtPayload, setAuth } from "../api.js";

export default function ReauthDialog({ user, onDone }) {
  const ref = useRef(null);
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function submit(e) {
    e?.preventDefault();
    if (!pass) return setMsg("請輸入密碼");
    setBusy(true);
    setMsg("");
    try {
      const data = await apiFetch("/api/auth/login", { method: "POST", body: { email: user, password: pass } });
      const token = data.accessToken || "";
      const payload = parseJwtPayload(token);
      const uid = payload?.userId || payload?.uid || payload?.id || payload?.sub || "";
      if (!token || !uid) throw new Error("登入失敗，請再試一次");
      if (auth.userId && uid !== auth.userId) throw new Error("帳號不一致，請按「登出」後重新登入");
      setAuth(token, uid);
      onDone(true);
    } catch (err) {
      setMsg(/請重新登入|請先登入|ACCESS_INVALID|HTTP 401/.test(err.message) ? "密碼不正確" : err.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="reauth-dialog" aria-labelledby="reauth-title"
      onCancel={e => e.preventDefault()}>
      <form className="pw-modal-content" onSubmit={submit}>
        <h3 id="reauth-title">登入已過期</h3>
        <p className="reauth-tip">為了保護帳號，登入一段時間後需要重新輸入密碼。<br />畫面上的資料都會保留，輸入後會繼續剛才的動作。</p>
        <input type="text" value={user} disabled aria-label="學號" />
        <input type="password" placeholder="密碼" autoComplete="current-password" autoFocus
          value={pass} onChange={e => setPass(e.target.value)} />
        <div className="pw-msg">{msg}</div>
        <button className="login-btn" type="submit" disabled={busy}>{busy ? "登入中..." : "重新登入"}</button>
        <button className="reauth-logout" type="button" disabled={busy} onClick={() => onDone(false)}>登出</button>
      </form>
    </dialog>
  );
}
