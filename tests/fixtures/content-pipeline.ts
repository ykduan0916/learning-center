import type {
  GenerationContext,
  TeachingDraft,
} from "../../src/lib/content-pipeline/schema";
export const sampleBody = (revision = "初版") =>
  `<html><title>合成数据判断教学</title><nav>站点导航与广告</nav><main><h1 id="intro">先确认比较口径</h1><p>${"比较两个方案时，应先确认输入的时间、单位、覆盖范围和成本条件一致。只有在条件一致时才适合比较差异，结果不代表未来收益。".repeat(6)}</p><h2 id="example">合成例子 ${revision}</h2><p>${"方案甲给出100个样本，方案乙只提供20个样本。先核对两组样本如何选择、遗漏了什么，再决定是否能直接比较。".repeat(5)}</p><pre>SELECT category, count(*)\nFROM examples GROUP BY category;</pre><table><tr><th>方案</th><th>样本</th></tr><tr><td>甲</td><td>100</td></tr></table><math><semantics><mrow>x</mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math></main></html>`;
export function syntheticDraft(context: GenerationContext): TeachingDraft {
  const refs = context.blocks
    .filter((b) => b.kind === "paragraph")
    .slice(0, 2)
    .map((b) => b.id);
  const body =
    "先把问题拆成比较对象、输入口径和可以得到的结论。观察到一个数字更高，并不能直接解释原因。比如两组样本的覆盖范围不同，结果可能来自样本选择。应逐项记录时间范围、对象数量、排除条件和缺失项，再比较相同口径下的结果；若无法统一，保留不确定性，提出下一步需要获取的证据，不把有限案例扩展为一般规律。";
  return {
    topicKey: "comparison-evidence",
    title: "合成验收：判断两个方案能否比较",
    summary: "核对口径、指出缺失证据，并解释结论的适用范围。",
    domainIds: ["data-analysis"],
    topics: ["比较口径", "证据边界"],
    audience: "需要解释数据差异的学习者",
    goals: ["能够列出比较前必须核对的两项条件"],
    prerequisites: ["能阅读简单表格"],
    sections: [
      { title: "先确定比较对象", body, references: refs },
      {
        title: "再核对输入口径",
        body: body + "核对过程要可复查。",
        references: refs,
      },
      {
        title: "把结论限制在证据内",
        body: body + "不能由单次练习推断能力。",
        references: refs,
      },
    ],
    example: {
      title: "合成例子：样本数不同",
      body: body + "甲100条，乙20条，尚不能断言甲的方案更优。",
      references: refs,
      synthetic: true,
    },
    counterexample: {
      title: "反例：数字更大就更好",
      body: "如果只比较数字大小而不核对口径，就可能把样本选择影响当成方案效果。",
      references: refs,
    },
    baseline: "两组样本数不同，能直接比较吗？",
    practice: {
      task: "判断甲乙两份结果是否可以直接比较。",
      inputs: "甲：100条；乙：20条；缺少抽样条件。",
      hint: "先检查两组样本怎样产生。",
      reference: "当前不能直接比较，应补充抽样范围与时间口径。",
      references: refs,
    },
    transfer: {
      task: "如果数量相同但时间范围不同，你还要核对什么？",
      reference: "核对时段和背景，数量相同不足以保证口径一致。",
      references: refs,
    },
    criteria: [
      {
        label: "口径核对",
        levels: ["只比较大小", "发现一项差异", "逐项说明差异与影响"],
        remediation: "回到输入逐项列出条件。",
      },
      {
        label: "边界说明",
        levels: ["断言优劣", "保留不确定但无行动", "说明限制和下一步证据"],
        remediation: "分别写出已知与未知。",
      },
    ],
    limitations: ["合成验收材料，不代表专业课程质量。"],
  };
}
