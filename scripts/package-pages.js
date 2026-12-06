const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "_site");
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
for (const file of ["index.html", "styles.css", "app.js", "domain.js", "config.js", "README.md", ".nojekyll"]) {
  fs.copyFileSync(path.join(root, file), path.join(output, file));
}
console.log("Prepared GitHub Pages static site in _site/.");
