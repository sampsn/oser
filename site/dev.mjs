// Development server: rebuild when curriculum/ or site/ changes and reload open browser tabs.
// Run with `npm run dev`. Nothing here is published; the reload script is added only while serving.
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, watch } from "node:fs";
import { extname, join, normalize } from "node:path";

const port = Number(process.env.PORT ?? 4326);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
  ".zip": "application/zip",
};
const reload = `<script>new EventSource("/__reload").onmessage = () => location.reload();</script>`;
const clients = new Set();
let failure = "";

function build() {
  try {
    const out = execFileSync("node", ["site/build.mjs"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    failure = "";
    console.log(new Date().toLocaleTimeString(), out.trim());
  } catch (error) {
    failure = String(error.stderr || error.message);
    console.error(failure);
  }
  for (const client of clients) client.write("data: reload\n\n");
}

let timer;
function changed(_, file) {
  if (file?.endsWith("~") || file?.startsWith(".")) return;
  clearTimeout(timer);
  timer = setTimeout(build, 100);
}
for (const dir of ["curriculum", "site"])
  watch(dir, { recursive: true }, changed);

const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/__reload") {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
    });
    res.write("\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  if (failure) {
    res.writeHead(500, { "content-type": types[".html"] });
    res.end(
      `<!doctype html><title>Build failed</title><body style="font:14px monospace;padding:1em"><h1>Build failed</h1><pre>${escape(failure)}</pre>${reload}`,
    );
    return;
  }
  let file = join("dist", normalize(decodeURIComponent(url.pathname)));
  if (existsSync(file) && statSync(file).isDirectory())
    file = join(file, "index.html");
  const found = existsSync(file) && statSync(file).isFile();
  if (!found) file = "dist/404.html";
  if (!file.startsWith("dist") || !existsSync(file)) {
    res.writeHead(404).end("Not found");
    return;
  }
  const type = types[extname(file)] ?? "application/octet-stream";
  const body = readFileSync(file);
  res.writeHead(found ? 200 : 404, {
    "content-type": type,
    "cache-control": "no-store",
  });
  res.end(type.startsWith("text/html") ? body + reload : body);
}).listen(port, "127.0.0.1", () => {
  console.log(`Watching curriculum/ and site/ at http://127.0.0.1:${port}/`);
});

build();
