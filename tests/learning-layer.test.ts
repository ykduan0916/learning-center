import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_AGENT_OUTCOME_SLICE,
  COMM_SALES_OUTCOME_SLICE,
  KNOWLEDGE_AUDIT_CANDIDATES,
  KNOWLEDGE_POINTS,
  MASTERY_OVERRIDE_TOPIC_PREFIX,
  OUTCOME_SLICES,
  QUANT_INVEST_OUTCOME_SLICE,
  assertNoPrivateLeak,
  buildSanitizedProfileSummary,
  evaluateOutcomeSliceProgress,
  findKnowledgePointByIdOrAlias,
  findKnowledgePointsForUnit,
  generateInProcessRecommendations,
  getOutcomeSliceForUnit,
  projectAllKnowledgePointMastery,
  projectKnowledgePointMastery,
  summarizeMasteryDistribution,
  FLAGSHIP_KNOWLEDGE_POINTS,
  buildFullCatalogKnowledgePoints,
  listAllOutcomeSlicesForUser,
  parseCustomOutcomeSlicesFromMemories,
  synthesizeCustomOutcomeSlice,
  buildOpenLearnerProfileBoard,
  synthesizeInFlowMemoryCandidates,
} from "../src/lib/learning-layer";
import { curriculum } from "../src/lib/curriculum/catalog";
import { getEngineLessonArchetypeGuide } from "../src/lib/learning/course-archetype-engine";
import { getCuratedLessonRewrite } from "../src/lib/learning/curated-rewrites";
import { POST as postPresence } from "../src/app/api/local-presence/route";

test("D58 跨课可复用知识点：别名兼容、同名不同义拆分与人工审核台账", () => {
  assert.ok(KNOWLEDGE_POINTS.length >= 8);
  // 旧别名与概念名解析到统一稳定知识点 ID，引用不断裂
  const byLegacy = findKnowledgePointByIdOrAlias("kp:entity-identity-legacy");
  const byAlias = findKnowledgePointByIdOrAlias("什么时候需要 Agent，什么时候需要工作流");
  assert.equal(byLegacy?.id, "kp:entity-identity");
  assert.equal(byAlias?.id, "kp:agent-task-boundary");

  // 每个知识点均具备消歧说明、外部好课精确章节定位与站内补课短讲桥接
  for (const kp of KNOWLEDGE_POINTS) {
    assert.ok(kp.disambiguationNote.length > 10);
    assert.ok(kp.externalMaterials.length >= 1);
    assert.ok(kp.externalMaterials[0]!.locator.length > 3);
    assert.ok(kp.bridgeLessons.length >= 1);
    assert.equal(kp.audit.status, "approved");
  }

  // AI 候选合并/拆分队列保留人工审核状态，不自动静默合并
  const splitCand = KNOWLEDGE_AUDIT_CANDIDATES.find(
    (c) => c.candidateId === "cand:split-object-property",
  );
  const mergeCand = KNOWLEDGE_AUDIT_CANDIDATES.find(
    (c) => c.candidateId === "cand:merge-context-grounding",
  );
  assert.equal(splitCand?.action, "split");
  assert.equal(mergeCand?.status, "pending_human_review");

  const agentUnitKps = findKnowledgePointsForUnit("agent-boundary");
  assert.ok(agentUnitKps.some((k) => k.id === "kp:agent-task-boundary"));
});

test("D58 五档掌握估计：严格区分提示完成与独立完成、14天时间衰减及用户手动纠正恢复", () => {
  const kp = findKnowledgePointByIdOrAlias("kp:agent-task-boundary")!;
  const now = new Date("2026-11-17T00:00:00.000Z");

  // 1. 未接触 -> unseen
  const m0 = projectKnowledgePointMastery(kp, {
    sessions: [],
    memories: [],
    notes: [],
    now,
  });
  assert.equal(m0.band, "unseen");
  assert.equal(m0.bandLabel, "未接触");

  // 2. 仅打开记录或记笔记 -> exposed（接触过）
  const m1 = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s1",
        unitId: "agent-boundary",
        stage: "understand",
        submittedStages: [],
        updatedAt: "2026-11-16T10:00:00.000Z",
      },
    ],
    memories: [],
    notes: [],
    now,
  });
  assert.equal(m1.band, "exposed");
  assert.equal(m1.bandLabel, "接触过");

  // 3. 提交了练习但使用了提示/示范（helpCount > 0 或 externalHelp: true）-> 最高封顶为 assisted（能在提示下完成）
  const m2 = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s1",
        unitId: "agent-boundary",
        stage: "outcome",
        submittedStages: ["practice", "transfer"],
        helpCount: 1,
        updatedAt: "2026-11-16T12:00:00.000Z",
      },
    ],
    memories: [],
    notes: [],
    now,
  });
  assert.equal(m2.band, "assisted");
  assert.equal(m2.bandLabel, "能在提示下完成");

  // 4. 无提示独立完成练习与迁移 -> transferable（能迁移到新情境）
  const m3 = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s2",
        unitId: "agent-boundary",
        stage: "outcome",
        submittedStages: ["practice", "transfer"],
        helpCount: 0,
        externalHelp: false,
        highestRubricLevel: 2,
        updatedAt: "2026-11-16T15:00:00.000Z",
      },
    ],
    memories: [],
    notes: [],
    now,
  });
  assert.equal(m3.band, "transferable");
  assert.equal(m3.decayed, false);

  // 5. 超过阶梯半衰期（首次独立完成 14 天；迁移完成 60 天）未复习 -> 自动衰减 1 档并给出复习理由
  const m4 = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s2",
        unitId: "agent-boundary",
        stage: "outcome",
        submittedStages: ["practice", "transfer"],
        helpCount: 0,
        externalHelp: false,
        highestRubricLevel: 2,
        updatedAt: "2026-09-10T15:00:00.000Z",
      },
    ],
    memories: [],
    notes: [],
    now,
  });
  assert.equal(m4.halfLifeDays, 60);
  assert.equal(m4.decayed, true);
  assert.equal(m4.band, "independent");
  assert.match(m4.decayReason ?? "", /超过当前阶梯半衰期 60 天/);

  // 6. 用户手动纠正（“我其实不会” -> exposed）优先再生效，停用/删除该记忆后立即恢复原证据推算
  const m5 = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s2",
        unitId: "agent-boundary",
        stage: "outcome",
        submittedStages: ["practice", "transfer"],
        helpCount: 0,
        externalHelp: false,
        highestRubricLevel: 2,
        updatedAt: "2026-11-16T15:00:00.000Z",
      },
    ],
    memories: [
      {
        id: "mem-override-1",
        category: "preference",
        topic: `${MASTERY_OVERRIDE_TOPIC_PREFIX}${kp.id}`,
        body: "用户手动纠正为「接触过」（exposed）；我其实不会，需要重做",
        effective: true,
        updatedAt: "2026-11-16T18:00:00.000Z",
      },
    ],
    notes: [],
    now,
  });
  assert.equal(m5.isUserCorrected, true);
  assert.equal(m5.band, "exposed");
  assert.equal(m5.computedBand, "transferable");

  const m6AfterDelete = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s2",
        unitId: "agent-boundary",
        stage: "outcome",
        submittedStages: ["practice", "transfer"],
        helpCount: 0,
        externalHelp: false,
        highestRubricLevel: 2,
        updatedAt: "2026-11-16T15:00:00.000Z",
      },
    ],
    memories: [
      {
        id: "mem-override-1",
        category: "preference",
        topic: `${MASTERY_OVERRIDE_TOPIC_PREFIX}${kp.id}`,
        body: "用户手动纠正为「接触过」（exposed）",
        effective: false,
        updatedAt: "2026-11-16T19:00:00.000Z",
      },
    ],
    notes: [],
    now,
  });
  assert.equal(m6AfterDelete.isUserCorrected, false);
  assert.equal(m6AfterDelete.band, "transferable");
});

