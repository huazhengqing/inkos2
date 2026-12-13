# InkOS 外置编排器（dagu 版 · 三模式）

这个目录不是 InkOS 内核的一部分。内核（`packages/`）负责**写作执行**：地基生成、章级写作/审稿/状态结算、**章级断点续跑**、定时连载调度。编排层只负责内核没有的三件事：

1. **商业上半身**：调研结果(用户提供) → 候选种子 → 定稿种子 → 故事核 → 全书设计 → **设计审查闸门** → 修订 → 建书
2. **三种发布模式的进度控制**：长篇全本 / 长篇连载（每跑一次 N 章）/ 短篇全本
3. **书间并发**（一本书一个进程，书与书并行）

分析依据见 [`../docs/inkos2-编排重构-项目理解与编排边界-2026-12-12.md`](../docs/inkos2-编排重构-项目理解与编排边界-2026-12-12.md)。

```
dags/       编排（9 个 DAG）—— 顺序、循环、闸门都是数据，0 行流程代码
prompts/    阶段提示词（每维一个文件 + 通用闸门提示词，纯 Markdown，随时改，不重编译）
profiles/   平台/频道默认（JSON）
requests/   一本书的完整输入（用户/助理 agent 给的自由文本 + 字段）
lib/        动词层：plan（状态推导）/ llm（拼装+缓存+账本）/ inkos（CLI 包装）/ profile（输入合并）
runs/       运行产物（git ignore）
```

---

## 快速开始

```bash
# 1. 项目根：装依赖并构建 InkOS CLI（没有它一步都跑不了）
cd .. && pnpm install && pnpm build && cd orchestrator

# 2. 模型端点（OpenAI Chat Completions 兼容）
cp .env.example .env      # INKOS_ORCH_BASE_URL / INKOS_ORCH_API_KEY / INKOS_ORCH_MODEL
                          # 可选 INKOS_BIN：留空用 node packages/cli/dist/index.js

# 3. 机检所有 DAG
./scripts/validate.sh

# 0.（可选，一次性）先做调研：结果写进 request.researchFile
./scripts/dagu.sh start dags/research.yaml -- PROFILE=profiles/fanqie-male-long.json

# 4. 三种模式，各一条命令
./scripts/dagu.sh start dags/long-full.yaml   -- REQUEST=requests/fanqie-long-full.json
./scripts/dagu.sh start dags/long-serial.yaml -- REQUEST=requests/fanqie-long-serial.json
./scripts/dagu.sh start dags/short-full.yaml  -- REQUEST=requests/fanqie-short.json

# 5. 中断了就再跑同一条命令：已完成的产物与 LLM 调用都会被跳过/缓存
./scripts/dagu.sh start dags/long-full.yaml -- REQUEST=requests/fanqie-long-full.json

# 6. 多本书并行（同一个模式）
./scripts/dagu.sh start dags/campaign.yaml -- \
  DAG=long-full REQUESTS=requests/a.json,requests/b.json CAMPAIGN=w12
```

所有命令在 `orchestrator/` 下执行（`scripts/dagu.sh` 自己 `cd`，相对路径不漂移）。

---

## 三种模式

| 模式 | DAG | 一次运行做什么 | 典型平台 |
|---|---|---|---|
| **M1 长篇全本** | `long-full.yaml` | 地基 → 逐卷循环直到写完 → 发布包 → 导出 | 番茄、起点、Amazon KU 全本 |
| **M2 长篇连载** | `long-serial.yaml` | 地基 → **写 N 章（默认 3）** → 当天发布单；每天跑一次 = 每天更新 3 章 | 免费连载、Web serial |
| **M3 短篇全本** | `short-full.yaml` | 地基前半段 → `inkos short-fiction run`（原生一次写完：大纲→初稿→审改→包装） | 短篇频道、KU 短篇 |

共享子 DAG：`foundation`（地基）、`volume`（单卷）、`chapter`（单章）。
一次性动作**不进模式链**，单独跑：

