// Editorial acceptance: replay only exported public publications in an isolated DB.
import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";
const report = process.env.LEARNING_ACCEPTANCE_DIR!;
const email = "real-content-review@example.test";
const fixture = JSON.parse(
  await readFile(
    "work/content-pipeline-release/published-fixture-2.json",
    "utf8",
  ),
);
let db: typeof import("../../src/lib/db").pool;
test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(report, { recursive: true });
  if (process.env.E2E_PHASE === "reopen") return;
  await db.query("BEGIN");
  try {
    for (const table of [
      "content_source_state",
      "content_source_snapshots",
      "content_generation_jobs",
      "content_teaching_drafts",
      "content_publications",
    ]) {
      for (const data of fixture[table]) {
        const row =
          table === "content_source_state"
            ? { ...data, snapshot_id: null, previous_snapshot_id: null }
            : data;
        await db.query(
          `INSERT INTO ${table} SELECT * FROM jsonb_populate_record(NULL::${table},$1::jsonb)`,
          [JSON.stringify(row)],
        );
      }
    }
    for (const row of fixture.content_source_state)
      await db.query(
        "UPDATE content_source_state SET snapshot_id=$2 WHERE source_id=$1",
        [row.source_id, row.snapshot_id],
      );
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  }
  // Validate the correction on exact public snapshots before touching the live publication.
  const { createEditorialRevision, readDraft, reviseDraft, publishDraft } =
    await import("../../src/lib/content-pipeline/store");
  const { digest } = await import("../../src/lib/content-pipeline/schema");
  const fix = JSON.parse(
    await readFile(
      "work/content-pipeline-release/forecast-formula-correction.json",
      "utf8",
    ),
  );
  const parent = (await readDraft(fix.draftId, db))!;
  const child = await createEditorialRevision(
    parent.id,
    digest(parent.draft),
    "isolated-editor",
    db,
  );
  const corrected = await reviseDraft(
    child.id,
    digest(parent.draft),
    fix.draft,
    fix.note,
    "isolated-editor",
    db,
  );
  await publishDraft(
    child.id,
    corrected.digest,
    fix.note,
    db,
    "isolated-editor",
  );
  const sales = JSON.parse(
    await readFile("work/content-pipeline-release/sales-reviewed.json", "utf8"),
  );
  const salesDraft = (await readDraft(sales.draftId, db))!;
  const salesEdit = await reviseDraft(
    sales.draftId,
    digest(salesDraft.draft),
    sales.draft,
    sales.note,
    "isolated-editor",
    db,
  );
  await publishDraft(
    sales.draftId,
    salesEdit.digest,
    sales.note,
    db,
    "isolated-editor",
  );
  fixture.content_publications = (
    await db.query(
      "SELECT * FROM content_publications WHERE active ORDER BY lesson_id",
    )
  ).rows;
  await (await import("../../src/lib/auth")).createAuth(true).api.signUpEmail({
    body: {
      name: "公开教材渲染验收",
      email,
      password: process.env.E2E_PASSWORD!,
    },
  });
});
test.afterAll(async () => {
  await db.end();
});
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page
    .getByLabel("密码", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/(profile)?$/);
  if (new URL(page.url()).pathname === "/profile") {
    for (let i = 0; i < 3; i++)
      await page.getByRole("button", { name: "稍后再说", exact: true }).click();
    await page
      .getByRole("button", { name: "保存我的起点", exact: true })
      .click();
    await expect(page).toHaveURL(/\/$/);
  }
}
test("实际已发布教材：完整正文、公式代码、手机阅读与练习读回", async ({
  page,
}) => {
  test.setTimeout(90000);
  await login(page);
  if (process.env.E2E_PHASE === "reopen") {
    const saved = JSON.parse(await readFile(`${report}/attempt.json`, "utf8"));
    await page.goto(saved.url);
    await expect(page.getByLabel("现在的想法（不确定也可以）")).toHaveValue(
      "先固定训练截止时间，再比较同一验证窗口的预测误差。",
    );
    return;
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const p of fixture.content_publications) {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(`/learn/topics/${p.lesson_id}`);
    await expect(
      page.getByRole("heading", { name: p.content.unit.title, exact: true }),
    ).toBeVisible();
    await expect(page.locator(".lesson-article")).toBeVisible();
    const sources = page.locator(".lesson-evidence").first();
    await expect(sources).not.toHaveAttribute("open", "");
    await sources.getByText("核对本节出处", { exact: true }).click();
    await expect(sources.locator("a").first()).toBeVisible();
    await sources.getByText("核对本节出处", { exact: true }).click();
    expect(await page.locator(".lesson-article").innerText()).not.toMatch(
      /\[S\d+\]/,
    );
    if (p.lesson_id.includes("forecast"))
      expect(
        await page.locator(".lesson-article .katex").count(),
      ).toBeGreaterThan(4);
    if (p.lesson_id.includes("qc-fees"))
      await expect(
        page.locator("pre").filter({ hasText: "OrderFactory.LimitOrder" }),
      ).toBeVisible();
    await page.screenshot({
      path: `${report}/${p.lesson_id}-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.screenshot({
      path: `${report}/${p.lesson_id}-phone.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  const forecast = fixture.content_publications.find((p: any) =>
    p.lesson_id.includes("forecast"),
  );
  await page.goto(`/learn/topics/${forecast.lesson_id}`);
  await page
    .getByRole("button", { name: "开始练习", exact: true })
    .click();
  await expect(page).toHaveURL(/\/learn\/session\//);
  await expect(page.getByLabel("现在的想法（不确定也可以）")).toBeEnabled();
  await page
    .getByLabel("现在的想法（不确定也可以）")
    .fill("先固定训练截止时间，再比较同一验证窗口的预测误差。");
  await page.getByRole("button", { name: "记录这个起点", exact: true }).click();
  await expect(
    page.getByText("这次原答已保存；后续修改不会覆盖它。", { exact: true }),
  ).toBeVisible();
  await writeFile(
    `${report}/attempt.json`,
    JSON.stringify({ url: new URL(page.url()).pathname }),
  );
  expect(errors).toEqual([]);
  await writeFile(
    `${report}/actual-content-check.json`,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        content:
          "exact reviewed public snapshots replayed in random isolated database",
        lessons: fixture.content_publications.map((p: any) => ({
          id: p.lesson_id,
          title: p.content.unit.title,
          version: p.version,
        })),
        pageErrors: errors,
        productionPersonalWrites: false,
        source: JSON.parse(
          await readFile(".next-test/learning-source.json", "utf8"),
        ).fingerprint,
        planHashes: Object.fromEntries(
          await Promise.all(
            ["forecast-formula-correction", "sales-reviewed"].map(
              async (name) => [
                name,
                createHash("sha256")
                  .update(
                    await readFile(
                      `work/content-pipeline-release/${name}.json`,
                    ),
                  )
                  .digest("hex"),
              ],
            ),
          ),
        ),
      },
      null,
      2,
    ),
  );
});
