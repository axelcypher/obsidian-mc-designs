// Lädt das ganze Plugin für die Tests, gebündelt wie für Obsidian. Ersetzt sind nur `obsidian` (stubs/obsidian.mjs)
// und das Zeichnen auf der Grafikkarte (stubs/three.mjs).
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { settle } from "./stubs/page.mjs";
import { App } from "./stubs/obsidian.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "build", "test");
mkdirSync(out, { recursive: true });
// Eigener Name je Testdatei, weil node --test alle Dateien gleichzeitig startet
const file = join(out, `plugin-${process.pid}.mjs`);
await build({
	stdin: {
		resolveDir: join(here, ".."),
		contents: `
			export { default as McDesigns } from "./src/main";
			export { DesignView } from "./src/render/view";
			export * as textures from "./src/render/textures";
			export { parsePlan } from "./src/plan";
			export { renderers } from "three";
		`,
	},
	bundle: true,
	format: "esm",
	target: "es2020",
	outfile: file,
	logLevel: "warning",
	plugins: [{
		name: "nachbau",
		setup(b) {
			b.onResolve({ filter: /^obsidian$/ }, () => ({ path: "../../test/stubs/obsidian.mjs", external: true }));
			b.onResolve({ filter: /^three$/ }, (from) => (from.importer === join(here, "stubs", "three.mjs") ? undefined : { path: join(here, "stubs", "three.mjs") }));
		},
	}],
});
export const { McDesigns, DesignView, textures, parsePlan, renderers } = await import(pathToFileURL(file));
rmSync(file);

/** Startet das Plugin in einem Vault mit diesen Plänen. Texturen sind aus, damit nichts ins Netz geht. */
export async function start(files = {}, settings = { textures: false }) {
	const app = new App();
	for (const [path, text] of Object.entries(files)) await app.vault.create(path, text);
	const plugin = new McDesigns(app, { id: "axlc-mc-designs", dir: ".obsidian/plugins/axlc-mc-designs" }, settings);
	await plugin.load();
	return { app, plugin, vault: app.vault };
}

/** Öffnet eine .toon-Datei in einem Tab. */
export async function openFile({ app, plugin }, path) {
	const tab = plugin.views[plugin.extensions[path.split(".").pop()]]({ app });
	document.body.appendChild(tab.contentEl);
	await tab.open(path);
	return tab;
}

/** Zeigt eine Notiz mit einem Codeblock `mc-design`; `child` ist, was Obsidian beim Schließen der Notiz entlädt. */
export async function showBlock({ plugin }, source, sourcePath = "notiz.md") {
	const el = document.body.appendChild(document.createElement("div"));
	let child;
	plugin.processors["mc-design"](source, el, { sourcePath, addChild: (c) => { child = c; } });
	const ready = child.load();
	await ready;
	return { el, child, text: () => el.textContent };
}

export { settle };

/** Kurzer Plan aus Schrittzeilen: `plan("1,1,set,0 0 0,,stone", …)`. Fehlende Felder bleiben leer. */
export function steps(name, ...rows) {
	const line = (r) => `  ${r}${',""'.repeat(Math.max(0, 7 - r.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).length))}`;
	return `${name}[${rows.length}]{phase,seq,op,a,b,block,note}:\n${rows.map(line).join("\n")}\n`;
}
export const plan = (...rows) => steps("haus_steps", ...rows);
