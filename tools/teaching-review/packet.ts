import { createHash } from "node:crypto";
import {
  readFile,
  readdir,
  realpath,
  lstat,
  mkdir,
  mkdtemp,
  writeFile,
  cp,
  rename,
  rm,
} from "node:fs/promises";
import { resolve, relative, sep, dirname } from "node:path";
import { build } from "esbuild";
import { z } from "zod";
import {
  loadLearningContent,
  contentHash,
} from "../../src/lib/learning/content";
import { units, refSchema, type ReviewRef } from "./schema";
import { renderPacket } from "./render";

const sha = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
const fileSchema = z
  .object({
    path: z
      .string()
      .regex(/^[a-zA-Z0-9_./-]+$/)
      .refine(
        (p) =>
          !p.startsWith("/") &&
          p.split("/").every((s) => s && s !== "." && s !== ".."),
      ),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const manifestSchema = z
  .object({
    format: z.literal("learning-center/review-packet"),
    version: z.literal(1),
    id: z.string().regex(/^review-[a-f0-9]{24}$/),
    generatedAt: z.iso.datetime(),
    appBuild: z.string().max(200),
    sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
    toolDigest: z.string().regex(/^[a-f0-9]{64}$/),
    refs: z.array(refSchema).length(2),
    sources: z.array(fileSchema).min(1).max(100),
    artifacts: z.array(fileSchema).min(1).max(200),
  })
  .strict();
export type Manifest = z.infer<typeof manifestSchema>;
export type PacketUnit = {
  ref: ReviewRef;
  title: string;
  domain: string;
  goals: Array<{
    id: string;
    statement: string;
    evidence: string;
    activities: string[];
    criteria: string[];
  }>;
  snapshot: Awaited<ReturnType<typeof loadLearningContent>>;
  reviewGuide: string;
};
export type PacketView = {
  id: string;
  appBuild: string;
  generatedAt: string;
  units: PacketUnit[];
};
const root = () => resolve("content/samples/v1");
async function listFiles(base: string, path = ""): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(resolve(base, path), {
    withFileTypes: true,
  })) {
    if (entry.isSymbolicLink()) throw Error("审核包不读取符号链接。");
    const name = path ? `${path}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await listFiles(base, name)));
    else if (entry.isFile()) files.push(name);
    else throw Error("审核包仅接受普通文件。");
  }
  return files.sort();
}
export async function readInside(base: string, path: string) {
  fileSchema.shape.path.parse(path);
  const actualBase = await realpath(base),
    actual = await realpath(resolve(base, path));
  if (!actual.startsWith(actualBase + sep))
    throw Error("文件路径越过审核包边界。");
  const info = await lstat(actual);
  if (!info.isFile() || info.size > 8 * 1024 * 1024)
    throw Error("文件类型或体积不适合本审核包。");
  return readFile(actual);
}
export const digestList = (files: Array<{ path: string; sha256: string }>) =>
  sha(JSON.stringify([...files].sort((a, b) => a.path.localeCompare(b.path))));
async function fingerprints(base: string) {
  return Promise.all(
    (await listFiles(base)).map(async (path) => ({
      path,
      sha256: sha(await readInside(base, path)),
    })),
  );
}
export async function createPacket(
  outputRoot = resolve("work/teaching-review/packs"),
) {
  const sources = await fingerprints(root());
  const sourceDigest = digestList(sources);
  const toolDigest = digestList(
    await fingerprints(resolve("tools/teaching-review")),
  );
  const appBuild = (
    await readFile(".next/BUILD_ID", "utf8").catch(() => "未知")
  ).trim();
  const id = `review-${sha(sourceDigest + toolDigest + appBuild).slice(0, 24)}`;
  const packet: PacketView = {
    id,
    appBuild,
    generatedAt: new Date().toISOString(),
    units: [],
  };
  for (const unitId of units) {
    const snapshot = await loadLearningContent(unitId);
    const rawUnit = JSON.parse(
      (await readInside(root(), `${unitId}/unit.json`)).toString(),
    );
    const goals = snapshot.unit.goals.map((goal) => ({
      ...goal,
      activities: rawUnit.activities
        .filter((a: { goalIds: string[] }) => a.goalIds.includes(goal.id))
        .map((a: { id: string }) => a.id),
      criteria: snapshot.assessment.criteria
        .filter((c) => c.goalIds.includes(goal.id))
        .map((c) => c.id),
    }));
    if (goals.some((g) => !g.activities.length || !g.criteria.length))
      throw Error("目标缺少学习活动或评价映射。");
    packet.units.push({
      ref: {
        unitId,
        unitVersion: snapshot.unit.version,
        snapshotHash: contentHash(snapshot),
        sourceDigest,
        assessmentVersion: snapshot.assessment.version,
        datasetVersion: snapshot.dataset.version,
      },
      title: snapshot.unit.title,
      domain: snapshot.unit.domain,
      goals,
      snapshot,
      reviewGuide: (
        await readInside(root(), `${unitId}/review-guide.md`)
      ).toString(),
    });
  }
  await mkdir(outputRoot, { recursive: true, mode: 0o700 });
  const destination = resolve(outputRoot, id);
  try {
    await lstat(destination);
    const existing = await inspectPacket(destination, true);
    if (
      existing.manifest.id !== id ||
      existing.manifest.toolDigest !== toolDigest ||
      !existing.current
    )
      throw Error("已有审核包与本轮输入不一致，保留原包并停止。");
    return destination;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const staging = await mkdtemp(resolve(outputRoot, ".building-"));
  try {
    await cp(root(), resolve(staging, "sources"), {
      recursive: true,
      dereference: false,
    });
    // Render from the same snapshot used by the learning workspace; no account/store import.
    const result = await build({
      entryPoints: ["tools/teaching-review/client.ts"],
      bundle: true,
      platform: "browser",
      format: "iife",
      write: false,
      minify: true,
      target: "es2022",
    });
    const script = result.outputFiles[0].text;
    const css = await readFile("tools/teaching-review/style.css", "utf8");
    const katexCss = await readFile(
      "node_modules/katex/dist/katex.min.css",
      "utf8",
    );
    await cp("node_modules/katex/dist/fonts", resolve(staging, "fonts"), {
      recursive: true,
    });
    await mkdir(resolve(staging, "licenses"));
    await cp(
      "node_modules/katex/LICENSE",
      resolve(staging, "licenses/katex.txt"),
    );
    await cp("node_modules/zod/LICENSE", resolve(staging, "licenses/zod.txt"));
    await writeFile(
      resolve(staging, "index.html"),
      renderPacket(
        packet,
        css + "\n" + katexCss,
        script,
        sha(Buffer.from(script)),
      ),
    );
    await writeFile(
      resolve(staging, "snapshot.json"),
      JSON.stringify(
        packet.units.map((u) => ({ ref: u.ref, snapshot: u.snapshot })),
        null,
        2,
      ),
    );
    await writeFile(
      resolve(staging, "README.txt"),
      "学习中心：内容审核与试学反馈包\n\n双击 index.html。默认试学记录，不联网提交。学习仍使用 http://127.0.0.1:3210/learn。\n下载JSON后妥善保存在本项目私有目录，再导入此页继续填写。\n审核资料含参考思路，开始独立作答前不要展开。内容未经领域审核。\n反馈的角色与经历是自报，不是系统认证。合成测试不能算真人试学。\n校验：node_modules/.bin/tsx tools/teaching-review/cli.ts check <包目录> [反馈文件...]\n保留原始文件；同一ID的不同版本需人工复核，不自动覆盖。\n",
    );
    // Recheck the inputs after copying; a concurrent edit must not produce a mixed packet.
    if (
      digestList(await fingerprints(root())) !== sourceDigest ||
      digestList(await fingerprints(resolve(staging, "sources"))) !==
        sourceDigest
    )
      throw Error("生成期间内容发生变化，未发布混合版本审核包，请重新生成。");
    const manifest: Manifest = {
      format: "learning-center/review-packet",
      version: 1,
      id,
      generatedAt: packet.generatedAt,
      appBuild,
      sourceDigest,
      toolDigest,
      refs: packet.units.map((u) => u.ref),
      sources,
      artifacts: await fingerprints(staging),
    };
    await writeFile(
      resolve(staging, "manifest.json"),
      JSON.stringify(manifestSchema.parse(manifest), null, 2),
    );
    await rename(staging, destination);
    return destination;
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}
export async function inspectPacket(
  directory: string,
  compareCurrent = true,
  currentRoot = root(),
) {
  const manifest = manifestSchema.parse(
    JSON.parse((await readInside(directory, "manifest.json")).toString()),
  );
  if (
    manifest.id !==
    `review-${sha(manifest.sourceDigest + manifest.toolDigest + manifest.appBuild).slice(0, 24)}`
  )
    throw Error("审核包标识与生成信息不一致。");
  for (const entries of [manifest.sources, manifest.artifacts])
    if (new Set(entries.map((e) => e.path)).size !== entries.length)
      throw Error("审核包包含重复路径。");
  if (
    digestList(manifest.sources) !== manifest.sourceDigest ||
    manifest.refs.some((r) => r.sourceDigest !== manifest.sourceDigest) ||
    new Set(manifest.refs.map((r) => r.unitId)).size !== 2
  )
    throw Error("审核包的内容引用不一致。");
  const artifacts = (await listFiles(directory)).filter(
    (p) => p !== "manifest.json",
  );
  if (
    JSON.stringify(artifacts) !==
    JSON.stringify(manifest.artifacts.map((f) => f.path).sort())
  )
    throw Error("审核包文件列表不一致，原包可能已被修改。");
  for (const f of manifest.artifacts)
    if (sha(await readInside(directory, f.path)) !== f.sha256)
      throw Error(`审核包文件已变化：${f.path}`);
  if (
    digestList(await fingerprints(resolve(directory, "sources"))) !==
    manifest.sourceDigest
  )
    throw Error("复制的来源与内容摘要不一致。");
  const snapshots = JSON.parse(
    (await readInside(directory, "snapshot.json")).toString(),
  ) as Array<{ ref: ReviewRef; snapshot: Parameters<typeof contentHash>[0] }>;
  if (
    snapshots.length !== 2 ||
    snapshots.some(
      (s) =>
        !manifest.refs.some(
          (r) => JSON.stringify(r) === JSON.stringify(s.ref),
        ) || contentHash(s.snapshot) !== s.ref.snapshotHash,
    )
  )
    throw Error("学习快照摘要不一致。");
  const currentSources = compareCurrent
    ? await fingerprints(currentRoot)
    : null;
  return {
    manifest,
    current: currentSources
      ? digestList(currentSources) === manifest.sourceDigest
      : null,
    changedFiles: currentSources
      ? [
          ...new Set([
            ...currentSources.map((f) => f.path),
            ...manifest.sources.map((f) => f.path),
          ]),
        ].filter(
          (path) =>
            currentSources.find((f) => f.path === path)?.sha256 !==
            manifest.sources.find((f) => f.path === path)?.sha256,
        )
      : [],
  };
}
