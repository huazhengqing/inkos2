# 调研结果（一次性，用户自己做）

这里放**用户自己的市场调研结果**，编排层不生成、只消费。

两种提供方式（二选一）：

1. **文件**：先跑一次性调研，或用任何外部工具产出报告，存成本目录下的文件，然后在 request 里写
   `"researchFile": "research/<文件名>.md"`
2. **内联**：把调研结论直接写进 request 的 `"research": "……"` 字段

```bash
# 可选：用项目自带的扫榜 + 分析跑一次（每个平台/profile 跑一次即可）
./scripts/dagu.sh start dags/research.yaml -- PROFILE=profiles/fanqie-male-long.json
# 产出 research/fanqie-male-long.md 与 research/fanqie-male-long.radar.json
```

没有调研也能跑：各阶段提示词都允许「调研结果为空」，但会要求模型标注"无调研证据"，质量会打折扣。
