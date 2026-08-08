# Sub2API Auth Converter

[繁體中文](README.md) ｜ **简体中文** ｜ [English](README.en.md)

🌐 **在线转换页（不用安装、数据不离开浏览器）**：<https://amanchang.github.io/sub2api-auth-converter/>

![version](https://img.shields.io/badge/version-2.0.0-blue)
![node](https://img.shields.io/badge/node-18%2B-339933)
![deps](https://img.shields.io/badge/dependencies-0-brightgreen)
![license](https://img.shields.io/badge/license-MIT-green)

把各式各样的账号授权（auth）导出文件，转成 **Sub2API 后台可以直接导入的 JSON**。

这是一个 **Codex / Claude 技能包（Skill）**，同时也是一支可以独立执行的 Node 脚本，外加一个纯前端的在线转换页。**零第三方依赖**，只要有 Node 18 以上就能跑。

> 📖 **这份 README 是写给完全的新手看的。**
> 不会假设你懂 OAuth、JWT、JSON Lines。所有名词都会先解释，程序的每一段逻辑也都会用白话讲一遍。
> 如果你只想赶快跑起来，直接跳到 [30 秒上手](#30-秒上手)。

---

## 目录

- [先看这个：这工具到底在做什么](#先看这个这工具到底在做什么)
- [名词先讲清楚（新手必读）](#名词先讲清楚新手必读)
- [为什么需要这支工具](#为什么需要这支工具)
- [30 秒上手](#30-秒上手)
- [安装](#安装)
- [在线转换页与共用核心](#在线转换页与共用核心)
- [完整流程图](#完整流程图)
- [程序逻辑逐段讲解](#程序逻辑逐段讲解)
  - [设计构思：为什么要有「中间格式」](#设计构思为什么要有中间格式)
  - [第 1 步：找出所有账号数据（读取层）](#第-1-步找出所有账号数据读取层)
  - [第 2 步：把嵌套结构压平（摊平层）](#第-2-步把嵌套结构压平摊平层)
  - [第 3 步：凑出十个字段（规范化层）](#第-3-步凑出十个字段规范化层)
  - [第 4 步：长成 Sub2API 要的样子（渲染层）](#第-4-步长成-sub2api-要的样子渲染层)
- [支持的输入格式（5 种）](#支持的输入格式5-种)
- [两种输出模式：merged 还是 split](#两种输出模式merged-还是-split)
- [字段对应表](#字段对应表)
- [命令行参数](#命令行参数)
- [输出示例](#输出示例)
- [安全护栏](#安全护栏)
- [常见错误排查](#常见错误排查)
- [验证清单](#验证清单)
- [手动整理 vs 用这支脚本](#手动整理-vs-用这支脚本)
- [名词表](#名词表)
- [作为 Codex 技能安装](#作为-codex-技能安装)
- [版本控制](#版本控制)
- [授权](#授权)

---

## 先看这个：这工具到底在做什么

用一个生活化的比喻：

> 你手上有一叠来自不同公司的名片。有的是横式、有的是竖式、有的把电话写在左下角、有的写在背面。
> 现在你要把这些数据输入到一套「只吃固定格式表格」的系统里。
>
> 这支脚本就是那个帮你**把所有名片抄成同一张标准表格**的工人。

换成技术语言：

```text
各种乱七八糟的 auth 导出文件  ──►  这支脚本  ──►  Sub2API 能吃的标准 JSON
      （5 种形状）                （统一格式）        （1 种形状）
```

它**不会**联网、**不会**改你的原始文件、**不会**把 token 打印在屏幕上。它只做一件事：**格式转换**。

---

## 名词先讲清楚（新手必读）

如果你已经懂这些，可以跳过。

### JSON 是什么

一种用文本描述数据的格式，长这样：

```json
{
  "email": "user@example.com",
  "type": "codex"
}
```

大括号 `{}` 包起来的叫「对象」（object），中括号 `[]` 包起来的叫「数组」（array，就是列表）。

### token 是什么

**token（令牌）** 就是「临时通行证」。你登录一次，系统发给你一张通行证，之后你拿这张证去用服务，不用每次重新输入密码。

这个项目会碰到三种：

| 名称 | 白话解释 | 会过期吗 |
|---|---|---|
| `access_token` | **门票**。每次调用 API 都要出示它 | 会，通常几小时 |
| `refresh_token` | **换票券**。门票过期时，用它去换一张新门票 | 很久才过期，或不过期 |
| `id_token` | **身份证**。里面写着「你是谁」（email、名字） | 会 |

> ⚠️ 这三个都是敏感信息，等同于你的账号密码。**不要贴到公开的地方**（GitHub issue、聊天群、论坛）。

### JWT 是什么（为什么脚本能「解出」时间和 email）

`access_token` 通常是 **JWT** 格式。它其实是三段用点 `.` 隔开的字符串：

```text
eyJhbGciOi....  .  eyJzdWIiOiIxMjM0.... .  SflKxwRJSMeKKF2QT4...
   ↑ header            ↑ payload（重点）        ↑ signature 签名
   说明用什么算法        真正的数据在这            防篡改用
```

**中间那段 payload 是 Base64 编码的 JSON**，也就是说——**任何人都可以直接读出来，不需要密码**。

里面常见的字段：

| 字段 | 意思 |
|---|---|
| `iat` | issued at，这张票是什么时候发的（Unix 时间戳） |
| `exp` | expires，这张票什么时候过期（Unix 时间戳） |
| `sub` | subject，用户的唯一 ID |

**所以：就算来源文件没写「发证时间」和「过期时间」，脚本也能自己从 `access_token` 里挖出来。** 这是本项目一个很关键的设计，后面 [第 3 步](#第-3-步凑出十个字段规范化层) 会再详细讲。

> 💡 「Base64 编码」不是加密。它只是把数据换一种写法，方便在网络上传输，**任何人都能还原**。

### Unix 时间戳是什么

一个很大的整数，代表「从 1970 年 1 月 1 日 0 点（UTC）到现在经过几秒」。

例如 `1786291200` 就是 2026-08-08 某个时刻。脚本会把它转成人看得懂的 `2026-08-08T20:00:00+08:00`。

`+08:00` 表示这是**台北时间**（比 UTC 快 8 小时）。

### JSONL 是什么

**JSON Lines**。就是「一行一个 JSON 对象」的文件，行与行之间没有逗号、外面没有中括号：

```text
{"email":"a@example.com","type":"codex"}
{"email":"b@example.com","type":"codex"}
{"email":"c@example.com","type":"codex"}
```

好处是可以一行一行读，不用把整个文件载入内存。很多工具导出时会用这种格式。

### Sub2API 是什么

一个账号池管理后台。你把多个账号的授权导进去，它帮你轮流使用（负载均衡）。

**它导入时只认一种形状**，这也是本项目存在的原因。

---

## 为什么需要这支工具

从各种来源导出的账号 auth 数据，格式非常不统一。你可能遇到：

| 情境 | 你拿到的东西 |
|---|---|
| A 同事 | 一个文件夹，里面 200 个 `.json`，每个文件一个账号 |
| B 工具 | 一个大 JSON 数组 `[ {...}, {...} ]` |
| C 脚本 | 一个 `.jsonl`，每行一个对象 |
| D 后台 | 一份 `.txt`，第一行是标题，后面每行一个 JSON |
| E 导出器 | 嵌套结构 `{ "accounts": [ { "credentials": {...} } ] }` |

而 Sub2API 导入时要求的是**一个特定形状的对象**（内部叫 `sub2api-data` DataPayload），**不是**裸的 JSON 数组。

### 手动改会踩到的四个坑

1. **形状错**：直接把数组丢进去 → 导入失败，而且错误信息通常看不出原因
2. **漏字段**：少了 `id_token` 或 `chatgpt_account_id` → 导入成功但用不了
3. **时间格式错**：时区没带 `+08:00`、或用了错的精度 → 账号被判定为已过期
4. **token 泄露**：手动 `cat` 文件调试时，token 被打印进终端记录或截图

这支脚本把这四件事全部包起来：**把五种输入形状统一成同一个中间格式，再渲染成 Sub2API 要的形状。**

---

## 30 秒上手

### 情境一：我有一堆账号，要一次全部导入

```bash
node scripts/cli.mjs --input ./my-auth-exports --mode merged --output ./sub2api.json
```

跑完你会看到一份 JSON 报告，重点是这几个数字：

```json
{
  "counts": { "seen": 200, "converted": 200, "incomplete": 0 },
  "files_written": 1,
  "output": "./sub2api.json"
}
```

拿 `sub2api.json` 去 Sub2API 后台导入即可。

### 场景二：我要一个一个测，先确认格式没问题

```bash
node scripts/cli.mjs --input ./my-auth-exports --mode split --output-dir ./split-out
```

会产生 `./split-out/user@example.com.json` 这样一账号一个文件。先拿一个文件测，成功再改用 merged 批量。

### 场景三：我有一份「已知可以导入成功」的旧文件，想照它的字段顺序

```bash
node scripts/cli.mjs --input ./my-auth-exports --mode merged --output ./sub2api.json --reference ./known-good.json
```

脚本会读 `known-good.json` 的第一笔，照它的字段集合和顺序输出。

### 场景四：来源有几笔是坏的，但我想先把好的转出来

```bash
node scripts/cli.mjs --input ./my-auth-exports --mode merged --output ./sub2api.json --on-invalid skip
```

默认是 `--on-invalid abort`（遇到第一笔不合格就整批停下）。加上 `skip` 之后，坏的那几笔会被列在报告的 `skipped` 数组里，好的照样转出。

> **Windows PowerShell 用户注意**
>
> 1. 上面的命令都写成一行，PowerShell 直接贴上就能跑
> 2. 如果你想分多行，PowerShell 的续行符号是反引号 `` ` ``，不是 `\`
> 3. 确认 `node` 在 PATH 上：`node --version` 要看到 `v18` 或更高

---

## 安装

需求：**Node 18 或以上**。**不需要** `npm install` 任何包（零第三方依赖）。

### 步骤 1：确认 Node 版本

```bash
node --version
```

要看到 `v18.x` 或更高。没有 Node 的话去 <https://nodejs.org/> 装 LTS 版即可。

### 步骤 2：下载

```bash
git clone https://github.com/amanchang/sub2api-auth-converter.git
cd sub2api-auth-converter
```

### 步骤 3：确认能跑

```bash
node scripts/cli.mjs --help
```

有打印出参数说明就代表装好了。

### 步骤 4（可选）：跑一次自带测试

```bash
node test/run.mjs
```

这会用 `test/fixtures/`（全部是合成的假 JWT，不含任何真实凭证）对比 `test/golden/` 的预期输出。全绿代表你这台机器上的行为和 CI 一致。

---

## 在线转换页与共用核心

如果你不想装任何东西，可以直接开这一页：

<https://amanchang.github.io/sub2api-auth-converter/>

### 它跟 CLI 是同一份程序

这是本项目刻意的设计。转换规则**只存在一个文件** `docs/core.mjs`，CLI 和网页都导入它：

```text
                  docs/core.mjs
           （唯一的转换逻辑：纯函数，
            不读文件、不写文件、不碰 DOM、不联网）
                        │
            ┌───────────┴───────────┐
            ▼                       ▼
     scripts/cli.mjs          docs/ui.js
     读文件・写文件・打印报告   拖放・表单・下载 ZIP
            │                       │
            ▼                       ▼
      SKILL.md 描述的            GitHub Pages
      命令行行为                  给人手动用
```

所以不会出现「文档说一套、网页做另一套」。改了 `core.mjs`，两边同时变；CI 的黄金文件对比会挡下任何非预期的行为漂移。

> 💡 **为什么 `core.mjs` 放在 `docs/` 而不是 `scripts/`？**
> GitHub Pages 只会送出 `docs/` 底下的文件。要让网页能载入核心，它就必须待在 `docs/`。
> CLI 则反过来用 `import "../docs/core.mjs"` 去拿。路径看起来有点怪，但换来的是**零构建步骤、零重复文件**——不需要 webpack / rollup 之类的打包工具，也不会有两份可能不同步的副本。这是刻意的取舍。

### 网页与 CLI 的差异（只有两处）

| 项目 | CLI | 网页 |
|---|---|---|
| 遇到不合格记录 | 默认 `abort`（整批停止） | 默认宽松（跳过并列出原因） |
| 跳过规则（文件名含 `sub2api` 等） | 静默跳过 | 显示提示，可按「我确定要纳入」覆盖 |

两者都能切换：CLI 用 `--on-invalid skip`，网页在卡片②选「严格」。**规则本身完全相同**，差的只是默认值。

### 隐私

- 页面载入完成后**零对外请求**。你可以打开 DevTools 的 Network 分页自己确认，或干脆**先断网再用**
- 没有追踪、没有 Cookie、不会把文件传到任何地方
- 画面上**不显示任何 token 值或片段**；失败记录的 email 会遮罩成 `b****@example.com`
- `localStorage` 只存语言偏好一项，不存文件内容

---

## 完整流程图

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
                 |   parseSource()               |   <-- 读取层
                 |   - folder scan + skip rules  |
                 |   - json / jsonl / text sniff |
                 +---------------+---------------+
                                 |
                                 v
                 +-------------------------------+
                 |   unwrapRecord()              |   <-- 摊平层
                 |   flatten nested export:      |
                 |   context < account < creds   |
                 +---------------+---------------+
                                 |
                                 v
                 +-------------------------------+
                 |   normalizeRecord()           |   <-- 规范化层
                 |                               |
                 |   access_token --> jwt decode |
                 |        iat  --> last_refresh  |
                 |        exp  --> expired       |
                 |   (formatted as +08:00)       |
                 |                               |
                 |   required: access_token,     |
                 |   id_token, account_id, email |
                 |   missing -> invalid report   |
                 +------+-----------------+------+
                        |                 |
        --mode merged   |                 |   --mode split
                        v                 v
      +---------------------------+   +--------------------------+
      |  dataPayload()            |   |  one file per account    |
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
      |  批量导入用                |   |  逐一验证用               |
      +---------------------------+   +--------------------------+
```

看不懂没关系，下一节会把每一层用白话讲一遍。

---

## 程序逻辑逐段讲解

这一节是本 README 的核心。看完你应该能**自己改这支脚本**。

程序分成两个文件：核心 `docs/core.mjs`（所有转换规则）加上薄壳 `scripts/cli.mjs`（读文件、写文件、打印报告）。核心本身分成四层。

### 设计构思：为什么要有「中间格式」

最直觉的写法是：**遇到什么格式，就写一段程序把它直接转成 Sub2API 格式**。

```text
❌ 直接转（N × M 条路）

格式A ──────► Sub2API
格式B ──────► Sub2API
格式C ──────► Sub2API
格式D ──────► Sub2API
格式E ──────► Sub2API

→ 5 种输入 × 2 种输出 = 10 段转换程序
→ 改一个字段规则，要改 10 个地方
```

这样写，未来每多一种输入格式、或多一种输出目标，代码就爆炸成长。

本项目采用的是**中间格式（canonical model）** 的做法：

```text
✅ 经过中间格式（N + M 条路）

格式A ─┐
格式B ─┤
格式C ─┼──► 【10 个标准字段】 ─┬──► merged (Sub2API payload)
格式D ─┤      中间格式          └──► split  (一账号一文件)
格式E ─┘

→ 5 段读取 + 2 段输出 = 7 段程序
→ 字段规则只有一个地方（normalizeRecord）
```

**中间格式就是那十个固定字段**（程序里叫 `DEFAULT_FIELDS`）：

```js
export const DEFAULT_FIELDS = [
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
];
```

**好处有三个：**

1. **加新输入格式，只要改读取层**，规范化层和输出层完全不用动
2. **字段规则集中在一处**，「email 要去哪里找」这件事只写一次
3. **输出目标可以自由增加**，因为它们都吃同一份中间格式

这是软件设计上很常见的模式，有时叫 **Hub-and-Spoke（轴辐式）**，有时叫 **Canonical Data Model**。你在写任何「多对多转换」的程序时都可以套用。

---

### 第 1 步：找出所有账号数据（读取层）

**负责的函数**：`loadRecords()`（在 `cli.mjs`）→ `detectSkipHint()` → `parseSource()` → `expandTopLevel()`

#### 白话说明

你给 `--input` 一个路径，它可能是：

- **一个文件夹** → 要把里面每个 `.json` 都扫一遍
- **一个文件** → 要判断它是 JSON、JSONL、还是含标题的文本文件

#### 逻辑是这样走的

```text
--input 是文件夹吗？
  │
  ├─ 是 → 扫描 *.json（排序，让结果稳定）
  │        │
  │        ├─ 文件名含 "sub2api" ？       → 跳过（那是输出文件，不是来源）
  │        ├─ 文件名以 "combined_" 开头？ → 跳过（那是汇总文件）
  │        ├─ 文件开头是 "[" ？           → 跳过（那是数组汇总，避免重复计算）
  │        └─ 其他 → 交给 parseSource()
  │
  └─ 否 → 直接交给 parseSource()
```

#### 这三个跳过规则为什么重要（新手最常踩的坑）

假设你的文件夹长这样：

```text
my-auth-exports/
├── a@example.com.json      ← 单一账号
├── b@example.com.json      ← 单一账号
├── c@example.com.json      ← 单一账号
├── combined_all.json       ← 上面三个的汇总（数组）
└── sub2api.json            ← 上次转出来的输出文件
```

如果**没有**跳过规则，脚本会：

- 读到 a、b、c（3 笔）
- 又读到 `combined_all.json` 里的 a、b、c（再 3 笔）
- 又读到 `sub2api.json` 里的 a、b、c（再 3 笔）

结果 3 个账号变成 **9 笔重复数据**。

所以这三条规则不是洁癖，是**避免自己吃自己的输出**。这是所有「扫描文件夹」型工具都必须处理的问题。

#### `parseSource()`：怎么判断文件格式

```text
读进整个文件文本（读完后移除开头的 \uFEFF，也就是 BOM）
  │
  ├─ 空白文件？ → 返回空列表
  │
  ├─ 试着整档 JSON.parse()
  │    │
  │    ├─ 成功 → 交给 expandTopLevel() 决定怎么展开
  │    │
  │    └─ 失败（SyntaxError）→ 那大概是 JSONL 或文本导出
  │         │
  │         └─ 逐行扫描
  │              ├─ 该行不是以 "{" 开头 → 跳过（标题、空行、分隔线）
  │              └─ 是 → JSON.parse(该行)，解析失败就报错并指出文件名
```

**设计重点：「先试最严格的解法，失败才降级」**。这叫 **sniffing（嗅探）**。

它让用户不需要用参数告诉脚本「我这是 JSONL 哦」——脚本自己试出来。

> 💡 BOM 是什么？
> 有些 Windows 程序存 UTF-8 文件时，会在开头偷偷塞三个看不见的字节（叫 BOM）。
> 读进来会变成一个 `\uFEFF` 字符，直接 `JSON.parse()` 会失败。核心的 `stripBom()` 用 `text.replace(/^\uFEFF/, "")` 把它移掉——这是 Python 的 `utf-8-sig` 在 JavaScript 里的等价做法。

#### `expandTopLevel()`：顶层是对象时怎么办

文件解析成功后，顶层可能是：

| 顶层形状 | 处理方式 |
|---|---|
| 数组 `[...]` | 直接当成多笔数据 |
| 对象且有 `accounts` 且长度 > 1 | **多账号导出**，拆成多笔，并把外层字段包成 `_export_context` 随身带着 |
| 对象且有 `data` 或 `items` 是数组 | 当成多笔 |
| 其他对象 | 当成单笔 |

**为什么要保留 `_export_context`？**

因为多账号导出文件常常把「共用字段」放在外层：

```json
{
  "client_id": "shared-client-id",      ← 共用，只写一次
  "type": "codex",                       ← 共用
  "accounts": [
    { "email": "a@example.com", "access_token": "..." },
    { "email": "b@example.com", "access_token": "..." }
  ]
}
```

如果只把 `accounts` 拆出来，每笔都会缺 `client_id` 和 `type`。所以要把外层字段存成 `_export_context`，等下一层合并回去。

---

### 第 2 步：把嵌套结构压平（摊平层）

**负责的函数**：`unwrapRecord()`

#### 白话说明

到这一步，每笔数据可能还是「盒子里有盒子」。这一层负责**打开所有盒子，把东西摊在同一个平面上**。

#### 三种情况

**情况 A：带着 `_export_context` 的多账号拆分结果**

```js
const merged = Object.assign({}, context);  // 1. 先放最外层的共用字段
Object.assign(merged, account);             // 2. 再盖上账号自己的字段
Object.assign(merged, credentials);         // 3. 最后盖上 credentials 里的字段
```

**`Object.assign()` 的意思是「有同名字段就覆盖」**。所以优先顺序是：

```text
credentials  >  account  >  context
（最内层赢）              （最外层输）
```

**为什么这样排？** 因为越靠内层的数据越具体、越专属于这个账号。外层只是「默认值」。

举例：

```text
context:     { "type": "codex",   "client_id": "AAA" }
account:     { "email": "a@x.com", "client_id": "BBB" }
credentials: { "access_token": "eyJ...", "client_id": "CCC" }
                                              ↓
最终结果:     { "type": "codex", "email": "a@x.com",
                "access_token": "eyJ...", "client_id": "CCC" }
                                                        ↑ 最内层的赢
```

**情况 B：对象里有 `accounts` 数组（只取第一笔）**

单账号的嵌套导出，例如 `{ "accounts": [ { "credentials": {...} } ] }`。同样三层合并。

> ⚠️ 这里**只取 `accounts[0]`**。如果你的文件里有多笔账号，会由第 1 步的 `expandTopLevel()` 先拆开（条件是长度 > 1）。长度刚好等于 1 的时候才会走到这里。

**情况 C：本来就是平的**

直接原样返回，不做事。

#### 防呆

```js
if (!record || typeof record !== "object" || Array.isArray(record)) {
  return { ok: false, reasons: ["not_an_object"] };
}
```

如果某笔不是对象（例如是字符串或数字），核心**不会整支抛错**，而是把这一笔标成不合格、原因 `not_an_object`，交由调用端决定怎么处理。

**为什么改成这样？** 因为同一份核心要同时服务 CLI 和网页：

| 调用端 | 默认行为 | 理由 |
|---|---|---|
| CLI | `abort`：看到第一笔不合格就整批停止并报告 | 批处理要么全对，要么立刻修来源 |
| 网页 | 跳过该笔，其余照转，并在画面列出原因 | 500 笔坏 3 笔，不该让人整批重来 |

**本项目的态度没变：宁愿吵，不要静静产生半残的数据。** 差别只在「吵的方式」——CLI 是中止并返回非 0 的 exit code，网页是把每一笔的失败原因摊在表格上。两边都不会默默丢掉数据。

---

### 第 3 步：凑出十个字段（规范化层）

**负责的函数**：`normalizeRecord()`，搭配 `jwtPayload()`、`firstPresent()`、`fmtEpoch()`

这是整支程序**最核心**的一段。

#### 核心工具：`firstPresent()`

```js
function firstPresent(...values) {
  for (const v of values) {
    if (v !== null && v !== undefined && v !== "") return v;
  }
  return "";
}
```

白话：**依序试每个来源，返回第一个「有内容」的**。全都没有就回空字符串。

注意它把空字符串 `""` 也当成「没有」。这很重要——很多导出文件会把没填的字段写成空字符串而不是省略。

#### 每个字段的取得策略

```text
account_id
  ├─ 1. source["account_id"]
  ├─ 2. source["chatgpt_account_id"]
  ├─ 3. source["project_id"]
  └─ 4. source["workspace_id"]
       （不同工具叫法不同，都指同一个东西）

email
  ├─ 1. source["email"]
  ├─ 2. source["account_claims_email"]
  └─ 3. JWT payload 里的
        payload["https://api.openai.com/profile"]["email"]
       （没错，JWT 的 claim key 可以是一整个网址）

last_refresh（上次刷新时间）
  ├─ 1. source["last_refresh"]
  └─ 2. 从 access_token 的 JWT 解出 iat，再格式化

expired（过期时间）
  ├─ 1. source["expired"]
  ├─ 2. source["expires_at"]
  └─ 3. 从 access_token 的 JWT 解出 exp，再格式化

type
  └─ source["type"]，没有就填默认值 "codex"

password
  └─ source["password"]，没有就填空字符串（Sub2API 的 OAuth 账号不需要）
```

#### 为什么要从 JWT 挖时间？（重要设计）

这是本项目最实用的一招。

很多导出文件**根本没写**过期时间，只给你 `access_token`。如果没有这一招，这些账号就得手动查、或干脆放弃。

但 `access_token` 本身就是 JWT，中间段的 payload 一定含 `exp` 和 `iat`——**答案就在数据里面，只是要解出来**。

```js
export function jwtPayload(token) {
  if (typeof token !== "string") return {};
  const parts = token.split(".");
  if (parts.length < 3) return {};              // 不是 JWT，直接放弃
  try {
    // base64urlToUtf8()：先把 - / _ 换回 + / /，补足 padding，再交给 atob()
    const value = JSON.parse(base64urlToUtf8(parts[1]));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};                                  // 解不出来就回空对象，不中断流程
  }
}
```

三个细节值得学：

1. **`parts.length < 3`** — 先检查是不是 JWT，不是就直接放弃，不要浪费时间解析
2. **`"=".repeat((4 - (s.length % 4)) % 4)`** — Base64 长度必须是 4 的倍数。JWT 为了缩短通常会把结尾的 `=` 砍掉，所以要补回来。这行数学的意思是「还差几个才满 4 个」
3. **`catch { return {} }`** — 解 JWT 失败**不应该让整个程序当掉**。回空对象，后面的 `firstPresent()` 自然会往下找别的来源

> 💡 为什么不能直接 `atob()`？
> 标准 Base64 会用到 `+` 和 `/` 两个字符，但它们在网址里有特殊意义。
> JWT 用的是 URL-safe 变体，把它们换成 `-` 和 `_`。所以要先把 `-`／`_` 换回 `+`／`/`，补足 padding，再交给 `atob()`。

#### 时间格式化：`fmtEpoch()`

```js
const TAIPEI_OFFSET_SECONDS = 8 * 60 * 60;

export function fmtEpoch(value) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return "";
  const d = new Date((n + TAIPEI_OFFSET_SECONDS) * 1000);   // 先自己加 8 小时
  if (Number.isNaN(d.getTime())) return "";
  const p = (x, w = 2) => String(x).padStart(w, "0");
  return (
    p(d.getUTCFullYear(), 4) + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) +
    "T" + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) +
    "+08:00"                                               // 字面值，不是算出来的
  );
}
```

**移植到浏览器最容易踩的陷阱就在这里。** JavaScript 没有 Python 的 `astimezone()`；只要用了 `getHours()`、`toLocaleString()` 这类方法，输出就会跟着**看网页的人所在的时区**跑掉。所以这里自己加 8 小时、全部用 `getUTC*` 取值，`+08:00` 直接写死成字符串。

**为什么要固定台北时区？**

因为如果用「本机时区」，同一份来源文件在不同电脑上跑会产生不同结果。**输出必须可重现**，否则你无法判断两次转换的差异是数据变了、还是环境变了。

输出示例：`2026-08-08T20:00:00+08:00`

（顺带一提：`exported_at` 字段用的是 UTC 的 `...Z` 格式，因为那是 Sub2API 规定的。）

#### 必填字段检查

```js
export const REQUIRED_FIELDS = ["access_token", "id_token", "account_id", "email"];

const missing = REQUIRED_FIELDS.filter((key) => !normalized[key]);
if (missing.length) {
  return {
    ok: false,
    reasons: missing.map((key) => "missing_" + key),
    label: source.email || source.name || "<unknown>",
    emailMasked: maskEmail(source.email || ""),
  };
}
```

注意这里**没有抛错**，而是返回一个「这笔不合格、原因是这些」的结果对象。核心的铁律是：**永远不为单一笔数据中断**。要不要因此停下整批，是调用端的决定——CLI 默认停、网页默认跳过并列表。

这四个字段少任一个，这笔就不合格：

| 字段 | 少了会怎样 |
|---|---|
| `access_token` | 没有门票，完全无法调用 API |
| `id_token` | Sub2API 导入时直接被拒 |
| `account_id` | 无法对应到后台的账号实体 |
| `email` | 无法辨识这是谁；split 模式也没办法取文件名 |

**设计取舍**：一批坏数据有两种合理反应——「立刻停下来，逼你去修来源」，或「跳过坏的、把好的做完、事后给你一张清单」。哪一种对，取决于你在做什么。

> CLI 默认**整批中止**：你在跑批量自动化，200 个账号有 3 个坏的，你会希望立刻知道并修好来源，而不是拿到 197 个然后三天后才发现少了 3 个。
> 网页默认**跳过并报告**：你在手动转一份 500 笔的文件，不该因为 3 笔坏的就要你整批重来。

两边用的是**同一份核心**，差别只是 `options.onInvalid` 的默认值。CLI 也能用 `--on-invalid skip` 切成宽松模式。

中止时的错误信息会打印出**是哪个 email、在哪个文件的第几笔、缺哪些字段**，方便你直接去修。

---

### 第 4 步：长成 Sub2API 要的样子（渲染层）

到这里，每笔数据都已经是干净的十个字段了。接下来看你要哪种输出。

#### merged 模式：`dataPayload()`

它做两件事。

**第一件：把十个平字段包成 Sub2API 的账号对象**

```text
中间格式（平的）              Sub2API 账号对象（有结构的）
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

注意 `account_id` 进到 credentials 之后**改名叫 `chatgpt_account_id`**。这种「同一个东西两个名字」是跨系统集成最常见的噪音来源，也是为什么需要对应表。

**「空值就省略」为什么重要？**

```js
if (item.refresh_token) credentials.refresh_token = item.refresh_token;
if (item.expired) credentials.expires_at = item.expired;
```

不是写成 `credentials.refresh_token = item.refresh_token || ""`。

因为某些后台看到 `"refresh_token": ""`（空字符串）会尝试用它去换 token 然后失败；而**字段根本不存在**时反而会正确地判定「这个账号没有 refresh token」。

**「有值才写」比「写空值」安全。** 这是很实用的集成经验。

**第二件：包上外层信封**

```js
{
  type: "sub2api-data",     // 固定标识，后台靠这个认格式
  version: 1,               // 格式版本
  exported_at: "...Z",      // UTC 时间戳
  proxies: [],              // 代理列表，本工具不处理，固定空数组
  accounts: [ ... ]         // 上面那些账号对象
}
```

> ⚠️ **新手最常犯的错**：直接把 `accounts` 数组丢给后台。
> Sub2API 要的是**整个信封对象**，不是里面的数组。少了外层，导入一定失败。

#### split 模式

不包信封，直接把十个平字段写成一个文件，文件名用 email。

文件名要处理非法字符：

```js
export function safeEmailFilename(email) {
  const s = String(email || "").trim();
  if (!s) return "";                                       // 没有 email → 回空字符串
  return s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") + ".json";
}
```

那串正则涵盖 Windows 文件名禁用字符 `< > : " / \ | ? *` 以及所有控制字符（`\u0000`–`\u001f`），全部换成下划线。

email 通常不会有这些字符，但**如果来源数据被污染，这里就是最后一道防线**——避免产生诡异文件名或触发路径穿越问题。

没有 email 时返回空字符串而不是抛错，是为了守住核心的铁律：**不为单一笔数据中断**。真正遇到这种情况时，`convert()` 会退回用 `account-1.json`、`account-2.json` 这种序号文件名——不过实务上很难走到这里，因为 `email` 本身就是必填字段，缺 email 的记录早在前一关就被判为不合格了。

#### 覆写保护

```js
if (path.resolve(args.output) === path.resolve(args.input)) {
  throw new Error("Refusing to overwrite the input file.");
}
```

用 `path.resolve()` 把两边都转成绝对路径再比对，所以 `./a.json` 和 `a.json` 会被认出是同一个文件。

**这条检查救的是：手滑把输出指到输入，原始数据被覆盖且无法复原。**

#### 最外层的错误处理

```js
try {
  process.exitCode = main();
} catch (err) {
  console.error("ERROR: " + (err && err.message ? err.message : String(err)));
  process.exitCode = 1;
}
```

- 错误信息打印到 **stderr**（标准错误），不是 stdout。这样你可以把正常输出导向文件，错误还是会显示在屏幕上
- **exit code 1** 代表失败。这让你可以写成 shell script 自动判断成功失败
- **不打印 stack trace**（那一大串 `at ... (file:line:col)`）。因为对用户来说 `ERROR: Record a@example.com ... is missing required fields: id_token` 才有用
- 这一段在 `scripts/cli.mjs`，**不在核心里**。核心是纯函数，连 `process` 都不碰

---

## 支持的输入格式（5 种）

| # | 形状 | 长相 | 判断依据 |
|---|---|---|---|
| 1 | **文件夹** | 一堆 `*.json`，每档一个账号 | `--input` 是目录 |
| 2 | **JSON 数组** | `[ {...}, {...} ]` | 整档可解析且顶层是 list |
| 3 | **JSONL** | 每行一个 JSON 对象 | 整档解析失败 → 逐行解析 |
| 4 | **文本导出** | 标题行 + 每行一个 JSON | 同上，非 `{` 开头的行被跳过 |
| 5 | **嵌套导出** | `{ accounts: [ { credentials: {...} } ] }` | 顶层有 `accounts` |

三个跳过规则（仅文件夹模式）：

| 规则 | 为什么 |
|---|---|
| 文件名含 `sub2api` | 那是本工具的输出文件 |
| 文件名以 `combined_` 开头 | 那是汇总文件，内容和单档重复 |
| 文件开头是 `[` | 数组汇总文件，同上 |

---

## 两种输出模式：merged 还是 split

| | `--mode merged` | `--mode split` |
|---|---|---|
| **输出** | 一个 `.json` | 每账号一个 `.json` |
| **顶层形状** | `sub2api-data` 对象（含信封） | 平的十个字段（无信封） |
| **文件名** | 你用 `--output` 指定 | `<email>.json` 自动命名 |
| **用途** | **批量导入** | **逐一验证 / 分机部署** |
| **必填参数** | `--output` | 建议给 `--output-dir` |

### 建议的工作流程

```text
第一次处理新来源
      │
      ▼
  用 split 产出
      │
      ▼
  挑 1 个文件手动导入 Sub2API
      │
      ├─ 失败 → 看错误信息，回头确认来源字段
      │
      └─ 成功 → 改用 merged 批量导入剩下全部
```

**不要一开始就丢 200 个账号。** 先确认格式对，再放大。

---

## 字段对应表

| 中间格式字段 | 来源取得顺序 | 进到 merged 的位置 |
|---|---|---|
| `access_token` | `access_token` | `credentials.access_token` |
| `id_token` | `id_token` | `credentials.id_token` |
| `client_id` | `client_id` | `credentials.client_id` |
| `refresh_token` | `refresh_token`（可空） | `credentials.refresh_token`（空值省略） |
| `account_id` | `account_id` → `chatgpt_account_id` → `project_id` → `workspace_id` | `credentials.chatgpt_account_id` |
| `last_refresh` | `last_refresh` → access token JWT `iat` | 不进 credentials |
| `email` | `email` → `account_claims_email` → JWT profile claim | `name`、`extra.email` |
| `type` | `type`，默认 `codex` | 不进 credentials |
| `expired` | `expired` → `expires_at` → JWT `exp` | `credentials.expires_at`（有值才写） |
| `password` | `password`，默认空字符串 | 不进 credentials |

### 时间处理

- `last_refresh` 与 `expired` 若来源没有，会从 `access_token` 的 JWT payload 解出 `iat` / `exp`
- 这两个字段输出格式固定为 **台北时区** `YYYY-MM-DDTHH:MM:SS+08:00`
- `exported_at` 则使用 UTC `...Z`（Sub2API 规定）

### 必填字段

以下四个字段缺任何一个，该笔会直接**抛错中止**（不会静默产生半残数据）：

`access_token`、`id_token`、`account_id`、`email`

### 固定值一览

merged 模式下，这些字段是写死的，来源不影响它们：

| 字段 | 值 | 说明 |
|---|---|---|
| `type`（顶层） | `"sub2api-data"` | 格式标识 |
| `version` | `1` | 格式版本 |
| `proxies` | `[]` | 本工具不处理代理 |
| `platform` | `"openai"` | 账号平台 |
| `type`（账号层） | `"oauth"` | 授权方式 |
| `concurrency` | `10` | 并发上限 |
| `priority` | `1` | 调度优先度 |
| `rate_multiplier` | `1` | 速率倍率 |
| `auto_pause_on_expired` | `true` | 过期自动暂停 |

> 这些默认值如果不符合你的需求，改 `docs/core.mjs` 里 `dataPayload()` 的对象即可，改一处全部生效（CLI 与网页同时生效）。

---

## 命令行参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `--input` | ✅ | 来源文件或文件夹 |
| `--mode` | ✅ | `merged` 或 `split` |
| `--output` | merged 时必填 | 合并输出的 `.json` 路径 |
| `--output-dir` | split 时建议填 | 拆档输出目录；未填则默认输入所在目录 |
| `--reference` | ❌ | 参考 JSON，沿用其字段集合与字段顺序 |
| `--on-invalid` | ❌ | `abort`（默认）遇到第一笔不合格就停；`skip` 跳过不合格的并在报告中列出 |

### `--reference` 到底在干嘛

假设你有一份**已知导入成功**的旧文件。你希望新产出的文件「字段一模一样、顺序一模一样」，方便用 diff 比对。

```js
export function referenceFields(parsed) {
  let ref = parsed;
  if (Array.isArray(ref)) {
    if (!ref.length) throw new Error("Reference JSON array is empty.");
    ref = ref[0];                 // 数组就取第一笔当模板
  }
  if (!ref || typeof ref !== "object") {
    throw new Error("Reference JSON must be an object or a non-empty array of objects.");
  }
  return Object.keys(ref);        // 返回它的 key 顺序
}
```

注意它吃的是**已经解析好的值**，不是文件路径——读文件是 `scripts/cli.mjs` 的事，核心不碰文件系统。没给 `--reference` 时，CLI 直接用内建的 `DEFAULT_FIELDS` 十个字段。

JavaScript 对象的字符串 key 会**保持插入顺序**，所以 `Object.keys(ref)` 拿到的就是原档的字段顺序。

**注意**：这只影响 `--mode split` 的字段集合与顺序。merged 模式的结构是固定的（因为 Sub2API 规定死了）。

---

## 输出示例

### merged 输出骨架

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

### split 输出骨架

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

> 示例中的 token 一律以 `<REDACTED>` 表示。**请勿把真实 token 贴到 issue 或 PR。**

---

## 安全护栏

| 护栏 | 行为 | 实现位置 |
|---|---|---|
| 不覆盖来源 | `--output` 与 `--input` 相同路径时直接抛错 | `main()`（`cli.mjs`） |
| 不泄露 token | 状态信息只打印数量、路径、字段名，绝不打印 token 值 | 全程 |
| 不产生半残数据 | 必填字段缺失即判为不合格 | `normalizeRecord()` |
| 空 refresh token | 允许存在，但在 merged credentials 中**省略** | `dataPayload()` |
| 文件名消毒 | 非法字符换成下划线 | `safeEmailFilename()` |
| 不吃自己的输出 | 跳过 `sub2api*` / `combined_*` / `[` 开头 | `detectSkipHint()` |
| 版控隔离 | `.gitignore` 已排除 `sub2api.json`、`out/`、`output/`、`*.jsonl`、`samples-private/`，但保留 `test/fixtures/`、`test/golden/` | `.gitignore` |
| 不联网 | 核心与 CLI 都没有任何网络调用；在线页面加载后也是零请求 | — |

### ⚠️ 一个账号的 refresh token 是单一持有者

这是很多人吃过的苦头，一定要理解：

```text
同一份 refresh token
        │
        ├──► 环境 A（例如 Sub2API）  用它换新 token → 旧的作废
        │
        └──► 环境 B（例如另一台机器）用旧的去换 → invalid_grant ❌
```

**refresh token 通常是「一次性」的**：用掉一次就换成新的，旧的立刻失效。

所以同一份凭证同时丢进两套执行环境，其中一边迟早会拿到：

```text
invalid_grant / Refresh token has been revoked
```

**请保持部署互斥**：一个账号只在一个地方跑。

---

## 常见错误排查

| 错误信息 | 原因 | 处理 |
|---|---|---|
| `Record <x> (<文件名>, record N) is missing required fields: ...` | 该笔缺 `access_token` / `id_token` / `account_id` / `email`，且当前是 `--on-invalid abort` | 补齐来源数据、剔除该笔，或改用 `--on-invalid skip` |
| `No JSON records found in input.` | 输入为空、全被跳过规则滤掉、或路径错 | 确认路径；确认文件名没有含 `sub2api` |
| `Refusing to overwrite the input file.` | `--output` 指到 `--input` | 换一个输出路径 |
| `--output is required for merged mode.` | merged 模式没给 `--output` | 补上参数 |
| `--mode must be merged|split` | `--mode` 拼错或给了别的值 | 只能填 `merged` 或 `split` |
| `--on-invalid must be abort|skip` | `--on-invalid` 给了别的值 | 只能填 `abort` 或 `skip` |
| `unknown argument: --xxx` | 参数拼错 | 用 `node scripts/cli.mjs --help` 对一下 |
| `Reference JSON array is empty.` | `--reference` 给了空数组 | 换一个非空的参考文件 |
| `Failed to parse JSON line in ... (line N)` | JSONL 第 N 行不是合法 JSON | 依信息里的文件名与行号去修 |
| `node: command not found` | PATH 没有 Node | 安装 Node.js LTS（18 或更新） |

### 「跑完了但导入还是失败」怎么查

```text
1. 输出文件顶层是 { } 还是 [ ] ？
     └─ 是 [ ] → 你用了 split 模式，改用 merged

2. 顶层有 "type": "sub2api-data" 吗？
     └─ 没有 → 文件不是本工具产的，或被别的程序改过

3. accounts 数组是空的吗？
     └─ 是 → 来源全被跳过规则滤掉了，检查文件名

4. 随机挑一笔，credentials 里有 access_token / id_token /
   chatgpt_account_id / client_id 四个吗？
     └─ 缺 → 来源本来就缺，回头补来源

5. expires_at 的时间是不是已经过去了？
     └─ 是 → 账号本身过期，需要重新取得授权，
             这不是转换问题
```

---

## 验证清单

转换完成后，建议逐项确认：

1. **数量**：输出账号数 == 来源账号数（扣掉你有意剔除的）
2. **JSON 合法**：
   ```bash
   node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" sub2api.json
   ```
   没有输出就是合法。
3. **顶层形状**：merged 必须是**对象**且含 `accounts`，不是数组
4. **字段集合**：与已知可用的参考文件一致（可用 `--reference` 强制）
5. **email 集合**：与来源完全相同，没有漏、没有多
6. **先试单笔**：用 split 拿一个账号试导入，成功再批量

---

## 手动整理 vs 用这支脚本

| 项目 | 手动 | 本脚本 |
|---|---|---|
| 200 个账号耗时 | 数小时 | 数秒 |
| 时区格式一致性 | 容易写错 | 固定 `+08:00` |
| 从 JWT 补时间 | 要自己去 Base64 解码网站贴 | 自动 |
| 字段改名（`account_id` → `chatgpt_account_id`） | 容易漏 | 自动 |
| 空 refresh token 处理 | 通常会写成 `""` 导致失败 | 自动省略 |
| 缺字段发现时机 | 导入失败后才知道 | 转换时立刻报错并指名 |
| token 意外泄露风险 | 高（要开文件看、复制粘贴） | 低（不打印 token） |
| 结果可重现 | 否 | 是 |

---

## 名词表

| 名词 | 一句话解释 |
|---|---|
| **auth** | authorization / authentication 的简称，泛指「登录凭证」 |
| **token** | 令牌，临时通行证 |
| **access_token** | 门票。调用 API 时出示 |
| **refresh_token** | 换票券。门票过期时换新的 |
| **id_token** | 身份证。记载你是谁 |
| **JWT** | JSON Web Token，一种 token 格式，中间段可直接解出内容 |
| **claim** | JWT payload 里的一个字段 |
| **Base64** | 一种编码方式，**不是加密**，任何人可还原 |
| **Unix 时间戳** | 从 1970-01-01 起算的秒数 |
| **JSON** | 用文本描述数据的格式 |
| **JSONL** | 一行一个 JSON 对象的文件 |
| **BOM** | 文件开头看不见的标记字节，读文件后把开头的 `\uFEFF` 移除即可 |
| **canonical model** | 中间格式，所有输入先转成它，再转成各种输出 |
| **DataPayload** | Sub2API 导入时要的那个外层信封对象 |
| **stdout / stderr** | 标准输出 / 标准错误，两条不同的输出管道 |
| **exit code** | 程序结束时返回的数字，`0` 成功、非 `0` 失败 |

---

## 作为 Codex 技能安装

把整个 repo 放到技能目录，Codex / Claude 就能自动载入：

```text
<你的技能根目录>/sub2api-auth-converter/
├── SKILL.md            ← AI 读这个决定何时使用
├── agents/openai.yaml  ← 技能元数据
├── docs/core.mjs       ← 唯一的转换逻辑（在线页面也在这个目录）
└── scripts/cli.mjs     ← 实际执行的薄壳
```

之后你就可以直接用自然语言下指令。触发语句示例：

- 「把这个 auth 导出转成 sub2api.json」
- 「帮我依 email 拆成一个账号一个文件」
- 「把这 200 个 auth JSON 合并成一份可导入的文件」

AI 会自己判断该用 merged 还是 split、该带哪些参数。

---

## 版本控制

- 版本号记录于 [`VERSION`](VERSION)
- 变更历史记录于 [`CHANGELOG.md`](CHANGELOG.md)
- 遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)：`MAJOR.MINOR.PATCH`

| 位置 | 什么时候加 | 对用户的影响 |
|---|---|---|
| **MAJOR** | 输出形状或必填字段变更 | ⚠️ 会破坏既有导入流程，升级前要看 CHANGELOG |
| **MINOR** | 新增输入形状、新增参数 | 向下兼容，旧命令照样能跑 |
| **PATCH** | 修错字、修边界行为 | 无感升级 |

当前版本：**2.0.0**

---

## 授权

[MIT](LICENSE)
