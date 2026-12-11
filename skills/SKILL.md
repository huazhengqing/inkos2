---
name: inkos
description: 使用 InkOS 作为 Pi-agent 的创作工装（creative harness），支持小说、短篇、剧本、分镜、互动电影、开放世界、衍生作品以及长文档翻译。
---

# InkOS 创作工装

InkOS 是一个文本创作工装。主 Pi agent 理解请求、激活专业 Skill、调用带类型的能力动作，并且只汇报已落盘的结果。

## 核心契约

- 讨论就只是讨论。创建与变更只能通过能力动作发生。
- 动作是否成功，由其 `ActionResult` 与产物修订号证明，绝不依靠助手散文（prose）声明。
- 用户意图、当前 Work 约束、已确立事实、显式禁止项，优先级高于模型默认行为。
- Skill 提供专业方法，但从不授予写权限。
- 审阅返回有证据支撑的观察结论。它不给散文打分、不否决章节，也不授权自动重写。
- 修订是一个显式动作。保留源修订号，并汇报新产物修订号。
- 上下文按任务装配：先做确定性候选发现，再由 LLM 语义选择挑出相关源片段。受保护的意图与选定的当前事实永不被压缩；较低优先级上下文仅在预算溢出时才做语义编译。

## 创作画像（profile）

- `longform-novel`：地基、章节规划、写作、审阅、修订、状态投影、预测、封面。
- `short-fiction`：完整短篇、规划、审阅意见、销售包、封面。
- `script`：电影剧本、竖屏短剧、广播剧、互动剧本。
- `storyboard`：可编辑分镜、带类型的图像提示词资产、图像生成。
- `interactive-film`：故事树、标记位（flags）、剧本、分镜、图像资产、可玩图谱、导出。
- `play-world`：开放世界或引导式交互，具备持久化实体、关系、时间、证据、物品栏、场景与图像。
- `fanfic`、`spinoff`、`imitation`、`continuation`：带显式谱系与源正典的衍生创作。
- `translation`：带术语表与可断点续做产物的多语言长文档翻译。

## 自然语言使用

用普通对话讨论或请求工作。agent 自行选择相关的 profile 与 Skill。创作提案可能需要确认；当前 Work 内部可恢复的编辑可以直接执行。

需要时强制指定 Skill：

```text
@inkos-story-review 按当前读者承诺审阅第 8 章
@inkos-imitation-writing 保持参考文本的节奏，但创造一个全新的故事
```

通过 agent 工具查看可用的 Skill 与 Work，不要猜存储路径。

## 显式 CLI 动作

```bash
inkos studio
inkos tui
inkos book create --title "My Story" --genre other --lang en
inkos write next <book-id> --count 3
inkos revise <book-id> <chapter> --mode rewrite
inkos review <book-id>
inkos short run --title "A Short Story"
inkos fanfic init --title "Derived Story" --from source.txt --mode canon
inkos export <book-id> --format epub
```

内部规划、语义上下文选择、写作、状态投影与审阅构成同一条 Harness 轨迹。`review` 展示已落盘的定性观察结论。

## 修订模式

- `spot-fix`：由宿主执行精确的局部文本补丁。
- `polish`：仅改动散文表层。
- `rewrite`：重写受影响的段落或章节，同时保留权威来源。
- `rework`：当用户显式要求结构性改动时，重构场景。
- `anti-detect`：使用被激活的去 AI 味（de-slop）Skill 做显式散文清理。

## 上下文与持久化

- 人类可读的故事资产保持为 Markdown。
- 供宿主消费的状态与动作结果使用带类型的 JSON／工具 schema。
- 规划器、写手、审阅者、修订者、结算器（settler）、Play、翻译与制作文档编译器，均通过 Pi 工具提交带类型的结果。
- 对话压缩与故事上下文压缩是两回事。两者都保留受保护的当前意图，且仅在预算溢出后才使用语义编译。
- Work 清单、产物修订号、剧集事件与模型调用轨迹，提供可观测的血缘（lineage）。

## 失败处理

- 模型／提供方失败仍属运行期错误；它们绝不会被转换成虚构世界的剧情结果或内容判定。
- 某个可选资产失败时，作为观察项汇报，且不因此使已成功落盘的手稿失效。
- 被打断的动作保留最后一次已提交的产物，并可从已落盘状态重试。
- 在没有动作结果中的产物引用时，绝不声称某文件已被创建或修改。
