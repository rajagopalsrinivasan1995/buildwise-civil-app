const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
function packageSite(target = "_site") {
  if (target !== "_site" && target !== "mobile/www") throw new Error("Unknown build target");
  const output = path.join(root, target);
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(path.join(output, "assets"), { recursive: true });
  for (const file of [
    "index.html", "styles.css", "login.css", "bbs.css", "app.js", "domain.js", "config.js",
    "manifest.webmanifest", "assets/buildwise-192.png", "assets/buildwise-512.png",
    "assets/login-engineer.jpg", "README.md", ".nojekyll"
  ]) {
    fs.copyFileSync(path.join(root, file), path.join(output, file));
  }
  fs.cpSync(path.join(root, "rebar-takeoff"), path.join(output, "rebar-takeoff"), { recursive: true });
  return output;
}

if (require.main === module) {
  packageSite();
  console.log("Prepared GitHub Pages static site in _site/.");
}
module.exports = { packageSite };
