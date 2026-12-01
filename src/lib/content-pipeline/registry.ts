import entries from "../../../content/sources/registry.json" with { type: "json" };
import { z } from "zod";
import { contentDomains, isCoreDomain } from "./domains";
import { digest } from "./schema";

export const sourceKindSchema = z.enum([
  "html",
  "rss",
  "atom",
  "arxiv",
  "github_release",
  "openalex",
]);
export type SourceKind = z.infer<typeof sourceKindSchema>;

export const authorityTierSchema = z.enum(["S1", "S2", "S3"]);
export type AuthorityTier = z.infer<typeof authorityTierSchema>;

export const sourceCadenceSchema = z.enum(["daily", "weekly", "monthly"]);
export type SourceCadence = z.infer<typeof sourceCadenceSchema>;

export const evolutionModeSchema = z.enum([
  "off",
  "spec_standard",
  "milestone_release",
  "curated_editorial",
  "academic_high_signal",
]);
export type EvolutionMode = z.infer<typeof evolutionModeSchema>;

const schema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,60}$/),
    title: z.string().min(1),
    url: z
      .url()
      .refine(
        (s) =>
          new URL(s).protocol === "https:" &&
          !new URL(s).username &&
          !new URL(s).password,
      ),
    roots: z.array(z.string().regex(/^[#.a-zA-Z][a-zA-Z0-9._-]*$/)).min(1),
    domainIds: z.array(z.string()).min(1),
    use: z.string(),
    // D73 / D74 / D75 optional metadata (backward-compatible defaults for existing HTML entries)
    kind: sourceKindSchema.optional(),
    authorityTier: authorityTierSchema.optional(),
    cadence: sourceCadenceSchema.optional(),
    publisher: z.string().min(1).max(120).optional(),
    evolutionMode: evolutionModeSchema.optional(),
    scopeNote: z.string().min(1).max(260).optional(),
    supersededBy: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
  })
  .strict();

export type RegisteredSource = z.infer<typeof schema>;
export const registeredSources = z.array(schema).parse(entries);
if (
  new Set(registeredSources.map((s) => s.id)).size !==
    registeredSources.length ||
  new Set(registeredSources.map((s) => s.url)).size !==
    registeredSources.length ||
  registeredSources.some((s) =>
    s.domainIds.some((id) => !contentDomains.some((d) => d.id === id)),
  )
)
  throw Error("INVALID_PUBLIC_SOURCE_REGISTRY");

export const definitionHash = (s: RegisteredSource) => digest(s);

export function effectiveSourceKind(s: RegisteredSource): SourceKind {
  return s.kind ?? "html";
}

export function effectiveAuthorityTier(s: RegisteredSource): AuthorityTier {
  if (s.authorityTier) return s.authorityTier;
  if (/w3\.org|rfc-editor\.org|arxiv\.org|openalex\.org|bis\.org|federalreserve\.gov|sec\.gov|ecb\.europa\.eu|nber\.org/.test(s.url))
    return "S1";
  if (/stanford\.edu|mit\.edu|cmu\.edu|nyu\.edu|open\.hpi\.de|otexts\.com|dartmouth\.edu/.test(s.url))
    return "S3";
  return "S2";
}

export function effectiveEvolutionMode(s: RegisteredSource): EvolutionMode {
  if (s.evolutionMode) return s.evolutionMode;
  const kind = effectiveSourceKind(s);
  if (kind === "openalex") return "academic_high_signal";
  if (kind === "github_release") return "milestone_release";
  if (kind === "rss" || kind === "atom") return "curated_editorial";
  if (kind === "arxiv") return "academic_high_signal";
  return "off";
}

export function effectiveSourceCadence(s: RegisteredSource): SourceCadence {
  if (s.cadence) return s.cadence;
  const kind = effectiveSourceKind(s);
  if (kind === "openalex") return "weekly";
  if (kind !== "html") return "weekly";
  return s.domainIds.some(isCoreDomain) ? "weekly" : "monthly";
}

export function cadenceIntervalSql(cadence: SourceCadence): string {
  if (cadence === "daily") return "1 day";
  if (cadence === "weekly") return "7 days";
  return "30 days";
}

export function effectivePublisher(s: RegisteredSource): string {
  if (s.publisher) return s.publisher;
  try {
    return new URL(s.url).hostname.replace(/^www\./, "");
  } catch {
    return "公开来源";
  }
}

export const AUTHORITY_TIER_LABELS: Record<AuthorityTier, string> = {
  S1: "S1 · 学术论文 / 国际标准 / 监管研究",
  S2: "S2 · 顶级机构工程 / 官方版本发布",
  S3: "S3 · 顶尖大学公开课 / 经典权威教材",
};

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  html: "权威文档",
  rss: "RSS 订阅流",
  atom: "Atom 订阅流",
  arxiv: "arXiv 论文流",
  github_release: "GitHub 版本发布",
  openalex: "OpenAlex 高引学术流",
};

export const EVOLUTION_MODE_LABELS: Record<EvolutionMode, string> = {
  off: "仅作经典参考（不推演进）",
  spec_standard: "协议与标准演进",
  milestone_release: "重大版本发布（过滤补丁噪音）",
  curated_editorial: "深度技术博客",
  academic_high_signal: "学术高引流",
};