```bash
./scripts/dagu.sh start dags/translate.yaml -- RUN=<run-id> [TARGET=en]
```

---

## 输入：一个 request 文件 = 一本书

用户（或个人助理 agent）给的是"一段脑洞/要求 + 若干结构化字段"，所以入口是文件：

```jsonc
// requests/fanqie-long-serial.json
{
  "id": "fanqie-long-serial-01",      // 必填：运行 ID（runs/<id>/）
  "profile": "fanqie-male-long",      // 必填：平台/频道默认（profiles/<id>.json）
  "length": "long",                   // long | short
  "mode": "serial",                   // full | serial（仅 long）
  "language": "zh",
  "title": "",                        // 留空 = 由定稿种子步骤生成书名
  "targetChapters": 300,
  "chapterWordCount": 2200,
  "volumeCount": 6,
  "chaptersPerVolume": 50,
  "dailyChapters": 3,                 // serial：每次运行写几章
  "researchFile": "research/x.md",    // 可选：一次性调研结果（见下）；也可用 "research": "内联文本"
  "translate": false,                 // 全本尾部的一次性动作（短剧改编已按要求从编排中移除）
  "requirements": "……用户脑洞与硬要求全文，逐字注入……",
  "seed": "可选：已有种子，有则参与候选",
  "constraints": { "mustKeep": [], "taboos": [] }
}
```

**合并优先级**：`request` > `profile`（平台/频道默认：技能、平台包引用、字数、禁忌）> 内置默认。
合并结果写进 `runs/<id>/run.json`，**之后所有步骤只读它**——没有第二份真相。

---

## 调研：一次性，不在链路里

调研是**用户自己做的一次性工作**，不是流程的一部分。三种模式的 DAG 里没有任何扫榜/调研步骤。

```bash
# 方式 A：用项目自带的扫榜 + 分析跑一次（每个平台/profile 跑一次即可）
./scripts/dagu.sh start dags/research.yaml -- PROFILE=profiles/fanqie-male-long.json
#   → research/fanqie-male-long.md          （可直接被 request 引用）
#   → research/fanqie-male-long.radar.json

# 方式 B：任何外部调研报告（竞品拆解、读者访谈、平台政策……）自己存成文件

# 然后在 request 里指过去（或用 "research": "内联文本"）
{ "researchFile": "research/fanqie-male-long.md", ... }
```

- 没有调研也能跑：所有阶段提示词都允许「调研结果为空」，但会要求模型标注"无调研证据"，质量会打折。
- 调研结果只作为 L5 运行时输入注入到 `候选种子 / 定稿种子 / 故事核 / 全书设计` 四个阶段。
- 完整链路的价值是**把一次性的粗略设计变成可分步、可审查、可中断续跑的交互过程**，而不是把调研也自动化。

## 全书地基：分步 + 闸门（编排的核心增值）

内核把全书设计压成一次 Architect 事务（3 阶段：框架 → 规则 → 阵容）。编排层把它**按小说原理拆成 15 个维度逐步生成**，并在每个关键位置插闸门：

```
  （调研不在链路里：用户先用 dags/research.yaml 做一次，结果写进 request）
      候选种子 design/seeds.md → 定稿种子 design/seed.md
        ──[G1 闸门]── 读者立场 → 卖点与竞品 → 读者承诺
      故事核 design/story-core.md
        ──[G1 闸门]── 世界观 → 世界规则 → 金手指 → 角色系统 → 单角色设计
                     → 冲突 → 多线 → 叙事 → 开篇 → 卷级 → 改编适配
      拼装 design/book-design.md（15 维，纯拼装无 LLM）
        ──[G2 闸门]── brief → inkos book create（原生 Architect 按项目协议落盘）
      卷设计 design/volume-N.md ──[G3 闸门]── 章循环
      章级：内核 Auditor 审稿 → issues → spot-fix（G4）
```

