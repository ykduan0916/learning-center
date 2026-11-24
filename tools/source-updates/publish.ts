import {
  readFile,
  writeFile,
  mkdir,
  rename,
  open,
  unlink,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { loadPublicCatalog } from "../../src/lib/recommendation/public-catalog";
import { digest } from "./evidence";
import { parsePackage, planRevision } from "./package";
export async function readJson(path: string, max = 20 * 1024 * 1024) {
  const f = await open(path, "r");
  try {
    if ((await f.stat()).size > max) throw Error("FILE_TOO_LARGE");
    return JSON.parse(await f.readFile("utf8"));
  } finally {
    await f.close();
  }
}
export async function preparePublication(
  catalogPath: string,
  packagePath: string,
  proposalPath: string,
) {
  return planRevision(
    parsePackage(await readJson(packagePath)),
    await readJson(proposalPath, 64 * 1024),
    await loadPublicCatalog(catalogPath),
  );
}
export async function publishRevision(
  catalogPath: string,
  archiveRoot: string,
  packagePath: string,
  proposalPath: string,
  confirmation: string,
) {
  const lockPath = catalogPath + ".publish.lock";
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST")
      throw Error("PUBLICATION_LOCKED");
    throw e;
  }
  let temporary: string | undefined;
  try {
    const pack = parsePackage(await readJson(packagePath)),
      proposal = await readJson(proposalPath, 64 * 1024);
    const beforeBytes = await readFile(catalogPath, "utf8"),
      plan = planRevision(pack, proposal, JSON.parse(beforeBytes));
    if (plan.confirmation !== confirmation)
      throw Error("CONFIRMATION_MISMATCH");
    const id = `publication-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
    await mkdir(archiveRoot, { recursive: true });
    const archive = join(archiveRoot, id);
    await mkdir(archive);
    await writeFile(join(archive, "before.json"), beforeBytes, { flag: "wx" });
    await writeFile(
      join(archive, "after.json"),
      JSON.stringify(plan.after, null, 2) + "\n",
      { flag: "wx" },
    );
    await writeFile(
      join(archive, "review.json"),
      JSON.stringify(
        { package: pack, proposal: plan.proposal, changes: plan.changes },
        null,
        2,
      ),
      { flag: "wx" },
    );
    const receipt = {
      id,
      at: new Date().toISOString(),
      before: pack.catalogHash,
      after: digest(plan.after),
      confirmation,
    };
    await writeFile(
      join(archive, "prepared.json"),
      JSON.stringify(receipt, null, 2),
      { flag: "wx" },
    );
    temporary = join(dirname(catalogPath), `.catalog-${randomUUID()}.tmp`);
    const output = await open(temporary, "wx", 0o600);
    try {
      await output.writeFile(JSON.stringify(plan.after, null, 2) + "\n");
      await output.sync();
    } finally {
      await output.close();
    }
    // Cooperative lock + final compare protects stale proposals; unmanaged concurrent edits remain outside this protocol.
    if ((await readFile(catalogPath, "utf8")) !== beforeBytes)
      throw Error("CATALOG_CHANGED");
    await rename(temporary, catalogPath);
    temporary = undefined;
    const dir = await open(dirname(catalogPath), "r");
    try {
      await dir.sync();
    } finally {
      await dir.close();
    }
    try {
      await writeFile(
        join(archive, "published.json"),
        JSON.stringify(receipt, null, 2),
        { flag: "wx" },
      );
    } catch {
      throw Error(`PUBLICATION_APPLIED_RECEIPT_INCOMPLETE:${archive}`);
    }
    return { archive, ...receipt };
  } finally {
    if (temporary) await unlink(temporary).catch(() => {});
    await lock.close();
    await unlink(lockPath);
  }
}
