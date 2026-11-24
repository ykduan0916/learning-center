import { Pool } from "pg";
const globalDb = globalThis as unknown as { learningPool?: Pool };
const isServerless = process.env.VERCEL === "1";
export const pool =
  globalDb.learningPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: isServerless ? 3 : 8,
    connectionTimeoutMillis: isServerless ? 10000 : 5000,
    statement_timeout: 10000,
  });
if (process.env.NODE_ENV !== "production" || isServerless) {
  globalDb.learningPool = pool;
}
