# Changelog

本專案遵循 [Semantic Versioning](https://semver.org/lang/zh-TW/)。
This project adheres to [Semantic Versioning](https://semver.org/).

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
