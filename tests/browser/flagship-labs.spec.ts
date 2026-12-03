import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";

const email = "flagship-labs@example.test";
const password = process.env.E2E_PASSWORD!;
const evidence = process.env.LEARNING_ACCEPTANCE_DIR!;

test.beforeAll(async () => {
  const { pool } = await import("../../src/lib/db");
  await assertTestDatabase(
    pool,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  const { createAuth } = await import("../../src/lib/auth");
  try {
    const existing = (
      await pool.query('SELECT id FROM "user" WHERE email=$1', [email])
    ).rows[0];
    if (!existing && process.env.E2E_PHASE !== "reopen") {
      await createAuth(true).api.signUpEmail({
        body: { name: "六大实验室验收", email, password },
      });
    }
  } finally {
    await pool.end();
  }
  await mkdir(evidence, { recursive: true });
});

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  const submit = async () => {
    const [r] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith("/api/auth/sign-in/email") &&
          res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "登录", exact: true }).click(),
    ]);
    return r;
  };
  let r = await submit();
  if (r.status() === 429) {
    const delay = Number(r.headers()["retry-after"] || 11);
    await page.waitForTimeout((delay + 0.2) * 1000);
    r = await submit();
  }
  expect(r.status()).toBe(200);
  await expect(page).toHaveURL(/\/(?:profile)?$/);
}

