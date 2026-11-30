import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { pool } from "./db";
import { consumeRegistrationTicket } from "./registration/store";
import { RegistrationError } from "./registration/error";
import { isAdminIdentifier } from "./account/admin-config";
export function resolveBaseUrl(request?: Request) {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  if (request) {
    try {
      return new URL(request.url).origin;
    } catch {}
  }
  return "http://127.0.0.1:3210";
}

function resolveTrustedOrigins() {
  const origins = new Set<string>();
  if (process.env.BETTER_AUTH_URL) origins.add(process.env.BETTER_AUTH_URL);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    origins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  if (process.env.VERCEL_URL) origins.add(`https://${process.env.VERCEL_URL}`);
  if (process.env.VERCEL === "1") {
    origins.add("https://*.vercel.app");
    origins.add("https://*.tmp.now");
    origins.add("https://studylab.club");
    origins.add("https://www.studylab.club");
  }
  if (process.env.LEARNING_TRUSTED_ORIGINS) {
    for (const raw of process.env.LEARNING_TRUSTED_ORIGINS.split(",")) {
      const origin = raw.trim();
      if (origin) origins.add(origin);
    }
  }
  return origins.size > 0 ? Array.from(origins) : undefined;
}

export function createAuth(allowCreation = false) {
  const resolvedBaseUrl = resolveBaseUrl();
  return betterAuth({
    appName: "学习中心",
    database: pool,
    baseURL: resolvedBaseUrl,
    trustedOrigins: resolveTrustedOrigins(),
    secret: process.env.BETTER_AUTH_SECRET,
    emailAndPassword: {
      enabled: true,
      disableSignUp: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: true, storage: "database" },
    hooks: allowCreation
      ? undefined
      : {
          before: createAuthMiddleware(async (ctx) => {
            if (ctx.path === "/sign-in/email") {
              const email =
                typeof ctx.body?.email === "string"
                  ? ctx.body.email.trim().toLowerCase()
                  : "";
              if (email && isAdminIdentifier(email)) {
                throw new APIError("UNAUTHORIZED", {
                  code: "INVALID_EMAIL_OR_PASSWORD",
                  message: "Invalid email or password",
                });
              }
              return;
            }
            if (ctx.path !== "/sign-up/email") return;
            const ticket = ctx.headers?.get("x-registration-ticket") ?? "";
            if (
              typeof ctx.body?.password !== "string" ||
              ctx.body.password.length < 12 ||
              ctx.body.password.length > 128
            )
              throw new APIError("BAD_REQUEST", {
                code: "INVALID_PASSWORD",
                message: "请设置12—128位密码。",
              });
            if (
              typeof ctx.body?.name !== "string" ||
              !ctx.body.name.trim() ||
              ctx.body.name.length > 80
            )
              throw new APIError("BAD_REQUEST", {
                code: "INVALID_NAME",
                message: "称呼最多80个字。",
              });
            if (!/^[a-f0-9]{64}$/.test(ticket))
              throw new APIError("FORBIDDEN", {
                code: "REGISTRATION_PROOF_REQUIRED",
                message: "请先完成邮箱验证码验证。",
              });
            try {
              await consumeRegistrationTicket(ctx.body.email, ticket);
            } catch (error) {
              if (error instanceof RegistrationError)
                throw new APIError("FORBIDDEN", {
                  code: error.code,
                  message: error.message,
                });
              throw new APIError("SERVICE_UNAVAILABLE", {
                code: "REGISTRATION_UNAVAILABLE",
                message: "暂时无法完成注册，请稍后重试。",
              });
            }
          }),
        },
    databaseHooks: allowCreation
      ? undefined
      : {
          user: {
            create: {
              before: async (user, context) => {
                if (context?.path !== "/sign-up/email") return false;
                return { data: { ...user, emailVerified: true } };
              },
            },
          },
        },
    advanced: {
      useSecureCookies: resolvedBaseUrl.startsWith("https://"),
    },
  });
}
export const auth = createAuth();
export const internalAuth = createAuth(true);