维度顺序照项目 `SKILL.md` 的参考顺序，索引见 `packages/core/skills/inkos-long-writing/references/story_frame_design.md`；**每一步只加载该维的技能参考**（`story_frame_design` 索引 + 平台包 + 该维参考）。

**结构归项目，内容归编排**：提示词不写文件标记/JSON/字段模板，落盘结构由 `book create` 的建书协议（含卷表跨度代码校验）负责；`extract.mjs` 与 `apply` 已因此删除。卷、章、发布包读的是**内核地基** `works/<id>/source/story/**`（`plan work-source`）。

## 质量闸门：不达标就不许继续（编排的根因）

默认流程输出垃圾不是模型不行，而是**结构上没有"不达标就不许继续"的位置**：一次事务生成全部设计 → 没有中间产物可查 → 没人判"这个种子成不成立" → 地基错了 300 章跟着错。编排的价值就是把判据插进这些位置。

```
生成 ──► 判定（按项目技能该维标准）──► PASS ──► 放行
  ▲                                   │
  └──────── FAIL → 最小范围修订 ───────┘   （最多 2 轮，仍 FAIL → 链失败停下）
```

| 闸门 | 对象 | 判据 | 失败动作 |
|---|---|---|---|
| G0 契约 | 每步产物存在、可解析 | 机械（`plan verdict` / `check-parts`） | 立即失败 |
| G1 | 定稿种子、故事核 | `seed.md` / `story-core.md` | 修订 ≤2 轮，仍 FAIL 停 |
| G2 | 拼装后的全书设计 | `design-review.md`（14 节 + 失败判断） | 同上 |
| G3 | 每卷设计 | `volume_map_design.md` | 同上 |
| G4 | 章级正文 | **内核 Auditor 已有** → issues → `revise` spot-fix | 内核处理 |
| G5 人工（可选） | 建书前整体设计 | 人 | `human.task`，需要时加 |

- **判据不另立**：闸门只说"按已激活技能该维的标准判 PASS/FAIL"，标准全在项目技能里。
- **宁可停下也不输出垃圾**：修订两轮仍 FAIL，DAG 直接失败（这是与上一版"只记录不阻塞"的行为差异）。
- 通用闸门提示词只有两个：`prompts/gate.md`、`prompts/gate-revise.md`，所有维度复用。

---

## 断点续跑与并发：内核已有的不要重做

| 层 | 谁负责 | 说明 |
|---|---|---|
| 章级（写到第 137 章断了） | **内核** | 章号由已落盘章节推导（`getNextChapterNumber`）、书锁、快照、`STATE_PROJECTION_GAP` 恢复；`write next` 天然续写 |
| **章的事实以谁为准** | **内核 `works/<id>/source/chapters/index.json`** | 编排器的 `next-chapter / chapter-list / daily-bundle / revise` 都先读内核 index（回退章文件名，再回退 `runs/<id>/chapters/*.result.json`），与内核同口径算"连续前缀+1"。`runs/` 下的 result.json 只是日志，丢一个不会导致章号错位或重复写 |
| 跨阶段（地基/卷/当天批次做完没） | **编排层** | 只做"产物存在即跳过"，不建状态机 |
| LLM 重复付费 | **编排层** | `sha256(prompt+model+参数)` 缓存 + `runs/<id>/ledger.jsonl`（阶段、提示词哈希、耗时、输入/输出 token） |
| 多书并发 | **编排层** | `campaign` 的 `foreach.max_concurrent`（当前 2，按模型 RPM 调） |
| 书内并发 | **禁止** | 章序依赖 + 内核书锁；书内永远一个进程 |

### 中断场景矩阵（实测）

