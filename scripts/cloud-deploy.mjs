#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

const GITHUB_USER = process.env.GITHUB_USER || "ykduan0916";
const REPO_NAME = process.env.GITHUB_REPO || "learning-center";
const FULL_REPO = `${GITHUB_USER}/${REPO_NAME}`;

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    stdio: opts.capture ? ["inherit", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    env: { ...process.env, ...(opts.env || {}) },
  });
  if (res.status !== 0 && !opts.allowFail) {
    throw new Error(
      `命令执行失败 (${cmd} ${args.join(" ")}): ${res.stderr || res.stdout || res.status}`,
    );
  }
  return res;
}

async function ensureGitHubRepoAndPush() {
  console.log("\n=== [1/3] 检查 GitHub 登录与私有仓库推送 ===");
  const status = run("gh", ["auth", "status"], { capture: true, allowFail: true });
  if (status.status !== 0) {
    console.log("请在弹出的浏览器中完成 GitHub 授权登录（账号：ykduan0916）…");
    run("gh", [
      "auth",
      "login",
      "--hostname",
      "github.com",
      "--git-protocol",
      "https",
      "--web",
    ]);
  }
  run("gh", ["auth", "setup-git"]);

  const view = run("gh", ["repo", "view", FULL_REPO], {
    capture: true,
    allowFail: true,
  });
  if (view.status !== 0) {
    console.log(`正在创建 GitHub 私有仓库 ${FULL_REPO} 并推送代码…`);
    run("gh", [
      "repo",
      "create",
      FULL_REPO,
      "--private",
      "--source=.",
      "--remote=origin",
      "--push",
    ]);
  } else {
    console.log(`远程仓库 ${FULL_REPO} 已存在，正在推送最新 main 分支…`);
    run("git", [
      "remote",
      "set-url",
      "origin",
      `https://github.com/${FULL_REPO}.git`,
    ]);
    run("git", ["push", "-u", "origin", "main"]);
  }
  console.log(`✅ GitHub 私有仓库已同步：https://github.com/${FULL_REPO}`);
}

