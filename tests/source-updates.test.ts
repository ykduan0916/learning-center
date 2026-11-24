import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  readdir,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  inspectSource,
  extract,
  compare,
  digest,
  assertScope,
} from "../tools/source-updates/evidence";
import {
  parsePackage,
  planRevision,
  seal,
  type CheckPackage,
} from "../tools/source-updates/package";
import {
  preparePublication,
  publishRevision,
} from "../tools/source-updates/publish";
import { checkSources } from "../tools/source-updates/check";
import {
  syntheticHtml,
  syntheticPackage,
  syntheticProposal,
  changedEvidence,
} from "./fixtures/source-updates";
let p: CheckPackage, temp: string;
before(async () => {
  p = await syntheticPackage();
  await mkdir("work/source-updates", { recursive: true });
  temp = await mkdtemp(resolve("work/source-updates/test-"));
});
after(async () => {
  if (temp) await rm(temp, { recursive: true, force: true });
});
const request =
  (body: string, init: ResponseInit = {}) =>
  async () =>
    new Response(body, {
      headers: { "content-type": "text/html;charset=utf-8" },
      ...init,
    });
async function files() {
  const dir = await mkdtemp(join(temp, "case-"));
  const catalog = join(dir, "catalog.json"),
    pack = join(dir, "check.json"),
    draft = join(dir, "draft.json");
  await writeFile(catalog, JSON.stringify(p.catalog));
  await writeFile(pack, JSON.stringify(p));
  await writeFile(draft, JSON.stringify(syntheticProposal(p)));
  return { dir, catalog, pack, draft, archive: join(dir, "archive") };
}
test("初次核验、相同文本和文本变化分别显示；导航变化不冒充正文更新", () => {
  const e = p.observations[0].current;
  assert.equal(compare(e).state, "initial");
  assert.equal(compare({ ...e, etag: "changed" }, e).state, "unchanged");
  assert(compare({ ...e, etag: "changed" }, e).metadataChanged);
  assert.equal(compare(changedEvidence(e), e).state, "changed");
  assert.equal(
    extract(syntheticHtml().replace("不应进入正文的导航", "新的导航")).digest,
    e.digest,
  );
});
test("重复段落减少也能定位，段落换序不虚构新增内容", () => {
  const e = p.observations[0].current;
  const f = e.fragments[0];
  const previous = { ...e, digest: digest("two"), fragments: [f, f] },
    now = { ...e, fragments: [f] };
  assert.equal(compare(now, previous).removed.length, 1);
});
test("失败不抹除旧基线；新实际地址要求重新建立基线", () => {
  const e = p.observations[0].current;
  assert.equal(compare({ ...e, state: "unverified" }, e).state, "unverified");
  assert.equal(compare({ ...e, finalUrl: e.url + "?v=2" }, e).state, "initial");
});
test("仅保留1000字符以内短摘录，脚本正文不进入摘要", () => {
  const e = extract(
    syntheticHtml().replace(
      "</main>",
      "<script>steal-secret()</script></main>",
    ),
  );
  assert(e.fragments.reduce((n, f) => n + f.excerpt.length, 0) <= 1000);
  assert(!JSON.stringify(e).includes("steal-secret"));
  assert(e.characters > 1000);
  assert.throws(() => extract("<p>x</p>".repeat(5001)), /FRAGMENT_LIMIT/);
});
test("拒绝任意URL和目录范围扩大", async () => {
  await assert.rejects(
    inspectSource(
      { ...p.catalog.materials[0], url: "https://example.test/" },
      request(""),
    ),
    /UNAPPROVED_REDIRECT/,
  );
  const c = structuredClone(p.catalog);
  c.materials[0].domain = "额外领域";
  assert.throws(() => assertScope(c), /SOURCE_SCOPE_CHANGED/);
});
test("跨来源和循环跳转有限拒绝，同源跳转记录实际地址", async () => {
  const m = p.catalog.materials[0];
  const cross = await inspectSource(
    m,
    async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://example.test/" },
      }),
  );
  assert.equal(cross.code, "UNAPPROVED_REDIRECT");
  let calls = 0;
  const loop = await inspectSource(m, async () => {
    calls++;
    return new Response(null, { status: 302, headers: { location: m.url } });
  });
  assert.equal(loop.code, "REDIRECT_LIMIT");
  assert.equal(calls, 4);
  calls = 0;
  const same = await inspectSource(m, async () =>
    ++calls === 1
      ? new Response(null, {
          status: 301,
          headers: { location: m.url + "?moved=1" },
        })
      : request(syntheticHtml())(),
  );
  assert.equal(same.state, "readable");
  assert(same.finalUrl.endsWith("moved=1"));
});
test("访问拒绝、登录页、稀薄页面和内容类型分别留下缺口", async () => {
  const m = p.catalog.materials[0];
  for (const [body, init, code] of [
    ["", { status: 403 }, "HTTP_403"],
    [syntheticHtml().replace("合成来源", "Sign in"), {}, "ACCESS_CHALLENGE"],
    ["<main>很短</main>", {}, "INSUFFICIENT_TEXT"],
    [
      "{}",
      { headers: { "content-type": "application/json" } },
      "CONTENT_TYPE_UNSUPPORTED",
    ],
    [
      syntheticHtml(),
      { headers: { "content-type": "text/html;charset=gbk" } },
      "CHARSET_UNSUPPORTED",
    ],
  ] as const) {
    assert.equal((await inspectSource(m, request(body, init))).code, code);
  }
});
test("响应头及流式体积均受上限约束", async () => {
  const m = p.catalog.materials[0];
  assert.equal(
    (
      await inspectSource(
        m,
        request("", {
          headers: { "content-type": "text/html", "content-length": "3000000" },
        }),
      )
    ).code,
    "RESPONSE_TOO_LARGE",
  );
  assert.equal(
    (await inspectSource(m, request("x".repeat(2097153)))).code,
    "RESPONSE_TOO_LARGE",
  );
});
test("超时终止，无自动重试；网络错误不泄露原始错误信息", async () => {
  let calls = 0;
  const wait: typeof fetch = async (_, opts) => {
    calls++;
    return new Promise((_, reject) =>
      opts!.signal!.addEventListener("abort", () =>
        reject(Error("private diagnostics")),
      ),
    );
  };
  assert.equal(
    (await inspectSource(p.catalog.materials[0], wait, 5)).code,
    "TIMEOUT",
  );
  assert.equal(calls, 1);
  assert.equal(
    (
      await inspectSource(p.catalog.materials[0], async () => {
        throw Error("private diagnostics");
      })
    ).code,
    "NETWORK_ERROR",
  );
});
test("包篡改、错配来源、重复依据拒绝", () => {
  const c = structuredClone(p);
  c.observations[0].current.title = "改动";
  assert.throws(() => parsePackage(c), /INTEGRITY/);
  const { checksum, ...b } = p;
  assert.throws(
    () =>
      parsePackage(
        seal({
          ...b,
          observations: [b.observations[1], ...b.observations.slice(1)],
        }),
      ),
    /DUPLICATE/,
  );
});
test("实际修订按卡更新日期，其他11卡与目录全局日期保持", () => {
  const plan = planRevision(p, syntheticProposal(p), p.catalog);
  assert.equal(plan.after.materials[0].checkedAt, "2026-11-08");
  assert.deepEqual(plan.after.materials.slice(1), p.catalog.materials.slice(1));
  assert.equal(plan.after.checkedAt, p.catalog.checkedAt);
  assert.notEqual(
    digest(plan.after.materials[0]),
    digest(p.catalog.materials[0]),
  );
});
test("未知/错误草案字段、覆盖层级、错包及缺少审核不得发布", () => {
  for (const modify of [
    (x: any) => (x.changes[0].patch.url = "https://example.test"),
    (x: any) => (x.changes[0].patch.coverage = "editorial_card"),
    (x: any) => (x.changes[0].reviewed = false),
    (x: any) => (x.packageId = "other"),
    (x: any) => (x.changes[0].evidenceHash = "f".repeat(64)),
  ]) {
    const d = syntheticProposal(p);
    modify(d);
    assert.throws(() => planRevision(p, d, p.catalog));
  }
});
test("无变化不制造新版本，未核验卡不得提高核验日期", () => {
  let d = syntheticProposal(p);
  d.changes[0].patch.summary = p.catalog.materials[0].summary;
  assert.throws(() => planRevision(p, d, p.catalog), /NO_CONTENT_CHANGE/);
  const { checksum, ...body } = structuredClone(p);
  body.observations[0].current.state = "unverified";
  const pack = seal(body);
  assert.throws(
    () => planRevision(pack, syntheticProposal(pack), pack.catalog),
    /UNVERIFIED/,
  );
});
test("预览不写目录；确认不匹配拒绝；显式确认才原子发布且保留原版", async () => {
  const f = await files(),
    before = await readFile(f.catalog, "utf8"),
    plan = await preparePublication(f.catalog, f.pack, f.draft);
  assert.equal(await readFile(f.catalog, "utf8"), before);
  await assert.rejects(
    publishRevision(f.catalog, f.archive, f.pack, f.draft, "wrong"),
    /CONFIRMATION/,
  );
  assert.equal(await readFile(f.catalog, "utf8"), before);
  const receipt = await publishRevision(
    f.catalog,
    f.archive,
    f.pack,
    f.draft,
    plan.confirmation,
  );
  assert.equal(
    await readFile(join(receipt.archive, "before.json"), "utf8"),
    before,
  );
  assert.deepEqual(JSON.parse(await readFile(f.catalog, "utf8")), plan.after);
  assert(await readFile(join(receipt.archive, "published.json"), "utf8"));
});
test("旧草案及持锁时拒绝，不部分覆盖", async () => {
  const f = await files(),
    plan = await preparePublication(f.catalog, f.pack, f.draft);
  await writeFile(f.catalog + ".publish.lock", "");
  await assert.rejects(
    publishRevision(f.catalog, f.archive, f.pack, f.draft, plan.confirmation),
    /LOCKED/,
  );
  await rm(f.catalog + ".publish.lock");
  const changed = structuredClone(p.catalog);
  changed.materials[1].summary = "另一批已经发布的说明";
  await writeFile(f.catalog, JSON.stringify(changed));
  await assert.rejects(
    publishRevision(f.catalog, f.archive, f.pack, f.draft, plan.confirmation),
    /CATALOG_CHANGED/,
  );
  assert.deepEqual(JSON.parse(await readFile(f.catalog, "utf8")), changed);
});
test("同一草案同时发布只有一个成功，另一个不覆盖", async () => {
  const f = await files(),
    plan = await preparePublication(f.catalog, f.pack, f.draft);
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      publishRevision(f.catalog, f.archive, f.pack, f.draft, plan.confirmation),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.deepEqual(JSON.parse(await readFile(f.catalog, "utf8")), plan.after);
  assert.equal((await readdir(f.archive)).length, 1);
});
test("整批检查仅12个地址；失败后继续保留最近成功基线；不修改材料目录", async () => {
  const f = await files(),
    root = join(f.dir, "checks"),
    before = await readFile(f.catalog, "utf8");
  const first = await checkSources(f.catalog, root, request(syntheticHtml()));
  assert(
    first.pack.observations.every(
      (x) => compare(x.current).state === "initial",
    ),
  );
  const second = await checkSources(
    f.catalog,
    root,
    request("", { status: 503 }),
  );
  assert(
    second.pack.observations.every((x) => x.previous?.state === "readable"),
  );
  const third = await checkSources(f.catalog, root, request(syntheticHtml()));
  assert(
    third.pack.observations.every(
      (x) => compare(x.current, x.previous!).state === "unchanged",
    ),
  );
  assert.equal(await readFile(f.catalog, "utf8"), before);
});

