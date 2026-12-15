// Baut den Prüfstand nach harness/out (nicht im Repo). Lädt den Atlas einmal nach build/atlas.
import { build } from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "harness", "out");
mkdirSync(out, { recursive: true });
await build({ entryPoints: [join(root, "harness", "entry.ts")], bundle: true, format: "esm", target: "es2020", outfile: join(out, "app.js"), logLevel: "warning" });
copyFileSync(join(root, "styles.css"), join(out, "styles.css"));
copyFileSync(join(root, "test", "fixtures", "bahnhof.toon"), join(out, "bahnhof.toon"));
for (const extra of process.argv.slice(2)) copyFileSync(extra, join(out, extra.split("/").pop()));

const MC_VERSION = JSON.parse(readFileSync(join(root, "src", "data", "blocks.json"), "utf8")).version;
const cache = join(root, "build", "atlas", MC_VERSION);
mkdirSync(cache, { recursive: true });
for (const [name, path] of [["atlas.png", "blocks/atlas.png"], ["data.min.json", "blocks/data.min.json"]]) {
	const dst = join(cache, name);
	if (!existsSync(dst)) {
		const r = await fetch(`https://raw.githubusercontent.com/misode/mcmeta/${MC_VERSION}-atlas/${path}`);
		if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
		writeFileSync(dst, Buffer.from(await r.arrayBuffer()));
	}
	copyFileSync(dst, join(out, name));
}
writeFileSync(join(out, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="styles.css"><style>
body{margin:0;padding:24px;font:14px/1.45 -apple-system,"Segoe UI",Inter,Roboto,sans-serif;--background-primary:#fff;--background-secondary:#f6f6f8;--background-modifier-border:#e0e0e6;--text-normal:#222;--text-muted:#6b6b76;--interactive-accent:#7c5cff;--font-monospace:Consolas,monospace;background:var(--background-primary);color:var(--text-normal)}
body.theme-dark{--background-primary:#1e1e1e;--background-secondary:#262629;--background-modifier-border:#3a3a40;--text-normal:#dcddde;--text-muted:#999aa3;--interactive-accent:#a48bff}
@media (max-width:500px){body{padding:10px}}
</style></head><body><div id="app"></div><script type="module" src="app.js"></script></body></html>`);
console.log("harness/out bereit");