test("6-domain flagship interactive labs, memory blocker persistence, workspace DuckDB run & reopen", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(String(e)));

  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    // Verify persisted blocker memory and saved code run survive full app restart
    await page.goto("/memory");
    await expect(page.locator("body")).toContainText(
      "本体与语义建模 · 跨源实体对齐",
    );
    await page.goto("/learn");
    await page
      .locator("a", { hasText: /跨源实体对齐基础|继续|打开/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/learn\/session\//);
    const practiceBtn = page.getByRole("button", { name: /练习/ }).first();
    if (await practiceBtn.isVisible()) await practiceBtn.click();
    await page.locator(".learn-code-experiment > summary").click();
    await expect(page.locator(".learn-code-history")).toContainText("SQL");
    await expect(page.locator(".learn-code-history")).toContainText("运行完成");
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    return;
  }

  // 1. /courses flagship showcase strip + /courses?domain=ontology 6-track 10-course matrix
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/courses");
  await expect(page.getByTestId("courses-flagship-labs")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-ontology")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-ontology-sparql")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-ontology-shacl")).toBeVisible();
  await expect(
    page.getByTestId("flagship-entry-ontology-graphrag"),
  ).toBeVisible();
  await expect(page.getByTestId("flagship-entry-ai-rag")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-ai-kv-cache")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-ai-eval-judge")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-data-ab-power")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-quant-factor")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-finance-risk")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-sw-query-plan")).toBeVisible();
  await expect(page.getByTestId("flagship-entry-sw-cache-capacity")).toBeVisible();
  await expect(page.getByTestId("courses-flagship-labs")).toContainText("17 套");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/01-courses-flagship-strip.png`,
    fullPage: true,
    animations: "disabled",
  });

  await page.goto("/courses?domain=data-analysis");
  await expect(page.locator("body")).toContainText("指标体系进阶：北极星指标树、辛普森悖论与结构/效应异动归因");
  await expect(page.locator("body")).toContainText("统计推断与在线 A/B 实验：功效/MDE 样本量、CUPED 方差缩减与多重检验 FDR");
  await expect(page.locator("body")).toContainText("因果推断实战：潜在结果框架、因果图 DAG 碰撞偏误与工具变量/断点回归");
  await expect(page.locator("body")).toContainText("现代分析数据工程：列式 Parquet/DuckDB/Polars、dbt 增量分层与数据质量契约");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/M2-21C-数据分析课程矩阵.png`,
    fullPage: true,
    animations: "disabled",
  });

  await page.goto("/courses?domain=quantitative");
  await expect(page.locator("body")).toContainText("横截面多因子研究全链路：经济学直觉、中性化正交、检验与多因子合成");
  await expect(page.locator("body")).toContainText("回测压测进阶：幸存者排雷、净化交叉验证、DSR/PBO 门禁与体制压力测试");
  await expect(page.locator("body")).toContainText("市场微观结构与算法执行：限价订单簿、冲击模型、拆单算法与 TCA 事后审计");
  await expect(page.locator("body")).toContainText("机器学习量化：低信噪比强正则、三障元标注与防泄漏可解释门禁");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/M2-21B-量化课程矩阵.png`,
    fullPage: true,
    animations: "disabled",
  });

  await page.goto("/courses?domain=finance");
  await expect(page.locator("body")).toContainText("财报排雷与会计质量进阶：现金流含金量、营运资本、表外还原与造假预警");
  await expect(page.locator("body")).toContainText("企业估值实战进阶：三阶段 DCF、WACC、相对估值、特殊资产与反向预期投资");
  await expect(page.locator("body")).toContainText("大类资产配置、行为金融与长期再平衡：宏观象限、多因子、税务摩擦与偏误防线");
  await expect(page.locator("body")).toContainText("衍生品定价、对冲与尾部风险管理：远期互换、期权 Greeks 与 VaR/ES 压测");
  await expect(page.locator("body")).toContainText("金融市场、央行传导与系统性危机制度：利率走廊、巴塞尔 III、信披与危机复盘");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/M2-21A-金融课程矩阵.png`,
    fullPage: true,
    animations: "disabled",
  });

  await page.goto("/courses?domain=ai-agents");
  await expect(page.locator("body")).toContainText("大模型推理引擎与量化部署");
  await expect(page.locator("body")).toContainText("上下文工程、Agent 记忆与 MCP / A2A / Skills 协议生态");
  await expect(page.locator("body")).toContainText("统计机器学习");
  await expect(page.locator("body")).toContainText("混合召回、RRF 融合与引用忠实度");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/M2-20-AI课程矩阵.png`,
    fullPage: true,
    animations: "disabled",
  });

  await page.goto("/courses?domain=ontology");
  await expect(page.locator("body")).toContainText("操作型本体与 AI 融合");
  await expect(page.locator("body")).toContainText("业务语义层与精准问数");
  await expect(page.locator("body")).toContainText("Ontology 101");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/01b-courses-ontology-domain.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.goto("/courses");

  // 2. Ontology flagship unit (priority): SVG zero overlap + interactive rules + real DB blocker save + workspace handoff
  await page.getByTestId("flagship-entry-ontology").click();
  await expect(page).toHaveURL(
    /\/learn\/topics\/public-course-cross-system-identity-reconciliation-1/,
  );
  await expect(page.getByTestId("flagship-lab-ontology")).toBeVisible();

  const ontoGeom = await page.evaluate(() => {
    const rects = (sel: string) =>
      Array.from(document.querySelectorAll(sel)).map((g) => {
        const r = g.querySelector("rect")!.getBoundingClientRect();
        return {
          id: (g as HTMLElement).dataset.node || (g as HTMLElement).dataset.edge,
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
        };
      });
    const nodes = rects(".onto-node-box");
    const badges = rects(".onto-edge-badge");
    const overlaps: string[] = [];
    const hit = (a: (typeof nodes)[number], b: (typeof nodes)[number]) =>
      !(
        a.right <= b.left + 1 ||
        b.right <= a.left + 1 ||
        a.bottom <= b.top + 1 ||
        b.bottom <= a.top + 1
      );
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        if (hit(nodes[i], nodes[j]))
          overlaps.push(`n-n:${nodes[i].id}-${nodes[j].id}`);
      }
      for (const b of badges) {
        if (hit(nodes[i], b)) overlaps.push(`n-b:${nodes[i].id}-${b.id}`);
      }
    }
    return { nodeCount: nodes.length, badgeCount: badges.length, overlaps };
  });
  expect(ontoGeom.nodeCount).toBe(6);
  expect(ontoGeom.badgeCount).toBe(5);
  expect(ontoGeom.overlaps).toEqual([]);

  await page.locator('[data-testid="flab-probe-ontology"] [data-probe-opt="b"]').click();
  await expect(page.getByTestId("flab-probe-ontology")).toContainText("判断命中关键边界");
  await page.getByTestId("onto-reset-btn").click();
  await expect(page.getByTestId("onto-diag")).toContainText("高危告警");
  await page.locator('[data-onto-block="fuzzy_name"]').click();
  await page.locator('[data-onto-rule="ruleLegalEntity"]').check();
  await page.locator('[data-onto-rule="ruleRoleConflict"]').check();
  await expect(page.getByTestId("onto-diag")).toContainText("0 误合并、0 漏合并");

  // Save real blocker memory into PostgreSQL
  await page.getByTestId("flab-save-blocker-btn").click();
  await expect(page.getByTestId("flab-handoff-ontology")).toContainText("已写入待确认学习记忆");

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/02-ontology-reader-desktop.png`,
    fullPage: true,
    animations: "disabled",
  });

  // Enter full practice workspace with snapshot + run real DuckDB-Wasm SQL + save run to PostgreSQL
  await page.getByTestId("flab-enter-workspace-btn").click();
  await expect(page).toHaveURL(/\/learn\/session\/[a-f0-9-]+#practice/);
  await expect(page.getByTestId("workspace-lab-handoff")).toBeVisible();
  await page.getByTestId("workspace-apply-handoff-btn").click();
  await expect(page.locator("#interpretation")).toHaveValue(/本体对齐实验快照/);

  await page.locator(".learn-code-experiment > summary").click();
  await page.getByRole("button", { name: "运行代码" }).click();
  await expect(page.locator(".learn-code-result")).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.locator(".learn-code-result table")).toContainText(
    "blocked_by_ontology",
  );
  // Wait for draft autosave before saving code run
  await expect(page.getByRole("button", { name: "保存这次运行" })).toBeEnabled({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "保存这次运行" }).click();
  await expect(page.locator(".learn-code-history")).toContainText("SQL", {
    timeout: 15_000,
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/03-ontology-workspace-duckdb.png`,
    fullPage: true,
    animations: "disabled",
  });

  // 3. Verify the 3 new D72 Ontology labs + other 5 domain flagship units render & interact cleanly
  const others: [string, string, () => Promise<void>][] = [
    [
      "public-course-semantic-query-1",
      "ontology-sparql",
      async () => {
        await expect(page.getByTestId("sparql-diag")).toContainText("漏查提醒");
        await page.locator('[data-sparql-toggle="rdfsInference"]').check();
        await expect(page.getByTestId("sparql-diag")).toContainText("查询语义精准无遗漏");
        await page.locator('[data-sparql-preset="owa_audit"]').click();
        await expect(page.getByTestId("sparql-diag")).toContainText("OWA 逻辑陷阱告警");
        await page.locator('[data-sparql-toggle="strictOwaCheck"]').check();
        await expect(page.getByTestId("sparql-diag")).toContainText("查询语义精准无遗漏");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/03b-ontology-sparql-desktop.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-shacl-validation-and-graph-models-1",
      "ontology-shacl",
      async () => {
        await expect(page.getByTestId("shacl-diag")).toContainText("高危假绿灯");
        await page.locator('[data-shacl-mode="shacl_cwa"]').click();
        await page.locator('[data-shacl-rule="includeTboxSubclasses"]').check();
        await expect(page.getByTestId("shacl-diag")).toContainText("完美防线");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/03c-ontology-shacl-desktop.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-operational-ontology-and-graphrag-1",
      "ontology-graphrag",
      async () => {
        await expect(page.getByTestId("graphrag-diag")).toContainText("检索断链提醒");
        await page.locator('[data-graphrag-mode="ontology_graphrag"]').click();
        await expect(page.getByTestId("graphrag-diag")).toContainText("确定性护栏立功");
        await page.locator('[data-graphrag-supplier="sup_b"]').click();
        await expect(page.getByTestId("graphrag-diag")).toContainText("神经符号闭环全绿");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/03d-ontology-graphrag-desktop.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-sql-foundations-2",
      "sql",
      async () => {
        await page.locator('[data-sql-preset="perfect"]').click();
        await expect(page.getByTestId("sql-diag")).toContainText("核验通过");
      },
    ],
    [
      "public-course-sql-engineering-3",
      "sw-query-plan",
      async () => {
        await expect(page.getByTestId("swplan-scan")).toContainText(
          "Bitmap Heap Scan",
        );
        await page.locator('[data-swplan-idx="covering_inc"]').click();
        await page.locator('[data-swplan-sort="order_queue"]').click();
        await expect(page.getByTestId("swplan-scan")).toContainText(
          "Index Only Scan",
        );
        await expect(page.getByTestId("swplan-diag")).toContainText(
          "高效访问路径达标",
        );
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/M5-05-软件执行计划模拟器.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-software-architecture-2",
      "sw-cache-capacity",
      async () => {
        await expect(page.getByTestId("swcache-db-util")).toContainText("110%");
        await expect(page.getByTestId("swcache-diag")).toContainText(
          "双层饱和雪崩告警",
        );
        await page.getByLabel("缓存命中率").fill("95");
        await page.getByLabel("后端等效工作单元数").fill("12");
        await page.getByLabel("缓存工作单元数").fill("6");
        await page.locator('[data-swcache-toggle="hotkeyBurst"]').check();
        await page
          .locator('[data-swcache-toggle="singleflightEnabled"]')
          .check();
        await expect(page.getByTestId("swcache-diag")).toContainText(
          "容量安全垫充足",
        );
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/M5-05-高并发缓存容量压测台.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-quasi-experiment-did-1",
      "data",
      async () => {
        await page.locator('[data-did-scene="trend_broken"]').click();
        await expect(page.getByTestId("did-diag")).toContainText("+4.2%");
      },
    ],
    [
      "public-course-agent-engineering-1",
      "agent",
      async () => {
        await page.locator('[data-agent-guard="guardInjection"]').check();
        await page.locator('[data-agent-guard="guardIdempotent"]').check();
        await expect(page.getByTestId("agent-pass-badge")).toContainText("5 / 5");
      },
    ],
    [
      "public-course-rag-evidence-reranking-2",
      "ai-rag",
      async () => {
        await expect(page.getByTestId("ai-rag-diag")).toContainText("干扰片污染告警");
        await page.locator('[data-rag-toggle="reranker"]').check();
        await expect(page.getByTestId("ai-rag-diag")).toContainText("高信噪比黄金漏斗达成");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/M2-20-AI-RAG重排台.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-mcp-and-llm-inference-systems-2",
      "ai-kv-cache",
      async () => {
        await expect(page.getByTestId("ai-kv-diag")).toContainText("CUDA OOM");
        await page.locator('[data-kv-wbits="4"]').click();
        await page.locator('[data-kv-kbits="8"]').click();
        await page.locator('[data-kv-toggle="pagedAttention"]').check();
        await expect(page.getByTestId("ai-kv-diag")).toContainText("部署容量健康");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/M2-20-AI-KV显存模拟器.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-ai-evaluation-2",
      "ai-eval-judge",
      async () => {
        await expect(page.getByTestId("ai-judge-diag")).toContainText("裁判歪秤拦截");
        await page.locator('[data-judge-rubric="binary_anchored"]').click();
        await page.locator('[data-judge-toggle="positionSwap"]').check();
        await page.locator('[data-judge-toggle="lengthPenalty"]').check();
        await page.locator('[data-judge-toggle="heterogeneousJudge"]').check();
        await expect(page.getByTestId("ai-judge-diag")).toContainText("裁判标定达标");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/M2-20-AI-裁判标定台.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-statistical-inference-2",
      "data-ab-power",
      async () => {
        await expect(page.getByTestId("abpower-diag")).toContainText("假阳性膨胀与长周期警告");
        await page.locator('[data-abpower-toggle="cupedEnabled"]').check();
        await page.locator('[data-abpower-corr="bh_fdr"]').click();
        await expect(page.getByTestId("abpower-diag")).toContainText("实验设计与假阳性门禁达标");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/M2-21C-AB实验功效与CUPED实验台.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-quant-validation-1",
      "quant",
      async () => {
        await page.locator('[data-quant-check="pitAligned"]').check();
        await page.locator('[data-quant-check="walkForward"]').check();
        await page.getByLabel("年化双边换手倍数").fill("30");
        await expect(page.getByTestId("quant-status-badge")).toContainText(
          "样本外稳健为正",
        );
      },
    ],
    [
      "public-course-alpha-factor-orthogonality-2",
      "quant-factor",
      async () => {
        await expect(page.getByTestId("qfactor-diag")).toContainText("风格偏科与共线警告");
        await page.locator('[data-qfactor-toggle="madWinsorize"]').check();
        await page.locator('[data-qfactor-toggle="industryCapNeutral"]').check();
        await page.locator('[data-qfactor-ortho="symmetric_lowdin"]').click();
        await page.locator('[data-qfactor-opt="shrunk_rp"]').click();
        await page.getByLabel("L1 换手成本惩罚").fill("25");
        await expect(page.getByTestId("qfactor-diag")).toContainText("纯净多因子组合达标");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/M2-21B-多因子中性化实验台.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
    [
      "public-course-valuation-research-1",
      "finance",
      async () => {
        await page.locator('[data-fin-mode="matched"]').click();
        await expect(page.getByTestId("fin-diag")).toContainText("9.3%");
      },
    ],
    [
      "public-course-financial-risk-3",
      "finance-risk",
      async () => {
        await expect(page.getByTestId("finrisk-diag")).toContainText("资本击穿警报");
        await page.locator('[data-finrisk-metric="fat_tail_es"]').click();
        await page.locator('[data-finrisk-toggle="shortGammaOptions"]').uncheck();
        await page.getByLabel("债券修正久期").fill("3.5");
        await expect(page.getByTestId("finrisk-diag")).toContainText("风险防线健康");
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: `${evidence}/M2-21A-金融风控压测台.png`,
          fullPage: true,
          animations: "disabled",
        });
      },
    ],
  ];

  for (const [unitId, kind, interact] of others) {
    await page.goto(`/learn/topics/${unitId}`);
    await expect(page.getByTestId(`flagship-lab-${kind}`)).toBeVisible();
    await interact();
    if (kind === "data") {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `${evidence}/04-data-did-reader-desktop.png`,
        fullPage: true,
        animations: "disabled",
      });
    }
    if (kind === "finance") {
      // Switch to dark mode and capture finance lab
      await page.getByRole("button", { name: /深色|浅色|切换主题/ }).click();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `${evidence}/05-finance-reader-dark.png`,
        fullPage: true,
        animations: "disabled",
      });
      await page.getByRole("button", { name: /深色|浅色|切换主题/ }).click();
    }
  }

  // 4. Mobile 390x844 zero-overflow check on Ontology reader + /courses
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/learn/topics/public-course-cross-system-identity-reconciliation-1",
  );
  await expect(page.getByTestId("flagship-lab-ontology")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${evidence}/06-ontology-reader-mobile-390.png`,
    fullPage: true,
    animations: "disabled",
  });

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
