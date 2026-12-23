# 第 14 題｜線上講座報名系統

課程作業：資通四勤　121271035　謝力翔

GitHub Pages 網址：https://vire7354-creator.github.io/online-webinar/

## 專案架構

- index.html：報名頁、查詢與取消
- admin.html：後台登入、名單、搜尋、統計、CSV 與報名開關
- config.js：Apps Script 網頁應用程式網址（API_URL）
- api.js：集中管理 API 呼叫和錯誤訊息
- app.js：報名頁互動與欄位檢查
- admin.js：後台互動、CSV 匯出
- style.css：響應式樣式，不依賴外部程式庫
- gas/Code.gs：Apps Script 後端（需與部署版本保持一致）
- README.md：架構、API、驗收紀錄與試算表檢視連結

## 部署與管理

1. 在 Google Apps Script 建立專案，貼上 gas/Code.gs，執行 setup() 並授權試算表存取。此函式會建立私人試算表及工作表，並在指令碼屬性儲存 SPREADSHEET_ID 與隨機產生的 ADMIN_PASSWORD。
2. 在 Apps Script 選擇「部署 → 新增部署作業 → 網頁應用程式」，執行身分選擇自己，存取權選擇任何人。將部署後的 /exec 網址填入 config.js。更新程式後需建立新版本並更新部署。
3. 管理者可在 Apps Script「專案設定 → 指令碼屬性」查看 ADMIN_PASSWORD，於 admin.html 登入。請勿將密碼或私人試算表分享給公眾。
4. 僅使用假姓名、假 Email 與假電話測試。正式使用前請將 gas/Code.gs 的示範會議網址換成實際 HTTPS 會議連結並重新部署。

## 資料流

GitHub Pages 只呈現畫面。api.js 透過 fetch(API_URL, { method: "POST", body: JSON.stringify(data) }) 傳送資料，不設定 headers。Apps Script 負責重新驗證欄位、使用 Script Lock 判斷名額和候補、讀寫試算表並回傳 JSON。

名額、截止時間和報名開關存在 settings 工作表。正取取消時，Apps Script 會將候補第一位遞補成正取。會議連結只存在 gas/Code.gs，查詢狀態為正取時才由 lookup 回傳；候補與已取消者不會收到連結。

## API 動作

所有 POST 請求都帶 action，所有回應都有 ok。

| action | 請求資料 | 成功回應 |
| --- | --- | --- |
| info | { "action": "info" } | 活動、名額、正取數、候補數、截止時間、開放狀態、API 版本 |
| register | name、email、phone、serviceUnit、speakerQuestion、consent: true | 查詢碼、狀態、候補順位 |
| lookup | code、email | 狀態、候補順位、遮蔽姓名；正取者另有 meetingLink |
| cancel | code、email | 取消結果與是否有人遞補 |
| adminList | password | 完整名單與正取／候補／已取消統計 |
| adminSet | password、open: true/false | 設定的開放狀態與實際是否能報名 |

錯誤代碼：INVALID（含 field）、CLOSED、DEADLINE、DUPLICATE、NOT_FOUND、ALREADY_CANCELLED、UNAUTHORIZED、ADMIN_PASSWORD_NOT_SET、SETUP_REQUIRED、SCHEMA_MISMATCH、CONFIG_INVALID、SERVER。前端也會顯示 NETWORK 與 API_URL_NOT_SET 等連線提示。

## 工作表欄位

registrations：時間、查詢碼、狀態、姓名、Email、電話、服務單位、想問講者的問題、候補順位。

settings：key、value；預設包含 capacity=5、截止時間 2027-02-28T23:59:00+08:00、open=true 及活動名稱。

## 驗收紀錄

完成 API 網址設定和 Apps Script 部署後，請用假資料逐項測試：

- [ ] 正取者用查詢碼與 Email 查詢，收到會議連結。
- [ ] 候補者查詢時沒有會議連結；正取取消後候補第一位遞補，再查詢可取得連結。
- [ ] 前端原始碼不含會議連結或後台密碼。
- [ ] 額滿後新報名者成為候補；重複有效 Email 被拒絕；取消後可重新報名。
- [ ] 關閉報名或超過截止時間後不能報名，但仍能查詢和取消。
- [ ] admin.html 可登入、搜尋、查看統計、匯出 CSV、切換報名開關。

2026-12-23 部署驗證：GitHub Pages 已載入正式 API，顯示開放報名與名額 5。公開 API 的 info、假資料報名、查詢、重複 Email 拒絕、取消及取消後查詢均測試成功。假資料取消紀錄仍保留於私人試算表。其餘項目請依實際測試結果確認。

試算表由 setup() 建立，網址記錄於 Apps Script 執行記錄。含個資的試算表請維持私人存取。



