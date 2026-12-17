import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";
import routeCache from "next/dist/server/lib/route-cache-key.js";

async function readPrerender(pathname, kind, sourceRoute, extension) {
  const filename = pathname === "/" ? "index" : pathname.slice(1);
  try {
    return await readFile(join(".next/server/app", filename + extension));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    // С адаптером Next.js сохраняет пререндер по ключу маршрута.
    const key = routeCache.getRouteCacheKey(pathname, { kind, sourceRoute });
    return readFile(join(".next/server", key + extension));
  }
}

const shell = (await readPrerender("/", "APP_PAGE", "/page", ".html")).toString("utf8");
if (!shell.includes("/_next/static/") || !shell.includes("</html>") || shell.includes("<form")) {
  throw new Error("Проверьте статическую оболочку перед публикацией");
}

const entries = [];
function include(url, contents) {
  const hash = createHash("sha256").update(contents).digest("base64");
  entries.push({ url, revision: hash, integrity: "sha256-" + hash });
}

for (const file of (await readdir(".next/static", { recursive: true })).sort()) {
  if (/\.(js|css|woff2)$/.test(file)) {
    include("/_next/static/" + file.replaceAll("\\", "/"), await readFile(".next/static/" + file));
  }
}
for (const size of [180, 192, 512]) {
  const url = "/diary-" + size + ".png";
  include(url, await readFile("public" + url));
}
include("/manifest.webmanifest", await readPrerender(
  "/manifest.webmanifest", "APP_ROUTE", "/manifest.webmanifest/route", ".body",
));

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
