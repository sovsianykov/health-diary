import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { build } from "esbuild";

const shell = await readFile(".next/server/app/index.html", "utf8");
if (!shell.includes("/_next/static/") || !shell.includes("</html>") || shell.includes("<form")) {
  throw new Error("Проверьте статическую оболочку перед публикацией");
}

const entries = [];
async function include(url, file) {
  const hash = createHash("sha256").update(await readFile(file)).digest("base64");
  entries.push({ url, revision: hash, integrity: "sha256-" + hash });
}

for (const file of (await readdir(".next/static", { recursive: true })).sort()) {
  if (/\.(js|css|woff2)$/.test(file)) {
    await include("/_next/static/" + file.replaceAll("\\", "/"), ".next/static/" + file);
  }
}
for (const size of [180, 192, 512]) {
  const url = "/diary-" + size + ".png";
  await include(url, "public" + url);
}
await include("/manifest.webmanifest", ".next/server/app/manifest.webmanifest.body");

await build({
  entryPoints: ["scripts/worker.mjs"],
  outfile: "public/sw.js",
  bundle: true,
  minify: true,
  target: "es2022",
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    __SHELL__: JSON.stringify(shell),
    __ENTRIES__: JSON.stringify(entries),
  },
});
