# 自習室

個人學習測驗平台：匯入 JSON 題庫（選擇題／填空題）、測驗記分並記錄日期、分析錯題、匯出 Excel。用 Supabase 存資料，登入後電腦、手機都能同步。

## 一、建立 Supabase 專案（免費方案即可）

1. 到 https://supabase.com 註冊並建立新專案（New project），記下設定的資料庫密碼。
2. 專案建立完成後，左側選單找到 **SQL Editor**，貼上本專案根目錄的 `supabase-schema.sql` 全部內容，按 Run 執行一次，會建立 `subjects` 和 `quiz_history` 兩個資料表並設定好權限。
3. 左側選單 **Authentication → Providers**，確認 **Email** 是啟用的（預設就是）。
4. 左側選單 **Authentication → URL Configuration**，把 Site URL 設定成你之後 Vercel 部署後拿到的網址（例如 `https://study-room-xxx.vercel.app`）；本機測試時也可以先加 `http://localhost:5173`。
5. 左側選單 **Project Settings → API**，複製：
   - Project URL（對應 `VITE_SUPABASE_URL`）
   - anon public key（對應 `VITE_SUPABASE_ANON_KEY`）

## 二、本機執行（可選，先測試用）

```bash
npm install
cp .env.example .env
# 編輯 .env，填入上面複製的兩個值
npm run dev
```

打開 http://localhost:5173，輸入你的 email，收信點登入連結即可使用。

## 三、部署到 Vercel

1. 把這個資料夾推到一個新的 GitHub repository。
2. 到 https://vercel.com，New Project，選剛剛的 repo，Framework 會自動偵測為 Vite。
3. 在 Vercel 專案的 **Settings → Environment Variables** 加入：
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   （值跟第一步驟複製的一樣）
4. Deploy，完成後會拿到一個 `https://xxx.vercel.app` 網址。
5. 回到 Supabase 的 Authentication → URL Configuration，把 Site URL 更新成這個正式網址（不然登入連結會導回 localhost）。

之後不管在電腦還是手機瀏覽器打開這個網址、用同一組 email 登入，題庫和測驗紀錄都是同步的。

## 資料匯入格式

在「匯入科目」頁面貼上或上傳 JSON，格式：

```json
{
  "subject": "科目名稱",
  "questions": [
    { "type": "mc", "question": "題目文字", "options": ["選項A", "選項B", "選項C", "選項D"], "answer": "選項A" },
    { "type": "text", "question": "題目文字", "answer": "正確答案|其他可接受的答案" }
  ]
}
```

- `type` 只能是 `"mc"`（選擇題）或 `"text"`（填空題）
- `mc` 題必須有 `options`（至少 2 個），`answer` 要跟其中一個選項文字完全一致
- `text` 題的 `answer` 可用 `|` 分隔多個可接受答案，比對時不分大小寫、忽略前後空白
- `explanation` 為選填的詳解文字
