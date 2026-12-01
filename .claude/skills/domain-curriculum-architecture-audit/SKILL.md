---
name: domain-curriculum-architecture-audit
description: Project-native domain curriculum architecture and authoritative source audit skill for Learning Center (D75 / M2-23). Use whenever auditing, designing, or upgrading any subject domain's curriculum structure, prerequisite DAG, lesson depth balance, or authoritative source pool — classifies gaps into Type A (source exists but unorganized into lessons), Type B (source missing/noisy), and Type C (pedagogical cliff or front-heavy/back-thin imbalance), enforces module-matched heterogeneous sourcing, and runs the automated CLI auditor before presenting a complete blueprint for user approval.
---

# Domain Curriculum Architecture & Source Audit (`domain-curriculum-architecture-audit`)

Project-owned governance & evaluation skill established in **D75 / M2-23** (see [docs/领域课程体系与权威来源评估规范.md](../../../docs/领域课程体系与权威来源评估规范.md)).

Use this skill **before editing a single lesson or source** whenever evaluating or upgrading any domain (`software-databases`, `finance`, `quantitative`, `data-analysis`, `ontology`, `ai-agents`, or secondary domains).

---

## Core Principle: Blueprint First, Never Patch-by-Prompt

Never wait for the user to mention a missing topic and tack it on ad hoc, and never force every module into a single academic source template. Every domain audit must deliver:
1. A **complete target curriculum blueprint** (course-by-course and lesson-by-lesson) for user sign-off **before** planning slices or writing files (`AGENTS.md` Rule 3).
2. Honest **A / B / C root-cause attribution** for every gap or proposed addition.
3. Objective **automated CLI audit** output backing every claim.

---

## Step 0: Run the Automated Domain Auditor

Always ground your audit in live repository facts first:

```bash
node .agents/skills/domain-curriculum-architecture-audit/scripts/audit-domain-architecture.mjs --domain <domainId>
```

Available flags:
- `--domain <id>` — audit one domain (e.g. `ontology`, `ai-agents`, `software-databases`)
- `--all` — audit all 17 domains summary
- `--strict` — exit code 1 if any hard defect (source hygiene, boilerplate, KaTeX leak, broken Star Map anchor, DAG cycle, front-heavy/back-thin imbalance) is present
- `--json` — machine-readable JSON output for tests and CI

---

## Step 1: Map Real-World Domain Roles → Build a Module-Matched Heterogeneous Source Pool (Prevent Type B)

Do **not** start from "which academic papers or W3C specs do we know?" Start from the **4–6 real jobs this discipline performs in industry & practice**, and clarify boundaries with adjacent domains.

Then match each module's character to its appropriate source family (never one-size-fits-all!) and explicitly separate **static baseline material** from **active evolution streams**:

