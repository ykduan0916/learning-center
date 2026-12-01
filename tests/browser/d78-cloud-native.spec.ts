import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { assertTestDatabase } from "../database-cleanup";

const email = "d78-cloud-native@example.test";
const reportDir = `${process.env.LEARNING_ACCEPTANCE_DIR}/d78-cloud-native`;
let db: typeof import("../../src/lib/db").pool;

test.beforeAll(async () => {
  db = (await import("../../src/lib/db")).pool;
  await assertTestDatabase(
    db,
    new URL(process.env.DATABASE_URL!).pathname.slice(1),
  );
  await mkdir(reportDir, { recursive: true });
  const existing = (
    await db.query('SELECT id FROM "user" WHERE email=$1', [email])
  ).rows[0];
  if (!existing && process.env.E2E_PHASE !== "reopen") {
    await (await import("../../src/lib/auth"))
      .createAuth(true)
      .api.signUpEmail({
        body: {
          name: "D78云原生课程合成验收",
          email,
          password: process.env.E2E_PASSWORD!,
        },
      });
  }
});

test.afterAll(async () => {
  await db.end();
});

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(process.env.E2E_PASSWORD!);
  const [res] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/auth/sign-in/email") &&
        r.request().method() === "POST",
    ),
    page.getByRole("button", { name: "登录", exact: true }).click(),
  ]);
  expect(res.status()).toBe(200);
  await expect(page).toHaveURL(/\/(profile)?$/);
}

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await page.screenshot({
    path: `${reportDir}/${name}.png`,
    fullPage: false,
    animations: "disabled",
  });
  const overflow = await page.evaluate(() => {
    const sw = document.documentElement.scrollWidth;
    const iw = window.innerWidth;
    return { ok: sw <= iw + 1, sw, iw };
  });
  expect(
    overflow.ok,
    `horizontal overflow on ${name}: scrollWidth=${overflow.sw} > innerWidth=${overflow.iw}`,
  ).toBe(true);
}

test("D78 2 号第 7 方向两门课阶梯、云原生 3 节速通卡引导与亮/暗/手机渲染验收", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);

  if (process.env.E2E_PHASE === "reopen") {
    await page.goto(
      "/learn/topics/public-course-containers-kubernetes-and-cloud-native-1",
    );
    await expect(page.locator("h1")).toContainText("Docker Compose");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    await page.goto(
      "/learn/topics/public-course-containers-kubernetes-and-cloud-native-3",
    );
    await expect(page.locator("h1")).toContainText("Helm");
    await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
    return;
  }

  // 1. Domain #2 Delivery track shows 2-course ladder (delivery-engineering + containers-kubernetes-and-cloud-native)
  await page.goto("/courses?domain=software-databases&track=delivery");
  await expect(page.locator(".curriculum-course")).toHaveCount(2);
  await expect(
    page.getByText(
      "容器化、Kubernetes 与云原生基础设施：隔离内核、集群编排与声明式 IaC",
    ),
  ).toBeVisible();
  await capture(page, "01-delivery-track-2-courses-1440");

  // 2. Lesson 1: Docker kernel isolation + keyboard Enter expanding VM vs Container bridge card
  await page.goto(
    "/learn/topics/public-course-containers-kubernetes-and-cloud-native-1",
  );
  await expect(page.locator("h1")).toContainText("Docker Compose");
  const l1Bridge = page.locator(".lesson-bridge-card").first();
  await expect(l1Bridge).toBeVisible();
  await l1Bridge.scrollIntoViewIfNeeded();
  await l1Bridge.locator("> summary.lesson-bridge-summary").focus();
  await page.keyboard.press("Enter");
  await expect(l1Bridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "02-docker-cgroups-bridge-expanded-1440");

  // 3. Lesson 2: K8s 5-hop bridge card + StatefulSet/NetworkPolicy YAML in Dark Mode
  await page.goto(
    "/learn/topics/public-course-containers-kubernetes-and-cloud-native-2",
  );
  await expect(page.locator("h1")).toContainText("StatefulSet");
  const l2Bridge = page.locator(".lesson-bridge-card").first();
  await expect(l2Bridge).toBeVisible();
  await l2Bridge.locator("> summary.lesson-bridge-summary").click();
  await expect(l2Bridge).toHaveAttribute("open", "");
  await expect(page.locator("pre").first()).toBeVisible();
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await l2Bridge.scrollIntoViewIfNeeded();
  await capture(page, "03-k8s-5hop-bridge-dark-1440");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // 4. Lesson 3: Helm / GitOps / OpenTofu on 390x844 mobile + reduced-motion
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/learn/topics/public-course-containers-kubernetes-and-cloud-native-3",
  );
  await expect(page.locator("h1")).toContainText("Helm");
  const l3Bridge = page.locator(".lesson-bridge-card").first();
  await expect(l3Bridge).toBeVisible();
  await l3Bridge.scrollIntoViewIfNeeded();
  await l3Bridge.locator("> summary.lesson-bridge-summary").click();
  await expect(l3Bridge).toHaveAttribute("open", "");
  await expect(page.locator(".knowledge-math-error")).toHaveCount(0);
  await capture(page, "04-helm-gitops-iac-mobile-390");
});
