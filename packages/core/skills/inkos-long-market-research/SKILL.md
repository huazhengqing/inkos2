---
name: inkos-long-market-research
description: 长篇网文市场、读者心理、平台政策、跨国家/语言/频道与竞品研究。支持免费连载、付费订阅、Amazon/KU、Web serial、短剧与混合出版。
---
# 长篇市场研究

研究单位：**平台 × 国家/地区 × 语言/脚本 × 发布形态 × 频道/人群 × 读者处境**。

目标：把市场不确定性变成可证伪的机会假设——读者缺口、载体、长篇驱动循环、差异化、平台约束、风险。研究不写种子、脑洞、设定或正文，不调用 `create_work` / `create_book`；具体作品拆解由 `inkos-long-story-analysis` 负责；创意、脑洞与长短篇格式判断由 `inkos-story-ideation` 完成；选中的概念再作为 Work brief/intent 进入创建，长篇写作技能从概念已定后开始。

工具：当前性论断用 `research_web`；用户报告/URL 用 `ingest_material`；已归档证据用 `retrieve_material`。官方政策、一手观察、三方数据、推断分开；政策/法规只引当前官方或可靠法律来源并记录日期。

证据：榜单、热度、单本畅销书不是写作公式；提取机制与不确定性。平台/频道/国家/语言内部有分裂，不用“国内/国外”“男频/女频”“下沉/年轻人”代替具体处境，不把一国读者心理套另一国。

正典：研究不改动书的正文正典；章节要用来源时归档并用 `manage_book_reference` 绑定。用用户的语言回复。

参考：研究维度与平台模型见 `references/market-scan.md`；判断标准见 `references/research-rubric.md`；读者心理见 `references/reader-psychology.md`；跨市场见 `references/cross-market-research.md`。平台包按目标平台只加载一个：`references/platforms/`。