| Module Character | Appropriate Authoritative Sources | `evolutionMode` | Anti-Patterns to Reject |
|---|---|---|---|
| **Onboarding & Foundational Principles** | Top university open courses, classic open textbooks, zero-background visual/intuition bridges (e.g., 3Blue1Brown, StatQuest, Karpathy) | `off` | Throwing graduate-level formula-only lecture notes at zero-background learners as the sole source |
| **Protocols & Standards** | Official rolling specifications & active working drafts (W3C 1.2, MCP, ISO, NIST) | `spec_standard` | Subscribing to noisy umbrella blogs (e.g., W3C general blog RSS); labeling `.pdf` links as `html` |
| **Engineering Practice & Tooling** | Leading open-source framework docs, milestone releases, empirical industry benchmarks (e.g., dbt MetricFlow, Ontop, vLLM, Spider 2.0) | `milestone_release` or `off` | Forcing academic papers onto pure engineering tooling modules; subscribing to daily commit/build-number feeds |
| **Frontier Paradigms & Research** | OpenAlex high-citation filtered streams, top lab research blogs (DeepMind, Lil'Log) | `academic_high_signal` / `curated_editorial` | Dumping raw daily arXiv feeds directly into learner feeds; skipping 2-gate cognitive filtering |

**Mandatory Live Verification Rule**: Every newly proposed source URL MUST be live-verified (`HTTPS 200`, reachable, valid content type) before writing it into `content/sources/registry.json`.

---

## Step 2: Source-to-Lesson Coverage Cross-Check (Prevent Type A)

For every source registered to the domain in `content/sources/registry.json`:
1. Map its major chapters/topics to concrete `courseId -> lessonId` targets.
2. If a source is intentionally NOT cited in baseline lessons (e.g., an active OpenAlex stream feeding `/updates`, or an out-of-scope adjacent subfield such as robotics `arxiv-cs-ro`), it MUST carry an explicit `scopeNote` explaining why — **silent 0-citation sources are defects**.
3. Eliminate duplicate URLs, broken PDF-as-HTML entries, and off-topic RSS feeds.

---

## Step 3: Present Complete Blueprint & Enforce 4 Pedagogical Iron Rules (Prevent Type C)

Before modifying code or lesson JSONs, present the full target syllabus (courses, lessons, tracks, prerequisites, labs, and `[A类]`/`[B类]`/`[C类]` labels) for user confirmation. When authoring/upgrading lessons, enforce all 4 iron rules:

1. **Lesson 1 Real-World Icebreaker**: Open the domain's entry course with concrete real-world failure stories showing ALL major roles of the domain, its boundaries with neighboring fields, and how learners of different backgrounds should navigate tracks.
2. **Honest Prerequisites & Collapsible 10-Minute Bridge Cards**:
   - Separate practical application tracks from deep math/systems theory tracks where appropriate — never trap an application course (e.g., RAG engineering) behind calculus/deep-learning prerequisites.
   - Whenever a lesson introduces unfamiliar syntax (Turtle, IRI, SPARQL) or math (partial derivatives, MLE/MAP, matrix attention), include a dedicated collapsible bridge chapter using the exact heading prefix:
     - `## 【10 分钟速通卡】<标题>` (or `## 【前置速通卡】<标题>`)
     - For optional advanced extensions: `## 【可选深读】<标题>`
   - `LessonArticle` automatically renders these headings as accessible native `<details>` cards while preserving `#chapter-N` ToC & 3D Star Map anchors.
3. **Eliminate Front-Heavy / Back-Thin Imbalance**:
   - Every core/deep lesson must follow the 4-step slow-motion craft standard:
     1. Concrete business/engineering pain point
     2. Slow-motion hand-worked small example (real numbers, 3–6 rows, step-by-step calculation)
     3. Executable code / formal syntax + concrete failure counterexample
     4. Scope caveats & authoritative primary-source pointers
   - Target length for upgraded core domain lessons: **>= 4,200 pure-prose characters** (excluding repeated `依据：...` URL citation lines so legacy citation bloat can never disguise thin prose; domain max/min pure-prose ratio **<= 2.4x**).
   - **Zero-Code-Block Gate (`D76`)**: In engineering & quantitative domains (`software-databases`, `ai-agents`, `ontology`, `data-analysis`, `quantitative`), every lesson MUST include at least one realistic executable code, query, schema, or config block (`` ``` ``), and must eliminate repeated legacy `依据：[... / 结构块 N]` URL bloat.
4. **Strict Platform Invariants (`D23` KaTeX, Star Map Anchors, Zero Boilerplate)**:
   - Use **double-dollar `$$...$$`** for ALL inline and display math (`remarkMath` has `singleDollarTextMath: false` to protect currency amounts like `$100`!). Never emit single `$...$` math.
   - Display formulas `$$...$$` must sit cleanly on their own block lines (blank line before and after).
   - Every string in `pack.concepts` MUST appear literally in at least one `##` chapter title or body so 3D Star Map deep-links anchor cleanly.
   - Preserve existing `course.id` and `lesson.id` values for 100% backward compatibility with user progress, notes, routes, and flagship labs.

---

## References & Tools

- Detailed audit rubric, A/B/C reporting template, and lesson authoring checklist: [`references/audit-rubric-and-templates.md`](references/audit-rubric-and-templates.md)
- Automated domain architecture auditor CLI: [`scripts/audit-domain-architecture.mjs`](scripts/audit-domain-architecture.mjs)
