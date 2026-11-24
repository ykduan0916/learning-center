import { z } from "zod";
const ids = z
  .array(z.uuid())
  .max(2000)
  .refine((a) => new Set(a).size === a.length);
export const selectionSchema = z
  .object({
    domains: ids,
    excluded: ids,
    routes: ids,
    outcomes: z
      .array(
        z
          .string()
          .regex(/^(submission|calculation|code):[a-f0-9-]{36}:[a-f0-9-]{36}$/),
      )
      .max(2000)
      .refine((a) => new Set(a).size === a.length),
    units: z.boolean(),
    queries: z.boolean(),
  })
  .strict();
export type Selection = z.infer<typeof selectionSchema>;
export const emptySelection = (): Selection => ({
  domains: [],
  excluded: [],
  routes: [],
  outcomes: [],
  units: false,
  queries: false,
});
export type SearchKind = "note" | "source" | "route" | "outcome" | "unit";
export type SearchDocument = {
  key: string;
  parent: string;
  kind: SearchKind;
  title: string;
  body: string;
  version: string;
  hash: string;
  href: string;
  position: string;
  domainId?: string;
  nodeId?: string;
  archived: boolean;
};
export type DocumentSummary = Omit<SearchDocument, "body" | "hash"> & {
  characters: number;
  allowed: boolean;
  indexed: boolean;
};
export type SearchState = {
  userId: string;
  revision: number;
  indexFingerprint: string;
  selection: Selection;
  domains: { id: string; title: string }[];
  documents: DocumentSummary[];
  available: boolean;
};
export type Preview = {
  revision: number;
  fingerprint: string;
  documents: {
    key: string;
    title: string;
    kind: SearchKind;
    version: string;
    characters: number;
    chunks: number;
  }[];
  totalChunks: number;
};
export type SearchResult = {
  key: string;
  kind: SearchKind;
  title: string;
  excerpt: string;
  href: string;
  position: string;
  version: string;
  match: "literal" | "semantic";
};
export type SearchResponse = {
  results: SearchResult[];
  suggestions: SearchResult[];
  message: string;
  semantic: "off" | "ready" | "unavailable";
  pending: number;
};
export const searchRequestSchema = z.discriminatedUnion("action", [
  z
    .object({ action: z.literal("preview"), selection: selectionSchema })
    .strict(),
  z
    .object({
      action: z.literal("inspect"),
      selection: selectionSchema,
      key: z.string().max(200),
    })
    .strict(),
  z
    .object({
      action: z.literal("authorize"),
      selection: selectionSchema,
      revision: z.number().int().min(0),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
  z
    .object({ action: z.literal("revoke"), revision: z.number().int().min(0) })
    .strict(),
  z
    .object({
      action: z.literal("refresh"),
      revision: z.number().int().min(0),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      key: z.string().max(200).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("query"),
      query: z.string().trim().min(1).max(300),
      mode: z.enum(["local", "cloud"]),
      revision: z.number().int().min(0),
    })
    .strict(),
]);
