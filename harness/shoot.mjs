// Bilder der Ansicht mit Playwright (für den PR und zur Kontrolle). Aufruf: npm run shots
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "out");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".toon": "text/plain; charset=utf-8" };
const server = createServer((req, res) => {
	const p = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/$/, "/index.html"));
	if (!p.startsWith(root) || !existsSync(p)) { res.writeHead(404); res.end(); return; }
	res.writeHead(200, { "content-type": types[extname(p)] ?? "application/octet-stream" });
	res.end(readFileSync(p));
}).listen(0);
const port = server.address().port;
const shots = join(root, "shots");
mkdirSync(shots, { recursive: true });
const scale = Number(process.env.SCALE ?? 1);
const list = (process.env.SHOTS ?? [
	"3d-hell|modul=entlader&kacheln=6",
	"3d-dunkel|modul=huette&theme=dark",
	"ebenen|modul=huette&tab=ebenen",
	"schritte|modul=entlader-ende&tab=schritte",
	"material|modul=huette&tab=material",
	"farben|modul=huette&tex=0",
	"phase|modul=huette&phase=1",
	"handy|modul=huette&w=390",
].join(";")).split(";");
const browser = await chromium.launch();
for (const item of list) {
	const [name, qs] = item.split("|");
	const w = Number(new URLSearchParams(qs).get("w") ?? 900);
	const page = await browser.newPage({ viewport: { width: w, height: 760 }, deviceScaleFactor: scale });
	page.on("pageerror", (e) => console.log(`${name}: ${e.message}`));
	page.on("console", (m) => m.type() === "error" && console.log(`${name}: ${m.text()}`));
	await page.goto(`http://localhost:${port}/?${qs}`);
	await page.waitForSelector("body[data-ready]", { timeout: 20000 });
	await page.locator(".mcd").screenshot({ path: join(shots, `${name}.png`) });
	await page.close();
	console.log(`${name}.png`);
}
await browser.close();
server.close();
