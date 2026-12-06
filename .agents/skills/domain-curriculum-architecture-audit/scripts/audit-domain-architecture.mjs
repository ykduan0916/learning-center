#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../..");

const args = process.argv.slice(2);
const domainIdx = args.indexOf("--domain");
const targetDomain = domainIdx >= 0 ? args[domainIdx + 1] : null;
const auditAll = args.includes("--all");
const strict = args.includes("--strict");
const asJson = args.includes("--json");
const checkBridges = args.includes("--bridges");
const minCharsIdx = args.indexOf("--min-chars");
const minChars = minCharsIdx >= 0 ? Number(args[minCharsIdx + 1]) : 4200;

if (!targetDomain && !auditAll) {
  console.error(
    "Usage: node audit-domain-architecture.mjs --domain <domainId> [--strict] [--json] [--bridges] [--min-chars 4200]\n" +
      "   or: node audit-domain-architecture.mjs --all [--json] [--bridges]",
  );
  process.exit(2);
}

const CODE_REQUIRED_DOMAINS = new Set([
  "software-databases",
  "ai-agents",
  "ontology",
  "data-analysis",
  "quantitative",
]);

const catalogPath = path.join(repoRoot, "content/curriculum/v1/catalog.json");
const tracksPath = path.join(repoRoot, "content/curriculum/v1/tracks.json");
const registryPath = path.join(repoRoot, "content/sources/registry.json");
const lessonLinksPath = path.join(repoRoot, "content/curriculum/v1/lesson-links.json");
const lessonsDir = path.join(repoRoot, "content/curriculum/v1/lessons");

const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
const tracksRaw = JSON.parse(fs.readFileSync(tracksPath, "utf8"));
const tracks = tracksRaw.tracks || tracksRaw;
const registryRaw = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const sources = Array.isArray(registryRaw) ? registryRaw : registryRaw.sources || [];
const lessonLinksRaw = fs.existsSync(lessonLinksPath)
  ? JSON.parse(fs.readFileSync(lessonLinksPath, "utf8"))
  : { links: [] };
