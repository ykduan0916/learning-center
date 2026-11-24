import entries from "../../../content/sources/registry.json" with { type: "json" };
import { z } from "zod";
import { contentDomains } from "./domains";
import { digest } from "./schema";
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
