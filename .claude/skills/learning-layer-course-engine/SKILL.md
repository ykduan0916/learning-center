---
name: learning-layer-course-engine
description: Project-native course, reusable knowledge point, and on-demand outcome slice production engine for Learning Center (D58-D62 / M2-16). Use whenever scaling curriculum coverage beyond hand-written lessons, auto-clustering concepts across courses into 5-band mastery knowledge points, generating on-demand 4-step outcome slices from arbitrary user topics or external open-course URLs, or compiling lessons into the 5 de-templated narrative archetypes.
---

# Learning Layer Course & Outcome Slice Engine (`learning-layer-course-engine`)

This project-owned skill packages the proven pedagogical and engineering standards from **D58–D62** into a repeatable, automated production engine so curriculum coverage never relies on manually hand-crafting one direction or one lesson at a time.

## When to Use This Skill

- Auto-mounting cross-course reusable `KnowledgePoint`s and 5-band mastery projections across all **17 domains, 44 courses, 142 units, and 657 concepts** (`Engine 1`).
- Synthesizing an **on-demand 4-step Outcome Slice + 3 Formative Diagnostic Probes** from any user-entered learning goal, topic, or external open-course / official documentation URL, and persisting it per account (`user_id`) in PostgreSQL (`Engine 2`).
- Compiling or upgrading any lesson into one of the **5 de-templated narrative archetypes** with interactive `先猜一下` prediction cards and 30-second self-checks (`Engine 3`).
- Auditing full-catalog coverage from the CLI via `node .agents/skills/learning-layer-course-engine/scripts/course-engine-cli.mjs --audit`.

---

## Core Architecture: The 3 Automated Engines

### Engine 1: Full-Catalog Concept Clustering & 5-Band Mastery Auto-Mount
Instead of limiting 5-band mastery to a small static array:
1. Scans `content/curriculum/v1/curriculum.json` (17 domains, 44 courses, 142 lessons) and merges units covered by the 11 flagship cross-course `KnowledgePoint`s.
2. For all remaining courses and units, deterministically synthesizes course/unit-level reusable `KnowledgePoint` records (`kp:course-<courseId>`), complete with:
   - Cross-unit aliases (`aliases`) from all concepts in the course;
   - Domain-aware disambiguation note (`disambiguationNote`);
   - Domain-appropriate verification kind (`auto_test`, `recomputable`, `material_rubric`, or `simulation_rubric`);
   - External open-course / official documentation primary locator (`externalMaterials`, default link-and-locate without copying full text);
   - Bridge lesson mapping (`bridgeLessons`) to the platform's 142 internal lessons.

### Engine 2: On-Demand Outcome Slice Generator & Account-Scoped Persistence
Solves the "51 missing tracks and infinite user goals" problem:
1. Accepts `{ topic, outcome?, externalUrl?, domain? }` from the user in `OutcomeSliceHub` (`/` and `/courses`) or via API/CLI.
2. Matches the closest domain, prerequisite knowledge points, and bridge lessons from the 17-domain catalog.
3. Synthesizes a complete `OutcomeSliceSpec`:
   - `id`: `outcome:custom-<slug>`
   - `auditStatus`: `"pending_human_review"` (strictly honoring `R06 / R09 / R13`: never claims unreviewed generation is expert-certified)
   - `diagnosticProbes`: 3 formative probes testing boundary definition, common pitfall diagnosis, and verification standard, each routing wrong answers to a specific bridge lesson.
   - `steps`: 4 guided 30–50 minute steps (`clarify entity/grain boundary -> primary external course/doc guided reading -> hands-on verification -> transfer & edge-case stress test`).
4. Persists the slice in PostgreSQL (`learning_memories` with `topic: "动态成果切片：<id>"` bound to `user_id`), ensuring strict per-account isolation, reload/restart durability, and 1-click deletion.

### Engine 3: 5-Archetype De-Templated Narrative Compiler
Eliminates rigid 8-part boilerplate (`合成记录 / 题设规定`) by routing every lesson into one of **5 domain-tailored archetypes**:

| Archetype ID | Label (`shapeLabel`) | Target Domains | Required Interactive Elements |
| :--- | :--- | :--- | :--- |
| `debugging_story` | **排错故事** | 软件与数据库、数据分析与建模、工业与自动化 | Concrete bug/anomaly hook + 2-stage pipeline comparison + `先猜一下` card + 3 iron rules |
| `meeting_debrief` | **会谈复盘** | 销售与客户经营、管理与组织、产品与用户研究、营销与增长 | Dialogue conflict hook + multi-stakeholder situation map + non-leading follow-up probe + `先猜一下` card |
| `sentence_deconstruction` | **逐句拆解** | 语言与职场沟通、哲学与人文、法律与规则素养、艺术与创作 | Real-world text/claim hook + Fact / Interpretation / Value-Claim separation + hidden premise check |
| `architecture_tradeoff` | **架构排错复盘** | AI 与 Agent、本体与语义建模、科研与前沿 | Production boundary failure hook + deterministic vs. dynamic decision boundary + verification schema check |
| `experiment_derivation` | **回测与算例拆解** | 量化与预测、金融与投资研究、经济与行业研究 | Counter-intuitive metric/valuation gap hook + numerator/denominator or time-window invariant + recomputable check |

### Engine 4: Dynamic Curriculum & Multi-Course Track Compiler (No Hard-Coded Ceilings)
Eliminates the historical limitation where non-software domains only had 2 courses and tests enforced fixed magic numbers (`44 / 91 / 142`):
1. **`--expand-all-domains`**: Populates every registered track across all 17 domains and builds multi-course progression ladders (`Foundation -> Advanced Practice`) for core tracks so every domain has a rich 6–12+ course matrix.
2. **`--add-course '<json>'`**: Dynamically appends any new track or course and compiles its 3-lesson `CoursePackage` JSONs with valid registered source hashes, `contractHash`, entry checks, and 5-archetype narrative structure.
3. **Invariant-Driven Validation**: Tests and runtime views never hard-code course/track/lesson counts; all counts derive dynamically from `curriculum` and `curriculumTracks`.

---

## Mandatory Governance & Quality Guardrails (`AGENTS.md`)

1. **No False Certification (`R06 / R09 / R21`)**: Dynamically generated outcome slices and auto-clustered knowledge points must explicitly display their source and review status (`动态生成 · 待人工复核` vs. `已人工确认`), and 5-band mastery must distinguish assisted completion from independent completion.
2. **Account Isolation (`R03 / R17`)**: Any user-generated custom outcome slice or mastery override is saved under the authenticated `user_id` in PostgreSQL; other accounts see the shared public catalog but never see another user's custom slices or mastery state.
3. **Preserve E2E & Snapshot Contracts**: Do not alter raw snapshot hashes or strip `<h2>` headings checked by `curriculum.spec.ts`.

## References & Scripts

- Detailed schemas and archetype templates: [`references/archetypes-and-schemas.md`](references/archetypes-and-schemas.md)
- CLI coverage auditor & slice generator: [`scripts/course-engine-cli.mjs`](scripts/course-engine-cli.mjs)
