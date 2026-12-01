# Audit Rubric, Reporting Templates & Authoring Checklist

Companion reference for `domain-curriculum-architecture-audit` (`D75 / M2-23`).

---

## 1. A / B / C Root-Cause Attribution Template

Every proposed addition or change in a domain blueprint MUST carry one or more explicit tags:

- **`[A类]`（来源本身有，但之前未规划进课）**: Name the exact existing `sourceId` in `content/sources/registry.json` and which chapter/topic was omitted or under-covered.
- **`[B类]`（来源本身欠缺或污染）**: Name the missing industry standard, open-source engineering doc, empirical benchmark, intuition bridge, or noisy/broken source to add/replace, and confirm live `HTTPS 200` status before writing to `registry.json`.
- **`[C类]`（教学设计与结构断层）**: Specify whether it is (i) missing Lesson 1 panoramic icebreaker, (ii) missing collapsible syntax/math bridge card, (iii) mis-locked prerequisite DAG, or (iv) front-heavy/back-thin outline compression (`< 4,200` chars).

---

## 2. Standard Blueprint Proposal Table (Present to User Before Editing)

```markdown
| 课程 ID 与名称 | 定位 / 路线 / 前置 | 3 节课完整大纲（改后成品） | 改动类型与根因说明 |
|---|---|---|---|
| `course-id` 《课程名》 | 路线 X · 前置：`...` · 实验室：`...` | 1. ...<br>2. ...<br>3. ... | `[A类/B类/C类]` 具体说明 |
```

---

## 3. Collapsible Bridge Card & Optional Extension Heading Convention

`src/components/learning/lesson-article.tsx` recognizes these exact `##` heading prefixes and renders them as accessible native `<details>` cards (closed by default, expandable with click or keyboard, preserving `id="chapter-N"` for ToC & Star Map navigation):

- `## 【10 分钟速通卡】<主题>` — Zero-background syntax or math bridge (e.g., `## 【10 分钟速通卡】从 Excel 行到三元组与 Turtle 语法`)
- `## 【前置速通卡】<主题>` — Prerequisite refresher card for readers entering mid-track
- `## 【可选深读】<主题>` — Optional deeper mathematical or research extension that practical readers can safely skip on a first pass

---

## 4. Lesson JSON Quality Checklist (Verified by `audit-domain-architecture.mjs`)

1. **Schema & ID Integrity**:
   - `snapshot.unit.id` matches filename `public-course-<courseId>-<n>.json` and `catalog.json`.
   - `entryCheck.options.length === 3`, `correctIndex` in `0..2`.
   - `concepts.length >= 2` and every concept appears literally in at least one `##` chapter's title or body.
   - `review.sourceHashes` and `review.sourceUrls` match registered sources in `content/sources/registry.json`.
   - `review.contractHash` is a valid non-empty SHA-256 hex digest.
2. **Depth, Pure-Prose Balance & Anti-Boilerplate (`D76`)**:
   - Core/upgraded domain lessons: **pure prose length** (stripping `依据：...` citation lines) `>= 4200` chars, domain max/min pure-prose ratio `<= 2.4x`.
   - No legacy repeated `依据：[... / 结构块 N]` URL bloat (`> 2,500` chars of repeated citation links).
   - No template boilerplate regex matches (`/围绕《.*》掌握.*口径粒度/`).
   - Engineering/quantitative domains (`software-databases`, `ai-agents`, `ontology`, `data-analysis`, `quantitative`): EVERY lesson MUST contain concrete executable code/syntax/query/YAML blocks (`` ``` ``).
   - Contains explicit worked example (`示范` / `手算` / `场景推演`) and counterexample (`反例` / `避坑` / `误区`).
3. **KaTeX Strict Rules (`D23`)**:
   - Inline math: `$$x_i + y_i$$` (double dollar, NO space immediately inside opening/closing `$$` when inline, or standard remark-math inline `$$...$$`).
   - Display math block:
     ```markdown
     $$
     L(\theta) = \frac{1}{N} \sum_{i=1}^{N} \ell(f_\theta(x_i), y_i)
     $$
     ```
     with blank lines before and after.
   - NEVER use single `$...$` for math (only use literal `$` for currency like `$100` or shell variables inside backticks).
   - Always verify with KaTeX parser (`katex.renderToString(..., { throwOnError: true })`) via the CLI auditor!