const allLessonLinks = Array.isArray(lessonLinksRaw.links) ? lessonLinksRaw.links : [];
const lessonDomainMap = new Map();
for (const c of catalog.courses) {
  for (const l of c.lessons) lessonDomainMap.set(l.id, c.domainId);
}
const sectionTitlesCache = new Map();
function getLessonSectionTitles(lessonId) {
  if (sectionTitlesCache.has(lessonId)) return sectionTitlesCache.get(lessonId);
  const p = path.join(lessonsDir, `${lessonId}.json`);
  if (!fs.existsSync(p)) {
    sectionTitlesCache.set(lessonId, null);
    return null;
  }
  const pack = JSON.parse(fs.readFileSync(p, "utf8"));
  const text = pack.snapshot?.lesson || "";
  const titles = new Set(
    text
      .replace(/^# .*\r?\n/, "")
      .split(/^## /m)
      .slice(1)
      .map((part) => {
        const end = part.indexOf("\n");
        return (end < 0 ? part : part.slice(0, end)).trim();
      }),
  );
  sectionTitlesCache.set(lessonId, titles);
  return titles;
}
function auditDomainBridges(domainId) {
  const domainLessons = catalog.courses
    .filter((c) => c.domainId === domainId)
    .flatMap((c) => c.lessons.map((l) => l.id));
  const domainLessonSet = new Set(domainLessons);
  let outbound = 0;
  let inbound = 0;
  const peers = new Set();
  const touched = new Set();
  const broken = [];
  for (const link of allLessonLinks) {
    const fromIn = domainLessonSet.has(link.from);
    const toIn = domainLessonSet.has(link.to);
    if (!fromIn && !toIn) continue;
    if (fromIn) {
      outbound++;
      touched.add(link.from);
      const other = lessonDomainMap.get(link.to);
      if (other && other !== domainId) peers.add(other);
    }
    if (toIn) {
      inbound++;
      touched.add(link.to);
      const other = lessonDomainMap.get(link.from);
      if (other && other !== domainId) peers.add(other);
    }
    if (!lessonDomainMap.has(link.from)) broken.push(`missing from lesson: ${link.from}`);
    if (!lessonDomainMap.has(link.to)) broken.push(`missing to lesson: ${link.to}`);
    if (link.fromSection) {
      const titles = getLessonSectionTitles(link.from);
      if (!titles || !titles.has(link.fromSection))
        broken.push(`missing fromSection "${link.fromSection}" in ${link.from}`);
    }
    if (link.toSection) {
      const titles = getLessonSectionTitles(link.to);
      if (!titles || !titles.has(link.toSection))
        broken.push(`missing toSection "${link.toSection}" in ${link.to}`);
    }
  }
  const uncovered = domainLessons.filter((id) => !touched.has(id));
  return {
    outbound,
    inbound,
    coveredLessons: domainLessons.length - uncovered.length,
    totalLessons: domainLessons.length,
    peerDomains: [...peers].sort(),
    broken,
    uncovered,
  };
}

let katex = null;
try {
  const mod = await import(path.join(repoRoot, "node_modules/katex/dist/katex.mjs"));
  katex = mod.default || mod;
} catch {
  // fallback gracefully if katex cannot be resolved via ESM
}

function parseChapters(markdown) {
  const lines = String(markdown || "").split("\n");
  const chapters = [];
  let current = null;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      if (current) chapters.push(current);
      current = { title: line.slice(3).trim(), bodyLines: [] };
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  if (current) chapters.push(current);
  return chapters.map((ch) => ({
    title: ch.title,
    body: ch.bodyLines.join("\n").trim(),
  }));
}

/**
 * D76 pure prose length: excludes repeated legacy `依据：[... / 结构块 N](https://...)` URL dump lines
 * so verbose citation repetition can never mask thin readable prose.
 */
function pureProseLength(md) {
  return String(md || "")
    .replace(/^依据：.*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim().length;
}

function stripCodeBlocks(md) {
  return md
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`\n]+`/g, "");
}

function checkKatex(md) {
  const stripped = stripCodeBlocks(md);
  const errors = [];

  const withoutDouble = stripped.replace(/\$\$[\s\S]*?\$\$/g, "");
  const singleMathRegex = /(?<!\$)\$(?!\$)([^$\n]{1,120})(?<!\$)\$(?!\$)/g;
  let m;
  while ((m = singleMathRegex.exec(withoutDouble)) !== null) {
    const inner = m[1].trim();
    if (/^\d/.test(inner) && !/[\\^_{}=<>]/.test(inner)) continue;
    if (/[\\^_{}=<>α-ωΑ-Ω]/.test(inner) || /^[a-zA-Z](\([a-zA-Z0-9,\s]+\))?$/.test(inner)) {
      errors.push({ kind: "single_dollar_math_leak", snippet: m[0].slice(0, 60) });
    }
  }

  const doubleRegex = /\$\$([\s\S]*?)\$\$/g;
  while ((m = doubleRegex.exec(stripped)) !== null) {
    const expr = m[1].trim();
    if (!expr) continue;
    const display = m[0].includes("\n");
    if (katex) {
      try {
        katex.renderToString(expr, {
          displayMode: display,
          throwOnError: true,
          strict: "ignore",
        });
      } catch (err) {
        errors.push({
          kind: "katex_parse_error",
          snippet: expr.slice(0, 80),
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return errors;
}

function checkCycles(courses) {
  const map = new Map(courses.map((c) => [c.id, c]));
  const cycles = [];
  function visit(id, trail) {
    if (trail.includes(id)) {
      cycles.push([...trail, id].join(" -> "));
      return;
    }
    const c = map.get(id);
    if (!c) return;
    for (const p of c.prerequisiteCourseIds || []) {
      visit(p, [...trail, id]);
    }
  }
  for (const c of courses) visit(c.id, []);
  return [...new Set(cycles)];
}

function auditDomain(domainId) {
  const domCourses = catalog.courses.filter((c) => c.domainId === domainId);
  const domTracks = tracks.filter((t) => t.domainId === domainId);
  const domSources = sources.filter(
    (s) => s.domainId === domainId || (s.domainIds || []).includes(domainId),
  );
  const allSourceById = new Map(sources.map((s) => [s.id, s]));
  const requireCode = CODE_REQUIRED_DOMAINS.has(domainId);

  const findings = {
    typeA: [],
    typeB: [],
    typeC: [],
  };

  const citedSourceIds = new Set();
  const lessonMetrics = [];
  let bridgeCardLessons = 0;
  let missingCodeLessons = 0;
  let legacyBlockBloatLessons = 0;

  for (const course of domCourses) {
    for (const sId of course.sourceIds || []) {
      if (!allSourceById.has(sId)) {
        findings.typeB.push(`课程 ${course.id} 引用了未登记来源 ${sId}`);
      }
    }
    for (const l of course.lessons) {
      const fpath = path.join(lessonsDir, `${l.id}.json`);
      if (!fs.existsSync(fpath)) {
        findings.typeC.push(`缺少单元文件：${l.id}.json`);
        continue;
      }
      const pack = JSON.parse(fs.readFileSync(fpath, "utf8"));
      const body = pack.snapshot?.lesson || "";
      const pureLen = pureProseLength(body);
      const urlBloatChars = body.length - pureLen;
      const mats = (pack.snapshot?.unit?.materials || []).map((m) => m.id);
      for (const mid of mats) {
        citedSourceIds.add(mid);
        if (!allSourceById.has(mid)) {
          findings.typeB.push(`单元 ${l.id} 引用了未登记来源 ${mid}`);
        }
      }
      for (const sId of l.sourceIds || []) citedSourceIds.add(sId);

      const chapters = parseChapters(body);
      const hasBridge = chapters.some((ch) =>
        /^【(10\s*分钟速通卡|前置速通卡|可选深读)】/.test(ch.title),
      );
      if (hasBridge) bridgeCardLessons++;

      const hasCode = body.includes("```");
      if (requireCode && !hasCode) {
        missingCodeLessons++;
        findings.typeC.push(
          `工程类单元 ${l.id} 缺少可执行代码/语法块（0 个 fenced code block）`,
        );
      }

      // Flag legacy D52 massive repeated `依据：[... / 结构块 N]` URL bloat (> 2500 chars of repeated citation links)
      const blockCiteCount = (body.match(/\/ 结构块 \d+\]/g) || []).length;
      if (urlBloatChars > 2500 && blockCiteCount >= 12) {
        legacyBlockBloatLessons++;
        findings.typeC.push(
          `单元 ${l.id} 存在老式重复「结构块」长链接膨胀（重复链接占 ${urlBloatChars} 字、共 ${blockCiteCount} 处，纯正文仅 ${pureLen} 字）`,
        );
      }

      const hasBoilerplate = /围绕《.*》掌握.*口径粒度/.test(body);
      if (hasBoilerplate) {
        findings.typeC.push(`单元 ${l.id} 检测到模板套话残余`);
      }

      const missingConcepts = [];
      for (const concept of pack.concepts || []) {
        if (!chapters.some((ch) => `${ch.title} ${ch.body}`.includes(concept))) {
          missingConcepts.push(concept);
        }
      }
      if (missingConcepts.length) {
        findings.typeC.push(
          `单元 ${l.id} 存在星图概念断锚（未字面出现在章节中）：${missingConcepts.join(", ")}`,
        );
      }

      const katexErrs = checkKatex(body);
      for (const e of katexErrs) {
        findings.typeC.push(
          `单元 ${l.id} 公式问题 (${e.kind}): ${e.snippet}${e.message ? ` — ${e.message}` : ""}`,
        );
      }

      if (pureLen < minChars) {
        findings.typeC.push(
          `单元 ${l.id} 纯正文篇幅偏薄（纯正文 ${pureLen} 字 < 阈值 ${minChars} 字；含出处总长 ${body.length} 字）`,
        );
      }

      lessonMetrics.push({
        courseId: course.id,
        lessonId: l.id,
        title: pack.snapshot?.unit?.title || l.title,
        chars: body.length,
        pureChars: pureLen,
        chapters: chapters.length,
        hasCode,
        hasBridge,
        sourceCount: mats.length,
      });
    }
  }

  const pureCounts = lessonMetrics.map((m) => m.pureChars);
  const rawCounts = lessonMetrics.map((m) => m.chars);
  const minPure = pureCounts.length ? Math.min(...pureCounts) : 0;
  const maxPure = pureCounts.length ? Math.max(...pureCounts) : 0;
  const avgPure = pureCounts.length
    ? Math.round(pureCounts.reduce((a, b) => a + b, 0) / pureCounts.length)
    : 0;
  const minRaw = rawCounts.length ? Math.min(...rawCounts) : 0;
  const maxRaw = rawCounts.length ? Math.max(...rawCounts) : 0;
  const avgRaw = rawCounts.length
    ? Math.round(rawCounts.reduce((a, b) => a + b, 0) / rawCounts.length)
    : 0;
  const imbalanceRatio = minPure > 0 ? Number((maxPure / minPure).toFixed(2)) : 0;
  if (imbalanceRatio > 2.4) {
    findings.typeC.push(
      `领域纯正文前厚后薄比达 ${imbalanceRatio}x（最长 ${maxPure} 字 / 最短 ${minPure} 字，建议 <= 2.4x）`,
    );
  }

  const cycles = checkCycles(catalog.courses);
  for (const cyc of cycles) {
    findings.typeC.push(`课程先修 DAG 存在循环依赖：${cyc}`);
  }

  const urlMap = new Map();
  for (const s of domSources) {
    const normUrl = String(s.url || "").replace(/\/+$/, "").toLowerCase();
    if (!s.supersededBy) {
      if (urlMap.has(normUrl)) {
        findings.typeB.push(
          `重复来源 URL：${s.id} 与 ${urlMap.get(normUrl)} 指向同一地址 ${s.url}`,
        );
      } else {
        urlMap.set(normUrl, s.id);
      }
    }

    if (/\.pdf($|\?)/i.test(s.url || "") && (!s.kind || s.kind === "html") && !s.scopeNote) {
      findings.typeB.push(
        `PDF 误标为 HTML 抓取源：${s.id} (${s.url})，请改用 HTML 落地页或标注静态参考`,
      );
    }

    if (!s.authorityTier) {
      findings.typeB.push(`来源 ${s.id} 缺少 authorityTier (S1/S2/S3) 分级`);
    }
    if (!s.kind) {
      findings.typeB.push(`来源 ${s.id} 缺少 kind 协议类型`);
    }
    if (!s.evolutionMode) {
      findings.typeB.push(`来源 ${s.id} 缺少 evolutionMode 演进治理模式`);
    }

    const isEvolutionFeed =
      s.evolutionMode &&
      s.evolutionMode !== "off" &&
      ["openalex", "github_release", "rss", "atom"].includes(s.kind || "");
    if (!citedSourceIds.has(s.id) && !isEvolutionFeed && !s.scopeNote && !s.supersededBy) {
      findings.typeA.push(
        `来源 ${s.id}（${s.title}）已登记但 0 节课引用，且未填写 scopeNote 说明刻意暂缓原因`,
      );
    }
  }

  return {
    domainId,
    summary: {
      tracks: domTracks.length,
      courses: domCourses.length,
      lessons: lessonMetrics.length,
      sources: domSources.length,
      citedSources: domSources.filter((s) => citedSourceIds.has(s.id)).length,
      bridgeCardLessons,
      missingCodeLessons,
      legacyBlockBloatLessons,
      minChars: minRaw,
      avgChars: avgRaw,
      maxChars: maxRaw,
      minPureChars: minPure,
      avgPureChars: avgPure,
      maxPureChars: maxPure,
      imbalanceRatio,
      defectCounts: {
        typeA: findings.typeA.length,
        typeB: findings.typeB.length,
        typeC: findings.typeC.length,
        total: findings.typeA.length + findings.typeB.length + findings.typeC.length,
      },
    },
    findings,
    courses: domCourses.map((c) => {
      const items = lessonMetrics.filter((m) => m.courseId === c.id);
      return {
        id: c.id,
        title: c.title,
        trackId: c.trackId,
        prerequisiteCourseIds: c.prerequisiteCourseIds,
        lessonChars: items.map((i) => i.chars),
        lessonPureChars: items.map((i) => i.pureChars),
        bridgeCards: items.filter((i) => i.hasBridge).length,
        missingCode: items.filter((i) => !i.hasCode).length,
      };
    }),
  };
}

const domainIds = auditAll
  ? [...new Set(catalog.courses.map((c) => c.domainId))]
  : [targetDomain];

const reports = domainIds.map((id) => {
  const rep = auditDomain(id);
  if (checkBridges) rep.bridges = auditDomainBridges(id);
  return rep;
});

if (asJson) {
  console.log(JSON.stringify(reports.length === 1 ? reports[0] : reports, null, 2));
} else {
  for (const r of reports) {
    const s = r.summary;
    console.log(`\n================ DOMAIN AUDIT: ${r.domainId} ================`);
    console.log(
      `Tracks: ${s.tracks} | Courses: ${s.courses} | Lessons: ${s.lessons} | Sources: ${s.sources} (cited: ${s.citedSources})`,
    );
    console.log(
      `Pure Prose Length: min=${s.minPureChars} / avg=${s.avgPureChars} / max=${s.maxPureChars} (ratio ${s.imbalanceRatio}x) | Raw: ${s.minChars}-${s.maxChars} | Bridge Cards: ${s.bridgeCardLessons} | 0-Code: ${s.missingCodeLessons} | Legacy-Bloat: ${s.legacyBlockBloatLessons}`,
    );
    console.log(
      `Defects -> [A类 源有未整理]: ${s.defectCounts.typeA} | [B类 来源缺陷]: ${s.defectCounts.typeB} | [C类 教学/结构]: ${s.defectCounts.typeC} | Total: ${s.defectCounts.total}`,
    );
    if (checkBridges && r.bridges) {
      const b = r.bridges;
      console.log(
        `Bridges -> Out: ${b.outbound} | In: ${b.inbound} | Covered: ${b.coveredLessons}/${b.totalLessons} | Peer Domains (${b.peerDomains.length}): ${b.peerDomains.join(", ") || "none"} | Broken: ${b.broken.length}`,
      );
    }
    if (!auditAll) {
      if (checkBridges && r.bridges) {
        if (r.bridges.broken.length) {
          console.log(`\n[Bridges] 断链 (${r.bridges.broken.length}):`);
          for (const item of r.bridges.broken) console.log(`  * ${item}`);
        }
        if (r.bridges.uncovered.length) {
          console.log(`\n[Bridges] 无推荐课节 (${r.bridges.uncovered.length}): ${r.bridges.uncovered.join(", ")}`);
        }
      }
      console.log("\nCourses:");
      for (const c of r.courses) {
        console.log(
          `  - ${c.id} (${c.title}) | prereqs=${JSON.stringify(c.prerequisiteCourseIds)} | pure=[${c.lessonPureChars.join(", ")}] | bridges=${c.bridgeCards} | 0-code=${c.missingCode}`,
        );
      }
      for (const [label, list] of [
        ["[A类] 来源已登记但未整理进课", r.findings.typeA],
        ["[B类] 来源卫生与欠缺问题", r.findings.typeB],
        ["[C类] 教学深度与结构问题", r.findings.typeC],
      ]) {
        if (list.length) {
          console.log(`\n${label} (${list.length}):`);
          for (const item of list) console.log(`  * ${item}`);
        }
      }
    }
  }
}

const totalDefects = reports.reduce(
  (sum, r) => sum + r.summary.defectCounts.total + (checkBridges && r.bridges ? r.bridges.broken.length : 0),
  0,
);
if (strict && totalDefects > 0) {
  process.exit(1);
}
