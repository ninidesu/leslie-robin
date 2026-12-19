const { createServer } = require("node:http");
const { createReadStream, statSync, readdirSync } = require("node:fs");
const { join } = require("node:path");

const files = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/assets/three.r128.min.js": ["assets/three.r128.min.js", "text/javascript; charset=utf-8"],
  "/portfolio.css": ["portfolio.css", "text/css; charset=utf-8"],
  "/portfolio.js": ["portfolio.js", "text/javascript; charset=utf-8"],
  "/player.css": ["player.css", "text/css; charset=utf-8"],
  "/player.js": ["player.js", "text/javascript; charset=utf-8"],
  "/scenes.js": ["scenes.js", "text/javascript; charset=utf-8"],
  "/vanity.js": ["vanity.js", "text/javascript; charset=utf-8"],
};
const types = {jpg:"image/jpeg", png:"image/png", webp:"image/webp", woff2:"font/woff2"};
for (const folder of ["covers", "images", "fonts"]) {
  for (const name of readdirSync(join(__dirname, "assets", folder))) {
    const extension = name.split(".").pop();
    if (!Object.hasOwn(types, extension)) continue;
    const path = `assets/${folder}/${name}`;
    files["/" + path] = [path, types[extension]];
  }
}
const host = "127.0.0.1";
const port = Number(process.env.PORT || 4173);

createServer((request, response) => {
  const pathname = request.url.split("?")[0];
  const orbit = pathname === "/assets/images/vanity-motion.webm";
  if ((orbit || /^\/assets\/reels\/[\w-]{11}\.mp4$/.test(pathname)) && ["GET","HEAD"].includes(request.method)) {
    const path = join(__dirname, pathname);
    const media = statSync(path, {throwIfNoEntry:false});
    if (!media) return response.writeHead(404).end();
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || "");
    const start = range ? Number(range[1]) : 0;
    const end = Math.min(Number(range?.[2] || media.size - 1), media.size - 1);
    if (start > end) return response.writeHead(416, {"Content-Range": `bytes */${media.size}`}).end();
    response.setHeader("Content-Type", orbit ? "video/webm" : "video/mp4");
    if (orbit) response.setHeader("Cache-Control", "public, max-age=3600");
    response.setHeader("Accept-Ranges", "bytes");
    response.setHeader("Content-Length", end - start + 1);
    if (range) response.setHeader("Content-Range", `bytes ${start}-${end}/${media.size}`);
    response.writeHead(range ? 206 : 200);
    if (request.method === "HEAD") return response.end();
    const video = createReadStream(path, {start, end});
    response.on("close", () => video.destroy());
    video.on("error", () => response.destroy());
    video.pipe(response);
    return;
  }
  const file = Object.hasOwn(files, pathname) && files[pathname];
  if (!file || !["GET", "HEAD"].includes(request.method)) {
    response.writeHead(file ? 405 : 404);
    response.end();
    return;
  }
  const [path, type] = file;
  const absolute = join(__dirname, path);
  const info = statSync(absolute, {throwIfNoEntry:false});
  if (!info) return response.writeHead(404).end();
  const etag = 'W/"' + info.size + '-' + info.mtimeMs + '"';
  response.setHeader("ETag", etag);
  response.setHeader("Cache-Control", path.startsWith("assets/") ? "public, max-age=3600" : "no-cache");
  if (request.headers["if-none-match"] === etag) return response.writeHead(304).end();
  response.setHeader("Content-Type", type);
  response.setHeader("Content-Length", info.size);
  if (request.method === "HEAD") return response.end();
  const stream = createReadStream(absolute);
  stream.pipe(response);
  stream.on("error", () => {
    if (!response.headersSent) response.writeHead(500);
    response.end();
  });
}).listen(port, host, () => process.stdout.write(`Robin Leslie portfolio: http://${host}:${port}/\n`));
