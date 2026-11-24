#!/usr/bin/env node
import { spawnSync } from "node:child_process";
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
  let cloudUrl = process.env.CLOUD_DATABASE_URL?.trim() || "";

  if (!cloudUrl) {
    const me = run("neonctl", ["me", "--output", "json"], {
      capture: true,
      allowFail: true,
    });
    if (me.status !== 0) {
      console.log("请在弹出的浏览器中授权登录 Neon（可直接点击 Continue with GitHub）…");
      run("neonctl", ["auth"]);
    }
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
      console.log("正在创建 Neon PostgreSQL 17 免费云端数据库项目 (learning-center)…");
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
  const who = run("vercel", ["whoami"], { capture: true, allowFail: true });
  if (who.status !== 0) {
    console.log("请在弹出的浏览器中授权登录 Vercel（可直接点击 Continue with GitHub）…");
    run("vercel", ["login"]);
  }

  run("vercel", ["link", "--yes", "--project", "learning-center"]);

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
  run("vercel", ["deploy", "--prod", "--yes"]);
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
