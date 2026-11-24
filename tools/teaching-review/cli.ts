import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createPacket, inspectPacket } from "./packet";
import { parseFeedback, summarize } from "./schema";

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "build") {
    if (args.some((a) => a !== "--open"))
      throw Error("用法：cli.ts build [--open]");
    const result = spawnSync(
      resolve("node_modules/.bin/tsx"),
      ["scripts/samples/validate.ts"],
      { encoding: "utf8", timeout: 60000 },
    );
    if (result.status !== 0)
      throw Error(
        `已有教学样本检查未通过，停止生成审核包。\n${result.stderr || result.stdout}`,
      );
    const directory = await createPacket();
    const inspection = await inspectPacket(directory, true);
    console.log(
      JSON.stringify(
        {
          status: "ready-for-recording",
          directory,
          page: resolve(directory, "index.html"),
          current: inspection.current,
          limits: [
            "工具不判断真人试学是否发生或完成",
            "领域审核结论需由实际审核者提供",
            "不等于内容发布许可",
          ],
        },
        null,
        2,
      ),
    );
    if (args.includes("--open")) {
      const child = spawn(
        "open",
        [pathToFileURL(resolve(directory, "index.html")).href],
        { stdio: "ignore" },
      );
      await new Promise<void>((accept, reject) => {
        child.on("error", reject);
        child.on("exit", (code) =>
          code === 0
            ? accept()
            : reject(Error("浏览器未打开，请手动双击生成的index.html。")),
        );
      });
    }
    return;
  }
  if (command === "check") {
    const historical = args.includes("--historical");
    const paths = args.filter((a) => a !== "--historical");
    if (!paths[0] || paths.length > 101)
      throw Error(
        "用法：cli.ts check <审核包目录> [最多100个反馈文件] [--historical]",
      );
    const inspection = await inspectPacket(resolve(paths[0]), true);
    const records = [];
    for (const path of paths.slice(1)) {
      const info = await stat(path);
      if (!info.isFile() || info.size > 512 * 1024)
        throw Error("反馈文件需为不超过512KB的普通文件。");
      records.push(
        parseFeedback(
          JSON.parse(await readFile(path, "utf8")),
          inspection.manifest.refs,
        ),
      );
    }
    console.log(
      JSON.stringify(
        {
          packetId: inspection.manifest.id,
          integrity: "passed",
          current: inspection.current,
          changedFiles: inspection.changedFiles,
          status: !inspection.current
            ? "historical-content-needs-recheck"
            : "structure-checked-only",
          summary: summarize(records),
          note: historical
            ? "只解释原包对应的历史反馈；不能据此批准当前内容。"
            : "结构检查不认证身份、意见或教学效果。",
        },
        null,
        2,
      ),
    );
    if (!inspection.current && !historical) process.exitCode = 2;
    return;
  }
  throw Error(
    "用法：cli.ts build [--open] 或 cli.ts check <包目录> [反馈文件...] [--historical]",
  );
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "审核工具未完成。");
  process.exitCode = 1;
});
