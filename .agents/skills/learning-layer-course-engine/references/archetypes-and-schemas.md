# Archetypes, Verification Rubrics, and Schemas Reference

## 1. Four Verification Rubric Kinds (`VerificationKind`)

Every `KnowledgePoint` and `OutcomeSliceSpec` step must use one of the four verification mechanisms defined in the Product Direction Baseline (D58–D62):

1. `auto_test` (**代码与结构 Schema 自动校验**):
   - Used for: Software engineering, AI Agent tool contracts, context token budgets, backend APIs.
   - Standard: Input/output schema validation, idempotency check, unauthorized access rejection.
2. `recomputable` (**固定数据集 SQL/Python 可复算实验**):
   - Used for: Data grain, SQL query plans, quantitative backtesting, transaction cost & slippage sensitivity.
   - Standard: Reproducible numerical or tabular output on a fixed dataset snapshot (DuckDB-Wasm / Pyodide).
3. `material_rubric` (**真实材料边界核对与隐含假设量规**):
   - Used for: Ontology entity identity, financial statement FCFF/FCFE matching, critical reading & argument deconstruction.
   - Standard: Explicit separation of facts, inferences, and value judgments, plus counter-example stress testing.
4. `simulation_rubric` (**开放情境冲突线索追问与推进承诺量规**):
   - Used for: Complex B2B sales discovery, user research interviews, multi-stakeholder negotiation.
   - Standard: Separating polite compliments from past behavioral evidence, mapping veto players, and defining concrete next commitments.

---

## 2. Custom Outcome Slice Storage Envelope (`CUSTOM_SLICE_TOPIC_PREFIX`)

Custom outcome slices generated on demand by a user are stored in PostgreSQL `learning_memories` under the user's `user_id` with:
- `category`: `"preference"`
- `topic`: `"动态成果切片：<sliceId>"`
- `body`: JSON string conforming to `CustomOutcomeSlicePayload`:
  ```json
  {
    "schemaVersion": "course-engine/custom-slice-v1",
    "createdAt": "2026-11-23T07:40:00.000Z",
    "auditStatus": "pending_human_review",
    "slice": {
      "id": "outcome:custom-rust-tokio",
      "title": "...",
      "domain": "...",
      "subtitle": "...",
      "outcomeEvidenceStatement": "...",
      "targetAudienceNote": "...",
      "requiredKpIds": ["..."],
      "diagnosticProbes": [],
      "steps": []
    }
  }
  ```
- When the user deletes a custom slice, the corresponding memory record is set to `lifecycle: "inactive"`, immediately removing it from active views while preserving audit history.