test("部分响应不冒充完整采集，基线文件缺失时不悄悄重置", async () => {
  assert.equal(
    (
      await inspectSource(
        p.catalog.materials[0],
        request(syntheticHtml(), { status: 206 }),
      )
    ).code,
    "HTTP_206",
  );
  const f = await files(),
    root = join(f.dir, "checks");
  await mkdir(root);
  await writeFile(
    join(root, "latest.json"),
    JSON.stringify({ id: "check-missing", checksum: "0".repeat(64) }),
  );
  let called = false;
  await assert.rejects(
    checkSources(f.catalog, root, async () => {
      called = true;
      return request(syntheticHtml())();
    }),
    /ENOENT/,
  );
  assert.equal(called, false);
});
test("真实CLI先展示具体修订，再经输入确认发布；取消不写入（隔离副本）", async () => {
  const { cp } = await import("node:fs/promises"),
    { spawn } = await import("node:child_process");
  const f = await files();
  await mkdir(join(f.dir, "tools"));
  await cp(
    resolve("tools/source-updates"),
    join(f.dir, "tools/source-updates"),
    { recursive: true },
  );
  await mkdir(join(f.dir, "src/lib/recommendation"), { recursive: true });
  await cp(
    resolve("src/lib/recommendation/public-catalog.ts"),
    join(f.dir, "src/lib/recommendation/public-catalog.ts"),
  );
  await mkdir(join(f.dir, "content/recommendation"), { recursive: true });
  const target = join(f.dir, "content/recommendation/materials-v1.json");
  await cp(f.catalog, target);
  await writeFile(
    join(f.dir, "package.json"),
    JSON.stringify({ type: "module" }),
  );
  const plan = await preparePublication(target, f.pack, f.draft);
  const run = (answer: string) =>
    new Promise<string>((accept, reject) => {
      let output = "",
        sent = false;
      const child = spawn(
        resolve("node_modules/.bin/tsx"),
        [
          join(f.dir, "tools/source-updates/cli.ts"),
          "publish",
          f.pack,
          f.draft,
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
      );
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(Error("CLI_TIMEOUT"));
      }, 10000);
      child.stdout.on("data", (chunk) => {
        output += chunk;
        if (!sent && output.includes("其他输入取消：")) {
          sent = true;
          assert(output.includes("原：") && output.includes("新："));
          child.stdin.end(answer + "\n");
        }
      });
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", reject);
      child.on("close", (code) => {
        clearTimeout(timer);
        code === 0 ? accept(output) : reject(Error(output));
      });
    });
  const before = await readFile(target, "utf8");
  assert((await run("取消")).includes("已取消"));
  assert.equal(await readFile(target, "utf8"), before);
  assert((await run(plan.confirmation)).includes("已发布"));
  assert.deepEqual(JSON.parse(await readFile(target, "utf8")), plan.after);
});