| 中断点 | 重跑同一命令后的行为 |
|---|---|
| 地基做到一半（如 `design` 未写完） | 已完成的产物全部 skip；缺的那一步重新调用（同提示词命中缓存不付费） |
| `book create` 之后、写正文之前 | `work.json` 已存在 → create 跳过（地基已在 `works/<id>/source/story/**`），直接进卷循环 |
| 正文写到第 3 章、`result.json` 没落盘 | `next-chapter` 从内核 index 得到 4 → **不会重写第 3 章**；chapter-list 仍列出 3 章 |
| 连载当天写到第 2 章断电 | `foundation/batch-<date>.json` 还在（同日复用同一目标）→ 续写第 3 章；发布单未生成则继续生成 |
| 跨天继续 | 批次文件按本地日期新建 → 开新一批（第 4–6 章），并自动补新卷设计 |
| 发布单已生成后再重跑 | `publish/daily-<date>/daily.md` 存在 → 直接跳过 |

> ⚠️ 不要用 dagu 的 `preconditions` 做"已完成就跳过"：skip 会传染全部下游（实测）。所以幂等写在步骤脚本里，`preconditions` 只用在 `long-full` 末尾 `translate` 这种叶子开关上。

---

## 提示词：不按故事动态生成

| 层 | 内容 | 随故事变？ | 载体 |
|---|---|---|---|
| L1 平台/频道参数 | 平台、频道、字数、卷数、禁忌 | 是（数据） | `profiles/*.json` + `requests/*.json` |
| L2 平台包 | 平台经济、政策红线、读者画像 | 是（按平台选一份） | `skills/…/references/platforms/*.md` |
| L3 工艺方法论 | 种子/故事核/冲突/卷/章判断标准 | 否（按阶段选一份） | `skills/…/references/*.md` |
| L4 阶段模板 | 这一步产出什么、什么算合格 | **否** | `prompts/*.md` |
| L5 运行时输入 | 调研结果、种子、故事核、上卷复盘、上章结尾、用户要求 | 是 | `research/` + `runs/<id>/` 产物 |

### 提示词只写项目没有的（第四轮重构）

项目对每个阶段**已经有结构定义**，而且大多是代码强制的（地基文件协议、卷表跨度校验、`book_rules.json` schema）；工艺结构也全在技能参考里（`story_frame_design` / `promise_hook_design` / `world-engine` / `roles_design` / `role_card_design` / `volume_map_design` / `chapter_memo_design` / `design-review` / `market-scan`）。所以提示词遵守 `prompts/parts/_system.md` 的优先级：

> **已激活技能及其参考 > 任务说明 > 通用写作习惯**

1. **结构与格式**一律"按已激活技能执行"——不列章节、不列字段、不给模板；
2. **落盘方式**完全不提，由 InkOS 建书协议负责；
3. **判断标准**不复述（金手指要制造冲突、卷末要不可逆、开篇三章、反转要有证据……都在技能参考里）；
4. 提示词只保留四样：**本阶段任务与边界、输入与上下游衔接、项目里没有的硬要求、机器契约**（`VERDICT:` 首行、`书名：《…》` 首行）。

原提示词里 12 个有 9 个在重写项目已有的结构（含整套 `<!-- FILE: -->` 协议与 JSON schema），已全部删除；对照表见分析文档 §14。

**动态的是输入（L1/L2/L5），不是提示词（L4）。** 理由：可回归（能做内容基准）、可缓存（重跑不付费）、可评审（你随时改的是一份能读能 diff 的文件）。
要给某类故事换工艺，做法是**新增一份 L4 模板 + 在 profile 里指过去**，而不是运行时生成提示词。

改提示词：直接改 `prompts/*.md`，下次运行生效（文件存在即跳过的产物要删掉才会重生成）。

---

## 一次性动作（不编排）

> **短剧改编已按要求从编排中移除**：没有 `dags/drama.yaml`，也没有任何模式链路会生成短剧。
> 需要时仍可用内核原生命令手动生成：`node packages/cli/dist/index.js short drama-write --brief … --episodes 10`。
> 设计阶段保留"短剧适配"这条**质量约束**（场景/角色/反转密度），它约束的是小说本身能不能被改编，不是生成短剧。


