import http from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, extname, relative } from "node:path";
const root = resolve("work/teaching-samples/site");
const types = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".mjs":"text/javascript; charset=utf-8", ".json":"application/json; charset=utf-8", ".md":"text/plain; charset=utf-8", ".csv":"text/csv; charset=utf-8", ".woff":"font/woff", ".woff2":"font/woff2", ".ttf":"font/ttf" };
const server = http.createServer(async (request, response) => {
  // Serve only generated public sample files. No environment file, credentials, logging of headers or mutations.
  const headers = {"Cache-Control":"no-store", "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer", "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
  try {
    if (!['GET','HEAD'].includes(request.method)) {response.writeHead(405, headers); response.end(); return;}
    const path = decodeURIComponent(new URL(request.url,"http://127.0.0.1").pathname);
    const target = resolve(root, path === "/" ? "index.html" : "." + path);
    if (relative(root,target).startsWith("..")) throw Error("outside");
    const bytes = await readFile(target);
    response.writeHead(200,{...headers,"Content-Type":types[extname(target)]??"application/octet-stream"}); response.end(request.method === 'HEAD' ? undefined : bytes);
  } catch {response.writeHead(404,headers);response.end("Sample file not found");}
});
server.on("error", (error) => { console.error("Sample preview could not start:", error.code); process.exitCode=1; });
server.listen(0,"127.0.0.1",async()=>{
  const url=`http://127.0.0.1:${server.address().port}`;
  await writeFile(resolve("work/teaching-samples/server.json"),JSON.stringify({url,pid:process.pid,root,startedAt:new Date().toISOString()}));
  console.log(`Teaching sample preview: ${url} (loopback only; no account persistence)`);
});