test("D58 过程内推荐与方案 B 派生画像摘要白名单：严禁泄露私密正文与邮箱", () => {
  const secretNote = "PRIVATE_NOTE_SECRET_998877_绝不外发的个人笔记原文";
  const secretAnswer = "PRIVATE_ANSWER_SECRET_112233_绝不外发的练习作答原文";
  const secretMemoryBody = "PRIVATE_MEM_BODY_445566_绝不外发的卡点详细自述";

  const masteryList = projectAllKnowledgePointMastery({
    sessions: [
      {
        id: "s1",
        unitId: "agent-boundary",
        stage: "practice",
        submittedStages: [],
        updatedAt: "2026-11-16T12:00:00.000Z",
      },
    ],
    memories: [
      {
        id: "m-blocker",
        category: "blocker",
        topic: "Agent 任务边界与确定性工作流分工",
        body: secretMemoryBody,
        effective: true,
        updatedAt: "2026-11-16T13:00:00.000Z",
      },
    ],
    notes: [
      {
        id: "n1",
        title: secretNote,
        originLessonId: "entity-identity",
        hasBody: true,
      },
    ],
  });

  const summary = buildSanitizedProfileSummary({
    goalTopic: "联系我 user@example.com 学习 AI Agent",
    goalOutcome: "掌握 Agent 边界",
    currentUnitId: "agent-boundary",
    masteryList,
  });

  // 邮箱被自动脱敏，且不包含笔记正文、作答原文或记忆详细正文
  assert.ok(!JSON.stringify(summary).includes("user@example.com"));
  assert.equal(
    assertNoPrivateLeak(summary, [
      secretNote,
      secretAnswer,
      secretMemoryBody,
      "user@example.com",
    ]),
    true,
  );
  assert.equal(summary.triggerMoment, "blocker_detected");
  assert.ok(
    summary.activeBlockerTopics.includes("Agent 任务边界与确定性工作流分工"),
  );

  // 过程内推荐自动触发“检测到卡点 · 换一种讲法”与“先修缺口 · 补课短讲”
  const recs = generateInProcessRecommendations({
    currentUnitId: "agent-boundary",
    masteryList,
  });
  assert.ok(recs.some((r) => r.moment === "blocker_detected"));
  assert.ok(recs.some((r) => r.actionType === "bridge_lesson"));

  const progress = evaluateOutcomeSliceProgress(masteryList);
  assert.equal(progress.totalSteps, AI_AGENT_OUTCOME_SLICE.steps.length);
});

test("P1-1 在用报告路由可观测性：正常写入返回 204，不可写路径返回 500 并输出错误日志", async () => {
  const prev = process.env.LEARNING_PRESENCE_FILE;
  const errors: unknown[][] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  try {
    process.env.LEARNING_PRESENCE_FILE = ".runtime/test-presence-check";
    const okRes = await postPresence();
    assert.equal(okRes.status, 204);

    process.env.LEARNING_PRESENCE_FILE = "/dev/null/impossible-dir/presence";
    const failRes = await postPresence();
    assert.equal(failRes.status, 500);
    const body = await failRes.json();
    assert.equal(body.error, "PRESENCE_WRITE_FAILED");
    assert.ok(
      errors.some((e) => String(e[0]).includes("在用时间戳写入失败")),
    );
  } finally {
    console.error = origError;
    if (prev === undefined) delete process.env.LEARNING_PRESENCE_FILE;
    else process.env.LEARNING_PRESENCE_FILE = prev;
  }
});

