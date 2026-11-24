import { readFile } from "node:fs/promises";
import { publicCatalogSchema } from "../../src/lib/recommendation/public-catalog";
import {
  inspectSource,
  digest,
  extract,
  type Evidence,
} from "../../tools/source-updates/evidence";
import { seal, type CheckPackage } from "../../tools/source-updates/package";
export const syntheticHtml = (label = "合成核验文本") =>
  `<html><head><title>合成来源</title></head><body><nav>不应进入正文的导航</nav><main>${Array.from({ length: 20 }, (_, i) => `<p>${label} ${i}：这是用于验证来源差异的合成说明，不是实际教材，也不代表教学内容已经审核。${"需要对照原来源的版本和适用范围。".repeat(8)}</p>`).join("")}</main></body></html>`;
export async function syntheticPackage() {
  const catalog = publicCatalogSchema.parse(
    JSON.parse(
      await readFile(
        new URL(
          "../../content/recommendation/materials-v1.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ),
  );
  const observations = [];
  for (const m of catalog.materials) {
    const current = await inspectSource(
      m,
      async () =>
        new Response(syntheticHtml(), {
          headers: { "content-type": "text/html;charset=utf-8" },
        }),
    );
    current.checkedAt = "2026-11-08T12:00:00.000Z";
    observations.push({ current, previous: null });
  }
  return seal({
    format: 1,
    id: "check-synthetic-acceptance",
    createdAt: "2026-11-08T12:00:00.000Z",
    catalog,
    catalogHash: digest(catalog),
    observations,
  });
}
export function syntheticProposal(p: CheckPackage) {
  return {
    format: 1,
    packageId: p.id,
    packageHash: p.checksum,
    changes: [
      {
        id: p.catalog.materials[0].id,
        evidenceHash: digest(p.observations[0].current),
        reviewed: true,
        note: "根据合成来源核对适用边界，用于测试修订过程。",
        patch: {
          summary:
            "合成修订：对比查询计划中的估计行数与实际行数，说明适用前提。",
        },
      },
    ],
  };
}
export function changedEvidence(e: Evidence) {
  return { ...e, ...extract(syntheticHtml("经过修改的合成段落")) };
}
