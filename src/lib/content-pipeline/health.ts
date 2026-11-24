import { readFile } from "node:fs/promises";
export async function contentWorkerHealth() {
  if (
    process.env.LEARNING_E2E === "1" ||
    /^learning_(test|e2e|upgrade|restore)_/.test(
      new URL(
        process.env.DATABASE_URL || "postgres://localhost/unset",
      ).pathname.slice(1),
    )
  )
    return { status: "test", lastSeen: null };
  try {
    const data = JSON.parse(
      await readFile(".runtime/content-worker-status.json", "utf8"),
    );
    const lastSeen = Date.parse(data.lastSeen);
    if (!Number.isFinite(lastSeen) || Date.now() - lastSeen > 60000)
      return { status: "unavailable", lastSeen: data.lastSeen || null };
    return {
      status: ["working", "waiting", "failed"].includes(data.status)
        ? data.status
        : "unavailable",
      lastSeen: data.lastSeen,
    };
  } catch {
    return { status: "unavailable", lastSeen: null };
  }
}