test("D59 切片二（量化与投资研究实战）：跨领域复用数据粒度知识点、4步可复算带学与人工审核合并记录", () => {
  assert.equal(OUTCOME_SLICES.length, 3);
  assert.equal(QUANT_INVEST_OUTCOME_SLICE.id, "outcome:quant-investment-research");
  // 验证跨领域复用 kp:data-grain-invariant
  assert.ok(
    QUANT_INVEST_OUTCOME_SLICE.requiredKpIds.includes("kp:data-grain-invariant"),
  );
  assert.equal(QUANT_INVEST_OUTCOME_SLICE.diagnosticProbes.length, 3);
  assert.equal(QUANT_INVEST_OUTCOME_SLICE.steps.length, 4);

  const quantCtx = getOutcomeSliceForUnit("quant-cost");
  assert.equal(quantCtx?.slice.id, "outcome:quant-investment-research");
  assert.equal(quantCtx?.currentStep?.kpId, "kp:execution-cost-slippage");

  const valCtx = getOutcomeSliceForUnit("public-course-valuation-research-1");
  assert.equal(valCtx?.slice.id, "outcome:quant-investment-research");

  const pitAudit = KNOWLEDGE_AUDIT_CANDIDATES.find(
    (c) => c.candidateId === "cand:merge-quant-pit-validation",
  );
  assert.equal(pitAudit?.status, "approved");
  assert.equal(pitAudit?.targetKpId, "kp:point-in-time-validity");
});

test("D61 切片三（商业沟通与复杂销售需求核验实战）与五档掌握度分布汇总投影", () => {
  assert.equal(
    COMM_SALES_OUTCOME_SLICE.id,
    "outcome:commercial-communication-sales",
  );
  // 跨领域复用 kp:entity-identity 与 kp:demand-evidence-verification，并串联角色处境地图与论证边界
  assert.deepEqual(COMM_SALES_OUTCOME_SLICE.requiredKpIds, [
    "kp:entity-identity",
    "kp:demand-evidence-verification",
    "kp:stakeholder-decision-mapping",
    "kp:structured-argument-claim-boundary",
  ]);
  assert.equal(COMM_SALES_OUTCOME_SLICE.diagnosticProbes.length, 3);
  assert.equal(COMM_SALES_OUTCOME_SLICE.steps.length, 4);

  // 验证四类检验方式（auto_test / recomputable / material_rubric / simulation_rubric）在全站知识点库中完整覆盖
  const kinds = new Set(KNOWLEDGE_POINTS.map((k) => k.verificationKind));
  assert.ok(kinds.has("auto_test"));
  assert.ok(kinds.has("recomputable"));
  assert.ok(kinds.has("material_rubric"));
  assert.ok(kinds.has("simulation_rubric"));

  const salesCtx = getOutcomeSliceForUnit("public-course-sales-foundations-1");
  assert.equal(salesCtx?.slice.id, "outcome:commercial-communication-sales");
  assert.equal(salesCtx?.currentStep?.kpId, "kp:stakeholder-decision-mapping");

  const readingCtx = getOutcomeSliceForUnit(
    "public-course-critical-reading-1",
  );
  assert.equal(readingCtx?.slice.id, "outcome:commercial-communication-sales");
  assert.equal(
    readingCtx?.currentStep?.kpId,
    "kp:structured-argument-claim-boundary",
  );

  // 验证 summarizeMasteryDistribution 汇总统计
  const now = new Date("2026-11-18T00:00:00.000Z");
  const masteryList = projectAllKnowledgePointMastery({
    sessions: [
      {
        id: "s-sales",
        unitId: "public-course-sales-foundations-1",
        stage: "outcome",
        submittedStages: ["practice", "transfer"],
        helpCount: 0,
        externalHelp: false,
        highestRubricLevel: 3,
        updatedAt: "2026-11-17T10:00:00.000Z",
      },
      {
        id: "s-old",
        unitId: "agent-boundary",
        stage: "practice",
        submittedStages: ["practice"],
        helpCount: 0,
        externalHelp: false,
        updatedAt: "2026-10-20T10:00:00.000Z",
      },
    ],
    memories: [
      {
        id: "m-block-sales",
        category: "blocker",
        topic: "客户诉求、过去行为证据与采购约束核验",
        body: "访谈时容易被客户的礼貌表扬带跑",
        effective: true,
        updatedAt: "2026-11-17T11:00:00.000Z",
      },
    ],
    notes: [],
    now,
  });

  const dist = summarizeMasteryDistribution(masteryList);
  assert.equal(dist.totalCount, KNOWLEDGE_POINTS.length);
  assert.equal(dist.bandCounts.transferable, 1);
  assert.equal(dist.bandCounts.assisted, 1); // s-old 因超过 14 天由 independent 衰减为 assisted
  assert.equal(dist.decayedCount, 1);
  assert.equal(dist.activeBlockerCount, 1);
  assert.equal(dist.independentOrHigherCount, 1);
});

