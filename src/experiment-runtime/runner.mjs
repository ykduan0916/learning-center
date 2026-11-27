import * as duckdb from "@duckdb/duckdb-wasm";
const parentOrigin =
  location.port === "3228"
    ? "http://127.0.0.1:3211"
    : location.port === "3227"
      ? "http://127.0.0.1:3210"
      : location.origin;
let worker = null,
  active = null,
  busy = false;
const send = (type, body = {}) =>
  parent.postMessage({ type, id: active, ...body }, parentOrigin);
const stop = () => {
  worker?.terminate();
  worker = null;
};
window.addEventListener("pagehide", stop);
function normalizeCsvFilename(raw) {
  return typeof raw === "string" && /^[a-z0-9_-]{1,40}\.csv$/.test(raw)
    ? raw
    : "strategies.csv";
}
async function sql(code, csv, filename) {
  const safeFile = normalizeCsvFilename(filename);
  const tableName = safeFile.replace(/\.csv$/, "");
  worker = new Worker(
    new URL("./duck/duckdb-browser-eh.worker.js", location.href).href,
  );
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(new URL("./duck/duckdb-eh.wasm", location.href).href);
  await db.open({
    path: ":memory:",
    maximumThreads: 1,
    allowUnsignedExtensions: false,
  });
  const conn = await db.connect();
  await conn.query(
    "SET autoload_known_extensions=false; SET autoinstall_known_extensions=false; SET allow_community_extensions=false; SET memory_limit='128MB';",
  );
  await db.registerFileText(safeFile, csv);
  await conn.insertCSVFromPath(safeFile, {
    name: tableName,
    detect: true,
    header: true,
  });
  await conn.query(
    "SET enable_external_access=false; SET lock_configuration=true;",
  );
  send("computing");
  const reader = await conn.send(code, true);
  await reader.open();
  const fields = reader.schema.fields.map((f) => f.name),
    rows = [];
  if (fields.length > 100) throw Error("输出超过100列，请选择需要的列。");
  let bytes = new TextEncoder().encode(JSON.stringify(fields)).byteLength,
    truncated = false;
  for await (const batch of reader) {
    for (let index = 0; index < batch.numRows; index++) {
      // Read columns by position: SQL permits duplicate column names.
      const values = reader.schema.fields.map((field, column) => {
        const value = batch.getChildAt(column).get(index);
        if (value === null) return null;
        const raw = String(value);
        // Arrow Decimal values are unscaled integers, not floating point values.
        if (field.type.typeId === 7) {
          const scale = field.type.scale,
            negative = raw.startsWith("-");
          const digits = (negative ? raw.slice(1) : raw).padStart(
            scale + 1,
            "0",
          );
          return (
            (negative ? "-" : "") +
            (scale > 0
              ? digits.slice(0, -scale) + "." + digits.slice(-scale)
              : digits + "0".repeat(Math.max(0, -scale)))
          );
        }
        return raw;
      });
      bytes += new TextEncoder().encode(JSON.stringify(values)).byteLength;
      if (rows.length >= 100 || bytes > 60000) {
        truncated = true;
        break;
      }
      rows.push(values);
    }
    if (truncated) break;
  }
  return { kind: "table", fields, rows, truncated };
}
async function python(code, csv, filename) {
  const safeFile = normalizeCsvFilename(filename);
  worker = new Worker(new URL("./python-worker.mjs", location.href).href, {
    type: "module",
  });
  return await new Promise((resolve, reject) => {
    worker.onerror = (e) => reject(Error(e.message));
    worker.onmessage = ({ data: m }) => {
      if (m?.type === "computing") send("computing");
      else if (m?.type === "result") resolve(m.result);
      else if (m?.type === "error")
        reject(Error(String(m.error).slice(0, 4000)));
    };
    worker.postMessage({ code, csv, filename: safeFile });
  });
}
window.addEventListener("message", async (e) => {
  if (e.origin !== parentOrigin || e.source !== parent || busy) return;
  const m = e.data;
  if (
    m?.type !== "run" ||
    !["sql", "python"].includes(m.language) ||
    typeof m.code !== "string" ||
    m.code.length > 20000 ||
    typeof m.id !== "string" ||
    !/^[-a-f0-9]{36}$/.test(m.id) ||
    typeof m.dataset?.csv !== "string" ||
    new TextEncoder().encode(m.dataset.csv).byteLength > 65536
  )
    return;
  active = m.id;
  busy = true;
  try {
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(m.dataset.csv),
    );
    const digest = Array.from(new Uint8Array(bytes), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    if (digest !== m.dataset.sha256)
      throw Error("教学数据校验不一致，未执行代码。");
    const result = await (m.language === "sql"
      ? sql(m.code, m.dataset.csv, m.dataset.filename)
      : python(m.code, m.dataset.csv, m.dataset.filename));
    if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 65536)
      throw Error("输出超过64KiB，请减少输出。");
    send("result", { result });
  } catch (e) {
    send("error", { error: String(e.message || e).slice(0, 4000) });
  } finally {
    stop();
  }
});
parent.postMessage({ type: "ready" }, parentOrigin);
