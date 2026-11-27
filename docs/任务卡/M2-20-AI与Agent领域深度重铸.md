# M2-20 · AI 与 Agent 领域深度重铸与四大浏览器实战实验室（D73 第二阶段）

- **关联决策**：`D73`（2026-11-28，用户明确确认三阶段推进方案；第一阶段 `M3-09` 已上线，本任务为第二阶段）
- **关联需求编号**：`R05`（权威公开好课与深度技术内容）、`R06`（可信学习路线与先修体系）、`R08`（站内阅读与来源回查）、`R09`（练习与实验成果）、`R19`（可复现微数据集实验）、`R22`（领域配置）
- **任务目标**：参照 `D72 / M2-19` 本体领域标杆，彻底清除 `ai-agents` 领域全部 **21 节扩充期模板骨架课**，并新增第 7 子方向 `ai-systems-inference` 与第 10 门核心系统课《AI 系统、MCP 协议与大模型推理引擎》（3 节），全面接入 `M3-09` 新接入的 **25 项 S1/S2/S3 权威公开来源**，同时新增 **3 套 AI & Agent 专属浏览器实战实验室 + 3 份 SHA-256 微数据集**（全领域 4 套交互实验室，全站 12 套），零数据库迁移，100% 保持既有课程与单元 ID 向后兼容。

## 一、核心交付清单

1. **7 子方向 · 10 门课 · 30 节全真零模板技术课（`tracks.json` + `catalog.json` + 24 份重写/新建 `lessons/*.json`）**：
   - 保留既有 2 门精编基础课（`ai-foundations` 3 节、`agent-engineering` 3 节）并保持全部既有 9 门课 / 27 节 ID 100% 兼容。
   - 彻底重写全部 7 门模板课程（21 节）：
     1. `structured-prompt-contracts`：**模型契约进阶：结构化输出、约束解码与提示注入防御**（JSON Schema/CFG、指令层级与拒答校准、Indirect Prompt Injection 双 LLM 防御）
     2. `multi-agent-orchestration-safety`：**多智能体编排：有状态图、幂等工具与故障恢复**（LangGraph 拓扑与上下文隔离、Checkpointer 持久化与 HITL 审批中断、死锁熔断与级联幻觉隔离）
     3. `machine-learning`：**统计机器学习：泛化理论、正则化与树模型工程**（ERM/偏差-方差分解与数据泄漏拦截、MLE/MAP 与 L1/L2 几何、GBDT/XGBoost 二阶分裂与概率校准）
     4. `deep-learning`：**深度学习与多模态：反向传播、Transformer 数学与对齐训练**（计算图/AdamW/混合精度、Scaled Dot-Product Attention/RoPE/Pre-LN、CLIP 多模态与 SFT/DPO/GRPO 对齐）
     5. `llm-engineering`：**大模型工程：分词、长上下文、LoRA 微调与测试时缩放**（BPE 动力学与 Context Rot、LoRA/QLoRA 秩分解与 RAG 选型边界、合成数据蒸馏与 Test-Time Compute）
     6. `rag-evidence-reranking`：**检索增强进阶：混合召回、RRF 融合与引用忠实度**（结构感知分块与 Contextual Retrieval、BM25+Dense+RRF 与 Cross-Encoder 重排、Faithfulness 评测与冲突文档拒答）
     7. `ai-evaluation`：**AI 评测与可观测性：黄金集、LLM-as-a-Judge 校准与线上回归**（分层黄金集与 Pass@k、LLM-as-a-Judge 位置/长度偏差校正与 Cohen's κ、Trace 回归门禁与漂移监控）
   - 新增第 7 子方向 `ai-systems-inference`（AI 系统、MCP 协议与推理引擎）与第 10 门课 `mcp-and-llm-inference-systems`（3 节）：
     - `public-course-mcp-and-llm-inference-systems-1`：**MCP（Model Context Protocol）协议架构：JSON-RPC 传输、Capability 协商与最小权限边界**
     - `public-course-mcp-and-llm-inference-systems-2`：**大模型推理系统原理：KV Cache 显存数学、PagedAttention 与连续批处理（vLLM）**
     - `public-course-mcp-and-llm-inference-systems-3`：**端侧与量化推理工程：INT8 / INT4 / AWQ / GGUF 精度损益与延迟-吞吐权衡**
   - 全部 24 节重铸/新建课程均含真实 Python / PyTorch / JSON-RPC / JSON Schema / SQL 代码算例、数学推导公式、反例剖析、情境练习、迁移变式与精确锚定星图的概念标签。

2. **新增 3 套 AI & Agent 浏览器实战实验室 + 3 份 SHA-256 微数据集（`flagship-labs.ts` + `flagship-lab.tsx` + `curated-rewrites.ts` + `datasets.ts`）**：
   - 已有 Lab 1（`agent`）：上下文配额与 Agent 工具护栏压测台（`public-course-agent-engineering-1` / `agent_cases.csv`）
   - 新增 Lab 2（`ai-rag`）：**混合召回（BM25 + Dense）、RRF 融合与 Cross-Encoder 重排信噪比实验台**（`public-course-rag-evidence-reranking-2` / `rag_retrieval.csv`）
   - 新增 Lab 3（`ai-kv-cache`）：**大模型推理 KV Cache 显存数学、量化与 PagedAttention 吞吐模拟器**（`public-course-mcp-and-llm-inference-systems-2` / `llm_inference_bench.csv`）
   - 新增 Lab 4（`ai-eval-judge`）：**LLM-as-a-Judge 偏差校正与评测门禁标定台**（`public-course-ai-evaluation-2` / `llm_eval_judge.csv`）

## 二、验收标准

- `npm run typecheck` 0 错误、`npm test` 全部通过（扩展 `tests/flagship-labs.test.ts` 覆盖 3 套新增 AI 实验室计算内核与 12 套实验室契约校验）。
- 零模板残余校验：`ai-agents` 领域 30 节教材 `0` 篇模板套话、`100%` 含代码块、概念标签 `100%` 字面锚定正文、全部 `contractHash` 与 `coursePackageSchema` 严格通过。
- 真实 Chrome E2E（`flagship-labs`、`public-star-map`、`tutor-bot`、`shell`）全部通过，目视复核新增 3 套 AI 实验室与 `/courses?domain=ai-agents` 渲染截图。
- 备份独立恢复通过，双端上线本机 `http://127.0.0.1:3210` 与云端 `https://learning-center-two.vercel.app`，归档验收报告并提交推送。
