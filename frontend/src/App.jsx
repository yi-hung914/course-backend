import React, { useEffect, useState } from "react";
import { setAuth, setReauthHandler } from "./api.js";
import { clearRecCache } from "./lib/assistant.js";
import { clearCourseInfoCache } from "./lib/courseInfo.js";
import { AppProvider, useApp } from "./AppContext.jsx";
import LoginPage from "./components/LoginPage.jsx";
import Navbar from "./components/Navbar.jsx";
import DepartmentPicker from "./components/DepartmentPicker.jsx";
import CourseSearch from "./components/CourseSearch.jsx";
import AnalysisPage from "./components/AnalysisPage.jsx";
import SchedulePage from "./components/SchedulePage.jsx";
import TranscriptPage from "./components/TranscriptPage.jsx";
import CourseDetailModal from "./components/CourseDetailModal.jsx";
import PasswordModal from "./components/PasswordModal.jsx";
import ReauthDialog from "./components/ReauthDialog.jsx";
import ConflictDialog from "./components/ConflictDialog.jsx";

export default function App() {
  // session = 登入後的資訊；null = 顯示登入畫面
  const [session, setSession] = useState(null);
  const [reauth, setReauth] = useState(null);   // 登入過期時 = { resolve }，顯示重新登入視窗

  // 登入期間：任何 API 回「登入已過期」時，跳出重新登入視窗並等使用者處理
  useEffect(() => {
    if (!session) return;
    setReauthHandler(() => new Promise(resolve => setReauth({ resolve })));
    return () => setReauthHandler(null);
  }, [session]);

  if (!session) return <LoginPage onLogin={setSession} />;

  // 登出：清掉 token，整個主畫面卸載，下一個人登入是乾淨的狀態
  const logout = () => {
    setAuth("", "");
    clearRecCache();
    clearCourseInfoCache();
    setSession(null);
  };

  // 重新登入視窗關閉：ok = true 已重新登入（繼續剛才的動作）；false = 選擇登出
  const finishReauth = ok => {
    reauth?.resolve(ok);
    setReauth(null);
    if (!ok) logout();
  };

  return (
    <AppProvider key={session.loginAt} user={session.displayId} onLogout={logout}>
      <MainLayout />
      {reauth && <ReauthDialog user={session.displayId} onDone={finishReauth} />}
    </AppProvider>
  );
}

function MainLayout() {
  const { section, conflictReq } = useApp();
  return (
    <div id="app-content">
      <Navbar />
      <div className="main-content">
        <div className={`section-container ${section === "courses" ? "active" : ""}`} id="section-courses">
          <DepartmentPicker />
          <CourseSearch />
        </div>
        <div className={`section-container ${section === "analysis" ? "active" : ""}`} id="section-analysis">
          <AnalysisPage active={section === "analysis"} />
        </div>
        <div className={`section-container ${section === "schedule" ? "active" : ""}`} id="section-schedule">
          <SchedulePage />
        </div>
        <div className={`section-container ${section === "transcript" ? "active" : ""}`} id="section-transcript">
          <TranscriptPage active={section === "transcript"} />
        </div>
      </div>
      <CourseDetailModal />
      <PasswordModal />
      {conflictReq && <ConflictDialog />}
    </div>
  );
}
