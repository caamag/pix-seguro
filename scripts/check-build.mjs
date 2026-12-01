import { existsSync, readFileSync } from "node:fs";

const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};

const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));

const required = [
  "dist/popup.html",
  `dist/${manifest.background?.service_worker ?? "background.js"}`,
  ...Object.values(manifest.icons ?? {}).map((p) => `dist/${p}`),
];
for (const file of required) if (!existsSync(file)) fail(`arquivo ausente no build: ${file}`);

if (manifest.manifest_version !== 3) fail("o manifest precisa ser Manifest V3");
if (manifest.version !== pkg.version) {
  fail(`versão do manifest (${manifest.version}) diferente do package.json (${pkg.version})`);
}

const tag = process.argv[2];
if (tag && tag.replace(/^v/, "") !== manifest.version) {
  fail(`a tag ${tag} não bate com a versão do manifest (${manifest.version})`);
}

console.log(`✓ build ok — Pix Seguro v${manifest.version} (${required.length} arquivos essenciais)`);
