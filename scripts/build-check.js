const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const siteRoot = path.resolve(root, process.argv[2] || ".");
for (const file of ["app.js", "domain.js", "config.js", "scripts/build-check.js", "scripts/package-pages.js", "scripts/package-mobile.js", "scripts/serve.js", "mobile/bridge.js"]) {
  const result = spawnSync(process.execPath, ["--check", path.join(root, file)], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
}
const html = fs.readFileSync(path.join(siteRoot, "index.html"), "utf8");
const isMobile = html.includes('./mobile-bridge.js');
const entryAssets = isMobile ? ["mobile-config.js", "mobile-bridge.js"] : ["manifest.webmanifest"];
for (const asset of ["styles.css", "login.css", "bbs.css", "assets/login-engineer.jpg", "config.js", "domain.js", "app.js", ...entryAssets]) {
  if (!html.includes(`./${asset}`) || !fs.existsSync(path.join(siteRoot, asset))) {
    throw new Error(`Missing frontend asset reference: ${asset}`);
  }
}

const manifest = JSON.parse(fs.readFileSync(path.join(siteRoot, "manifest.webmanifest"), "utf8"));
for (const size of [192, 512]) {
  const icon = manifest.icons.find(icon => icon.sizes === `${size}x${size}`);
  if (!icon || !fs.existsSync(path.join(siteRoot, icon.src))) {
    throw new Error(`Missing ${size}x${size} app icon`);
  }
}

const takeoffDir = path.join(siteRoot, "rebar-takeoff");
const takeoffHtml = fs.readFileSync(path.join(takeoffDir, "Rebar_Estimation_Takeoff.html"), "utf8");
for (const [, asset] of takeoffHtml.matchAll(/\b(?:href|src)="(Rebar_[^"?#]+)/g)) {
  if (!fs.existsSync(path.join(takeoffDir, asset))) {
    throw new Error(`Missing rebar takeoff asset: ${asset}`);
  }
}
console.log("Static frontend syntax and asset checks passed.");
