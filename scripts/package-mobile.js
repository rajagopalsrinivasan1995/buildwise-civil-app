const fs = require("node:fs");
const path = require("node:path");
const { packageSite } = require("./package-pages");

function httpsUrl(value, name) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must be an HTTPS URL without credentials, a query or a fragment.`);
  }
  return url;
}

const authUrl = httpsUrl(
  process.env.BUILDWISE_MOBILE_AUTH_URL || "https://rajagopalsrinivasan1995.github.io/buildwise-civil-app/",
  "BUILDWISE_MOBILE_AUTH_URL"
);
const apiUrl = process.env.BUILDWISE_MOBILE_API_URL
  ? httpsUrl(process.env.BUILDWISE_MOBILE_API_URL, "BUILDWISE_MOBILE_API_URL")
  : null;
if (apiUrl && apiUrl.pathname !== "/") throw new Error("BUILDWISE_MOBILE_API_URL must be an HTTPS origin.");

const output = packageSite("mobile/www");
const index = path.join(output, "index.html");
let html = fs.readFileSync(index, "utf8");
if (apiUrl) html = html.replace("connect-src 'self'", `connect-src 'self' ${apiUrl.origin}`);
html = html.replace(/^  <link rel="manifest" href="\.\/manifest\.webmanifest">\r?\n/m, "");
html = html.replace('  <script defer src="./domain.js"></script>', [
  '  <script defer src="./mobile-config.js"></script>',
  '  <script defer src="./mobile-bridge.js"></script>',
  '  <script defer src="./domain.js"></script>'
].join("\n"));
fs.writeFileSync(index, html);
fs.writeFileSync(path.join(output, "mobile-config.js"), `Object.assign(window.BUILDWISE_CONFIG, ${JSON.stringify({
  mobileAuthUrl: authUrl.href,
  apiBaseUrl: apiUrl?.origin || ""
}, null, 2)});\n`);
fs.copyFileSync(path.resolve(__dirname, "../mobile/bridge.js"), path.join(output, "mobile-bridge.js"));
console.log("Prepared Buildwise mobile web assets in mobile/www/.");