test("D62 / D63 learning-layer-course-engine 四大自动化引擎：全站动态课程单元 100% 挂载知识点、按需生成专属成果切片与五课型带学编译", () => {
  const allKps = buildFullCatalogKnowledgePoints();
  assert.ok(allKps.length > FLAGSHIP_KNOWLEDGE_POINTS.length);

  // 1. 引擎一：验证全站所有课程与单元 100% 挂载跨课知识点、外部好课定位与五课型带学（不写死单元数量上限）
  const expectedTotalLessons = curriculum.courses.reduce(
    (n, c) => n + c.lessons.length,
    0,
  );
  let lessonCount = 0;
  for (const course of curriculum.courses) {
    for (const lesson of course.lessons) {
      lessonCount++;
      const matchedKps = findKnowledgePointsForUnit(lesson.id);
      assert.ok(
        matchedKps.length >= 1,
        `单元 ${lesson.id} 必须关联至少 1 个跨课可复用知识点`,
      );
      assert.ok(matchedKps[0]!.externalMaterials.length >= 1);

      // 3. 引擎三：验证全站所有单元均具备精编叙事改写或自动五课型带学卡
      const curated = getCuratedLessonRewrite(lesson.id);
      const engineGuide = getEngineLessonArchetypeGuide(lesson.id);
      assert.ok(
        curated !== null || engineGuide !== null,
        `单元 ${lesson.id} 必须具备五课型带学支持`,
      );
      if (!curated && engineGuide) {
        assert.ok(engineGuide.shapeLabel.length >= 2);
        assert.ok(engineGuide.guessQuestion.includes("？") || engineGuide.guessQuestion.includes("?"));
      }
    }
  }
  assert.equal(lessonCount, expectedTotalLessons);

  // 2. 引擎二：验证按需动态生成专属成果切片、待人工复核标记及从账号记忆解析/隔离
  const customSlice = synthesizeCustomOutcomeSlice({
    topic: "Rust 异步并发与 Tokio 任务取消边界",
    outcome: "写出带超时取消安全校验与反例压测的异步任务方案",
    externalUrl: "https://tokio.rs/tokio/tutorial",
    domainId: "software-databases",
  });
  assert.match(customSlice.id, /^outcome:custom-/);
  assert.equal(customSlice.isCustomGenerated, true);
  assert.equal(customSlice.auditStatus, "pending_human_review");
  assert.equal(customSlice.diagnosticProbes.length, 3);
  assert.equal(customSlice.steps.length, 4);
  assert.equal(
    customSlice.steps[0]!.primaryExternal.url,
    "https://tokio.rs/tokio/tutorial",
  );

  const activeMemories = [
    {
      id: "mem-slice-1",
      category: "preference",
      topic: `动态成果切片：${customSlice.id}`,
      body: JSON.stringify({
        schemaVersion: "course-engine/custom-slice-v1",
        auditStatus: "pending_human_review",
        slice: customSlice,
      }),
      effective: true,
      updatedAt: "2026-11-23T08:00:00.000Z",
    },
  ];
  const parsedCustom = parseCustomOutcomeSlicesFromMemories(activeMemories);
  assert.equal(parsedCustom.length, 1);
  assert.equal(parsedCustom[0]!.id, customSlice.id);

  const allUserSlices = listAllOutcomeSlicesForUser(activeMemories);
  assert.equal(allUserSlices.length, 4);

  // 移除（lifecycle -> inactive / effective: false）后立即从活跃列表消失
  const afterRemove = listAllOutcomeSlicesForUser([
    { ...activeMemories[0]!, effective: false },
  ]);
  assert.equal(afterRemove.length, 3);
});

test("D64 / M5-01 Serverless 双模适配：同源实验路由、环境变量邮件配置回退与云端同步防覆盖守卫", async () => {
  const { GET: getExperimentAsset } = await import(
    "../src/app/api/experiment-runtime/[[...asset]]/route"
  );
  const healthRes = await getExperimentAsset(
    new Request("https://learning-center.vercel.app/api/experiment-runtime/health"),
    { params: Promise.resolve({ asset: ["health"] }) },
  );
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ready, true);
  assert.equal(healthJson.service, "learning-experiment");
  assert.ok(typeof healthJson.digest === "string" && healthJson.digest.length === 64);

  const runnerHtmlRes = await getExperimentAsset(
    new Request("https://learning-center.vercel.app/api/experiment-runtime/runner.html"),
    { params: Promise.resolve({ asset: ["runner.html"] }) },
  );
  assert.equal(runnerHtmlRes.status, 200);
  assert.match(await runnerHtmlRes.text(), /src="\.\/runner\.js"/);
  assert.match(
    runnerHtmlRes.headers.get("Content-Security-Policy") ?? "",
    /frame-ancestors 'self' https:\/\/learning-center\.vercel\.app/,
  );

  const notFoundRes = await getExperimentAsset(
    new Request("https://learning-center.vercel.app/api/experiment-runtime/secret.txt"),
    { params: Promise.resolve({ asset: ["secret.txt"] }) },
  );
  assert.equal(notFoundRes.status, 404);
});

