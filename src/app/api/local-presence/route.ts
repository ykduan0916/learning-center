import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
export const dynamic = "force-dynamic";
/**
 * D54 / P1-1：打开的页面定期报告“在用”，供一键启动的正式服务判断空闲。
 * 只写入一个时间戳文件，不含任何账号或学习数据；写入失败时记录错误并返回 500，不静默吞异常。
 */
export async function recordPresence(targetFile = ".runtime/presence") {
  await mkdir(/*turbopackIgnore: true*/ path.dirname(targetFile), {
    recursive: true,
  });
  await writeFile(/*turbopackIgnore: true*/ targetFile, new Date().toISOString(), {
    mode: 0o600,
  });
}

export async function POST() {
  try {
    const defaultPresenceFile =
      process.env.VERCEL === "1"
        ? "/tmp/learning-presence"
        : ".runtime/presence";
    await recordPresence(
      process.env.LEARNING_PRESENCE_FILE || defaultPresenceFile,
    );
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    console.error("在用时间戳写入失败；活跃使用中也可能触发空闲停止。", e);
    return new Response(JSON.stringify({ ok: false, error: "PRESENCE_WRITE_FAILED" }), {
      status: 500,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "application/json; charset=utf-8",
      },
    });
  }
}
