const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const siteRoot = path.resolve(__dirname, "..", "_site");
const port = 5500;
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json"
};

const server = http.createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    response.writeHead(400).end("Invalid URL");
    return;
  }

  const file = path.resolve(siteRoot, `.${pathname === "/" ? "/index.html" : pathname}`);
  const relative = path.relative(siteRoot, file);
  const contentType = contentTypes[path.extname(file).toLowerCase()];
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || !contentType) {
    response.writeHead(404).end("Not found");
    return;
  }

  try {
    const contents = await fs.readFile(file);
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": contents.length,
      "Cache-Control": "no-store"
    }).end(request.method === "HEAD" ? undefined : contents);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR" || error.code === "EISDIR") {
      response.writeHead(404).end("Not found");
    } else {
      console.error(error.message);
      response.writeHead(500).end("Could not read the requested file");
    }
  }
});

server.on("error", error => {
  console.error(`Could not start Buildwise on port ${port}. ${error.message}`);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Buildwise is available at http://localhost:${port}`);
});