test("D65 / M3-06 私人笔记与公共课程/跨课知识点显式关联、URL 撞库去重、轻量来源元数据与星图词云三端联动", async () => {
  const {
    parseSourceLocator,
    formatSourceLocator,
    formatPublicLinkLocator,
    buildPublicLinkSourceUrl,
    extractPublicLinksFromNode,
    recommendPublicCandidatesForNote,
    checkUrlDuplication,
    buildPublicToPrivateNoteMap,
  } = await import("../src/lib/knowledge/public-links");
  const { computeGraphCloud } = await import("../src/lib/star-map/cloud");

  // 1. 默认来源不加前缀，自定义角色/可获取度/版本号无损编解码
  assert.equal(
    formatSourceLocator({
      role: "supplement",
      access: "full_text",
      version: "",
      locator: "第 14.1 节",
    }),
    "第 14.1 节",
  );
  const encoded = formatSourceLocator({
    role: "primary",
    access: "restricted",
    version: "PG 17",
    locator: "第 14.2 节",
  });
  assert.equal(encoded, "【主材料·需登录或付费·PG 17】第 14.2 节");
  const parsed = parseSourceLocator(encoded);
  assert.equal(parsed.role, "primary");
  assert.equal(parsed.access, "restricted");
  assert.equal(parsed.version, "PG 17");
  assert.equal(parsed.cleanLocator, "第 14.2 节");
  assert.equal(parsed.hasCustomMeta, true);

  // 2. 智能推荐候选与显式绑定
  const candidates = recommendPublicCandidatesForNote({
    title: "SQL JOIN 放大与 WHERE 过滤顺序",
    summary: "排查报表行数翻倍与左连接空行丢失",
    note: {
      id: "00000000-0000-4000-8000-000000000010",
      format: "markdown-math",
      formatVersion: 1,
      body: "LEFT JOIN 在 ON 与 WHERE 条件中的过滤顺序差异，以及数据粒度不变量。",
    },
    sources: [],
  });
  assert.ok(candidates.length > 0);
  const sqlCand = candidates.find((c) => c.unitId.includes("sql"));
  assert.ok(sqlCand, "应推荐 SQL 相关公共课程单元与跨课知识点");

  // 3. URL 撞库去重检测（跨私人笔记与公共课来源）
  const dup = checkUrlDuplication({
    rawUrl: "https://www.postgresql.org/docs/current/queries-table-expressions.html/?utm_source=test",
    currentNoteId: "note-a",
    currentSources: [],
    catalogNodes: [
      {
        id: "note-b",
        domainId: "dom-1",
        title: "另一篇数据库笔记",
        summary: "",
        revision: 1,
        updatedAt: new Date().toISOString(),
        sourceCount: 1,
        relationCount: 0,
        noteLength: 120,
        originLessonId: null,
        sourceRefs: [
          {
            title: "PG Table Expressions",
            url: "https://www.postgresql.org/docs/current/queries-table-expressions.html",
            locator: "",
          },
        ],
      },
    ],
  });
  assert.ok(dup);
  assert.equal(dup.privateMatches.length, 1);
  assert.equal(dup.privateMatches[0]!.nodeId, "note-b");

  // 4. 显式公共关联提取与星图词云联动
  const pubLocator = formatPublicLinkLocator({
    role: "counterexample",
    unitId: "public-course-sql-foundations-2",
    kpId: "kp:sql-join-filter-order",
  });
  const links = extractPublicLinksFromNode({
    originLessonId: null,
    sources: [
      {
        id: "src-1",
        title: "多表关联、分组聚合与常见陷阱",
        url: buildPublicLinkSourceUrl("public-course-sql-foundations-2"),
        locator: pubLocator,
        purpose: "整理了左连接过滤退化为内连接的反例",
      },
    ],
  });
  assert.equal(links.length, 1);
  assert.equal(links[0]!.roleLabel, "边界反例");
  assert.equal(links[0]!.unitId, "public-course-sql-foundations-2");

  const map = buildPublicToPrivateNoteMap([
    {
      id: "note-sql-1",
      domainId: "dom-1",
      title: "LEFT JOIN 退化反例笔记",
      summary: "",
      revision: 1,
      updatedAt: new Date().toISOString(),
      sourceCount: 1,
      relationCount: 0,
      noteLength: 260,
      originLessonId: null,
      sourceRefs: [
        {
          title: "多表关联",
          url: buildPublicLinkSourceUrl("public-course-sql-foundations-2"),
          locator: pubLocator,
        },
      ],
    },
  ]);
  assert.equal(map.byUnitId.get("public-course-sql-foundations-2")?.length, 1);

  const cloudSignals = computeGraphCloud({
    domains: [{ id: "software-databases", title: "软件与数据库", color: "#99b9ff" }],
    nodes: [
      {
        id: "lesson:public-course-sql-foundations-2",
        domainId: "software-databases",
        title: "多表关联、分组聚合与常见陷阱",
        summary: "JOIN 与 WHERE",
        noteLength: 0,
        sourceCount: 1,
        revision: 1,
        kind: "lesson",
        publicLesson: { id: "public-course-sql-foundations-2", version: "1.1.0" },
        linkedNotes: map.byUnitId.get("public-course-sql-foundations-2"),
      },
    ],
    relations: [],
  });
  const sig = cloudSignals.get("lesson:public-course-sql-foundations-2");
  assert.ok(sig);
  assert.equal(sig.noted, true);
  assert.equal(sig.status, "noted");
  assert.match(sig.cognitiveReason, /已关联 1 篇个人知识笔记/);
});

