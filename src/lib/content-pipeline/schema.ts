import { z } from "zod";
import { createHash } from "node:crypto";
export const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const text = z.string().trim().min(1).max(16000);
const short = z.string().trim().min(1).max(300);
export const blockSchema = z
  .object({
    id: z.string().regex(/^b-[a-f0-9]{16}$/),
    kind: z.enum(["heading", "paragraph", "list", "code", "table", "formula"]),
    text,
    locator: short,
    heading: short.optional(),
  })
  .strict();
export type ContentBlock = z.infer<typeof blockSchema>;
export const documentSchema = z
  .object({
    sourceId: z.string(),
    title: short,
    url: z.url(),
    fetchedAt: z.iso.datetime(),
    parserVersion: z.string(),
    availability: z.enum(["body", "limited"]),
    blocks: z.array(blockSchema).max(5000),
    warnings: z.array(short),
    bodyHash: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type SourceDocument = z.infer<typeof documentSchema>;
const refs = z
  .array(z.string().regex(/^b-[a-f0-9]{16}$/))
  .min(1)
  .max(32);
const section = z
  .object({ title: short, body: text, references: refs })
  .strict();
export const teachingDraftSchema = z
  .object({
    entryCheck: z.object({ question: short, options: z.array(short).length(3), correctIndex: z.number().int().min(0).max(2), explanation: text }).strict().optional(),
    topicKey: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
    title: short,
    summary: short,
    domainIds: z.array(z.string()).min(1).max(4),
    topics: z.array(short).min(2).max(8),
    audience: short,
    goals: z.array(short).min(1).max(4),
    prerequisites: z.array(short).max(5),
    sections: z.array(section).min(3).max(7),
    example: section.extend({ synthetic: z.literal(true) }),
    counterexample: section,
    baseline: short,
    practice: z
      .object({
        task: text,
        inputs: text,
        hint: text,
        reference: text,
        references: refs,
      })
      .strict(),
    transfer: z
      .object({ task: text, reference: text, references: refs })
      .strict(),
    criteria: z
      .array(
        z
          .object({
            label: short,
            levels: z.tuple([short, short, short]),
            remediation: short,
          })
          .strict(),
      )
      .min(2)
      .max(4),
    limitations: z.array(short).min(1).max(6),
  })
  .strict();
export type TeachingDraft = z.infer<typeof teachingDraftSchema>;
export const generationSchema = z
  .object({ drafts: z.array(teachingDraftSchema).min(1).max(3) })
  .strict();
export const generationVersion = "curriculum-teaching-v2";
export type GenerationContext = {
  version: typeof generationVersion;
  sourceId: string;
  title: string;
  url: string;
  documentHash: string;
  blocks: ContentBlock[];
  totalBlocks: number;
  omittedBlocks: number;
  warnings: string[];
  domains: { id: string; title: string }[];
  suggestedDomains: string[];
  priorTopics: { key: string; title: string }[];
  assignment?: {
    courseId: string; courseTitle: string; lessonId: string; title: string;
    expectedGoals?: string[]; contractHash?: string; level: string; previous: string[]; following: string[]; outcome: string; prerequisiteTitles?: string[];
  };
  sources?: { sourceId: string; title: string; url: string; bodyHash: string; fetchedAt: string; blockIds: string[] }[];
};
export function validateGeneration(raw: unknown, context: GenerationContext) {
  const result = generationSchema.parse(raw),
    ids = new Set(context.blocks.map((b) => b.id));
  if (
    new Set(result.drafts.map((d) => d.topicKey)).size !== result.drafts.length
  )
    throw Error("DUPLICATE_TOPIC");
  if(context.assignment && (result.drafts.length!==1 || result.drafts.some(d=>!d.entryCheck || d.goals.length!==2 || d.criteria.length!==2 || !d.domainIds.includes(context.suggestedDomains[0])))) throw Error("COURSE_ALIGNMENT_MISSING");
  for (const d of result.drafts) {
    if (context.assignment?.expectedGoals && JSON.stringify(d.goals) !== JSON.stringify(context.assignment.expectedGoals))
      throw Error("COURSE_GOAL_MISMATCH");
    if (d.domainIds.some((id) => !context.domains.some((x) => x.id === id)))
      throw Error("UNKNOWN_DOMAIN");
    const references = [
      ...d.sections.flatMap((s) => s.references),
      ...d.example.references,
      ...d.counterexample.references,
      ...d.practice.references,
      ...d.transfer.references,
    ];
    if (references.some((id) => !ids.has(id)))
      throw Error("INVALID_SOURCE_REFERENCE");
    if (
      d.sections.some((s) => s.body.length < 100) ||
      d.example.body.length < 100
    )
      throw Error("INSUFFICIENT_TEACHING");
    if (
      /!\[[^\]]*\]\(|<\s*(script|iframe|img|object|embed)\b/i.test(
        JSON.stringify(d),
      )
    )
      throw Error("UNSUPPORTED_EMBED");
    if (JSON.stringify(d).length > 65000) throw Error("DRAFT_TOO_LARGE");
  }
  return result;
}
