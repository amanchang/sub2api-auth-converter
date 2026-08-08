# Changelog

本專案遵循 [Semantic Versioning](https://semver.org/lang/zh-TW/)。
This project adheres to [Semantic Versioning](https://semver.org/).

## [2.0.0] - 2026-08-09

### Changed - BREAKING

- 轉換實作由 Python 改為 Node（Node 18+），入口改為 `scripts/cli.mjs`；`scripts/convert_sub2api_auth.py` 已移除。
  Conversion moved from Python to Node (18+). Entry point is now `scripts/cli.mjs`; `scripts/convert_sub2api_auth.py` was removed.
- 呼叫方式改變：原 `& "<python>" ".../convert_sub2api_auth.py" ...` 改為 `node "<skill>/scripts/cli.mjs" ...`。旗標名稱與輸出格式不變。
  Invocation changed; flag names and output shapes are unchanged.

### Added

- 網頁與 CLI 共用單一核心 `docs/core.mjs`，兩邊行為結構上不可能不同步。
  A single shared core in `docs/core.mjs` backs both the CLI and the web page.
- 線上轉換頁（GitHub Pages，`main / docs`）：https://amanchang.github.io/sub2api-auth-converter/
  純瀏覽器端執行，載入後零對外請求。
- `--on-invalid abort|skip`：`abort`（預設，維持既有行為）遇到第一筆不合格即中止；`skip` 轉換其餘記錄並回報被丟棄的原因。
- 報告新增 `counts.unrecognized`，代表讀到但無法識別為帳號物件的節點數。
- 黃金檔對比測試 `test/run.mjs`（零依賴）與 CI `.github/workflows/verify.yml`。黃金檔由移除前的 Python 版本產生。

### Security

- 頁面不上傳任何資料、無追蹤、無 Cookie；`localStorage` 僅存語言偏好。
- 失敗記錄的 email 遮罩為 `b****@example.com`；不顯示任何 token 值或片段。
- `docs/vendor/fflate.min.mjs` 版本固定，SHA256 記錄於 `docs/vendor/CHECKSUMS` 並由 CI 驗證。

## [1.0.0] - 2026-08-08

### Added

- 首次公開發布 / Initial public release.
- `scripts/convert_sub2api_auth.py`：將 auth 匯出轉換為 sub2api 可匯入的 JSON。
- `merged` 模式輸出 `sub2api-data` DataPayload 物件（非裸陣列）。
- `split` 模式依 email 輸出單帳號檔案。
- `--reference` 支援沿用參考檔的欄位集與欄位順序。
- 支援五種輸入形狀：資料夾、JSON 陣列、JSONL、標題後每行一物件的文字匯出、`accounts[].credentials` 巢狀匯出。
- 自 access token JWT 推導 `last_refresh`（`iat`）與 `expired`（`exp`），時間輸出為 `+08:00`。
- 說明書：繁體中文（預設）、簡體中文、English。

### Security

- 不輸出、不記錄任何 token 值；狀態訊息只回報數量、路徑、欄位名。
- 拒絕覆蓋輸入檔。
- `.gitignore` 預先排除實際 auth 匯出與轉換輸出。
