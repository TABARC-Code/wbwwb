/* Serve only game assets and the pinned npm runtime. No build step. */
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".opus": "audio/ogg",
  ".ogg": "audio/ogg", ".wav": "audio/wav", ".woff2": "font/woff2",
  ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8"
};
const libraries = [
  { name: "pixi.js", version: "8.19.0", file: "dist/pixi.min.js", route: "/vendor/pixi.min.js" },
  { name: "howler", version: "2.2.4", file: "dist/howler.min.js", route: "/vendor/howler.min.js" }
];

function buildEntry(base = root) {
  let html = fs.readFileSync(path.join(base, "index.html"), "utf8");
  const vendor = new Map();
  for (const lib of libraries) {
    const dir = path.join(base, "node_modules", lib.name);
    const metadata = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    if (metadata.version !== lib.version) throw new Error("Unexpected version of " + lib.name);
    const bytes = fs.readFileSync(path.join(dir, lib.file));
    const source = "https://cdn.jsdelivr.net/npm/" + lib.name + "@" + lib.version + "/" + lib.file;
    const start = '<script src="' + source + '" integrity="';
    const at = html.indexOf(start);
    if (at < 0 || html.indexOf(start, at + 1) >= 0) throw new Error("Runtime entry mismatch: " + lib.name);
    const end = html.indexOf('"', at + start.length);
    if (end < 0) throw new Error("Missing runtime integrity: " + lib.name);
    // The npm lock pins the package; calculate SRI over the actual local bytes.
    const digest = "sha384-" + crypto.createHash("sha384").update(bytes).digest("base64");
    html = html.slice(0, at) + '<script src=".' + lib.route + '" integrity="' + digest + html.slice(end);
    vendor.set(lib.route, bytes);
  }
  return { html: Buffer.from(html), vendor };
}

function publicPath(urlPath) {
  return /^(?:\/(?:css|js|sprites|sounds)\/[A-Za-z0-9_./@+-]+|\/(?:favicon\.svg|LICENSE(?:\.txt)?))$/.test(urlPath)
    && !urlPath.split("/").some(part => part.startsWith("."));
}

function createServer(base = root) {
  const entry = buildEntry(base);
  const realBase = fs.realpathSync(base);
  return http.createServer((req, res) => {
    function send(status, headers, data) {
      res.writeHead(status, { "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", ...headers });
      res.end(req.method === "HEAD" ? undefined : data);
    }
    if (!["GET", "HEAD"].includes(req.method)) return send(405, { Allow: "GET, HEAD" });
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch (_) { return send(400, {}); }
    if (urlPath === "/" || urlPath === "/index.html") {
      return send(200, { "Content-Type": mime[".html"], "Content-Length": entry.html.length }, entry.html);
    }
    if (entry.vendor.has(urlPath)) {
      const bytes = entry.vendor.get(urlPath);
      return send(200, { "Content-Type": mime[".js"], "Content-Length": bytes.length }, bytes);
    }
    if (!publicPath(urlPath)) return send(404, {});
    let file, stat;
    try {
      const requested = path.resolve(realBase, "." + urlPath);
      file = fs.realpathSync(requested);
      if (file !== requested || !file.startsWith(realBase + path.sep)) return send(404, {});
      stat = fs.statSync(file);
      if (!stat.isFile()) return send(404, {});
    } catch (_) { return send(404, {}); }
    const headers = { "Content-Type": mime[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Accept-Ranges": "bytes" };
    let start = 0, end = stat.size - 1, status = 200;
    if (req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (!match || (!match[1] && !match[2]) || !stat.size) return send(416, { "Content-Range": "bytes */" + stat.size });
      if (!match[1]) start = Math.max(0, stat.size - Number(match[2]));
      else { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])); }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= stat.size)
        return send(416, { "Content-Range": "bytes */" + stat.size });
      status = 206;
      headers["Content-Range"] = "bytes " + start + "-" + end + "/" + stat.size;
    }
    headers["Content-Length"] = Math.max(0, end - start + 1);
    if (req.method === "HEAD" || !stat.size) return send(status, headers);
    const stream = fs.createReadStream(file, { start, end });
    stream.once("error", () => res.destroy());
    res.once("close", () => stream.destroy());
    res.writeHead(status, { "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", ...headers });
    stream.pipe(res);
  });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const port = args.length === 0 ? 8080 : args.length === 2 && args[0] === "--port" ? Number(args[1]) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("Usage: npm start -- --port 8080");
    process.exitCode = 1;
  } else {
    try {
      const server = createServer();
      server.on("error", error => { console.error(error.message); process.exitCode = 1; });
      server.listen(port, "127.0.0.1", () => console.log("WBWWB: http://127.0.0.1:" + port + "/"));
    } catch (error) {
      console.error("Could not start WBWWB: " + error.message + ". Run npm ci first.");
      process.exitCode = 1;
    }
  }
}
module.exports = { createServer, buildEntry };
