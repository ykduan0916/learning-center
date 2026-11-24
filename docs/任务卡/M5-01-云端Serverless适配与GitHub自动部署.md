# M5-01 云端 Serverless 适配（Vercel + Neon/Supabase）与 GitHub 自动部署

更新：2026-11-24，D64。关联 `R03`、`R09`、`R13`、`R17`、`R18`、`R19`、`R20`。

## 一、背景与目标

用户在对比四种部署方案的成本与效果后，明确选定 **方案 A（GitHub + Vercel + Neon/Supabase 免费云端自动部署，¥0/月）**，旨在：
1. 让项目具备 **「本机 `http://127.0.0.1:3210` + 云端 Vercel Serverless」双模无缝运行能力**；
2. 消除 `next build` 中因 `.runtime` 动态文件读取触发的 9 项 Turbopack 全工程 4.4 万文件追踪警告（既防止 Vercel Serverless 函数体积超限，又大幅提升本地与云端构建速度）；
3. 提供一键把本机 47 张表（含个人账号、画像、路线、学习记录）完整迁移同步到 Neon/Supabase 云端 PostgreSQL 的工具，并完成 Git 仓库首次安全提交与 GitHub Actions 流水线配置。

## 二、实施范围与架构设计

1. **Serverless 无状态环境变量兼容层 + Turbopack 零警告构建**：
   - `src/lib/registration/mail.ts`：新增环境变量配置读取（支持 `LEARNING_MAIL_CONFIG_JSON` 或 `SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM`），在无 `.runtime/mail.private.json` 的 Serverless 环境下直接生效；为本地 `stat` / `readFile` 标注 `/*turbopackIgnore: true*/`。
   - `src/app/api/mail-setup/route.ts` & `src/lib/content-pipeline/maintenance.ts`：支持 `LEARNING_SETUP_TOKEN` 环境变量回退，并为本地 `.runtime` 读取标注 `/*turbopackIgnore: true*/`。
   - `src/app/api/local-presence/route.ts`：在 Vercel Serverless 环境（`process.env.VERCEL === "1"` 且未显式指定 `LEARNING_PRESENCE_FILE`）下写入 `/tmp/learning-presence`，兼容只读根文件系统且不影响本机空闲检测与 E2E 测试。
   - `src/lib/recommendation/public-catalog.ts`：为 `readFile` 标注 `/*turbopackIgnore: true*/`，消除全部 9 项 Turbopack 构建警告。
2. **云端单域名实验运行器（`/api/experiment-runtime/[[...asset]]`）与健康检查双模适配**：
   - 新增 `src/app/api/experiment-runtime/[[...asset]]/route.ts`，在 Vercel 或配置了同源实验路径时直接从 `.runtime-assets` 提供 `runner.html`、`runner.js`、`python-worker.mjs`、`duck/*`、`py/*` 与 `health`，并附带严格的 `Content-Security-Policy` 沙箱响应头；
   - `src/experiment-runtime/runner.mjs` 与 `src/experiment-runtime/python-worker.mjs` 改为基于 `location.href` 的相对资源解析（`./duck/...`、`./py/...`）并兼容云端同源 `location.origin`，本机 `3227/3228` 与云端 `/api/experiment-runtime` 100% 兼容。
3. **Neon / Supabase 数据库连接池与 Better Auth 云端域名适配**：
   - `src/lib/db.ts`：在 Serverless 环境下复用全局 `learningPool`，支持 Neon 休眠唤醒 `10s` 连接超时；
   - `src/lib/auth.ts`：自动将 `VERCEL_URL`、`VERCEL_PROJECT_PRODUCTION_URL` 与 `BETTER_AUTH_URL` 纳入 `baseURL` 回退与 `trustedOrigins`。
4. **云端数据库一键迁移同步工具与 Git / CI 配置**：
   - 新增 `scripts/cloud-db-sync.mjs`（`npm run cloud:db:push` / `npm run cloud:db:verify`），支持将本机 PostgreSQL 的 14 个迁移与 47 张表数据原子同步至 Neon / Supabase `CLOUD_DATABASE_URL` 并逐表比对行数；
   - 新增 `vercel.json`、`.github/workflows/ci.yml` 与 `.env.example` 云端配置模板，加固 `.gitignore` 并完成 Git 首次提交。