| 动作 | 命令 | 为什么不需要编排 |
|---|---|---|
| 调研 | `./scripts/dagu.sh start dags/research.yaml -- PROFILE=…` | **用户的一次性动作**，产出写进 request 后由链路消费 |
| 翻译 | `./scripts/dagu.sh start dags/translate.yaml -- RUN=x` | 一次性；内部已有分段批处理 |
| 导出/审阅/状态 | `inkos export` / `review` / `status` | 只读或单次 |
| 定时连载（只要"每天写几章"，不要发布单） | `inkos up` | **内核原生 daemon**：`writeCron` + `chaptersPerCycle` + `maxChaptersPerDay` |

判据：**产物是单一文件、没有下游分支、没有闸门、失败可整体重跑 → 不进 DAG。**

---

## 目录与"动词"

```
orchestrator/
  .dagu/config.yaml      # dags/data/log 相对 CWD（= orchestrator/）解析
  .dagu/base.yaml        # working_dir: ..（= orchestrator/）、日志、并发上限
  scripts/dagu.sh        # 统一入口
  scripts/validate.sh    # 逐个校验 dags/*.yaml
  dags/                  # long-full / long-serial / short-full / campaign（4 入口）
                         # foundation / volume / chapter（3 共享）
                         # research / translate（2 一次性）
  prompts/               # 每维一个文件（stance…adaptation）+ gate/gate-revise 通用闸门 + parts/_system.md
  profiles/              # fanqie-male-long / fanqie-short
  requests/              # 输入示例（你的真实请求也放这里）
  research/              # 一次性调研结果（用户产出，链路只消费）
  lib/plan.mjs           # 状态推导 + 输入合并：request/get/title/brief/verdict/
                         # next-chapter/next-volume/more-*/batch-*/daily-bundle/latest-volume
  lib/llm.mjs            # 提示词拼装（平台参数+技能+参考材料+阶段模板）+ 缓存 + 账本
  lib/inkos.mjs          # radar/create/write/revise/export/short/translate
  lib/profile.mjs        # profile 与 request 的合并规则
```

---

## 已知限制 / 未验证

1. **前置条件**：项目根必须 `pnpm install && pnpm build`，否则 `inkos` CLI 缺依赖直接失败。
2. **真实模型与真实 InkOS 尚未跑通**：本目录的验证用的是 mock 模型端点 + mock InkOS CLI（本机依赖未装）。真实跑通是下一步第一件事。
3. **dagu GPL-3.0**：作为独立进程调用没问题；打包进对外分发产品需单独评估。
4. **v2 语法**：按 dagu 2.16.x 写（`run:` / `action:` / `with:`），网上 v1 例子会校验失败；改 DAG 后跑 `./scripts/validate.sh`。
5. **历史会增长**：每章一次独立 run。`.dagu/base.yaml` 的 `hist_retention_runs: 500` 控制保留量。
6. **闸门会阻塞**：修订两轮仍 FAIL 就让 DAG 失败停下（这是有意的：宁可停下也不输出垃圾）。想放宽就调 `foundation.yaml` / `volume.yaml` 里闸门步骤的 `N -gt 2`。
8. **连载的"每天"以本地日期为准**：同一天重跑不会重复写；跨天重跑会开新批次（`foundation/batch-<date>.json`）。

---

## 与上一版的对应关系

| 上一版 | 本版 | 原因 |
|---|---|---|
| `book.yaml` 一条链 + 参数开关 | 三个模式 DAG | 模式是不同的流程，不是开关 |
| 一堆 CLI 参数 | 一个 `requests/*.json` | 输入是"一段要求 + 若干字段" |
| 全书设计 1 次调用（无上游、无审查） | 分步 01→06 + 闸门 07 | 商业内核没有的阶段必须补 |
| `plan prepare` 从 profile 派生 | `plan request` 合并 profile+request | 双真相 → 单真相 |
| `repeat_policy` 循环 | shell `while` + 每次一步一个 dagu run | 避免 skip 传染与"首次无条件执行"两个坑 |
| `expand-profiles`（按 seeds 出书） | `expand-requests`（按请求文件出书） | 输入模型变了 |
