import { z } from "zod";
import { proposalSchema, type EditableField } from "./proposal";
export type { Proposal } from "./proposal";
import {
  publicCatalogSchema,
  type PublicCatalog,
} from "../../src/lib/recommendation/public-catalog";
import {
  assertScope,
  assertAddress,
  compare,
  digest,
  PARSER,
  type Evidence,
} from "./evidence";
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const fragment = z
  .object({
    digest: hash,
    characters: z.number().int().min(1).max(2097152),
    excerpt: z.string().max(100),
  })
  .strict();
const evidenceSchema = z
  .object({
    id: z.string(),
    url: z.url(),
    finalUrl: z.url(),
    checkedAt: z.iso.datetime(),
    parser: z.literal(PARSER),
    state: z.enum(["readable", "limited", "unverified"]),
    code: z.string().max(80),
    http: z.number().int().min(100).max(599).nullable(),
    contentType: z.string().max(500),
    title: z.string().max(240),
    etag: z.string().max(300),
    lastModified: z.string().max(200),
    digest: hash.nullable(),
    characters: z.number().int().min(0).max(2097152),
    fragments: z.array(fragment).max(5000),
  })
  .strict()
  .superRefine((e, c) => {
    if (e.fragments.reduce((n, f) => n + f.excerpt.length, 0) > 1000)
      c.addIssue({ code: "custom", message: "EXCERPT_LIMIT" });
    if (
      e.state === "readable" &&
      (!e.digest || e.characters < 200 || !e.fragments.length || e.http !== 200)
    )
      c.addIssue({ code: "custom", message: "INVALID_READABLE_EVIDENCE" });
  });
const bodySchema = z
  .object({
    format: z.literal(1),
    id: z.string().regex(/^check-[a-zA-Z0-9-]+$/),
    createdAt: z.iso.datetime(),
    catalog: publicCatalogSchema,
    catalogHash: hash,
    observations: z
      .array(
        z
          .object({
            current: evidenceSchema,
            previous: evidenceSchema.nullable(),
          })
          .strict(),
      )
      .length(12),
  })
  .strict();
export type CheckBody = z.infer<typeof bodySchema>;
export type CheckPackage = CheckBody & { checksum: string };
export function seal(body: CheckBody): CheckPackage {
  const parsed = bodySchema.parse(body);
  return { ...parsed, checksum: digest(parsed) };
}
export function parsePackage(raw: unknown): CheckPackage {
  const p = z
    .object({ ...bodySchema.shape, checksum: hash })
    .strict()
    .parse(raw);
  const { checksum, ...body } = p;
  if (digest(body) !== checksum || digest(p.catalog) !== p.catalogHash)
    throw Error("PACKAGE_INTEGRITY_FAILED");
  assertScope(p.catalog);
  if (new Set(p.observations.map((x) => x.current.id)).size !== 12)
    throw Error("DUPLICATE_EVIDENCE");
  for (const [index, { current, previous }] of p.observations.entries()) {
    if (p.catalog.materials[index].id !== current.id)
      throw Error("EVIDENCE_ORDER_MISMATCH");
    const m = p.catalog.materials.find((m) => m.id === current.id);
    if (!m || m.url !== current.url) throw Error("EVIDENCE_SOURCE_MISMATCH");
    for (const e of [current, previous].filter(Boolean) as Evidence[]) {
      assertAddress(current.id, e.url);
      assertAddress(current.id, e.finalUrl, e.url);
      if (e.id !== current.id) throw Error("EVIDENCE_SOURCE_MISMATCH");
    }
  }
  return p;
}
export function planRevision(
  pack: CheckPackage,
  raw: unknown,
  current: PublicCatalog,
) {
  const p = parsePackage(pack),
    proposal = proposalSchema.parse(raw);
  assertScope(current);
  if (proposal.packageId !== p.id || proposal.packageHash !== p.checksum)
    throw Error("WRONG_CHECK_PACKAGE");
  if (digest(current) !== p.catalogHash) throw Error("CATALOG_CHANGED");
  if (
    new Set(proposal.changes.map((x) => x.id)).size !== proposal.changes.length
  )
    throw Error("DUPLICATE_REVISION");
  const after = structuredClone(current);
  const changes = proposal.changes.map((change) => {
    const observation = p.observations.find((x) => x.current.id === change.id),
      before = current.materials.find((m) => m.id === change.id);
    if (!observation || !before) throw Error("UNKNOWN_MATERIAL");
    if (digest(observation.current) !== change.evidenceHash)
      throw Error("EVIDENCE_CHANGED");
    if (observation.current.state !== "readable")
      throw Error("UNVERIFIED_SOURCE");
    const fields = Object.entries(change.patch)
      .map(([field, value]) => ({
        field,
        before: before[field as EditableField],
        after: value,
      }))
      .filter((f) => f.before !== f.after);
    if (!fields.length) throw Error("NO_CONTENT_CHANGE");
    const target = after.materials.find((m) => m.id === change.id)!;
    Object.assign(target, change.patch, {
      checkedAt: new Date(
        Date.parse(observation.current.checkedAt) + 8 * 3600000,
      )
        .toISOString()
        .slice(0, 10),
    });
    return {
      id: change.id,
      title: before.title,
      fields,
      note: change.note,
      checkedAt: target.checkedAt,
      observation: compare(
        observation.current,
        observation.previous || undefined,
      ).state,
    };
  });
  publicCatalogSchema.parse(after);
  return {
    proposal,
    after,
    changes,
    confirmation: digest({ package: p.checksum, proposal, after }).slice(0, 12),
  };
}
