import type { RecommendationContext } from "../../src/lib/recommendation/context";
import type { RecommendationProvider } from "../../src/lib/recommendation/provider";
import { MODEL } from "../../src/lib/recommendation/transport";
export const syntheticRecommendation = (c: RecommendationContext) => {
  const m = c.packet.items.find((x) => x.role === "material")!,
    g = c.packet.items.find((x) => x.role === "goal")!;
  return {
    suggestions: [
      {
        materialId: m.id,
        reason: "这份材料能帮助比较当前目标中的关键概念。",
        action: "先阅读标出的部分，写出一张比较表，把尚不确定的内容留作问题。",
        outcome: "一份包含观点、依据和待核实问题的短笔记。",
        limits: "合成验收响应，不代表实际模型质量；材料与能力仍需核验。",
        evidenceIds: [g.id, m.id],
        quotes: [{ materialId: m.id, text: m.text.slice(0, 30) }],
      },
    ],
    gaps: ["当前材料不能证明已经掌握，需要实际练习。"],
  };
};
export const recommendationFixture: RecommendationProvider = async (c) => ({
  content: JSON.stringify(syntheticRecommendation(c)),
  finishReason: "stop",
  providerModel: MODEL,
  requestId: "synthetic-recommendation",
  usage: {
    inputTokens: 90,
    outputTokens: 200,
    totalTokens: 290,
    cachedTokens: null,
  },
  responseBytes: 1000,
});
