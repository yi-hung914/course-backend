# NTUNHS 課程規劃助手

[GitHub 原始碼](https://github.com/yi-hung914/course-backend) · [學生端](https://yi-hung914.github.io/course-backend/) · [管理端](https://yi-hung914.github.io/course-backend/admin.html) · [提交紀錄](https://github.com/yi-hung914/course-backend/commits/main/)

本系統協助國北護學生規劃課程。擬排與收藏只會更新本系統的資料，正式選課仍須到學校系統完成。

## 系統架構圖

```mermaid
flowchart LR
    G["GitHub main"] -->|推送| A["GitHub Actions"]
    A -->|建置並發布| P["GitHub Pages"]
    P -->|React 與 Vite 建置檔| S["學生瀏覽器"]
    P -->|admin.html| M["管理者瀏覽器"]
    S -->|本機辨識| O["Tesseract.js"]
    O -->|辨識結果供核對| S
    S <-->|HTTPS JSON| B["Render · Node.js / Express"]
    M <-->|HTTPS 帳號管理與 Excel 匯入| B
    B --> R["登入驗證與角色檢查"]
    B --> L["課程查詢、課表、收藏與修課紀錄"]
    R --> D["Prisma Client 與 SQL"]
    L --> D
    D <-->|讀寫| DB[("PostgreSQL")]
```

- `frontend/src/` 包含 React 介面、API 連線和課表狀態。`lib/` 內的規則式助理解析時段、關鍵字及學分，另處理衝堂替代、OCR 與選修認定。根目錄的 `index.html` 為早期版本。
- 後端由 server.js 啟動，app.js 組裝 Express 中介層與路由。各模組職責見下表。
- `prisma/schema.prisma` 定義主要資料模型。部分欄位和資料表由啟動時的 SQL 建立或確認，包括管理角色、修課紀錄與課程摘要。請保留這些資料表。
- 學生成績截圖在瀏覽器內辨識，系統會查詢課號並在確認後儲存修課資料。帳號密碼以 bcrypt 雜湊保存，API 使用 JWT，更新權杖由 HttpOnly Cookie 傳送。

### 後端模組與測試

| 模組 | 職責 |
| --- | --- |
| server.js、app.js | 啟動服務、初始化資料表、掛載路由。測試可單獨建立應用程式，避免執行正式環境初始化。 |
| auth.routes.js、auth.controller.js | 定義帳號路由，處理註冊、登入、更新與登出。個人資料與密碼管理沿用 admin.routes.js。 |
| auth.middleware.js、lib/session.js | 共用身分驗證、登入期限與 Cookie 管理。 |
| course、planner、section 的 routes.js 與 controller.js | 分別負責課程、課表與班別的路由及業務邏輯。 |
| admin.routes.js、lib/courseImport.js、lib/courseInfo.js | 管理課程與帳號、解析 Excel、儲存課程摘要。 |
| maintenance.routes.js | 保留舊版匯入與維護介面。舊上傳器的 /api/admin/migrate 僅回覆完成通知，不會執行資料轉換。 |
| prismaClient.js、lib/http.js | 提供共用資料庫用戶端與 HTTP 錯誤回應。 |

執行 npm test 會一併執行 scripts/api-contract.test.mjs。這組測試使用本機臨時連接埠及模擬資料，核對身分驗證、舊版匯入與錯誤回應，不需設定正式資料庫。

## 本機安裝

準備 Git、Node.js 與 npm、PostgreSQL。建議使用支援中的 Node.js 22 LTS（22.13 以上）或 24 LTS。實際驗證版本以檢測報告為準。

```sh
git clone https://github.com/yi-hung914/course-backend.git
cd course-backend
npm ci
npm --prefix frontend ci
```

若檢查指定分支或提交，請在安裝前先切換到報告所列版本。Windows PowerShell 若不允許執行 npm.ps1，可改用 `npm.cmd`。

在根目錄建立未納入版本控制的 `.env`，或直接使用環境變數。每個環境請分別產生金鑰。不得將實際值、登入回應、個人成績或憑證檔放進 Git、簡報或日誌。

| 變數 | 設定方式 |
| --- | --- |
| `DATABASE_URL` | 必填，指向獨立 PostgreSQL 資料庫的連線字串。本機測試請使用空白測試庫。 |
| `JWT_ACCESS_SECRET` | 必填，使用至少 32 個隨機位元組產生的私密值。舊版相容名稱為 `JWT_SECRET`。 |
| `NODE_ENV`、`PORT` | 本機使用 development 與 3000。正式環境使用 production 及平台指定的連接埠。 |
| `ADMIN_EMAIL`、`ADMIN_PASSWORD` | 選用，首次建立管理者時成對提供。先確認帳號歸屬，既有同名帳號可能升為管理者。初始化後移除這兩項。 |
| `FRONTEND_ORIGINS` | 額外前端來源，以逗號分隔，包含通訊協定與連接埠，不含路徑。若使用舊版 `CORS_ORIGIN`，兩份清單須一致。 |
| `ACCESS_TOKEN_TTL`、`REFRESH_DAYS` | 選用，調整登入有效期與更新天數。 |
| `COURSE_DATA_SEMESTER` | 選用，設定課程資料學期，例如 1151。 |
| `IMPORT_SECRET` | 僅供舊版維護腳本使用，一般管理端 Excel 匯入不需要此值。 |

第一次安裝只在**新建的空白測試資料庫**執行 `npx prisma db push`。既有資料庫請先備份、核對 Prisma 與手寫 SQL 的差異，在測試環境驗證遷移。不要對使用中的資料庫執行重設或強制同步。

1. 在根目錄執行 `npm start`，確認 http://localhost:3000/health 回應 `ok`，並查看資料表初始化是否成功。
2. 另一個終端機執行 `npm --prefix frontend run dev`，開啟 http://localhost:5173/course-backend/ 。管理端位於同一路徑的 `admin.html`。
3. 測試管理者登入後，在「匯入課程」選擇授權使用的學校 Excel，先核對學期、課程與時段筆數，再確認寫入。請避免覆蓋正式學期。
4. 學生登入後可搜尋、收藏、點空堂找課與加入課表。課表異動自動儲存，可重新整理核對。修課紀錄可匯入成績截圖，核對辨識結果後再儲存。

## 部署與驗收

1. **PostgreSQL**　建立專用資料庫與最低必要權限帳號，依前述步驟準備結構。後端啟動會執行部分建表與欄位檢查，請確認部署帳號有必要權限。
2. **Render**　以專案根目錄建立 Node Web Service，建置指令 `npm ci`（postinstall 產生 Prisma Client），啟動指令 `npm start`，健康檢查 `/health`。以平台私密變數設定資料庫、金鑰和正式環境。後端部署分支與自動部署由 Render 控制。
3. **GitHub Pages**　在 Settings → Pages 選擇 GitHub Actions。`.github/workflows/deploy-frontend.yml` 由 main 推送或手動觸發，建置 `frontend`、複製 `admin.html`，發布 `frontend/dist`。若改用其他網域，請同步修改 `frontend/src/api.js`、`admin.html` 的 API 位址、`frontend/vite.config.js` 的 base 與後端允許來源。
4. **驗收與回復**　先檢查健康端點與建置日誌，再用測試帳號確認登入、跨頁課表保存、收藏及管理者匯入預覽。若發生問題，可重新部署先前驗證過的 Git 提交。資料庫變更另依備份與遷移程序處理。

## 檢測與重現

受測版本 [827edf1](https://github.com/yi-hung914/course-backend/commit/827edf169e06b4aec0c861f44df28136236ef8ce)　·　[原始碼檢測報告](docs/reports/01-source.pdf)　·　[套件弱點掃描報告](docs/reports/02-dependencies.pdf)

本次檢測涵蓋原始碼與套件依賴，未執行線上網站動態掃描。

在乾淨的 Git 工作區先安裝前後端套件，再逐項執行下列指令。

```sh
npm --prefix tools/check ci --ignore-scripts
npm run check:source
npm test
npm --prefix frontend run build
npm audit --include=dev --audit-level=moderate
npm --prefix frontend audit --include=dev --audit-level=moderate
npm --prefix tools/check audit --include=dev --audit-level=moderate
gitleaks git --log-opts=HEAD --redact=100 --no-banner
```

- 原始碼檢查由 `tools/check/run.mjs` 執行。使用 ESLint、security、no-secrets 檢查 JS、JSX 及 HTML 內嵌程式，另以專案規則檢查上述檔案及 PowerShell 的帳密字面值。只輸出檔案、行號和規則資訊。Gitleaks 需另行安裝。
- `npm test` 使用模擬資料及本機隔離測試，涵蓋 Excel、Prisma、匯入權限、課程搜尋、選修、課表與成績辨識。`test:auth` 等整合測試另需本機服務及專用測試帳號，從 `TEST_EMAIL`、`TEST_PASSWORD` 讀取。`scripts/test-api.js` 會在本機嘗試註冊，僅於設定 `TEST_COURSE_ID` 時加入測試課程。
- 三份 npm 依賴稽核涵蓋開發依賴。以 JSON 中的 moderate、high、critical 都為零作為依賴門檻。靜態檢查的 error 不等同風險分級。CDN 檔案、站台設定和執行中網站不在 npm 涵蓋範圍。詳見 [套件維護說明](SECURITY-DEPENDENCIES.md)。
- 若舊版測試帳密曾用於真實環境，請立即更換並撤銷相關登入。刪除現行程式中的字串不會清除 Git 歷史。

## Git 分工紀錄

以下按 `33e9da6` 以前含該版的 64 筆提交整理。保留原始作者顯示名稱，不推定不同名稱代表不同組員。

| Git 作者 | 提交數 | 可核對的工作與代表提交 |
| --- | ---: | --- |
| hung | 28 | 管理後台 `4949897`、課程摘要與衝堂替代 `e6cf5b6` |
| isbdh127-eric | 19 | 空堂找課 `2d70892`、課表自動儲存 `42b2d78`、選修認定 `86bc6c7` |
| Eric | 15 | 後端初版 `6256231`、匯入 API `a5b12c3`、Prisma 設定 `64d7610` |
| yi-hung914 | 1 | Pages 自動部署 `e8ccbae` |
| yihung914 | 1 | 動態查詢、篩選與 PDF 匯出 `beadff8` |

可用 `git shortlog -sn 33e9da6` 核對統計，或執行 `git log --format="%h %ad %an %s" --date=short` 檢視後續變更。
