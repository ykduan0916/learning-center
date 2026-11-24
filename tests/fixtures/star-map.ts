import type { Catalog, KnowledgePackage } from "../../src/lib/knowledge/schema";

export const fixtureId = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const themes = [
  [
    "人工智能",
    "实体与本体",
    "Agent 的上下文",
    "检索与证据",
    "多步任务评估",
    "工具边界",
    "语义建模",
  ],
  [
    "数据分析",
    "SQL 的分析粒度",
    "窗口函数",
    "指标与口径",
    "因果与相关",
    "实验设计",
    "数据质量",
  ],
  [
    "量化研究",
    "收益与交易成本",
    "样本外检验",
    "风险预算",
    "回测偏差",
    "因子暴露",
    "组合再平衡",
  ],
  [
    "客户与市场",
    "需求证据",
    "探索式访谈",
    "价值主张",
    "购买决策链",
    "销售预测",
    "客户细分",
  ],
  [
    "产品与设计",
    "问题定义",
    "体验研究",
    "信息架构",
    "产品实验",
    "交互反馈",
    "可访问性",
  ],
  [
    "商业与财务",
    "现金流",
    "单位经济模型",
    "经营杠杆",
    "资本成本",
    "情景分析",
    "财务报表关联",
  ],
  [
    "表达与创作",
    "视觉层级",
    "叙事结构",
    "证据与论点",
    "信息可视化",
    "编辑与取舍",
    "受众理解",
  ],
  [
    "学习与认知",
    "检索练习",
    "知识迁移",
    "认知负荷",
    "反馈与修正",
    "间隔复习",
    "元认知判断",
  ],
];
/** Synthetic-only fixture. It is never shipped as personal or public knowledge. */
export function starFixture(offset = 0): KnowledgePackage {
  const domains = themes.map((t, i) => ({
    id: fixtureId(offset + i + 1),
    title: t[0],
    description: "合成浏览器验收领域，不是正式课程。",
  }));
  const nodes = themes.flatMap((t, d) =>
    t.slice(1).map((title, i) => {
      const n = d * 6 + i;
      return {
        id: fixtureId(offset + 101 + n),
        domainId: domains[d].id,
        title,
        summary: `合成验收：${title}与${t[0]}中的联系。`,
        note: {
          id: fixtureId(offset + 301 + n),
          format: "markdown-math" as const,
          formatVersion: 1 as const,
          body:
            n % 3 === 0
              ? `## ${title}\n\n这是知识 ${n + 1} 的独立合成笔记。保存自己的理解，仍需另外检验学习成果。\n\n$$R_{net}=R_{gross}-C$$\n\n[查看参考说明](https://example.test/reference)`
              : "",
        },
        sources:
          n % 4 === 0
            ? [
                {
                  id: fixtureId(offset + 501 + n),
                  title: `${title}参考材料`,
                  url: "https://example.test/reference",
                  locator: "合成段落",
                  purpose: "检查来源入口与记录保留",
                },
              ]
            : [],
      };
    }),
  );
  let relationIndex = 0;
  const relations: KnowledgePackage["relations"] = [];
  for (let d = 0; d < 8; d++) {
    for (const [a, b, kind] of [
      [0, 1, "prerequisite"],
      [0, 2, "related"],
      [1, 3, "prerequisite"],
      [2, 3, "application"],
      [3, 4, "related"],
      [2, 5, "prerequisite"],
    ] as const)
      relations.push({
        id: fixtureId(offset + 701 + relationIndex++),
        fromId: nodes[d * 6 + a].id,
        toId: nodes[d * 6 + b].id,
        kind,
        reason: `合成依据：${nodes[d * 6 + a].title}与${nodes[d * 6 + b].title}的${kind === "prerequisite" ? "先修" : kind === "application" ? "应用" : "相关"}联系。`,
      });
    relations.push({
      id: fixtureId(offset + 701 + relationIndex++),
      fromId: nodes[d * 6 + 3].id,
      toId: nodes[((d + 1) % 8) * 6 + 2].id,
      kind: "related",
      reason: "跨领域的合成对照关系，不代表必须先学。",
    });
  }
  return {
    format: "learning-center/knowledge",
    version: 1,
    exportedAt: "2026-11-09T00:00:00.000Z",
    domains,
    nodes,
    relations,
  };
}
export function fixtureCatalog(data = starFixture()): Catalog {
  return {
    domains: data.domains.map((d) => ({ ...d, revision: 1 })),
    nodes: data.nodes.map((n) => ({
      id: n.id,
      domainId: n.domainId,
      title: n.title,
      summary: n.summary,
      revision: 1,
      updatedAt: data.exportedAt,
      sourceCount: n.sources.length,
      noteLength: n.note.body.length,
      originLessonId: null,
      relationCount: data.relations.filter(
        (r) => r.fromId === n.id || r.toId === n.id,
      ).length,
    })),
    relations: data.relations,
  };
}
