import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { checkSources } from "./check";
import { preparePublication, publishRevision } from "./publish";
const root = resolve(fileURLToPath(new URL("../..", import.meta.url))),
  catalog = join(root, "content/recommendation/materials-v1.json"),
  workspace = join(root, "work/source-updates");
process.chdir(root);
const clean = (s: string) =>
  s
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/\\ /g, " ");
async function main() {
  const action = process.argv[2];
  if (action === "check") {
    const { directory } = await checkSources(
      catalog,
      join(workspace, "checks"),
    );
    console.log(`检查包已保存：${directory}\n当前材料目录未修改。`);
    if (process.argv.includes("--open")) {
      const r = spawnSync("open", [join(directory, "核验材料.html")]);
      if (r.status) throw Error("OPEN_REVIEW_FAILED");
    }
    return;
  }
  if (action === "publish" || action === "preview") {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      const packagePath = clean(
        process.argv[3] ||
          (await rl.question("拖入审核包里的 check.json，然后回车：")),
      );
      const proposalPath = clean(
        process.argv[4] ||
          (await rl.question("拖入已下载的修订草案 JSON，然后回车：")),
      );
      const plan = await preparePublication(catalog, packagePath, proposalPath);
      console.log("\n以下为待发布的具体修订，当前尚未写入：");
      for (const c of plan.changes) {
        console.log(
          `\n${c.title} (${c.id})\n依据：${c.note}\n逐卡核验日期：${c.checkedAt}`,
        );
        for (const f of c.fields)
          console.log(`${f.field}\n  原：${f.before}\n  新：${f.after}`);
      }
      console.log(
        "\n发布会更新公开材料卡，并使引用旧版本的推荐说明失效。私人笔记、路线和学习快照不改。没有新增专业审核结论。",
      );
      if (action === "preview") return;
      const answer = await rl.question(
        `核对以上实际差异。确认发布请输入 ${plan.confirmation}，其他输入取消：`,
      );
      if (answer.trim() !== plan.confirmation) {
        console.log("已取消，公开材料未修改。");
        return;
      }
      const receipt = await publishRevision(
        catalog,
        join(workspace, "publications"),
        packagePath,
        proposalPath,
        answer.trim(),
      );
      console.log(`已发布，原版与依据保留在：${receipt.archive}`);
    } finally {
      rl.close();
    }
    return;
  }
  throw Error(
    "用法：tsx tools/source-updates/cli.ts check [--open] | preview <check.json> <草案.json> | publish [check.json 草案.json]",
  );
}
main().catch((e) => {
  console.error("未完成：", e instanceof Error ? e.message : "未知错误");
  console.error(
    "保留当前文件，不自动覆盖、重试或解除锁。如提示锁或版本冲突，请按项目文档核对后再处理。",
  );
  process.exitCode = 1;
});
