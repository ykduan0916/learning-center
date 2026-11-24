import { z } from "zod";

// D43 prototype: metadata only, no database, provider or application imports.
const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/);
const owner = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const instant = z.iso.datetime();
const kind = z.enum(["profile", "goal", "memory", "material"]);
const visibility = z.enum(["private", "public"]);
const version = z.object({
  revision: z.number().int().positive(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export const referenceSchema = z.object({
  kind,
  id: key,
  visibility,
  version,
}).strict().refine(
  r => r.visibility === "private" || r.kind === "material",
  "Only material references may be public",
);
export type Reference = z.infer<typeof referenceSchema>;
const identity = (r: Reference) => `${r.visibility}/${r.kind}/${r.id}`;

const reason = z.enum([
  "missing", "deleted", "unavailable", "unconfirmed", "inactive",
  "upstream_changed", "version_changed",
]);
const invalidationSchema = z.object({
  referenceIndex: z.number().int().min(0).max(63),
  reason,
  detectedAt: instant,
}).strict();

export const recordSchema = z.object({
  format: z.literal("learning-center/recommendation-references"),
  version: z.literal(1),
  id: z.uuid(),
  ownerId: owner,
  createdAt: instant,
  references: z.array(referenceSchema).min(1).max(64),
  invalidations: z.array(invalidationSchema).max(64),
}).strict().superRefine((r, ctx) => {
  const ids = r.references.map(identity);
  if (new Set(ids).size !== ids.length)
    ctx.addIssue({ code: "custom", message: "Duplicate reference identity" });
  const seen = new Set<number>();
  for (const item of r.invalidations) {
    if (item.referenceIndex >= r.references.length || seen.has(item.referenceIndex)
      || Date.parse(item.detectedAt) < Date.parse(r.createdAt))
      ctx.addIssue({ code: "custom", message: "Invalid reference change record" });
    seen.add(item.referenceIndex);
  }
});
export type ReferenceRecord = z.infer<typeof recordSchema>;

export const currentSourceSchema = z.object({
  reference: referenceSchema,
  ownerId: owner.nullable(),
  availability: z.enum(["available", "deleted", "unavailable"]),
  eligibility: z.enum(["usable", "unconfirmed", "inactive", "upstream_changed"]),
}).strict().refine(
  s => s.reference.visibility === "public" ? s.ownerId === null : s.ownerId !== null,
  "Source ownership does not match visibility",
);
export type CurrentSource = z.infer<typeof currentSourceSchema>;
export type InvalidationReason = z.infer<typeof reason>;

export class ReferenceError extends Error {
  constructor(public code: "INVALID_REFERENCE_DATA" | "NOT_FOUND") {
    super(code); // No submitted values or foreign record details in errors.
  }
}
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ReferenceError("INVALID_REFERENCE_DATA");
  return result.data;
}

export function createReferenceRecord(input: {
  id: string;
  ownerId: string;
  createdAt: string;
  references: unknown;
}): ReferenceRecord {
  // Validate the caller's whole object before constructing the saved projection.
  const fields = parse(z.object({
    id: z.uuid(), ownerId: owner, createdAt: instant,
    references: z.array(referenceSchema).min(1).max(64),
  }).strict(), input);
  return parse(recordSchema, {
    format: "learning-center/recommendation-references",
    version: 1,
    ...fields,
    invalidations: [],
  });
}

function invalidReason(saved: Reference, current?: CurrentSource): InvalidationReason | null {
  if (!current) return "missing";
  if (current.availability !== "available") return current.availability;
  if (saved.version.revision !== current.reference.version.revision
    || saved.version.fingerprint !== current.reference.version.fingerprint)
    return "version_changed";
  if (current.eligibility !== "usable") return current.eligibility;
  return null;
}

export function reconcileReferences(
  input: unknown,
  viewerId: string,
  sourceInput: unknown,
  checkedAt: string,
) {
  const viewer = parse(owner, viewerId);
  const record = parse(recordSchema, input);
  if (record.ownerId !== viewer) throw new ReferenceError("NOT_FOUND");
  const time = parse(instant, checkedAt);
  if (Date.parse(time) < Date.parse(record.createdAt)
    || record.invalidations.some(v => Date.parse(time) < Date.parse(v.detectedAt)))
    throw new ReferenceError("INVALID_REFERENCE_DATA");
  const sources = parse(z.array(currentSourceSchema).max(512), sourceInput);
  const available = new Map<string, CurrentSource>();
  for (const s of sources) {
    // Caller must project server-validated metadata. Foreign private sources cannot match.
    if (s.reference.visibility === "private" && s.ownerId !== viewer) continue;
    const k = identity(s.reference);
    if (available.has(k)) throw new ReferenceError("INVALID_REFERENCE_DATA");
    available.set(k, s);
  }
  const invalidations = record.invalidations.map(v => ({ ...v }));
  const already = new Set(invalidations.map(v => v.referenceIndex));
  const currentFindings: { referenceIndex: number; reason: InvalidationReason }[] = [];
  for (const [index, ref] of record.references.entries()) {
    const code = invalidReason(ref, available.get(identity(ref)));
    if (code) currentFindings.push({ referenceIndex: index, reason: code });
    // Keep the first observed invalidation; separately report current findings.
    if (!already.has(index) && code)
      invalidations.push({ referenceIndex: index, reason: code, detectedAt: time });
  }
  invalidations.sort((a, b) => a.referenceIndex - b.referenceIndex);
  const updated = parse(recordSchema, { ...record, invalidations });
  return {
    record: updated,
    checkedAt: time,
    currentFindings,
    state: invalidations.length ? "needs_review" as const : "references_current" as const,
    mayUseAsCurrentBasis: invalidations.length === 0,
    // Effect contract only. A later DB transaction must actually purge derived prose/cache.
    mustClearDerivedTextAndCache: invalidations.length > 0,
    fullContextReplayAvailable: false as const,
  };
}