async function ensureNeonDatabaseAndSync() {
  console.log("\n=== [2/3] 配置 Neon Serverless PostgreSQL 并同步本机 47 张表 ===");
  const forceLogin = process.argv.includes("--login") || Boolean(process.stdout.isTTY);
  let cloudUrl = process.env.CLOUD_DATABASE_URL?.trim() || "";

  const me = run("neonctl", ["me", "--output", "json"], {
    capture: true,
    allowFail: true,
  });
  let isPermanentLogin = false;
  if (me.status === 0 && me.stdout) {
    try {
      const meJson = JSON.parse(me.stdout);
      isPermanentLogin = meJson.auth_method !== "claimable" && Boolean(meJson.id || meJson.email);
    } catch {}
  }

  if (!isPermanentLogin && forceLogin) {
    console.log("请在弹出的浏览器中完成 Neon 授权登录（直接点击 Continue with GitHub）…");
    run("neonctl", ["login"]);
    isPermanentLogin = true;
  }

  if (isPermanentLogin) {
    const listRes = run("neonctl", ["projects", "list", "--output", "json"], {
      capture: true,
      allowFail: true,
    });
    let projectId = "";
    if (listRes.status === 0 && listRes.stdout) {
      try {
        const parsed = JSON.parse(listRes.stdout);
        const projects = Array.isArray(parsed)
          ? parsed
          : parsed.projects || [];
        const found =
          projects.find((p) => p.name === "learning-center") || projects[0];
        if (found) projectId = found.id;
      } catch {}
    }
    if (!projectId) {
      console.log("正在您的 Neon 账号下创建 PostgreSQL 17 免费云端数据库项目 (learning-center)…");
      const createRes = run(
        "neonctl",
        [
          "projects",
          "create",
          "--name",
          "learning-center",
          "--pg-version",
          "17",
          "--output",
          "json",
        ],
        { capture: true },
      );
      const created = JSON.parse(createRes.stdout);
      projectId = created.project?.id || created.id;
    }
    const csRes = run(
      "neonctl",
      [
        "connection-string",
        "--project-id",
        projectId,
        "--pooled",
      ],
      { capture: true },
    );
    cloudUrl = csRes.stdout.trim();
    writeFileSync(path.join(process.cwd(), ".runtime", "cloud-db-url.txt"), cloudUrl, {
      mode: 0o600,
    });
  }

  if (!cloudUrl) {
    try {
      const saved = (
        await readFile(path.join(process.cwd(), ".runtime", "cloud-db-url.txt"), "utf8")
      ).trim();
      if (saved.startsWith("postgres")) {
        cloudUrl = saved;
      }
    } catch {}
  }

  if (!cloudUrl) {
    console.log("正在通过 Neon Claim 模式免登录创建 PostgreSQL 17 云端数据库 (learning-center)…");
    run("neonctl", [
      "claim",
      "create",
      "--project-name",
      "learning-center",
      "--file",
      ".runtime/neon-claim.env",
      "--output",
      "json",
    ]);
    const envRaw = await readFile(
      path.join(process.cwd(), ".runtime", "neon-claim.env"),
      "utf8",
    );
    const match = envRaw.match(/^DATABASE_URL=(.+)$/m);
    if (match) {
      cloudUrl = match[1].trim().replace(/^["']|["']$/g, "");
    }
  }

  if (!cloudUrl.startsWith("postgres")) {
    throw new Error("未能获取到有效的 Neon PostgreSQL 连接串。");
  }

  console.log("正在执行云端 14 项迁移并原子同步本机 47 张表全部数据…");
  run("node", ["--env-file=.env", "scripts/cloud-db-sync.mjs", "--push"], {
    env: { CLOUD_DATABASE_URL: cloudUrl },
  });
  return cloudUrl;
}

async function ensureVercelDeploy(cloudUrl) {
  console.log("\n=== [3/3] 配置 Vercel 环境变量并发布云端正式站 ===");
  const forceLogin = process.argv.includes("--login") || Boolean(process.stdout.isTTY);
  const envVars = {
    DATABASE_URL: cloudUrl,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || "",
  };
  if (process.env.DASHSCOPE_API_KEY) {
    envVars.DASHSCOPE_API_KEY = process.env.DASHSCOPE_API_KEY;
  }
  try {
    const mailRaw = await readFile(
      path.join(process.cwd(), ".runtime", "mail.private.json"),
      "utf8",
    );
    if (mailRaw.trim()) {
      envVars.LEARNING_MAIL_CONFIG_JSON = JSON.stringify(JSON.parse(mailRaw));
    }
  } catch {}
  try {
    const tokenRaw = await readFile(
      path.join(process.cwd(), ".runtime", "setup-token"),
      "utf8",
    );
    if (tokenRaw.trim()) {
      envVars.LEARNING_SETUP_TOKEN = tokenRaw.trim();
    }
  } catch {}

  let who = run("vercel", ["whoami"], { capture: true, allowFail: true });
  if (who.status !== 0 && forceLogin) {
    console.log("请在弹出的浏览器中完成 Vercel 授权登录（直接点击 Continue with GitHub）…");
    run("vercel", ["login"]);
    who = run("vercel", ["whoami"], { capture: true, allowFail: true });
  }
  if (who.status === 0) {
    run("vercel", ["link", "--yes", "--project", "learning-center"]);
    for (const [key, val] of Object.entries(envVars)) {
      if (!val) continue;
      for (const target of ["production", "preview"]) {
        spawnSync("vercel", ["env", "rm", key, target, "--yes"], {
          stdio: "ignore",
        });
        spawnSync("vercel", ["env", "add", key, target], {
          input: val,
          stdio: ["pipe", "inherit", "inherit"],
          encoding: "utf8",
        });
      }
    }
    console.log("正在构建并发布至 Vercel 生产环境…");
    run("vercel", ["deploy", "--prod", "--yes", "--archive=tgz"]);
  } else {
    console.log("正在通过 Vercel 免登录 Claim 模式直接构建并发布云端站点…");
    run("vercel", ["build", "--yes"]);
    const walkVc = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkVc(full);
        else if (entry.name === ".vc-config.json") {
          const cfg = JSON.parse(readFileSync(full, "utf8"));
          if (cfg.filePathMap && cfg.filePathMap[".env"]) delete cfg.filePathMap[".env"];
          if (typeof cfg.maxDuration === "number" && cfg.maxDuration > 60) cfg.maxDuration = 60;
          writeFileSync(full, JSON.stringify(cfg, null, 2));
        }
      }
    };
    walkVc(".vercel/output/functions");
    const args = ["deploy", "--prebuilt", "--temporary", "--yes"];
    for (const [key, val] of Object.entries(envVars)) {
      if (!val) continue;
      args.push("--env", `${key}=${val}`);
    }
    run("vercel", args);
  }
}

async function main() {
  await ensureGitHubRepoAndPush();
  const cloudUrl = await ensureNeonDatabaseAndSync();
  await ensureVercelDeploy(cloudUrl);
  console.log("\n🎉 云端全自动部署（GitHub + Neon + Vercel）已全部完成！");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