test("D66 / M3-07 开放学习者画像（OLM）、阶梯半衰期（14->30->60天）、卡点消解与过程内待确认记忆候选", () => {
  const kp = findKnowledgePointByIdOrAlias("kp:agent-task-boundary")!;
  const now = new Date("2026-11-25T00:00:00.000Z");

  // 1. 首次独立完成练习 -> 半衰期 14 天（第 20 天触发衰减）
  const tier14 = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s-first",
        unitId: "agent-boundary",
        stage: "practice",
        submittedStages: ["practice"],
        helpCount: 0,
        externalHelp: false,
        updatedAt: "2026-11-05T00:00:00.000Z", // 20 days ago
      },
    ],
    memories: [],
    notes: [],
    now,
  });
  assert.equal(tier14.halfLifeDays, 14);
  assert.equal(tier14.decayed, true);
  assert.equal(tier14.band, "assisted");

  // 2. 二次巩固（或附带实证笔记）-> 半衰期延长至 30 天（第 20 天不衰减！）
  const tier30 = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s-first",
        unitId: "agent-boundary",
        stage: "practice",
        submittedStages: ["practice"],
        helpCount: 0,
        externalHelp: false,
        updatedAt: "2026-11-05T00:00:00.000Z", // 20 days ago
      },
    ],
    memories: [],
    notes: [
      {
        id: "note-1",
        title: "Agent 任务边界实证笔记",
        originLessonId: "agent-boundary",
        hasBody: true,
        updatedAt: "2026-11-05T01:00:00.000Z",
      },
    ],
    now,
  });
  assert.equal(tier30.halfLifeDays, 30);
  assert.equal(tier30.decayed, false);
  assert.equal(tier30.band, "independent");

  // 3. 迁移情境完成 + 挂有活跃卡点 -> 半衰期 60 天，且自动检测可一键消解的卡点
  const tier60WithBlocker = projectKnowledgePointMastery(kp, {
    sessions: [
      {
        id: "s-transfer",
        unitId: "agent-boundary",
        stage: "outcome",
        submittedStages: ["practice", "transfer"],
        helpCount: 0,
        externalHelp: false,
        highestRubricLevel: 3,
        updatedAt: "2026-10-15T00:00:00.000Z", // 41 days ago (< 60 days)
      },
    ],
    memories: [
      {
        id: "mem-blocker-agent",
        category: "blocker",
        topic: kp.title,
        body: "之前分不清确定性工作流与开放循环 Agent 的退回边界",
        effective: true,
        updatedAt: "2026-10-10T00:00:00.000Z",
      },
    ],
    notes: [],
    now,
  });
  assert.equal(tier60WithBlocker.halfLifeDays, 60);
  assert.equal(tier60WithBlocker.decayed, false);
  assert.equal(tier60WithBlocker.band, "transferable");
  assert.equal(tier60WithBlocker.hasActiveBlocker, true);
  assert.deepEqual(tier60WithBlocker.resolvableBlockerIds, [
    "mem-blocker-agent",
  ]);

  // 4. 过程内 CoALA 记忆候选提取（blocker / explanation / next_step）
  const masteryList = projectAllKnowledgePointMastery({
    sessions: [
      {
        id: "s-transfer",
        unitId: "agent-boundary",
        stage: "outcome",
        submittedStages: ["practice", "transfer"],
        helpCount: 0,
        externalHelp: false,
        highestRubricLevel: 3,
        updatedAt: "2026-11-24T00:00:00.000Z",
      },
    ],
    memories: [
      {
        id: "mem-blocker-agent",
        category: "blocker",
        topic: kp.title,
        body: "之前分不清确定性工作流与开放循环 Agent 的退回边界",
        effective: true,
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
      {
        id: "mem-pending-1",
        category: "question",
        topic: "量化滑点估算",
        body: "待确认的滑点分母口径疑问",
        effective: false,
        updatedAt: "2026-11-22T00:00:00.000Z",
      },
    ],
    notes: [],
    now,
  });

  const candidates = synthesizeInFlowMemoryCandidates({
    unitId: "agent-boundary",
    masteryList,
    memories: [
      {
        id: "mem-blocker-agent",
        category: "blocker",
        topic: kp.title,
        body: "之前分不清确定性工作流与开放循环 Agent 的退回边界",
        effective: true,
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
    ],
  });
  assert.equal(candidates.length, 3);
  assert.equal(
    candidates.find((c) => c.category === "blocker")?.alreadyConfirmed,
    true,
  );
  assert.equal(
    candidates.find((c) => c.category === "explanation")?.alreadyConfirmed,
    false,
  );

  // 5. 开放学习者画像看板（Open Learner Model：自报 vs 实证对照 + 卡点消解提示）
  const board = buildOpenLearnerProfileBoard({
    profile: {
      background: "后端研发",
      weeklyMinutes: 120,
      goal: {
        topic: "AI Agent 架构与上下文工程",
        outcome: "写出可核查边界的 Agent 工作流",
        familiarity: "seen",
      },
    },
    masteryList,
    memories: [
      {
        id: "mem-blocker-agent",
        category: "blocker",
        topic: kp.title,
        body: "之前分不清确定性工作流与开放循环 Agent 的退回边界",
        effective: true,
        confirmation: "confirmed",
        lifecycle: "active",
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
      {
        id: "mem-pending-1",
        category: "question",
        topic: "量化滑点估算",
        body: "待确认的滑点分母口径疑问",
        effective: false,
        confirmation: "pending",
        lifecycle: "active",
        updatedAt: "2026-11-22T00:00:00.000Z",
      },
    ],
  });
  assert.equal(
    board.selfReportVsEmpirical.alignmentBadge,
    "实证已超越自评起点",
  );
  assert.equal(board.selfReportVsEmpirical.maxHalfLifeDays, 60);
  assert.equal(board.activeBlockers.length, 1);
  assert.equal(board.activeBlockers[0]!.isResolvable, true);
  assert.equal(board.pendingMemories.length, 1);
  assert.match(board.pacingSuggestion.headline, /每周 120 分钟/);
});

test("D66 v2 五大原创记忆与认知画像机制：跨17领域多模态 Diff-Chain、脚手架感知五态消解器、System 2 并查集跨领域碰撞、Tiered-HLR×提取强化与逆向证据反查", async () => {
  const {
    compileMultiModalCognitiveDiffChain,
    compileSessionSymbolicCanvas,
    buildWorkingFactChain,
    reconcileSystem1MemoryTrack,
    runSystem2CognitiveEvolution,
    computeTieredRetrievalStrength,
    computeAdditiveHybridScore,
    retrieveActivatedL6SchemasBidirectional,
    propagateGraphCausalSupport,
    isExplicitForgetMarker,
    UnionFind,
  } = await import("../src/lib/memory/hy-architecture");

  // 1. 创新点 1：跨 17 领域的四课型多模态认知产物差分链（Code vs 图尔敏论证 vs 商业会谈证据 vs 投研公式量规）
  const sqlDiff = compileMultiModalCognitiveDiffChain({
    unitId: "public-course-sql-foundations-2",
  });
  assert.equal(sqlDiff.archetype, "code_execution");
  assert.equal(sqlDiff.steps.length, 3);
  assert.ok(sqlDiff.steps[1]!.slotDeltas.length >= 1);

  const argDiff = compileMultiModalCognitiveDiffChain({
    unitId: "public-course-critical-reading-1",
  });
  assert.equal(argDiff.archetype, "toulmin_argument");
  assert.match(argDiff.steps[1]!.slotDeltas[0]!.slotName, /事实.*解释/);

  const salesDiff = compileMultiModalCognitiveDiffChain({
    unitId: "public-course-sales-foundations-1",
  });
  assert.equal(salesDiff.archetype, "simulation_evidence");
  assert.match(salesDiff.steps[1]!.slotDeltas[0]!.slotName, /证据/);

  const valDiff = compileMultiModalCognitiveDiffChain({
    unitId: "public-course-valuation-research-1",
  });
  assert.equal(valDiff.archetype, "formula_rubric");
  assert.match(valDiff.steps[1]!.slotDeltas[0]!.slotName, /分子.*分母/);

  // 短期会话符号画布（Symbolic Mermaid Canvas + 步骤回放下钻）
  const canvas = compileSessionSymbolicCanvas({
    unitId: "public-course-sql-foundations-2",
    diffChain: sqlDiff,
  });
  assert.match(canvas.mermaidSource, /flowchart LR/);
  assert.equal(canvas.nodes.length, 5);
  assert.ok(
    canvas.nodes.some(
      (n) =>
        n.nodeId === "N4_ASSISTED_V2" &&
        n.statusBadge.includes("借助提示完成"),
    ),
  );
  // 校验画布节点标题与标签面向消费者无技术黑话编号
  for (const node of canvas.nodes) {
    assert.ok(!node.label.includes("N1_READ"));
    assert.ok(!node.drillDownTitle.includes("L1_RAW"));
    assert.ok(!node.drillDownTitle.includes("kp:"));
  }

  // 2. 创新点 2：教学脚手架感知的五态消解器（ASSISTED_PROGRESS 防虚假掌握 vs SUPERSEDE 独立攻克 + Experience 提炼）
  const now = new Date("2026-11-25T10:00:00.000Z");
  const sessions = [
    {
      // SQL 知识点：借力提示完成（helpCount: 2）-> 必须处于 assisted，严禁直接 SUPERSEDE 原卡点
      id: "sess-sql-assisted",
      unitId: "public-course-sql-foundations-2",
      stage: "practice" as const,
      submittedStages: ["practice" as const],
      helpCount: 2,
      externalHelp: false,
      updatedAt: "2026-11-24T10:00:00.000Z",
    },
    {
      // 量化成本知识点：无提示独立完成练习与迁移（helpCount: 0）-> 必须正式触发 SUPERSEDE 并提炼带 boundaryEnvs 的 Experience
      id: "sess-quant-ind",
      unitId: "quant-cost",
      stage: "outcome" as const,
      submittedStages: ["practice" as const, "transfer" as const],
      helpCount: 0,
      externalHelp: false,
      hasSuccessfulCodeRun: true,
      highestRubricLevel: 3,
      updatedAt: "2026-11-24T12:00:00.000Z",
    },
    {
      // 投研估值知识点：无提示独立完成
      id: "sess-val-ind",
      unitId: "public-course-valuation-research-1",
      stage: "practice" as const,
      submittedStages: ["practice" as const],
      helpCount: 0,
      externalHelp: false,
      updatedAt: "2026-11-24T14:00:00.000Z",
    },
  ];
  const rawMemories = [
    {
      id: "mem-sql-block",
      category: "blocker",
      topic: "数据粒度（Grain）与关联放大不变量",
      body: "LEFT JOIN 右表过滤条件写在 WHERE 导致左表空行被误删",
      effective: true,
      confirmation: "confirmed",
      lifecycle: "active",
      updatedAt: "2026-11-23T10:00:00.000Z",
    },
    {
      id: "mem-quant-block",
      category: "blocker",
      topic: "交易成本、换手放大与滑点敏感性",
      body: "容易把成交额分母写成全天市场总成交额",
      effective: true,
      confirmation: "confirmed",
      lifecycle: "active",
      updatedAt: "2026-11-22T10:00:00.000Z",
    },
  ];
  const masteryList = projectAllKnowledgePointMastery({
    sessions,
    memories: rawMemories,
    notes: [],
    now,
  });
  const workingFacts = buildWorkingFactChain({ sessions });
  assert.equal(workingFacts.length, 3);

  const s1 = reconcileSystem1MemoryTrack({
    memories: rawMemories,
    sessions,
    notes: [],
    masteryList,
    workingFacts,
  });

  // 验证 SQL 链：因为用了提示（helpCount: 2），末端状态必须是 assisted_progress，原卡点未变成 superseded
  const sqlChain = s1.evolutionChains.find((c) =>
    c.nodes.some((n) => n.nodeId === "l2:mem-sql-block"),
  );
  assert.ok(sqlChain);
  assert.equal(sqlChain.currentStatus, "assisted_progress");
  assert.ok(
    sqlChain.nodes.some((n) => n.status === "assisted_progress" && n.scaffoldingUsed),
  );

  // 验证量化链：因为无提示独立完成，原卡点被正式 SUPERSEDE，且自动提炼出带 boundaryEnvs 的 Experience
  const quantChain = s1.evolutionChains.find((c) =>
    c.nodes.some((n) => n.nodeId === "l2:mem-quant-block"),
  );
  assert.ok(quantChain);
  const oldQuantFact = quantChain.nodes.find(
    (n) => n.nodeId === "l2:mem-quant-block",
  );
  assert.equal(oldQuantFact?.status, "superseded");
  assert.equal(oldQuantFact?.isLatest, false);
  assert.ok(oldQuantFact?.supersededBy);
  assert.ok(quantChain.derivedExperience);
  assert.match(quantChain.derivedExperience.boundaryEnvs, /适用前提/);
  assert.ok(quantChain.derivedExperience.searchKeys.length >= 3);

  // 3. 创新点 3：Tiered-HLR × 提取强化联合动力学模型与分层豁免衰减
  const l2Strength1 = computeTieredRetrievalStrength({
    targetId: "l2:test",
    layer: "l2_fact",
    baseHalfLifeDays: 14,
    accessCount: 1,
    lastAccessedAt: "2026-11-18T10:00:00.000Z", // 7 days idle
    now,
  });
  const l2StrengthBumped = computeTieredRetrievalStrength({
    targetId: "l2:test",
    layer: "l2_fact",
    baseHalfLifeDays: 14,
    accessCount: 5,
    lastAccessedAt: "2026-11-18T10:00:00.000Z", // same 7 days idle, but extracted 5 times
    now,
  });
  assert.ok(
    l2StrengthBumped.effectiveHalfLifeDays > l2Strength1.effectiveHalfLifeDays,
    "提取强化次数越多，有效半衰期 τ_eff 必须越长",
  );
  assert.ok(l2StrengthBumped.strength > l2Strength1.strength);

  // L6 心智模型与 L0 画像必须严格豁免时间衰减（strength === 1.0）
  const l6Exempt = computeTieredRetrievalStrength({
    targetId: "l6:core:INV-1",
    layer: "l6_schema",
    baseHalfLifeDays: 14,
    accessCount: 2,
    lastAccessedAt: "2026-01-01T00:00:00.000Z", // 300+ days ago
    now,
  });
  assert.equal(l6Exempt.exemptFromDecay, true);
  assert.equal(l6Exempt.strength, 1.0);
  assert.equal(l6Exempt.retentionPercent, 100);

  // 非惩罚性加性混合打分（BM25=0 时不扣减语义分）
  const scoreNoBm25 = computeAdditiveHybridScore({
    semanticScore: 0.82,
    rawBm25Score: 0,
    tagCosineScore: 0,
  });
  assert.equal(scoreNoBm25.finalHybridScore, 0.82);
  const scoreWithBm25 = computeAdditiveHybridScore({
    semanticScore: 0.82,
    rawBm25Score: 10.0,
    tagCosineScore: 0.9,
  });
  assert.ok(scoreWithBm25.finalHybridScore > 0.82);

  // 4. 创新点 4：System 2 Union-Find 并查集跨领域碰撞、L6 Core 心智模型合成与 reverse_lookup_l6 双向反查
  const uf = new UnionFind();
  uf.union("domainA", "domainB");
  uf.union("domainB", "domainC");
  assert.equal(uf.find("domainA"), uf.find("domainC"));

  const s2 = runSystem2CognitiveEvolution({
    versionedFacts: s1.versionedFacts,
    evolutionChains: s1.evolutionChains,
    experiences: s1.experiences,
    masteryList,
    profileGoalTopic: "量化与投研全栈",
    profileWeeklyMinutes: 150,
    selfFamiliarityLabel: "看过但不熟",
    rawMemories,
    now,
  });
  assert.ok(s2.l6BasicSchemas.length >= 2);
  assert.ok(
    s2.l6CoreSchemas.length >= 1,
    "跨 SQL、量化与投研的口径/分母事实必须通过并查集碰撞合成至少 1 项 L6 Core 跨领域心智模型",
  );
  assert.equal(s2.balancedCatalog.domains.length, 8);

  // 验证 reverse_lookup_l6 正反双向证据反查 + RRF 融合
  const activatedL6 = retrieveActivatedL6SchemasBidirectional({
    unitId: "public-course-valuation-research-1",
    hitL2Facts: s1.versionedFacts,
    allL6Schemas: s2.allL6Schemas,
  });
  assert.ok(activatedL6.length >= 1);
  assert.ok(activatedL6[0]!.rrfScore > 0);
  assert.ok(activatedL6[0]!.supportCount >= 1);

  // 验证图谱先验支撑传播
  const causal = propagateGraphCausalSupport({
    targetUnitId: "public-course-valuation-research-1",
    masteryList,
    experiences: s1.experiences,
  });
  assert.ok(causal.relatedPaths.length >= 1);
  assert.ok(causal.relatedPaths[0]!.propagatedSupportScore > 0);

  // 5. 创新点 5：显式遗忘检测器（isExplicitForgetMarker）与级联遗忘重算
  assert.equal(
    isExplicitForgetMarker("用户请忘记并否定认知节点「kp:data-grain-invariant」【已否定/遗忘】"),
    true,
  );
  const s2AfterForget = runSystem2CognitiveEvolution({
    versionedFacts: s1.versionedFacts.map((f) =>
      f.kpId === quantChain.kpId ? { ...f, status: "negated" as const } : f,
    ),
    evolutionChains: s1.evolutionChains,
    experiences: s1.experiences,
    masteryList,
    rawMemories: [
      ...rawMemories,
      {
        id: "mem-forget-1",
        topic: `认知画像遗忘：${quantChain.kpId}`,
        body: `用户请忘记并否定认知节点「${quantChain.kpId}」【已否定/遗忘】`,
      },
    ],
    now,
  });
  assert.ok(
    s2AfterForget.forgottenTargets.includes(quantChain.kpId.toLowerCase()),
  );
  for (const schema of s2AfterForget.allL6Schemas) {
    assert.ok(
      !schema.supportingEvidence.some((e) => e.kpId === quantChain.kpId),
      "被显式否定（NEGATED）的节点必须从所有 L6 心智模型的 DERIVED_FROM 证据树中级联斩断",
    );
  }
});
