// D87 / M2-35：校验课程内容跨单元关联推荐（默认校验正式文件，也可传入候选文件路径）。
// 用法：npx tsx scripts/check-lesson-links.ts [links.json] [--coverage]
import { readFileSync } from "node:fs";
import { curriculum } from "../src/lib/curriculum/catalog";
import { contentDomains } from "../src/lib/content-pipeline/domains";
import { lessonSections } from "../src/lib/learning/lesson-sections";
import { getCuratedLessonRewrite } from "../src/lib/learning/curated-rewrites";
import {
  lessonLinkCoverage,
  lessonLinkSchema,
  validateLessonLinks,
  type LessonLink,
} from "../src/lib/curriculum/links";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--")) ?? "content/curriculum/v1/lesson-links.json";
const parsed = JSON.parse(readFileSync(file, "utf8"));
const rawLinks: unknown[] = Array.isArray(parsed) ? parsed : parsed.links;
const schemaErrors: string[] = [];
const links: LessonLink[] = [];
rawLinks.forEach((l, i) => {
  const r = lessonLinkSchema.safeParse(l);
  if (r.success) links.push(r.data);
  else schemaErrors.push(`#${i} 结构错误：${r.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}`);
});
const cache = new Map<string, { title: string; body: string }[] | null>();
const sections = (id: string) => {
  if (!cache.has(id)) {
    try {
      const pack = JSON.parse(readFileSync(`content/curriculum/v1/lessons/${id}.json`, "utf8"));
      cache.set(id, lessonSections(pack.snapshot.lesson).chapters);
    } catch {
      cache.set(id, null);
    }
  }
  return cache.get(id)!;
};
const allowedDomains = new Set(contentDomains.filter((d) => d.tier !== "deferred").map((d) => d.id));
const errors = [
  ...schemaErrors,
  ...validateLessonLinks(links, {
    courses: curriculum.courses,
    sections,
    allowedDomains,
    isCurated: (id) => !!getCuratedLessonRewrite(id),
  }),
];
console.log(`文件：${file}`);
console.log(`推荐条数：${rawLinks.length}，问题：${errors.length}`);
for (const e of errors) console.log(`  ✗ ${e}`);
if (args.includes("--coverage")) {
  const cov = lessonLinkCoverage(links, curriculum.courses, allowedDomains);
  console.log(
    `覆盖：${cov.coveredLessons}/${cov.lessons} 节（${((cov.coveredLessons / cov.lessons) * 100).toFixed(1)}%），跨领域占比 ${(cov.crossDomainShare * 100).toFixed(1)}%`,
  );
  for (const [d, peers] of Object.entries(cov.domainPeers)) console.log(`  ${d} → ${peers.length} 个领域：${peers.join(", ")}`);
  if (cov.uncoveredLessons.length)
    console.log(
      `  无推荐课节（${cov.uncoveredLessons.length}）：${cov.uncoveredLessons.slice(0, 40).join(", ")}${cov.uncoveredLessons.length > 40 ? " …" : ""}`,
    );
}
process.exit(errors.length ? 1 : 0);
