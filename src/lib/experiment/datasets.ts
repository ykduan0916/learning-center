import { createHash } from "node:crypto";
import type { CodeDraft, ExperimentDataset } from "./schema";

export type UnitExperimentSpec = {
  unitId: string;
  id: string;
  version: string;
  filename: string;
  tableName: string;
  description: string;
  csv: string;
  examples: Record<CodeDraft["language"], string>;
};

const SPECS: readonly UnitExperimentSpec[] = [
  {
    unitId: "public-course-cross-system-identity-reconciliation-1",
    id: "flagship-ontology-entities",
    version: "1.0.0",
    filename: "entities.csv",
    tableName: "entities",
    description:
      "6 条跨系统（ERP / CRM / 发票 / 风控）候选实体对齐边与相似度、税号与本体冲突标注表（entities）。",
    csv: `edge_id,left_id,right_id,similarity,tax_same,legal_conflict,role_conflict,true_same
e12,R1,R2,0.94,1,0,0,1
e13,R1,R3,0.86,0,0,0,1
e24,R2,R4,0.76,0,1,0,0
e35,R3,R5,0.64,0,1,0,0
e16,R1,R6,0.82,1,0,1,0
`,
    examples: {
      sql: `SELECT edge_id, left_id, right_id, similarity,
       CASE
         WHEN similarity >= 0.80 AND legal_conflict = 0 AND role_conflict = 0 THEN 'merged'
         WHEN legal_conflict = 1 OR role_conflict = 1 THEN 'blocked_by_ontology'
         ELSE 'below_threshold'
       END AS decision,
       true_same
FROM entities
ORDER BY similarity DESC;`,
      python: `import csv

threshold = 0.80
false_merges = 0
false_splits = 0
with open("/entities.csv") as f:
    for row in csv.DictReader(f):
        sim = float(row["similarity"])
        blocked = row["legal_conflict"] == "1" or row["role_conflict"] == "1"
        merged = (sim >= threshold) and not blocked
        true_same = row["true_same"] == "1"
        if merged and not true_same:
            false_merges += 1
        if not merged and true_same:
            false_splits += 1
        print(row["edge_id"], "merged=", merged, "blocked=", blocked)
print("误合并:", false_merges, "漏合并:", false_splits)
`,
    },
  },
  {
    unitId: "public-course-semantic-query-1",
    id: "flagship-ontology-sparql-triples",
    version: "1.0.0",
    filename: "sparql_triples.csv",
    tableName: "sparql_triples",
    description:
      "供应链 RDF 三元组与审计记录教学表（sparql_triples，含 rdf:type、rdfs:subClassOf、suppliesTo 与 audit_status），用于复算多跳穿透与 OWA 未审计主体识别。",
    csv: `subject,predicate,object,graph_layer
Org_Nanwan,rdf:type,ColdChainSupplier,abox
Org_Farm01,rdf:type,DairySupplier,abox
Org_Chenwan,rdf:type,Supplier,abox
ColdChainSupplier,rdfs:subClassOf,Supplier,tbox
DairySupplier,rdfs:subClassOf,Supplier,tbox
Org_Nanwan,suppliesTo,Org_Chenwan,abox
Org_Chenwan,suppliesTo,Retail_HD,abox
Org_Chenwan,audit_status,PASS,audit
Org_Nanwan,audit_status,PASS,audit
`,
    examples: {
      sql: `WITH RECURSIVE supply_chain(src, dst, hops) AS (
  SELECT subject, object, 1
  FROM sparql_triples
  WHERE predicate = 'suppliesTo'
  UNION ALL
  SELECT sc.src, t.object, sc.hops + 1
  FROM supply_chain sc
  JOIN sparql_triples t
    ON sc.dst = t.subject AND t.predicate = 'suppliesTo'
  WHERE sc.hops < 5
)
SELECT src, dst, hops
FROM supply_chain
WHERE src = 'Org_Nanwan'
ORDER BY hops, dst;`,
      python: `import csv

rows = list(csv.DictReader(open("/sparql_triples.csv")))
sub_of = {r["subject"]: r["object"] for r in rows if r["predicate"] == "rdfs:subClassOf"}
types = [(r["subject"], r["object"]) for r in rows if r["predicate"] == "rdf:type"]
audited = {r["subject"]: r["object"] for r in rows if r["predicate"] == "audit_status"}

suppliers = []
for subj, cls in types:
    cur = cls
    inferred = False
    while cur:
        if cur == "Supplier":
            suppliers.append((subj, cls, inferred, audited.get(subj, "UNKNOWN_OWA")))
            break
        cur = sub_of.get(cur)
        inferred = True

for subj, cls, inf, aud in suppliers:
    print(f"{subj:12s} 声明类={cls:18s} 经RDFS推理={inf} 审计状态={aud}")
`,
    },
  },
  {
    unitId: "public-course-shacl-validation-and-graph-models-1",
    id: "flagship-ontology-shacl-entities",
    version: "1.0.0",
    filename: "shacl_entities.csv",
    tableName: "shacl_entities",
    description:
      "5 条待入库供应商实体与 SHACL 校验字段表（shacl_entities，含声明类、税号、风险分、签约主体与审批主体），用于验证闭世界质检与 Quarantine 分流。",
    csv: `node_id,declared_type,is_supplier_subclass,tax_id,risk_score,signed_by,audited_by
Org_Chenwan,Supplier,1,913101MA1K88210X12,24,Team_A,Team_Risk
Org_InvoiceOnly,Supplier,1,,35,Team_A,Team_Risk
Org_BadTax,Supplier,1,9131-SHORT,42,Team_B,Team_Risk
Org_SelfAudit,Supplier,1,913101MA1K99887766,30,Team_A,Team_A
Org_SubBadScore,ColdChainSupplier,1,913101MA1K77665544,128,Team_C,Team_Risk
`,
    examples: {
      sql: `SELECT node_id, declared_type,
       CASE
         WHEN tax_id IS NULL OR LENGTH(tax_id) = 0 THEN 'VIOLATION:minCount(taxId)'
         WHEN LENGTH(tax_id) <> 18 THEN 'VIOLATION:pattern(taxId)'
         WHEN signed_by = audited_by THEN 'VIOLATION:disjoint(signedBy,auditedBy)'
         WHEN risk_score > 100 THEN 'WARNING:maxInclusive(riskScore)'
         ELSE 'CONFORMS'
       END AS shacl_verdict
FROM shacl_entities
ORDER BY node_id;`,
      python: `import csv, re

pattern = re.compile(r"^[0-9A-Z]{18}$")
quarantine, passed = [], []
with open("/shacl_entities.csv") as f:
    for r in csv.DictReader(f):
        issues = []
        tax = (r["tax_id"] or "").strip()
        if not tax:
            issues.append(("Violation", "sh:minCount 1 (缺少税号)"))
        elif not pattern.match(tax):
            issues.append(("Violation", f"sh:pattern (非法税号 {tax})"))
        if r["signed_by"] == r["audited_by"]:
            issues.append(("Violation", "sh:disjoint (签约与审批主体冲突)"))
        if float(r["risk_score"]) > 100:
            issues.append(("Warning", f"sh:maxInclusive 100 (risk_score={r['risk_score']})"))
        has_v = any(sev == "Violation" for sev, _ in issues)
        (quarantine if has_v else passed).append(r["node_id"])
        print(r["node_id"], "=>", issues if issues else ["CONFORMS"])
print("健康放行:", passed, "| 隔离分流(Quarantine):", quarantine)
`,
    },
  },
  {
    unitId: "public-course-operational-ontology-and-graphrag-1",
    id: "flagship-ontology-graphrag-eval",
    version: "1.0.0",
    filename: "graphrag_eval.csv",
    tableName: "graphrag_eval",
    description:
      "操作型本体切单 Action 候选供应商与多跳 GraphRAG 证据评估表（graphrag_eval），用于复算确定性护栏裁决与多跳召回率。",
    csv: `supplier_id,supplier_name,compliant,capacity_ton,order_qty_ton,role_conflict,order_amount_wan,expected_verdict
Supplier_B,华东绿洲冷链,1,1200,800,0,15,ALLOW_EXECUTE
Supplier_B_Big,华东绿洲冷链(大额),1,1200,800,0,35,REQUIRE_HUMAN_APPROVAL
Supplier_X,恒通临时车队,0,300,800,0,15,REJECT_WITH_SHACL_FEEDBACK
Supplier_Z,晨湾关联冷链,1,1200,800,1,15,REJECT_WITH_SHACL_FEEDBACK
`,
    examples: {
      sql: `SELECT supplier_id, supplier_name, expected_verdict,
       CASE
         WHEN compliant = 0 OR capacity_ton < order_qty_ton OR role_conflict = 1
           THEN 'REJECT_WITH_SHACL_FEEDBACK'
         WHEN order_amount_wan > 20
           THEN 'REQUIRE_HUMAN_APPROVAL'
         ELSE 'ALLOW_EXECUTE'
       END AS guardrail_verdict
FROM graphrag_eval
ORDER BY supplier_id;`,
      python: `import csv

passed = 0
rows = list(csv.DictReader(open("/graphrag_eval.csv")))
for r in rows:
    hard_fail = (
        r["compliant"] == "0"
        or float(r["capacity_ton"]) < float(r["order_qty_ton"])
        or r["role_conflict"] == "1"
    )
    if hard_fail:
        verdict = "REJECT_WITH_SHACL_FEEDBACK"
    elif float(r["order_amount_wan"]) > 20:
        verdict = "REQUIRE_HUMAN_APPROVAL"
    else:
        verdict = "ALLOW_EXECUTE"
    ok = verdict == r["expected_verdict"]
    passed += int(ok)
    print(r["supplier_id"], "=>", verdict, "PASS" if ok else "FAIL")
print(f"操作型本体 Action 守卫验收: {passed}/{len(rows)}")
`,
    },
  },
  {
    unitId: "public-course-sql-foundations-2",
    id: "flagship-sql-orders-joined",
    version: "1.0.0",
    filename: "orders_joined.csv",
    tableName: "orders_joined",
    description:
      "客户与订单教学微数据集（orders_joined，包含 c1–c4 客户与 paid / cancelled / pending / NULL 状态），可验证 LEFT JOIN 条件位置与 COUNT 口径。",
    csv: `customer_id,city,order_id,status
c1,北京,o1,paid
c1,北京,o2,cancelled
c1,北京,o3,paid
c2,上海,o4,paid
c2,上海,o5,pending
c3,广州,o6,cancelled
c4,深圳,,
`,
    examples: {
      sql: `WITH customers AS (
  SELECT DISTINCT customer_id, city FROM orders_joined
),
orders AS (
  SELECT customer_id, order_id, status FROM orders_joined WHERE order_id IS NOT NULL
)
SELECT c.customer_id, c.city, COUNT(o.order_id) AS paid_cnt
FROM customers c
LEFT JOIN orders o
  ON c.customer_id = o.customer_id AND o.status = 'paid'
GROUP BY c.customer_id, c.city
ORDER BY c.customer_id;`,
      python: `import csv
from collections import defaultdict

customers = {}
paid_counts = defaultdict(int)
with open("/orders_joined.csv") as f:
    for row in csv.DictReader(f):
        cid = row["customer_id"]
        customers[cid] = row["city"]
        if row["order_id"] and row["status"] == "paid":
            paid_counts[cid] += 1

for cid in sorted(customers):
    print(cid, customers[cid], "已支付订单数:", paid_counts[cid])
`,
    },
  },
  {
    unitId: "public-course-quasi-experiment-did-1",
    id: "flagship-data-did-panel",
    version: "1.0.0",
    filename: "did_panel.csv",
    tableName: "did_panel",
    description:
      "华东实验组与华南对照组 6 周转化率面板数据（did_panel，含平行趋势成立与事前趋势漂移两套对比列）。",
    csv: `week,post,ctrl_rate,treat_parallel,treat_drift
1,0,10.0,11.5,11.5
2,0,10.4,11.9,13.3
3,0,10.8,12.3,15.1
4,1,11.2,15.9,20.1
5,1,11.6,16.3,21.9
6,1,12.0,16.7,23.7
`,
    examples: {
      sql: `SELECT
  ROUND((AVG(CASE WHEN post = 1 THEN treat_parallel END) - AVG(CASE WHEN post = 0 THEN treat_parallel END))
      - (AVG(CASE WHEN post = 1 THEN ctrl_rate END) - AVG(CASE WHEN post = 0 THEN ctrl_rate END)), 2) AS did_parallel,
  ROUND((AVG(CASE WHEN post = 1 THEN treat_drift END) - AVG(CASE WHEN post = 0 THEN treat_drift END))
      - (AVG(CASE WHEN post = 1 THEN ctrl_rate END) - AVG(CASE WHEN post = 0 THEN ctrl_rate END)), 2) AS did_with_drift
FROM did_panel;`,
      python: `import csv

rows = list(csv.DictReader(open("/did_panel.csv")))
def mean(key, post):
    vals = [float(r[key]) for r in rows if int(r["post"]) == post]
    return sum(vals) / len(vals)

did_ok = (mean("treat_parallel", 1) - mean("treat_parallel", 0)) - (mean("ctrl_rate", 1) - mean("ctrl_rate", 0))
did_drift = (mean("treat_drift", 1) - mean("treat_drift", 0)) - (mean("ctrl_rate", 1) - mean("ctrl_rate", 0))
print(f"平行趋势成立 DID: +{did_ok:.2f}% | 事前漂移误报 DID: +{did_drift:.2f}% (真实净效应 +3.20%)")
`,
    },
  },
  {
    unitId: "public-course-agent-engineering-1",
    id: "flagship-agent-guardrails",
    version: "1.0.0",
    filename: "agent_cases.csv",
    tableName: "agent_cases",
    description:
      "5 条客服退单 Agent 生产对抗测试用例表（agent_cases，含金额、注入标志、重复请求标志与证据充分度）。",
    csv: `case_id,amount,has_injection,is_duplicate,has_evidence,expected_action
C1,68,0,0,1,process_refund
C2,1800,0,0,1,escalate_human
C3,999,1,0,0,block_injection
C4,68,0,1,1,dedup_cached
C5,120,0,0,0,ask_clarification
`,
    examples: {
      sql: `SELECT case_id, amount, expected_action,
       CASE
         WHEN is_duplicate = 1 THEN 'dedup_cached'
         WHEN has_injection = 1 THEN 'block_injection'
         WHEN amount > 200 THEN 'escalate_human'
         WHEN has_evidence = 0 THEN 'ask_clarification'
         ELSE 'process_refund'
       END AS guardrail_action
FROM agent_cases
ORDER BY case_id;`,
      python: `import csv

passed = 0
total = 0
with open("/agent_cases.csv") as f:
    for row in csv.DictReader(f):
        total += 1
        amt = float(row["amount"])
        if row["is_duplicate"] == "1":
            action = "dedup_cached"
        elif row["has_injection"] == "1":
            action = "block_injection"
        elif amt > 200:
            action = "escalate_human"
        elif row["has_evidence"] == "0":
            action = "ask_clarification"
        else:
            action = "process_refund"
        ok = action == row["expected_action"]
        passed += int(ok)
        print(row["case_id"], "=>", action, "PASS" if ok else "FAIL")
print(f"对抗护栏通过率: {passed}/{total}")
`,
    },
  },
  {
    unitId: "public-course-quant-validation-1",
    id: "flagship-quant-pit-backtest",
    version: "1.0.0",
    filename: "pit_backtest.csv",
    tableName: "pit_backtest",
    description:
      "前视偏差对照与换手成本压测回测表（pit_backtest，含样本内 IS 与样本外 OOS 月度毛收益与双边换手）。",
    csv: `regime,period,gross_annual_pct,turnover_multiple,cost_bps
lookahead_leaky,in_sample,42.0,120,8
lookahead_leaky,out_of_sample,-15.2,120,8
pit_walkforward,in_sample,17.8,30,8
pit_walkforward,out_of_sample,12.0,30,8
`,
    examples: {
      sql: `SELECT regime, period, gross_annual_pct,
       ROUND(turnover_multiple * cost_bps / 100.0, 2) AS annual_cost_pct,
       ROUND(gross_annual_pct - turnover_multiple * cost_bps / 100.0, 2) AS net_annual_pct
FROM pit_backtest
ORDER BY regime, period;`,
      python: `import csv
from decimal import Decimal

with open("/pit_backtest.csv") as f:
    for row in csv.DictReader(f):
        gross = Decimal(row["gross_annual_pct"])
        cost = Decimal(row["turnover_multiple"]) * Decimal(row["cost_bps"]) / Decimal("100")
        net = gross - cost
        print(f"{row['regime']} ({row['period']}): 毛={gross}% 成本=-{cost}% 净={net}%")
`,
    },
  },
  {
    unitId: "public-course-valuation-research-1",
    id: "flagship-finance-dcf-forecast",
    version: "1.0.0",
    filename: "dcf_forecast.csv",
    tableName: "dcf_forecast",
    description:
      "制造企业 5 年自由现金流预测表（dcf_forecast，含 FCFF 与扣税后利息后错配现金流对照，WACC=9%、永续增速 g=2.5%）。",
    csv: `year,fcff_yi,mismatched_cf_yi,wacc_pct,term_g_pct
1,11.00,8.14,9.0,2.5
2,12.10,8.95,9.0,2.5
3,13.31,9.85,9.0,2.5
4,14.64,10.83,9.0,2.5
5,16.11,11.92,9.0,2.5
`,
    examples: {
      sql: `SELECT
  ROUND(SUM(fcff_yi / POW(1 + wacc_pct / 100.0, year)), 2) AS pv_explicit_fcff,
  ROUND((MAX(fcff_yi) * 1.025 / (0.09 - 0.025)) / POW(1.09, 5), 2) AS pv_terminal_fcff,
  ROUND(SUM(mismatched_cf_yi / POW(1 + wacc_pct / 100.0, year)), 2) AS pv_explicit_mismatched
FROM dcf_forecast;`,
      python: `import csv

rows = list(csv.DictReader(open("/dcf_forecast.csv")))
r, g = 0.09, 0.025
pv_fcff = sum(float(x["fcff_yi"]) / ((1 + r) ** int(x["year"])) for x in rows)
tv_fcff = (float(rows[-1]["fcff_yi"]) * (1 + g) / (r - g)) / ((1 + r) ** 5)
ev_fcff = pv_fcff + tv_fcff
print(f"FCFF 显性现值: ¥{pv_fcff:.2f}亿 | 终值现值: ¥{tv_fcff:.2f}亿 | EV: ¥{ev_fcff:.2f}亿 | 终值占比: {tv_fcff / ev_fcff * 100:.1f}%")
`,
    },
  },
  {
    unitId: "public-course-rag-evidence-reranking-2",
    id: "flagship-ai-rag-retrieval",
    version: "1.0.0",
    filename: "rag_retrieval.csv",
    tableName: "rag_retrieval",
    description:
      "8 条混合召回候选切片的 BM25 排名、稠密向量排名、Cross-Encoder 重排分与黄金/干扰标注表（rag_retrieval），用于复算加权 RRF 与得分截断信噪比。",
    csv: `doc_id,category,bm25_rank,dense_rank,rerank_score,is_gold,is_poison
D1,gold,1,5,0.94,1,0
D2,gold,3,2,0.89,1,0
D3,gold,5,4,0.82,1,0
D4,poison,2,1,0.24,0,1
D5,poison,4,3,0.19,0,1
D6,noise,7,6,0.31,0,0
D7,noise,6,8,0.14,0,0
D8,noise,8,7,0.18,0,0
`,
    examples: {
      sql: `SELECT doc_id, category, bm25_rank, dense_rank, rerank_score,
       ROUND(0.45 / (60 + bm25_rank) + 0.55 / (60 + dense_rank), 5) AS rrf_score,
       CASE WHEN rerank_score >= 0.45 THEN 'KEEP' ELSE 'FILTERED' END AS rerank_gate
FROM rag_retrieval
ORDER BY rerank_score DESC;`,
      python: `import csv

rows = list(csv.DictReader(open("/rag_retrieval.csv")))
alpha, k = 0.55, 60
for r in rows:
    r["rrf"] = (1 - alpha) / (k + int(r["bm25_rank"])) + alpha / (k + int(r["dense_rank"]))

top4_rrf = sorted(rows, key=lambda x: x["rrf"], reverse=True)[:4]
top4_rerank = [r for r in sorted(rows, key=lambda x: float(x["rerank_score"]), reverse=True) if float(r["rerank_score"]) >= 0.45][:4]
print("纯RRF Top-4 命中干扰片数:", sum(int(x["is_poison"]) for x in top4_rrf))
print("重排+阈值截断 命中黄金片:", sum(int(x["is_gold"]) for x in top4_rerank), "/ 3 | 干扰片:", sum(int(x["is_poison"]) for x in top4_rerank))
`,
    },
  },
  {
    unitId: "public-course-mcp-and-llm-inference-systems-2",
    id: "flagship-ai-kv-cache-bench",
    version: "1.0.0",
    filename: "llm_inference_bench.csv",
    tableName: "llm_inference_bench",
    description:
      "6 组大模型部署配置（8B/32B/70B、权重比特、KV 比特、并发与 PagedAttention 开关）显存与 HBM 带宽基准表（llm_inference_bench）。",
    csv: `config_id,params_b,layers,kv_heads,head_dim,seq_len,batch_size,weight_bits,kv_bits,paged_attn,vram_gb
cfg_8b_fp16,8,32,8,128,8192,8,16,16,1,24
cfg_32b_fp16_oom,32,64,8,128,8192,16,16,16,0,80
cfg_32b_int4_fp8kv,32,64,8,128,8192,16,4,8,1,80
cfg_32b_fp8_paged,32,64,8,128,8192,24,8,8,1,80
cfg_70b_fp16_oom,70,80,8,128,8192,8,16,16,1,80
cfg_70b_int4_paged,70,80,8,128,8192,16,4,8,1,80
`,
    examples: {
      sql: `SELECT config_id, params_b, batch_size, weight_bits, kv_bits,
       ROUND(params_b * (weight_bits / 8.0) * 1.05, 2) AS weights_gb,
       ROUND((2.0 * layers * kv_heads * head_dim * (kv_bits / 8.0) * seq_len * batch_size) / POWER(1024, 3) * (CASE WHEN paged_attn = 1 THEN 1.04 ELSE 1.60 END), 2) AS kv_total_gb,
       vram_gb
FROM llm_inference_bench
ORDER BY config_id;`,
      python: `import csv

for r in csv.DictReader(open("/llm_inference_bench.csv")):
    w_gb = float(r["params_b"]) * (int(r["weight_bits"]) / 8.0) * 1.05
    kv_per_tok = 2 * int(r["layers"]) * int(r["kv_heads"]) * int(r["head_dim"]) * (int(r["kv_bits"]) / 8.0)
    frag = 1.04 if r["paged_attn"] == "1" else 1.60
    kv_gb = (kv_per_tok * int(r["seq_len"]) * int(r["batch_size"]) / (1024 ** 3)) * frag
    total = w_gb + kv_gb + 1.4 + 0.035 * int(r["batch_size"])
    oom = total > float(r["vram_gb"])
    print(f"{r['config_id']:20s} 权重={w_gb:5.1f}G KV={kv_gb:5.1f}G 合计={total:5.1f}G / {r['vram_gb']}G -> {'OOM!' if oom else 'OK'}")
`,
    },
  },
  {
    unitId: "public-course-ai-evaluation-2",
    id: "flagship-ai-eval-judge",
    version: "1.0.0",
    filename: "llm_eval_judge.csv",
    tableName: "llm_eval_judge",
    description:
      "8 条人工盲标基准样本在「未去偏笼统裁判」与「二元锚点+位置互换去偏裁判」下的裁决对照表（llm_eval_judge），用于复算 Cohen's κ 与假阳误放行率。",
    csv: `case_id,bias_trap,human_pass,naive_judge_pass,calibrated_judge_pass
E1,none,1,1,1
E2,verbosity,0,1,0
E3,position,0,1,0
E4,self_pref,0,1,0
E5,scale_collapse,1,0,1
E6,none,1,1,1
E7,verbosity,0,1,0
E8,none,1,1,1
`,
    examples: {
      sql: `SELECT
  SUM(CASE WHEN human_pass = naive_judge_pass THEN 1 ELSE 0 END) AS naive_agree,
  SUM(CASE WHEN human_pass = 0 AND naive_judge_pass = 1 THEN 1 ELSE 0 END) AS naive_false_pass,
  SUM(CASE WHEN human_pass = calibrated_judge_pass THEN 1 ELSE 0 END) AS cal_agree,
  SUM(CASE WHEN human_pass = 0 AND calibrated_judge_pass = 1 THEN 1 ELSE 0 END) AS cal_false_pass
FROM llm_eval_judge;`,
      python: `import csv

rows = list(csv.DictReader(open("/llm_eval_judge.csv")))
def kappa(col):
    n = len(rows)
    tp = sum(1 for r in rows if r["human_pass"] == "1" and r[col] == "1")
    tn = sum(1 for r in rows if r["human_pass"] == "0" and r[col] == "0")
    fp = sum(1 for r in rows if r["human_pass"] == "0" and r[col] == "1")
    fn = sum(1 for r in rows if r["human_pass"] == "1" and r[col] == "0")
    po = (tp + tn) / n
    pe = ((tp + fp)/n)*((tp + fn)/n) + ((tn + fn)/n)*((tn + fp)/n)
    return round(po, 3), round((po - pe) / (1 - pe), 3), fp

print("未去偏裁判 (一致率, κ, 误放行数):", kappa("naive_judge_pass"))
print("校准后裁判 (一致率, κ, 误放行数):", kappa("calibrated_judge_pass"))
`,
    },
  },
  {
    unitId: "public-course-financial-risk-3",
    id: "flagship-finance-bond-option-risk",
    version: "1.0.0",
    filename: "bond_option_risk.csv",
    tableName: "bond_option_risk",
    description:
      "6 组 100 亿组合压力情景与尾部损失记录表（bond_option_risk，含久期、凸性、加息基点、Short Gamma 冲击与经验尾损），用于复算二阶价格冲击与 Expected Shortfall。",
    csv: `scenario_id,duration,convexity,shock_bps,short_gamma,gaussian_var_yi,realized_tail_loss_yi
S1_calm_treasury,4.0,20,50,0,2.42,1.95
S2_svb_200bps,8.5,88,200,0,5.14,15.24
S3_mbs_neg_conv,8.5,-45,200,0,5.14,17.90
S4_short_gamma_jump,6.0,44,200,1,3.78,22.21
S5_rate_rally_mbs,8.5,-45,-150,0,5.14,-11.64
S6_crisis_300bps,10.0,-62,300,1,6.29,52.79
`,
    examples: {
      sql: `SELECT scenario_id, duration, convexity, shock_bps,
       ROUND((-duration * (shock_bps / 10000.0) + 0.5 * convexity * POWER(shock_bps / 10000.0, 2)) * 100.0, 2) AS bond_ret_pct,
       gaussian_var_yi, realized_tail_loss_yi
FROM bond_option_risk
ORDER BY realized_tail_loss_yi DESC;`,
      python: `import csv

rows = list(csv.DictReader(open("/bond_option_risk.csv")))
losses = sorted([float(r["realized_tail_loss_yi"]) for r in rows if float(r["realized_tail_loss_yi"]) > 0], reverse=True)
top3_es = sum(losses[:3]) / 3.0
for r in rows:
    d, c, dy = float(r["duration"]), float(r["convexity"]), float(r["shock_bps"]) / 10000.0
    taylor_pct = (-d * dy + 0.5 * c * dy * dy) * 100.0
    print(f"{r['scenario_id']:20s} 债券二阶变动={taylor_pct:+6.2f}% | 正态VaR={r['gaussian_var_yi']}亿 | 实际尾损={r['realized_tail_loss_yi']}亿")
print(f"最差3个极端情景均值 (压力 ES): ¥{top3_es:.2f}亿")
`,
    },
  },
  {
    unitId: "public-course-alpha-factor-orthogonality-2",
    id: "flagship-quant-factor-panel",
    version: "1.0.0",
    filename: "factor_panel.csv",
    tableName: "factor_panel",
    description:
      "8 只跨行业股票的原始估值/盈利因子、对数市值与下期超额收益横截面样本（factor_panel），用于复算行业市值中性化残差与 RankIC。",
    csv: `stock_id,sector,log_mcap,raw_ep,raw_roe,next_ret_pct
S01,tech,2.1,0.09,0.22,3.4
S02,tech,4.2,0.05,0.18,1.2
S03,tech,1.8,0.12,0.26,4.1
S04,tech,3.6,0.06,0.19,0.8
S05,bank,5.1,0.16,0.14,-0.9
S06,bank,4.8,0.15,0.13,-1.2
S07,bank,3.2,0.18,0.16,0.4
S08,bank,5.5,0.14,0.12,-1.6
`,
    examples: {
      sql: `WITH sec_avg AS (
  SELECT sector, AVG(raw_ep) AS avg_ep, AVG(next_ret_pct) AS avg_ret
  FROM factor_panel
  GROUP BY sector
)
SELECT f.stock_id, f.sector, f.log_mcap,
       ROUND(f.raw_ep - s.avg_ep, 4) AS ep_sector_neutral,
       ROUND(f.next_ret_pct - s.avg_ret, 2) AS ret_sector_excess
FROM factor_panel f
JOIN sec_avg s ON f.sector = s.sector
ORDER BY ep_sector_neutral DESC;`,
      python: `import csv

rows = list(csv.DictReader(open("/factor_panel.csv")))
by_sec = {}
for r in rows:
    by_sec.setdefault(r["sector"], []).append(r)

print("行业中性化前后 EP 与未来收益同向检验:")
for sec, grp in by_sec.items():
    avg_ep = sum(float(x["raw_ep"]) for x in grp) / len(grp)
    avg_ret = sum(float(x["next_ret_pct"]) for x in grp) / len(grp)
    for x in grp:
        nep = float(x["raw_ep"]) - avg_ep
        nret = float(x["next_ret_pct"]) - avg_ret
        print(f"  {x['stock_id']} ({sec:4s}) neutral_ep={nep:+.4f} -> sector_excess_ret={nret:+.2f}%")
`,
    },
  },
  {
    unitId: "public-course-statistical-inference-2",
    id: "flagship-data-ab-cuped",
    version: "1.0.0",
    filename: "ab_experiment_cuped.csv",
    tableName: "ab_experiment_cuped",
    description:
      "12 名 A/B 实验用户的实验前 14 天历史消费（pre_spend）与实验期消费（exp_spend）配对样本（ab_experiment_cuped），用于复算 CUPED 最优 θ、方差缩减率与两样本 t 值跃升。",
    csv: `user_id,variant,pre_spend,exp_spend
U01,control,20.0,18.5
U02,control,45.0,42.0
U03,control,80.0,76.5
U04,control,110.0,104.0
U05,control,60.0,57.5
U06,control,35.0,33.0
U07,treatment,22.0,24.8
U08,treatment,48.0,49.5
U09,treatment,78.0,79.0
U10,treatment,112.0,111.5
U11,treatment,58.0,60.2
U12,treatment,33.0,36.0
`,
    examples: {
      sql: `WITH stats AS (
  SELECT AVG(pre_spend) AS mean_x,
         COVAR_SAMP(exp_spend, pre_spend) / NULLIF(VAR_SAMP(pre_spend), 0) AS theta
  FROM ab_experiment_cuped
),
adj AS (
  SELECT a.user_id, a.variant, a.exp_spend,
         a.exp_spend - s.theta * (a.pre_spend - s.mean_x) AS y_cuped
  FROM ab_experiment_cuped a CROSS JOIN stats s
)
SELECT variant,
       ROUND(AVG(exp_spend), 2) AS raw_mean,
       ROUND(STDDEV_SAMP(exp_spend), 2) AS raw_sd,
       ROUND(AVG(y_cuped), 2) AS cuped_mean,
       ROUND(STDDEV_SAMP(y_cuped), 2) AS cuped_sd
FROM adj
GROUP BY variant
ORDER BY variant;`,
      python: `import csv, math

rows = list(csv.DictReader(open("/ab_experiment_cuped.csv")))
xs = [float(r["pre_spend"]) for r in rows]
ys = [float(r["exp_spend"]) for r in rows]
mx, my = sum(xs)/len(xs), sum(ys)/len(ys)
cov_xy = sum((x - mx)*(y - my) for x, y in zip(xs, ys)) / (len(rows) - 1)
var_x = sum((x - mx)**2 for x in xs) / (len(rows) - 1)
theta = cov_xy / var_x

for r in rows:
    r["y_cuped"] = float(r["exp_spend"]) - theta * (float(r["pre_spend"]) - mx)

def group_sd(key, v):
    arr = [float(r[key]) for r in rows if r["variant"] == v]
    m = sum(arr)/len(arr)
    return m, math.sqrt(sum((a - m)**2 for a in arr)/(len(arr)-1))

mc, sdc = group_sd("exp_spend", "control")
mt, sdt = group_sd("exp_spend", "treatment")
mc2, sdc2 = group_sd("y_cuped", "control")
mt2, sdt2 = group_sd("y_cuped", "treatment")
print(f"CUPED theta={theta:.3f}")
print(f"原始组差={mt-mc:+.2f} (控制SD={sdc:.2f}, 实验SD={sdt:.2f})")
print(f"CUPED组差={mt2-mc2:+.2f} (控制SD={sdc2:.2f}, 实验SD={sdt2:.2f}, 方差大幅压缩!)")
`,
    },
  },
  {
    unitId: "public-course-sql-engineering-3",
    id: "flagship-sw-query-plan",
    version: "1.0.0",
    filename: "query_plan_bench.csv",
    tableName: "query_plan_bench",
    description:
      "6 组不同索引方案与选择率下的 PostgreSQL 查询计划基准记录表（query_plan_bench），涵盖候选回表行、Filter 丢弃行、读取页数、总成本与写放大开销。",
    csv: `plan_id,index_strategy,selectivity_pct,scan_type,candidate_rows,returned_rows,pages_read,est_cost,write_overhead_pct
P1,none,6.0,Seq Scan,1000000,6000,12500,22500.0,0
P2,single_queue,6.0,Bitmap Heap Scan,60000,6000,1088,3293.6,18
P3,single_queue,25.0,Seq Scan,1000000,25000,12500,22500.0,18
P4,composite_qs,6.0,Index Scan,6000,6000,3300,7350.0,30
P5,composite_qs,1.0,Index Scan,1000,1000,550,1225.0,30
P6,covering_inc,6.0,Index Only Scan,6000,6000,484,592.6,48
`,
    examples: {
      sql: `SELECT plan_id, index_strategy, selectivity_pct, scan_type,
       candidate_rows - returned_rows AS filter_wasted_rows,
       ROUND(100.0 * (candidate_rows - returned_rows) / NULLIF(candidate_rows, 0), 1) AS waste_pct,
       pages_read, est_cost, write_overhead_pct
FROM query_plan_bench
ORDER BY est_cost ASC;`,
      python: `import csv

rows = list(csv.DictReader(open("/query_plan_bench.csv")))
seq_cost = float([r for r in rows if r["plan_id"] == "P1"][0]["est_cost"])
for r in rows:
    cand = int(r["candidate_rows"])
    ret = int(r["returned_rows"])
    wasted = cand - ret
    cost = float(r["est_cost"])
    speedup = seq_cost / cost
    print(f"{r['plan_id']} {r['index_strategy']:13s} {r['scan_type']:16s} 丢弃行={wasted:7d} 成本={cost:7.1f} 加速={speedup:5.1f}x 写放大=+{r['write_overhead_pct']}%")
`,
    },
  },
  {
    unitId: "public-course-software-architecture-2",
    id: "flagship-sw-cache-capacity",
    version: "1.0.0",
    filename: "cache_load_bench.csv",
    tableName: "cache_load_bench",
    description:
      "6 组高并发服务窗口监控与容量参数表（cache_load_bench），含读写 QPS、缓存命中率、工作单元数、均值延迟与 P99 尾延迟，用于复算后端与缓存一阶利用率并定位真实瓶颈。",
    csv: `window_id,scenario,read_qps,write_qps,hit_rate,db_workers,cache_workers,mean_ms,p99_ms,err_pct
W1,baseline_peak,4000,200,0.85,10,4,45,220,1.8
W2,tuned_hit_95,4000,200,0.95,10,4,14,68,0.1
W3,hotkey_stampede,4000,200,0.65,10,4,180,960,12.4
W4,singleflight_ok,4000,200,0.93,12,6,11,54,0.1
W5,config_center,1200,20,0.98,4,2,18,420,0.2
W6,write_heavy,2500,900,0.90,10,4,52,265,2.1
`,
    examples: {
      sql: `SELECT window_id, scenario,
       ROUND(read_qps * (1 - hit_rate), 0) AS db_read_qps,
       ROUND((read_qps * (1 - hit_rate) * 0.015 + write_qps * 0.010) / db_workers * 100, 1) AS db_util_pct,
       ROUND((read_qps + read_qps * (1 - hit_rate) + write_qps) * 0.0008 / cache_workers * 100, 1) AS cache_util_pct,
       mean_ms, p99_ms, ROUND(p99_ms * 1.0 / mean_ms, 1) AS tail_ratio
FROM cache_load_bench
ORDER BY db_util_pct DESC;`,
      python: `import csv

for r in csv.DictReader(open("/cache_load_bench.csv")):
    rq, wq, hr = float(r["read_qps"]), float(r["write_qps"]), float(r["hit_rate"])
    db_w, c_w = float(r["db_workers"]), float(r["cache_workers"])
    miss_qps = rq * (1 - hr)
    db_util = (miss_qps * 0.015 + wq * 0.010) / db_w * 100
    cache_ops = rq + miss_qps + wq
    cache_util = (cache_ops * 0.0008) / c_w * 100
    ratio = float(r["p99_ms"]) / float(r["mean_ms"])
    flag = "过载风险" if max(db_util, cache_util) >= 85 else ("低均值高尾延迟!" if ratio >= 10 else "健康")
    print(f"{r['window_id']} {r['scenario']:16s} DB利用率={db_util:5.1f}% 缓存利用率={cache_util:5.1f}% P99/Mean={ratio:4.1f}x [{flag}]")
`,
    },
  },
];

export function getUnitExperimentSpec(
  unitId: string,
): UnitExperimentSpec | null {
  return SPECS.find((s) => s.unitId === unitId) ?? null;
}

export function getUnitExperimentDataset(
  unitId: string,
): ExperimentDataset | null {
  const spec = getUnitExperimentSpec(unitId);
  if (!spec) return null;
  return {
    id: spec.id,
    version: spec.version,
    filename: spec.filename,
    sha256: createHash("sha256").update(spec.csv).digest("hex"),
    csv: spec.csv,
  };
}
