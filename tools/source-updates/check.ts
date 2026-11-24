import { mkdir, open, unlink, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { loadPublicCatalog } from "../../src/lib/recommendation/public-catalog";
import { assertScope, inspectSource, digest, compare } from "./evidence";
import { parsePackage, seal, type CheckBody } from "./package";
import { readJson } from "./publish";
import { renderReview } from "./render";
export async function checkSources(
  catalogPath: string,
  root: string,
  request: typeof fetch = fetch,
) {
  await mkdir(root, { recursive: true });
  const lockPath = join(root, "check.lock");
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST")
      throw Error("CHECK_ALREADY_RUNNING");
    throw e;
  }
  try {
    const catalog = await loadPublicCatalog(catalogPath);
    assertScope(catalog);
    let prior: ReturnType<typeof parsePackage> | undefined;
    let latest;
    try {
      latest = await readJson(join(root, "latest.json"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    if (latest) {
      if (!/^check-[a-zA-Z0-9-]+$/.test(latest.id))
        throw Error("INVALID_LATEST_POINTER");
      prior = parsePackage(await readJson(join(root, latest.id, "check.json")));
      if (prior.checksum !== latest.checksum)
        throw Error("LATEST_INTEGRITY_FAILED");
    }
    const id = `check-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
    const observations: CheckBody["observations"] = new Array(
      catalog.materials.length,
    );
    let next = 0,
      completed = 0;
    await Promise.all(
      [0, 1].map(async () => {
        while (next < catalog.materials.length) {
          const i = next++,
            m = catalog.materials[i],
            current = await inspectSource(m, request);
          const old = prior?.observations.find((x) => x.current.id === m.id);
          observations[i] = {
            current,
            previous:
              old?.current.state === "readable"
                ? old.current
                : old?.previous || null,
          };
          console.log(`${++completed}/12 ${m.id}: ${current.code}`);
        }
      }),
    );
    const pack = seal({
      format: 1,
      id,
      createdAt: new Date().toISOString(),
      catalog,
      catalogHash: digest(catalog),
      observations,
    });
    parsePackage(pack);
    const directory = join(root, id);
    await mkdir(directory);
    await writeFile(
      join(directory, "check.json"),
      JSON.stringify(pack, null, 2) + "\n",
      { flag: "wx" },
    );
    await writeFile(
      join(directory, "核验材料.html"),
      await renderReview(pack),
      { flag: "wx" },
    );
    await writeFile(
      join(directory, "检查结果.md"),
      `# 公开来源检查\n\n${pack.createdAt}\n\n首次获取只建立基线，失败表示本次未核验；不自动修改材料。摘录有限且未保留网页全文。\n\n| 材料 | 结果 | 比较 |\n|---|---|---|\n` +
        observations
          .map(
            (o, i) =>
              `| ${catalog.materials[i].title.replaceAll("|", "/")} | ${o.current.code} | ${compare(o.current, o.previous || undefined).state} |`,
          )
          .join("\n") +
        "\n",
      { flag: "wx" },
    );
    const temp = join(root, `latest-${randomUUID()}.tmp`);
    await writeFile(temp, JSON.stringify({ id, checksum: pack.checksum }));
    await rename(temp, join(root, "latest.json"));
    return { directory, pack };
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
