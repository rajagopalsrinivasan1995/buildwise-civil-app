const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
for (const file of ["app.js", "domain.js", "config.js", "scripts/build-check.js", "scripts/package-pages.js"]) {
  const result = spawnSync(process.execPath, ["--check", path.join(root, file)], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
}
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const asset of ["styles.css", "login.css", "assets/login-engineer.jpg", "config.js", "domain.js", "app.js"]) {
  if (!html.includes(`./${asset}`) || !fs.existsSync(path.join(root, asset))) {
    throw new Error(`Missing frontend asset reference: ${asset}`);
  }
}
console.log("Static frontend syntax and asset checks passed.");
