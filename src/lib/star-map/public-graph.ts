import { z } from "zod";
import { contentDomains } from "../content-pipeline/domains";
import type { LearningSnapshot } from "../learning/schema";
import type { unitIds } from "../learning/units";
import { domainColor, type KnowledgeGraph } from "./model";
import registeredRelations from "../../../content/library/v1/relations.json";

// Built-in lessons predate the canonical source taxonomy. Map stable identities,
// never the old combined labels (e.g. 本体与AI) or a learner's job title.
export const builtinGraphDomains: Record<(typeof unitIds)[number], string[]> = {
  "quant-cost": ["quantitative"],
  "sales-discovery": ["sales"],
  "entity-identity": ["ontology"],
  "agent-boundary": ["ai-agents"],
  "data-grain": ["data-analysis"],
  "plan-cardinality": ["software-databases"],
  "point-in-time": ["quantitative"],
  "valuation-cashflow": ["finance"],
  "demand-evidence": ["sales"],
  "marketing-incrementality": ["marketing"],
  "research-question": ["product-research"],
  "negotiation-interests": ["communication"],
};
export const publicNodeId = (unitId: string) => `lesson:${unitId}`;
export const publicDomainId = (id: string) => `domain:${id}`;
const relationsSchema = z.object({
  version: z.string(),
  status: z.literal("teaching-suggestion-unreviewed"),
  relations: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      kind: z.enum(["prerequisite", "related", "application"]),
      reason: z.string().min(1),
      basis: z.string().min(1),
    }),
  ),
});
const registry = relationsSchema.parse(registeredRelations);
export type PublicGraphLesson = {
  content: LearningSnapshot;
  domainIds: string[];
};

/** Projection of current published teaching, not a copy into any user's catalog. */
export function publicKnowledgeGraph(
  lessons: PublicGraphLesson[],
): KnowledgeGraph {
  const ids = new Set<string>(),
    usedDomains = new Set<string>();
  const known = new Set(contentDomains.map((d) => d.id));
  const nodes = lessons.map(({ content: s, domainIds }) => {
    if (
      ids.has(s.unit.id) ||
      !domainIds.length ||
      domainIds.some((id) => !known.has(id))
    )
      throw Error("公共知识的身份或领域不完整，请重新读取。");
    ids.add(s.unit.id);
    const domains = [...new Set(domainIds)];
    domains.forEach((id) => usedDomains.add(id));
    return {
      id: publicNodeId(s.unit.id),
      domainId: publicDomainId(domains[0]),
      domainIds: domains.map(publicDomainId),
      title: s.unit.title,
      summary: s.unit.subtitle,
      noteLength: 0,
      sourceCount: s.materials.length,
      revision: 1,
      publicLesson: { id: s.unit.id, version: s.unit.version },
    };
  });
  return {
    domains: contentDomains
      .filter((d) => usedDomains.has(d.id))
      .map((d) => ({
        id: publicDomainId(d.id),
        title: d.title,
        color: domainColor(d.id),
      })),
    nodes: nodes.sort((a, b) => a.id.localeCompare(b.id)),
    relations: registry.relations
      .filter((r) => ids.has(r.from) && ids.has(r.to))
      .map((r) => ({
        id: `teaching:${r.from}:${r.kind}:${r.to}`,
        fromId: publicNodeId(r.from),
        toId: publicNodeId(r.to),
        kind: r.kind,
        reason: r.reason,
        basis: r.basis,
        teachingSuggestion: true,
      })),
  };
}
