import { z } from "zod";
const id = z.string().uuid();
const short = z.string().trim().max(1000);
export const sourceSchema = z
  .object({
    id,
    title: z.string().trim().min(1).max(160),
    url: z
      .string()
      .trim()
      .max(2048)
      .url()
      .refine((value) => {
        try {
          const u = new URL(value);
          return (
            ["http:", "https:"].includes(u.protocol) &&
            !u.username &&
            !u.password
          );
        } catch {
          return false;
        }
      }, "请使用不含账号密码的 HTTP(S) 链接。"),
    locator: z.string().trim().max(200),
    purpose: short,
  })
  .strict();
export const domainSchema = z
  .object({ id, title: z.string().trim().min(1).max(100), description: short })
  .strict();
export const nodeSchema = z
  .object({
    id,
    domainId: id,
    title: z.string().trim().min(1).max(160),
    summary: short,
    note: z
      .object({
        id,
        format: z.literal("markdown-math"),
        formatVersion: z.literal(1),
        body: z.string().max(50000),
      })
      .strict(),
    sources: z
      .array(sourceSchema)
      .max(32)
      .refine(
        (a) => new Set(a.map((s) => s.id)).size === a.length,
        "来源 ID 重复。",
      ),
  })
  .strict();
export const relationSchema = z
  .object({
    id,
    fromId: id,
    toId: id,
    kind: z.enum(["prerequisite", "related", "application"]),
    reason: short,
  })
  .strict()
  .refine((x) => x.fromId !== x.toId, "不能关联到自己。");
export const packageSchema = z
  .object({
    format: z.literal("learning-center/knowledge"),
    version: z.literal(1),
    exportedAt: z.string().datetime(),
    domains: z.array(domainSchema).max(1000),
    nodes: z.array(nodeSchema).max(2000),
    relations: z.array(relationSchema).max(10000),
  })
  .strict()
  .superRefine((p, ctx) => {
    const domains = new Set(p.domains.map((d) => d.id));
    const nodes = new Set(p.nodes.map((n) => n.id));
    for (const [label, values] of [
      ["领域", p.domains],
      ["知识", p.nodes],
      ["关系", p.relations],
    ] as const)
      if (new Set(values.map((x) => x.id)).size !== values.length)
        ctx.addIssue({ code: "custom", message: `${label} ID 重复。` });
    const noteIds = new Set<string>(),
      sourceIds = new Set<string>();
    for (const n of p.nodes) {
      if (!domains.has(n.domainId) || noteIds.has(n.note.id))
        ctx.addIssue({
          code: "custom",
          message: "领域引用无效或笔记 ID 重复。",
        });
      noteIds.add(n.note.id);
      for (const s of n.sources) {
        if (sourceIds.has(s.id))
          ctx.addIssue({ code: "custom", message: "来源 ID 重复。" });
        sourceIds.add(s.id);
      }
    }
    for (const r of p.relations)
      if (!nodes.has(r.fromId) || !nodes.has(r.toId))
        ctx.addIssue({
          code: "custom",
          message: "关系引用了包中不存在的知识。",
        });
  });
const revision = z.number().int().positive();
export const commandSchema = z
  .object({
    requestId: id,
    operation: z.discriminatedUnion("type", [
      z
        .object({ type: z.literal("domain.create"), data: domainSchema })
        .strict(),
      z
        .object({
          type: z.literal("domain.update"),
          data: domainSchema,
          revision,
        })
        .strict(),
      z.object({ type: z.literal("domain.delete"), id, revision }).strict(),
      z.object({ type: z.literal("node.create"), data: nodeSchema }).strict(),
      z
        .object({ type: z.literal("node.update"), data: nodeSchema, revision })
        .strict(),
      z.object({ type: z.literal("node.delete"), id, revision }).strict(),
      z
        .object({ type: z.literal("relation.create"), data: relationSchema })
        .strict(),
      z.object({ type: z.literal("relation.delete"), id }).strict(),
      z.object({ type: z.literal("import"), data: packageSchema }).strict(),
    ]),
  })
  .strict();
export type DomainData = z.infer<typeof domainSchema>;
export type DomainRecord = DomainData & { revision: number };
export type NodeData = z.infer<typeof nodeSchema>;
export type NodeRecord = NodeData & {
  revision: number;
  updatedAt: string;
  originLessonId?: string | null;
};
export type Relation = z.infer<typeof relationSchema>;
export type KnowledgePackage = z.infer<typeof packageSchema>;
export type Operation = z.infer<typeof commandSchema>["operation"];
export type Command = z.infer<typeof commandSchema>;
export type MutationResult = {
  id?: string;
  revision?: number;
  added?: number;
  skipped?: number;
};
export type NodeSummary = Pick<
  NodeRecord,
  "id" | "domainId" | "title" | "summary" | "revision" | "updatedAt"
> & {
  sourceCount: number;
  relationCount: number;
  noteLength: number;
  originLessonId: string | null;
  sourceRefs?: { title: string; url: string; locator: string; purpose?: string }[];
};
export type Catalog = {
  domains: DomainRecord[];
  nodes: NodeSummary[];
  relations: Relation[];
};
export const relationLabels: Record<Relation["kind"], string> = {
  prerequisite: "先修",
  related: "相关",
  application: "应用",
};
