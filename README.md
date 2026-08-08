# Sub2API Auth Converter

**繁體中文** ｜ [简体中文](README.zh-CN.md) ｜ [English](README.en.md)

![version](https://img.shields.io/badge/version-1.0.0-blue)
![python](https://img.shields.io/badge/python-3.9%2B-3776AB)
![deps](https://img.shields.io/badge/dependencies-0-brightgreen)
![license](https://img.shields.io/badge/license-MIT-green)

把各式各樣的帳號授權（auth）匯出檔，轉成 **Sub2API 後台可以直接匯入的 JSON**。

這是一個 **Codex / Claude 技能包（Skill）**，同時也是一支可以獨立執行的 Python 腳本。**零第三方依賴**，只要有 Python 3.9 以上就能跑。

> 📖 **這份 README 是寫給完全的新手看的。**
> 不會假設你懂 OAuth、JWT、JSON Lines。所有名詞都會先解釋，程式的每一段邏輯也都會用白話講一遍。
> 如果你只想趕快跑起來，直接跳到 [30 秒上手](#30-秒上手)。

---

## 目錄

- [先看這個：這工具到底在做什麼](#先看這個這工具到底在做什麼)
- [名詞先講清楚（新手必讀）](#名詞先講清楚新手必讀)
- [為什麼需要這支工具](#為什麼需要這支工具)
- [30 秒上手](#30-秒上手)
- [安裝](#安裝)
- [完整流程圖](#完整流程圖)
- [程式邏輯逐段講解](#程式邏輯逐段講解)
  - [設計構思：為什麼要有「中間格式」](#設計構思為什麼要有中間格式)
  - [第 1 步：找出所有帳號資料（讀取層）](#第-1-步找出所有帳號資料讀取層)
  - [第 2 步：把巢狀結構壓平（攤平層）](#第-2-步把巢狀結構壓平攤平層)
  - [第 3 步：湊出十個欄位（正規化層）](#第-3-步湊出十個欄位正規化層)
  - [第 4 步：長成 Sub2API 要的樣子（渲染層）](#第-4-步長成-sub2api-要的樣子渲染層)
- [支援的輸入格式（5 種）](#支援的輸入格式5-種)
- [兩種輸出模式：merged 還是 split](#兩種輸出模式merged-還是-split)
- [欄位對應表](#欄位對應表)
- [命令列參數](#命令列參數)
- [輸出範例](#輸出範例)
- [安全護欄](#安全護欄)
- [常見錯誤排查](#常見錯誤排查)
- [驗證清單](#驗證清單)
- [手動整理 vs 用這支腳本](#手動整理-vs-用這支腳本)
- [名詞表](#名詞表)
- [作為 Codex 技能安裝](#作為-codex-技能安裝)
- [版本控制](#版本控制)
- [授權](#授權)

---

## 先看這個：這工具到底在做什麼

用一個生活化的比喻：

> 你手上有一疊來自不同公司的名片。有的是橫式、有的是直式、有的把電話寫在左下角、有的寫在背面。
> 現在你要把這些資料輸入到一套「只吃固定格式表格」的系統裡。
>
> 這支腳本就是那個幫你**把所有名片抄成同一張標準表格**的工人。

換成技術語言：

```text
各種亂七八糟的 auth 匯出檔  ──►  這支腳本  ──►  Sub2API 能吃的標準 JSON
     （5 種形狀）                （統一格式）        （1 種形狀）
```

它**不會**連網、**不會**改你的原始檔、**不會**把 token 印在螢幕上。它只做一件事：**格式轉換**。

---

## 名詞先講清楚（新手必讀）

如果你已經懂這些，可以跳過。

### JSON 是什麼

一種用文字描述資料的格式，長這樣：

```json
{
  "email": "user@example.com",
  "type": "codex"
}
```

大括號 `{}` 包起來的叫「物件」（object），中括號 `[]` 包起來的叫「陣列」（array，就是清單）。

### token 是什麼

**token（權杖）** 就是「臨時通行證」。你登入一次，系統發給你一張通行證，之後你拿這張證去用服務，不用每次重新輸入密碼。

這個專案會碰到三種：

| 名稱 | 白話解釋 | 會過期嗎 |
|---|---|---|
| `access_token` | **門票**。每次呼叫 API 都要出示它 | 會，通常幾小時 |
| `refresh_token` | **換票券**。門票過期時，用它去換一張新門票 | 很久才過期，或不過期 |
| `id_token` | **身分證**。裡面寫著「你是誰」（email、名字） | 會 |

> ⚠️ 這三個都是敏感資訊，等同於你的帳號密碼。**不要貼到公開的地方**（GitHub issue、聊天群、論壇）。

### JWT 是什麼（為什麼腳本能「解出」時間和 email）

`access_token` 通常是 **JWT** 格式。它其實是三段用點 `.` 隔開的字串：

```text
eyJhbGciOi....  .  eyJzdWIiOiIxMjM0.... .  SflKxwRJSMeKKF2QT4...
   ↑ header            ↑ payload（重點）        ↑ signature 簽章
   說明用什麼演算法      真正的資料在這           防篡改用
```

**中間那段 payload 是 Base64 編碼的 JSON**，也就是說——**任何人都可以直接讀出來，不需要密碼**。

裡面常見的欄位：

| 欄位 | 意思 |
|---|---|
| `iat` | issued at，這張票是什麼時候發的（Unix 時間戳） |
| `exp` | expires，這張票什麼時候過期（Unix 時間戳） |
| `sub` | subject，使用者的唯一 ID |

**所以：就算來源檔案沒寫「發證時間」和「過期時間」，腳本也能自己從 `access_token` 裡挖出來。** 這是本專案一個很關鍵的設計，後面 [第 3 步](#第-3-步湊出十個欄位正規化層) 會再詳細講。

> 💡 「Base64 編碼」不是加密。它只是把資料換一種寫法，方便在網路上傳輸，**任何人都能還原**。

### Unix 時間戳是什麼

一個很大的整數，代表「從 1970 年 1 月 1 日 0 點（UTC）到現在經過幾秒」。

例如 `1786291200` 就是 2026-08-08 某個時刻。腳本會把它轉成人看得懂的 `2026-08-08T20:00:00+08:00`。

`+08:00` 表示這是**台北時間**（比 UTC 快 8 小時）。

### JSONL 是什麼

**JSON Lines**。就是「一行一個 JSON 物件」的檔案，行與行之間沒有逗號、外面沒有中括號：

```text
{"email":"a@example.com","type":"codex"}
{"email":"b@example.com","type":"codex"}
{"email":"c@example.com","type":"codex"}
```

好處是可以一行一行讀，不用把整個檔案載入記憶體。很多工具匯出時會用這種格式。

### Sub2API 是什麼

一個帳號池管理後台。你把多個帳號的授權匯進去，它幫你輪流使用（負載平衡）。

**它匯入時只認一種形狀**，這也是本專案存在的原因。

---

## 為什麼需要這支工具

從各種來源匯出的帳號 auth 資料，格式非常不統一。你可能遇到：

| 情境 | 你拿到的東西 |
|---|---|
| A 同事 | 一個資料夾，裡面 200 個 `.json`，每個檔案一個帳號 |
| B 工具 | 一個大 JSON 陣列 `[ {...}, {...} ]` |
| C 腳本 | 一個 `.jsonl`，每行一個物件 |
| D 後台 | 一份 `.txt`，第一行是標題，後面每行一個 JSON |
| E 匯出器 | 巢狀結構 `{ "accounts": [ { "credentials": {...} } ] }` |

而 Sub2API 匯入時要求的是**一個特定形狀的物件**（內部叫 `sub2api-data` DataPayload），**不是**裸的 JSON 陣列。

### 手動改會踩到的四個坑

1. **形狀錯**：直接把陣列丟進去 → 匯入失敗，而且錯誤訊息通常看不出原因
2. **漏欄位**：少了 `id_token` 或 `chatgpt_account_id` → 匯入成功但用不了
3. **時間格式錯**：時區沒帶 `+08:00`、或用了錯的精度 → 帳號被判定為已過期
4. **token 外洩**：手動 `cat` 檔案除錯時，token 被印進終端記錄或截圖

這支腳本把這四件事全部包起來：**把五種輸入形狀統一成同一個中間格式，再渲染成 Sub2API 要的形狀。**

---

## 30 秒上手

### 情境一：我有一堆帳號，要一次全部匯入

```bash
python scripts/convert_sub2api_auth.py \\
  --input  ./my-auth-exports \\
  --mode   merged \\
  --output ./sub2api.json
```

跑完你會看到：

```text
Wrote 200 records to sub2api.json
```

拿 `sub2api.json` 去 Sub2API 後台匯入即可。

### 情境二：我要一個一個測，先確認格式沒問題

```bash
python scripts/convert_sub2api_auth.py \\
  --input      ./my-auth-exports \\
  --mode       split \\
  --output-dir ./split-out
```

會產生 `./split-out/user@example.com.json` 這樣一帳號一個檔。先拿一個檔測，成功再改用 merged 批量。

### 情境三：我有一份「已知可以匯入成功」的舊檔，想照它的欄位順序

```bash
python scripts/convert_sub2api_auth.py \\
  --input     ./my-auth-exports \\
  --mode      merged \\
  --output    ./sub2api.json \\
  --reference ./known-good.json
```

腳本會讀 `known-good.json` 的第一筆，照它的欄位集合和順序輸出。

> **Windows PowerShell 使用者注意兩件事**
>
> 1. 如果 `python` 指令不存在，改用 `py -3`
> 2. 如果看到 `UnicodeEncodeError: cp950`，先執行一次 `$env:PYTHONIOENCODING='utf-8'`
> 3. PowerShell 的換行符號是反引號，不是 `\\`。最簡單的做法是**全部寫成一行**

---

## 安裝

需求：**Python 3.9 或以上**。**不需要** `pip install` 任何套件。

### 步驟 1：確認 Python 版本

```bash
python --version
# Windows 若失敗，改試：
py -3 --version
```

要看到 `Python 3.9.x` 或更高。

### 步驟 2：下載

```bash
git clone https://github.com/amanchang/sub2api-auth-converter.git
cd sub2api-auth-converter
```

### 步驟 3：確認能跑

```bash
python scripts/convert_sub2api_auth.py --help
```

有印出參數說明就代表裝好了。

---

## 完整流程圖

```text
+---------------------------------------------------------------+
|                        INPUT (--input)                        |
|                                                               |
|  1) folder/            *.json  (one account per file)         |
|  2) accounts.json      JSON array  [ {...}, {...} ]           |
|  3) accounts.jsonl     one JSON object per line               |
|  4) export.txt         heading + one JSON object per line     |
|  5) nested.json        { accounts: [ { credentials: {...} } ]}|
+------------------------------+--------------------------------+
                               |
                               v
                 +-------------------------------+
                 |   iter_source_records()       |   <-- 讀取層
                 |   - folder scan + skip rules  |
                 |   - json / jsonl / text sniff |
                 +---------------+---------------+
                                 |
                                 v
                 +-------------------------------+
                 |   unwrap_record()             |   <-- 攤平層
                 |   flatten nested export:      |
                 |   context < account < creds   |
                 +---------------+---------------+
                                 |
                                 v
                 +-------------------------------+
                 |   normalize_record()          |   <-- 正規化層
                 |                               |
                 |   access_token --> jwt decode |
                 |        iat  --> last_refresh  |
                 |        exp  --> expired       |
                 |   (formatted as +08:00)       |
                 |                               |
                 |   required: access_token,     |
                 |   id_token, account_id, email |
                 |   missing -> raise ValueError |
                 +------+-----------------+------+
                        |                 |
        --mode merged   |                 |   --mode split
                        v                 v
      +---------------------------+   +--------------------------+
      |  data_payload()           |   |  one file per account    |
      |                           |   |                          |
      |  { type: "sub2api-data",  |   |  <email>.json            |
      |    version: 1,            |   |  flat normalized fields  |
      |    exported_at: "...Z",   |   |                          |
      |    proxies: [],           |   +------------+-------------+
      |    accounts: [ ... ] }    |                |
      +-------------+-------------+                |
                    |                              |
                    v                              v
      +---------------------------+   +--------------------------+
      |  sub2api.json             |   |  <output-dir>/*.json     |
      |  批量匯入用                |   |  逐一驗證用               |
      +---------------------------+   +--------------------------+
```

看不懂沒關係，下一節會把每一層用白話講一遍。

---

## 程式邏輯逐段講解

這一節是本 README 的核心。看完你應該能**自己改這支腳本**。

腳本只有一個檔案：`scripts/convert_sub2api_auth.py`，約 250 行，分成四層。

### 設計構思：為什麼要有「中間格式」

最直覺的寫法是：**遇到什麼格式，就寫一段程式把它直接轉成 Sub2API 格式**。

```text
❌ 直接轉（N × M 條路）

格式A ──────► Sub2API
格式B ──────► Sub2API
格式C ──────► Sub2API
格式D ──────► Sub2API
格式E ──────► Sub2API

→ 5 種輸入 × 2 種輸出 = 10 段轉換程式
→ 改一個欄位規則，要改 10 個地方
```

這樣寫，未來每多一種輸入格式、或多一種輸出目標，程式碼就爆炸成長。

本專案採用的是**中間格式（canonical model）** 的做法：

```text
✅ 經過中間格式（N + M 條路）

格式A ─┐
格式B ─┤
格式C ─┼──► 【10 個標準欄位】 ─┬──► merged (Sub2API payload)
格式D ─┤      中間格式          └──► split  (一帳號一檔)
格式E ─┘

→ 5 段讀取 + 2 段輸出 = 7 段程式
→ 欄位規則只有一個地方（normalize_record）
```

**中間格式就是那十個固定欄位**（程式裡叫 `DEFAULT_FIELDS`）：

```python
DEFAULT_FIELDS = [
    "id_token",
    "client_id",
    "access_token",
    "refresh_token",
    "account_id",
    "last_refresh",
    "email",
    "type",
    "expired",
    "password",
]
```

**好處有三個：**

1. **加新輸入格式，只要改讀取層**，正規化層和輸出層完全不用動
2. **欄位規則集中在一處**，「email 要去哪裡找」這件事只寫一次
3. **輸出目標可以自由增加**，因為它們都吃同一份中間格式

這是軟體設計上很常見的模式，有時叫 **Hub-and-Spoke（軸輻式）**，有時叫 **Canonical Data Model**。你在寫任何「多對多轉換」的程式時都可以套用。

---

### 第 1 步：找出所有帳號資料（讀取層）

**負責的函式**：`iter_source_records()` → `parse_jsonish_file()` → `expand_top_level()`

#### 白話說明

你給 `--input` 一個路徑，它可能是：

- **一個資料夾** → 要把裡面每個 `.json` 都掃一遍
- **一個檔案** → 要判斷它是 JSON、JSONL、還是含標題的文字檔

#### 邏輯是這樣走的

```text
--input 是資料夾嗎？
  │
  ├─ 是 → 掃描 *.json（排序，讓結果穩定）
  │        │
  │        ├─ 檔名含 "sub2api" ？        → 跳過（那是輸出檔，不是來源）
  │        ├─ 檔名以 "combined_" 開頭？  → 跳過（那是彙總檔）
  │        ├─ 檔案開頭是 "[" ？          → 跳過（那是陣列彙總，避免重複計算）
  │        └─ 其他 → 交給 parse_jsonish_file()
  │
  └─ 否 → 直接交給 parse_jsonish_file()
```

#### 這三個跳過規則為什麼重要（新手最常踩的坑）

假設你的資料夾長這樣：

```text
my-auth-exports/
├── a@example.com.json      ← 單一帳號
├── b@example.com.json      ← 單一帳號
├── c@example.com.json      ← 單一帳號
├── combined_all.json       ← 上面三個的彙總（陣列）
└── sub2api.json            ← 上次轉出來的輸出檔
```

如果**沒有**跳過規則，腳本會：

- 讀到 a、b、c（3 筆）
- 又讀到 `combined_all.json` 裡的 a、b、c（再 3 筆）
- 又讀到 `sub2api.json` 裡的 a、b、c（再 3 筆）

結果 3 個帳號變成 **9 筆重複資料**。

所以這三條規則不是潔癖，是**避免自己吃自己的輸出**。這是所有「掃描資料夾」型工具都必須處理的問題。

#### `parse_jsonish_file()`：怎麼判斷檔案格式

```text
讀進整個檔案文字（用 utf-8-sig，自動處理 BOM）
  │
  ├─ 空白檔案？ → 回傳空清單
  │
  ├─ 試著整檔 json.loads()
  │    │
  │    ├─ 成功 → 交給 expand_top_level() 決定怎麼展開
  │    │
  │    └─ 失敗（JSONDecodeError）→ 那大概是 JSONL 或文字匯出
  │         │
  │         └─ 逐行掃描
  │              ├─ 該行不是以 "{" 開頭 → 跳過（標題、空行、分隔線）
  │              └─ 是 → json.loads(該行)，解析失敗就報錯並指出檔名
```

**設計重點：「先試最嚴格的解法，失敗才降級」**。這叫 **sniffing（嗅探）**。

它讓使用者不需要用參數告訴腳本「我這是 JSONL 喔」——腳本自己試出來。

> 💡 `utf-8-sig` 是什麼？
> 有些 Windows 程式存 UTF-8 檔案時，會在開頭偷偷塞三個看不見的位元組（叫 BOM）。
> 用普通 `utf-8` 讀會多出一個怪字元導致解析失敗，用 `utf-8-sig` 會自動吃掉它。

#### `expand_top_level()`：頂層是物件時怎麼辦

檔案解析成功後，頂層可能是：

| 頂層形狀 | 處理方式 |
|---|---|
| 陣列 `[...]` | 直接當成多筆資料 |
| 物件且有 `accounts` 且長度 > 1 | **多帳號匯出**，拆成多筆，並把外層欄位包成 `_export_context` 隨身帶著 |
| 物件且有 `data` 或 `items` 是陣列 | 當成多筆 |
| 其他物件 | 當成單筆 |

**為什麼要保留 `_export_context`？**

因為多帳號匯出檔常常把「共用欄位」放在外層：

```json
{
  "client_id": "shared-client-id",      ← 共用，只寫一次
  "type": "codex",                       ← 共用
  "accounts": [
    { "email": "a@example.com", "access_token": "..." },
    { "email": "b@example.com", "access_token": "..." }
  ]
}
```

如果只把 `accounts` 拆出來，每筆都會缺 `client_id` 和 `type`。所以要把外層欄位存成 `_export_context`，等下一層合併回去。

---

### 第 2 步：把巢狀結構壓平（攤平層）

**負責的函式**：`unwrap_record()`

#### 白話說明

到這一步，每筆資料可能還是「盒子裡有盒子」。這一層負責**打開所有盒子，把東西攤在同一個平面上**。

#### 三種情況

**情況 A：帶著 `_export_context` 的多帳號拆分結果**

```python
merged = dict(context)      # 1. 先放最外層的共用欄位
merged.update(account)      # 2. 再蓋上帳號自己的欄位
merged.update(credentials)  # 3. 最後蓋上 credentials 裡的欄位
```

**`update()` 的意思是「有同名欄位就覆蓋」**。所以優先順序是：

```text
credentials  >  account  >  context
（最內層贏）              （最外層輸）
```

**為什麼這樣排？** 因為越靠內層的資料越具體、越專屬於這個帳號。外層只是「預設值」。

舉例：

```text
context:     { "type": "codex",   "client_id": "AAA" }
account:     { "email": "a@x.com", "client_id": "BBB" }
credentials: { "access_token": "eyJ...", "client_id": "CCC" }
                                              ↓
最終結果:     { "type": "codex", "email": "a@x.com",
                "access_token": "eyJ...", "client_id": "CCC" }
                                                        ↑ 最內層的贏
```

**情況 B：物件裡有 `accounts` 陣列（只取第一筆）**

單帳號的巢狀匯出，例如 `{ "accounts": [ { "credentials": {...} } ] }`。同樣三層合併。

> ⚠️ 這裡**只取 `accounts[0]`**。如果你的檔案裡有多筆帳號，會由第 1 步的 `expand_top_level()` 先拆開（條件是長度 > 1）。長度剛好等於 1 的時候才會走到這裡。

**情況 C：本來就是平的**

直接原樣回傳，不做事。

#### 防呆

```python
if not isinstance(record, dict):
    raise ValueError("Each source record must be a JSON object.")
```

如果某筆不是物件（例如是字串或數字），**立刻停止並報錯**，不會默默跳過。

**這是本專案的一致態度：寧願吵，不要靜靜產生半殘的資料。** 因為半殘資料匯入後才失敗，除錯成本高得多。

---

### 第 3 步：湊出十個欄位（正規化層）

**負責的函式**：`normalize_record()`，搭配 `jwt_payload()`、`first_present()`、`fmt_epoch()`

這是整支程式**最核心**的一段。

#### 核心工具：`first_present()`

```python
def first_present(*values):
    for value in values:
        if value is not None and value != "":
            return value
    return ""
```

白話：**依序試每個來源，回傳第一個「有內容」的**。全都沒有就回空字串。

注意它把空字串 `""` 也當成「沒有」。這很重要——很多匯出檔會把沒填的欄位寫成空字串而不是省略。

#### 每個欄位的取得策略

```text
account_id
  ├─ 1. source["account_id"]
  ├─ 2. source["chatgpt_account_id"]
  ├─ 3. source["project_id"]
  └─ 4. source["workspace_id"]
       （不同工具叫法不同，都指同一個東西）

email
  ├─ 1. source["email"]
  ├─ 2. source["account_claims_email"]
  └─ 3. JWT payload 裡的
        payload["https://api.openai.com/profile"]["email"]
       （沒錯，JWT 的 claim key 可以是一整個網址）

last_refresh（上次刷新時間）
  ├─ 1. source["last_refresh"]
  └─ 2. 從 access_token 的 JWT 解出 iat，再格式化

expired（過期時間）
  ├─ 1. source["expired"]
  ├─ 2. source["expires_at"]
  └─ 3. 從 access_token 的 JWT 解出 exp，再格式化

type
  └─ source["type"]，沒有就填預設值 "codex"

password
  └─ source["password"]，沒有就填空字串（Sub2API 的 OAuth 帳號不需要）
```

#### 為什麼要從 JWT 挖時間？（重要設計）

這是本專案最實用的一招。

很多匯出檔**根本沒寫**過期時間，只給你 `access_token`。如果沒有這一招，這些帳號就得手動查、或乾脆放棄。

但 `access_token` 本身就是 JWT，中間段的 payload 一定含 `exp` 和 `iat`——**答案就在資料裡面，只是要解出來**。

```python
def jwt_payload(token):
    if not token or token.count(".") < 2:
        return {}                    # 不是 JWT，直接放棄
    try:
        payload = token.split(".")[1]           # 取中間那段
        payload += "=" * (-len(payload) % 4)    # 補足 Base64 padding
        raw = base64.urlsafe_b64decode(payload.encode("ascii"))
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return {}                    # 解不出來就回空字典，不中斷流程
```

三個細節值得學：

1. **`token.count(".") < 2`** — 先檢查是不是 JWT，不是就直接放棄，不要浪費時間解析
2. **`"=" * (-len(payload) % 4)`** — Base64 長度必須是 4 的倍數。JWT 為了縮短通常會把結尾的 `=` 砍掉，所以要補回來。這行數學的意思是「還差幾個才滿 4 個」
3. **`except Exception: return {}`** — 解 JWT 失敗**不應該讓整個程式當掉**。回空字典，後面的 `first_present()` 自然會往下找別的來源

> 💡 為什麼是 `urlsafe_b64decode` 而不是 `b64decode`？
> 標準 Base64 會用到 `+` 和 `/` 兩個字元，但它們在網址裡有特殊意義。
> JWT 用的是 URL-safe 變體，把它們換成 `-` 和 `_`。所以要用對應的解碼函式。

#### 時間格式化：`fmt_epoch()`

```python
TAIPEI = timezone(timedelta(hours=8))

def fmt_epoch(value):
    return (datetime
            .fromtimestamp(int(value), tz=timezone.utc)   # 先當成 UTC
            .astimezone(TAIPEI)                            # 轉台北時區
            .strftime("%Y-%m-%dT%H:%M:%S+08:00"))          # 格式化
```

**為什麼要固定台北時區？**

因為如果用「本機時區」，同一份來源檔在不同電腦上跑會產生不同結果。**輸出必須可重現**，否則你無法判斷兩次轉檔的差異是資料變了、還是環境變了。

輸出範例：`2026-08-08T20:00:00+08:00`

（順帶一提：`exported_at` 欄位用的是 UTC 的 `...Z` 格式，因為那是 Sub2API 規定的。）

#### 必填欄位檢查

```python
required_keys = ["access_token", "id_token", "account_id", "email"]
missing = [key for key in required_keys if not normalized.get(key)]
if missing:
    label = source.get("email") or source.get("name") or "<unknown>"
    raise ValueError(f"Record {label} is missing required fields: {', '.join(missing)}")
```

這四個欄位少任一個 → **整支程式停下來報錯**。

| 欄位 | 少了會怎樣 |
|---|---|
| `access_token` | 沒有門票，完全無法呼叫 API |
| `id_token` | Sub2API 匯入時直接被拒 |
| `account_id` | 無法對應到後台的帳號實體 |
| `email` | 無法辨識這是誰；split 模式也沒辦法取檔名 |

**設計取捨**：也可以「跳過壞資料、繼續跑好資料」。但本專案選擇**整批中止**，理由是：

> 一批 200 個帳號如果有 3 個壞的，你會希望立刻知道並修好來源，而不是拿到 197 個然後三天後才發現少了 3 個。

錯誤訊息會印出**是哪個 email 缺哪些欄位**，方便你直接去修。

---

### 第 4 步：長成 Sub2API 要的樣子（渲染層）

到這裡，每筆資料都已經是乾淨的十個欄位了。接下來看你要哪種輸出。

#### merged 模式：`data_payload()`

它做兩件事。

**第一件：把十個平欄位包成 Sub2API 的帳號物件**

```text
中間格式（平的）              Sub2API 帳號物件（有結構的）
──────────────────           ─────────────────────────────
email          ─────────────► name
                             platform: "openai"     ← 固定值
                             type: "oauth"          ← 固定值
access_token   ─────────────► credentials.access_token
id_token       ─────────────► credentials.id_token
account_id     ─────────────► credentials.chatgpt_account_id   ← 改名了！
client_id      ─────────────► credentials.client_id
refresh_token  ─────────────► credentials.refresh_token  （空值就省略）
expired        ─────────────► credentials.expires_at    （空值就省略）
email          ─────────────► extra.email
                             concurrency: 10        ← 固定值
                             priority: 1            ← 固定值
                             rate_multiplier: 1     ← 固定值
                             auto_pause_on_expired: true  ← 固定值
```

注意 `account_id` 進到 credentials 之後**改名叫 `chatgpt_account_id`**。這種「同一個東西兩個名字」是跨系統整合最常見的雜訊來源，也是為什麼需要對應表。

**「空值就省略」為什麼重要？**

```python
if item.get("refresh_token"):
    credentials["refresh_token"] = item["refresh_token"]
```

不是寫成 `credentials["refresh_token"] = item.get("refresh_token", "")`。

因為某些後台看到 `"refresh_token": ""`（空字串）會嘗試用它去換 token 然後失敗；而**欄位根本不存在**時反而會正確地判定「這個帳號沒有 refresh token」。

**「有值才寫」比「寫空值」安全。** 這是很實用的整合經驗。

**第二件：包上外層信封**

```python
{
    "type": "sub2api-data",     # 固定標識，後台靠這個認格式
    "version": 1,               # 格式版本
    "exported_at": "...Z",      # UTC 時間戳
    "proxies": [],              # 代理清單，本工具不處理，固定空陣列
    "accounts": [ ... ]         # 上面那些帳號物件
}
```

> ⚠️ **新手最常犯的錯**：直接把 `accounts` 陣列丟給後台。
> Sub2API 要的是**整個信封物件**，不是裡面的陣列。少了外層，匯入一定失敗。

#### split 模式

不包信封，直接把十個平欄位寫成一個檔，檔名用 email。

檔名要處理非法字元：

```python
def safe_email_filename(email):
    if not email:
        raise ValueError("Cannot create split filename: missing email.")
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", email.strip())
    return f"{safe}.json"
```

那串正則涵蓋 Windows 檔名禁用字元 `< > : " / \ | ? *` 以及所有控制字元（`\x00`–`\x1f`），全部換成底線。

email 通常不會有這些字元，但**如果來源資料被污染，這裡就是最後一道防線**——避免產生詭異檔名或觸發路徑穿越問題。

#### 覆寫保護

```python
if args.output.resolve() == args.input.resolve():
    raise ValueError("Refusing to overwrite the input file.")
```

用 `.resolve()` 把兩邊都轉成絕對路徑再比對，所以 `./a.json` 和 `a.json` 會被認出是同一個檔。

**這條檢查救的是：手滑把輸出指到輸入，原始資料被覆蓋且無法復原。**

#### 最外層的錯誤處理

```python
if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
```

- 錯誤訊息印到 **stderr**（標準錯誤），不是 stdout。這樣你可以把正常輸出導向檔案，錯誤還是會顯示在螢幕上
- **exit code 1** 代表失敗。這讓你可以寫成 shell script 自動判斷成功失敗
- **不印 traceback**（那一大串 `File "...", line 123`）。因為對使用者來說 `ERROR: Record a@example.com is missing required fields: id_token` 才有用

---

## 支援的輸入格式（5 種）

| # | 形狀 | 長相 | 判斷依據 |
|---|---|---|---|
| 1 | **資料夾** | 一堆 `*.json`，每檔一個帳號 | `--input` 是目錄 |
| 2 | **JSON 陣列** | `[ {...}, {...} ]` | 整檔可解析且頂層是 list |
| 3 | **JSONL** | 每行一個 JSON 物件 | 整檔解析失敗 → 逐行解析 |
| 4 | **文字匯出** | 標題行 + 每行一個 JSON | 同上，非 `{` 開頭的行被跳過 |
| 5 | **巢狀匯出** | `{ accounts: [ { credentials: {...} } ] }` | 頂層有 `accounts` |

三個跳過規則（僅資料夾模式）：

| 規則 | 為什麼 |
|---|---|
| 檔名含 `sub2api` | 那是本工具的輸出檔 |
| 檔名以 `combined_` 開頭 | 那是彙總檔，內容和單檔重複 |
| 檔案開頭是 `[` | 陣列彙總檔，同上 |

---

## 兩種輸出模式：merged 還是 split

| | `--mode merged` | `--mode split` |
|---|---|---|
| **輸出** | 一個 `.json` | 每帳號一個 `.json` |
| **頂層形狀** | `sub2api-data` 物件（含信封） | 平的十個欄位（無信封） |
| **檔名** | 你用 `--output` 指定 | `<email>.json` 自動命名 |
| **用途** | **批量匯入** | **逐一驗證 / 分機部署** |
| **必填參數** | `--output` | 建議給 `--output-dir` |

### 建議的工作流程

```text
第一次處理新來源
      │
      ▼
  用 split 產出
      │
      ▼
  挑 1 個檔案手動匯入 Sub2API
      │
      ├─ 失敗 → 看錯誤訊息，回頭確認來源欄位
      │
      └─ 成功 → 改用 merged 批量匯入剩下全部
```

**不要一開始就丟 200 個帳號。** 先確認格式對，再放大。

---

## 欄位對應表

| 中間格式欄位 | 來源取得順序 | 進到 merged 的位置 |
|---|---|---|
| `access_token` | `access_token` | `credentials.access_token` |
| `id_token` | `id_token` | `credentials.id_token` |
| `client_id` | `client_id` | `credentials.client_id` |
| `refresh_token` | `refresh_token`（可空） | `credentials.refresh_token`（空值省略） |
| `account_id` | `account_id` → `chatgpt_account_id` → `project_id` → `workspace_id` | `credentials.chatgpt_account_id` |
| `last_refresh` | `last_refresh` → access token JWT `iat` | 不進 credentials |
| `email` | `email` → `account_claims_email` → JWT profile claim | `name`、`extra.email` |
| `type` | `type`，預設 `codex` | 不進 credentials |
| `expired` | `expired` → `expires_at` → JWT `exp` | `credentials.expires_at`（有值才寫） |
| `password` | `password`，預設空字串 | 不進 credentials |

### 時間處理

- `last_refresh` 與 `expired` 若來源沒有，會從 `access_token` 的 JWT payload 解出 `iat` / `exp`
- 這兩個欄位輸出格式固定為 **台北時區** `YYYY-MM-DDTHH:MM:SS+08:00`
- `exported_at` 則使用 UTC `...Z`（Sub2API 規定）

### 必填欄位

以下四個欄位缺任何一個，該筆會直接**拋錯中止**（不會靜默產生半殘資料）：

`access_token`、`id_token`、`account_id`、`email`

### 固定值一覽

merged 模式下，這些欄位是寫死的，來源不影響它們：

| 欄位 | 值 | 說明 |
|---|---|---|
| `type`（頂層） | `"sub2api-data"` | 格式標識 |
| `version` | `1` | 格式版本 |
| `proxies` | `[]` | 本工具不處理代理 |
| `platform` | `"openai"` | 帳號平台 |
| `type`（帳號層） | `"oauth"` | 授權方式 |
| `concurrency` | `10` | 併發上限 |
| `priority` | `1` | 排程優先度 |
| `rate_multiplier` | `1` | 速率倍率 |
| `auto_pause_on_expired` | `true` | 過期自動暫停 |

> 這些預設值如果不符合你的需求，改 `data_payload()` 裡的字典即可，改一處全部生效。

---

## 命令列參數

| 參數 | 必填 | 說明 |
|---|---|---|
| `--input` | ✅ | 來源檔案或資料夾 |
| `--mode` | ✅ | `merged` 或 `split` |
| `--output` | merged 時必填 | 合併輸出的 `.json` 路徑 |
| `--output-dir` | split 時建議填 | 拆檔輸出目錄；未填則預設輸入所在目錄 |
| `--reference` | ❌ | 參考 JSON，沿用其欄位集合與欄位順序 |

### `--reference` 到底在幹嘛

假設你有一份**已知匯入成功**的舊檔。你希望新產出的檔案「欄位一模一樣、順序一模一樣」，方便用 diff 比對。

```python
def reference_fields(path):
    if not path:
        return DEFAULT_FIELDS       # 沒給就用內建的十個欄位
    ref = load_json(path)
    if isinstance(ref, list):
        if not ref:
            raise ValueError("Reference JSON array is empty.")
        ref = ref[0]                # 陣列就取第一筆當範本
    if not isinstance(ref, dict):
        raise ValueError("Reference JSON must be an object or a non-empty array of objects.")
    return list(ref.keys())         # 回傳它的 key 順序
```

Python 3.7 之後字典會**保持插入順序**，所以 `list(ref.keys())` 拿到的就是原檔的欄位順序。

**注意**：這只影響 `--mode split` 的欄位集合與順序。merged 模式的結構是固定的（因為 Sub2API 規定死了）。

---

## 輸出範例

### merged 輸出骨架

```json
{
  "type": "sub2api-data",
  "version": 1,
  "exported_at": "2026-08-08T12:00:00.000Z",
  "proxies": [],
  "accounts": [
    {
      "name": "user@example.com",
      "platform": "openai",
      "type": "oauth",
      "credentials": {
        "access_token": "<REDACTED>",
        "id_token": "<REDACTED>",
        "chatgpt_account_id": "<uuid>",
        "client_id": "<client-id>",
        "refresh_token": "<REDACTED>",
        "expires_at": "2026-08-08T20:00:00+08:00"
      },
      "extra": { "email": "user@example.com" },
      "concurrency": 10,
      "priority": 1,
      "rate_multiplier": 1,
      "auto_pause_on_expired": true
    }
  ]
}
```

### split 輸出骨架

```json
{
  "id_token": "<REDACTED>",
  "client_id": "<client-id>",
  "access_token": "<REDACTED>",
  "refresh_token": "<REDACTED>",
  "account_id": "<uuid>",
  "last_refresh": "2026-08-08T12:00:00+08:00",
  "email": "user@example.com",
  "type": "codex",
  "expired": "2026-08-08T20:00:00+08:00",
  "password": ""
}
```

> 範例中的 token 一律以 `<REDACTED>` 表示。**請勿把真實 token 貼到 issue 或 PR。**

---

## 安全護欄

| 護欄 | 行為 | 實作位置 |
|---|---|---|
| 不覆蓋來源 | `--output` 與 `--input` 相同路徑時直接拋錯 | `main()` |
| 不外洩 token | 狀態訊息只印數量、路徑、欄位名，絕不印 token 值 | 全程 |
| 不產生半殘資料 | 必填欄位缺失即中止 | `normalize_record()` |
| 空 refresh token | 允許存在，但在 merged credentials 中**省略** | `data_payload()` |
| 檔名消毒 | 非法字元換成底線 | `safe_email_filename()` |
| 不吃自己的輸出 | 跳過 `sub2api*` / `combined_*` / `[` 開頭 | `iter_source_records()` |
| 版控隔離 | `.gitignore` 已排除 `sub2api.json`、`out/`、`*.jsonl`、`__pycache__/` | `.gitignore` |
| 不連網 | 整支腳本沒有任何網路呼叫 | — |

### ⚠️ 一個帳號的 refresh token 是單一持有者

這是很多人吃過的苦頭，一定要理解：

```text
同一份 refresh token
        │
        ├──► 環境 A（例如 Sub2API）  用它換新 token → 舊的作廢
        │
        └──► 環境 B（例如另一台機器）用舊的去換 → invalid_grant ❌
```

**refresh token 通常是「一次性」的**：用掉一次就換成新的，舊的立刻失效。

所以同一份憑證同時丟進兩套執行環境，其中一邊遲早會拿到：

```text
invalid_grant / Refresh token has been revoked
```

**請保持部署互斥**：一個帳號只在一個地方跑。

---

## 常見錯誤排查

| 錯誤訊息 | 原因 | 處理 |
|---|---|---|
| `Record <x> is missing required fields: ...` | 該筆缺 `access_token` / `id_token` / `account_id` / `email` | 補齊來源資料，或先剔除該筆 |
| `No JSON records found in input.` | 輸入為空、全被跳過規則濾掉、或路徑錯 | 確認路徑；確認檔名沒有含 `sub2api` |
| `Refusing to overwrite the input file.` | `--output` 指到 `--input` | 換一個輸出路徑 |
| `--output is required for merged mode.` | merged 模式沒給 `--output` | 補上參數 |
| `Cannot create split filename: missing email.` | split 模式下某筆沒有 email | 補 email 或改用 merged |
| `Reference JSON array is empty.` | `--reference` 給了空陣列 | 換一個非空的參考檔 |
| `Each source record must be a JSON object.` | 來源某筆不是物件（字串／數字） | 檢查來源檔內容 |
| `Failed to parse JSON line in ...` | JSONL 某行不是合法 JSON | 用訊息裡的檔名去找那行修掉 |
| `UnicodeEncodeError: cp950` | Windows 終端編碼 | 先設 `$env:PYTHONIOENCODING='utf-8'` |
| `python: command not found` | PATH 沒有 python | Windows 改用 `py -3` |

### 「跑完了但匯入還是失敗」怎麼查

```text
1. 輸出檔頂層是 { } 還是 [ ] ？
     └─ 是 [ ] → 你用了 split 模式，改用 merged

2. 頂層有 "type": "sub2api-data" 嗎？
     └─ 沒有 → 檔案不是本工具產的，或被別的程式改過

3. accounts 陣列是空的嗎？
     └─ 是 → 來源全被跳過規則濾掉了，檢查檔名

4. 隨機挑一筆，credentials 裡有 access_token / id_token /
   chatgpt_account_id / client_id 四個嗎？
     └─ 缺 → 來源本來就缺，回頭補來源

5. expires_at 的時間是不是已經過去了？
     └─ 是 → 帳號本身過期，需要重新取得授權，
             這不是轉檔問題
```

---

## 驗證清單

轉檔完成後，建議逐項確認：

1. **數量**：輸出帳號數 == 來源帳號數（扣掉你有意剔除的）
2. **JSON 合法**：
   ```bash
   python -c "import json,sys;json.load(open(sys.argv[1],encoding='utf-8'))" sub2api.json
   ```
   沒有輸出就是合法。
3. **頂層形狀**：merged 必須是**物件**且含 `accounts`，不是陣列
4. **欄位集合**：與已知可用的參考檔一致（可用 `--reference` 強制）
5. **email 集合**：與來源完全相同，沒有漏、沒有多
6. **先試單筆**：用 split 拿一個帳號試匯入，成功再批量

---

## 手動整理 vs 用這支腳本

| 項目 | 手動 | 本腳本 |
|---|---|---|
| 200 個帳號耗時 | 數小時 | 數秒 |
| 時區格式一致性 | 容易寫錯 | 固定 `+08:00` |
| 從 JWT 補時間 | 要自己去 Base64 解碼網站貼 | 自動 |
| 欄位改名（`account_id` → `chatgpt_account_id`） | 容易漏 | 自動 |
| 空 refresh token 處理 | 通常會寫成 `""` 導致失敗 | 自動省略 |
| 缺欄位發現時機 | 匯入失敗後才知道 | 轉檔時立刻報錯並指名 |
| token 意外外洩風險 | 高（要開檔案看、複製貼上） | 低（不印 token） |
| 結果可重現 | 否 | 是 |

---

## 名詞表

| 名詞 | 一句話解釋 |
|---|---|
| **auth** | authorization / authentication 的簡稱，泛指「登入憑證」 |
| **token** | 權杖，臨時通行證 |
| **access_token** | 門票。呼叫 API 時出示 |
| **refresh_token** | 換票券。門票過期時換新的 |
| **id_token** | 身分證。記載你是誰 |
| **JWT** | JSON Web Token，一種 token 格式，中間段可直接解出內容 |
| **claim** | JWT payload 裡的一個欄位 |
| **Base64** | 一種編碼方式，**不是加密**，任何人可還原 |
| **Unix 時間戳** | 從 1970-01-01 起算的秒數 |
| **JSON** | 用文字描述資料的格式 |
| **JSONL** | 一行一個 JSON 物件的檔案 |
| **BOM** | 檔案開頭看不見的標記位元組，需用 `utf-8-sig` 處理 |
| **canonical model** | 中間格式，所有輸入先轉成它，再轉成各種輸出 |
| **DataPayload** | Sub2API 匯入時要的那個外層信封物件 |
| **stdout / stderr** | 標準輸出 / 標準錯誤，兩條不同的輸出管道 |
| **exit code** | 程式結束時回傳的數字，`0` 成功、非 `0` 失敗 |

---

## 作為 Codex 技能安裝

把整個 repo 放到技能目錄，Codex / Claude 就能自動載入：

```text
<你的技能根目錄>/sub2api-auth-converter/
├── SKILL.md                        ← AI 讀這個決定何時使用
├── agents/openai.yaml              ← 技能中介資料
└── scripts/convert_sub2api_auth.py ← 實際執行的腳本
```

之後你就可以直接用自然語言下指令。觸發語句範例：

- 「把這個 auth 匯出轉成 sub2api.json」
- 「幫我依 email 拆成一個帳號一個檔」
- 「把這 200 個 auth JSON 合併成一份可匯入的檔案」

AI 會自己判斷該用 merged 還是 split、該帶哪些參數。

---

## 版本控制

- 版本號記錄於 [`VERSION`](VERSION)
- 變更歷史記錄於 [`CHANGELOG.md`](CHANGELOG.md)
- 遵循 [Semantic Versioning](https://semver.org/lang/zh-TW/)：`MAJOR.MINOR.PATCH`

| 位置 | 什麼時候加 | 對使用者的影響 |
|---|---|---|
| **MAJOR** | 輸出形狀或必填欄位變更 | ⚠️ 會破壞既有匯入流程，升級前要看 CHANGELOG |
| **MINOR** | 新增輸入形狀、新增參數 | 向下相容，舊指令照樣能跑 |
| **PATCH** | 修錯字、修邊界行為 | 無感升級 |

目前版本：**1.0.0**

---

## 授權

[MIT](LICENSE)
