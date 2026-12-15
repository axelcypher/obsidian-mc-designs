// Prüfstand außerhalb von Obsidian: zeigt einen Plan mit derselben Ansicht wie das Plugin.
import { parsePlan } from "../src/plan";
import { atlasFromBytes } from "../src/render/textures";
import { DesignView } from "../src/render/view";

const q = new URLSearchParams(location.search);
const dark = q.get("theme") === "dark";
document.body.classList.toggle("theme-dark", dark);
const file = q.get("plan") ?? "bahnhof.toon";

async function main() {
	let text = await fetch(file).then((r) => r.text());
	const plan = parsePlan(text);
	if (q.get("modul")) plan.view.modul = q.get("modul")!;
	if (q.get("tab")) plan.view.tab = q.get("tab") as never;
	if (q.get("kacheln")) plan.view.kacheln = Number(q.get("kacheln"));
	if (q.get("phase")) plan.view.phase = Number(q.get("phase"));
	if (q.get("schnitt")) plan.view.schnitt = Number(q.get("schnitt"));
	const atlas = q.get("tex") === "0" ? null
		: Promise.all([fetch("atlas.png").then((r) => r.arrayBuffer()), fetch("data.min.json").then((r) => r.text())]).then(([a, b]) => atlasFromBytes(a, b));
	const view = new DesignView(document.getElementById("app")!, plan, {
		atlas, dark, source: file, height: Number(q.get("h") ?? 430),
		text: q.get("text") ? { get: () => text, set: (v) => { text = v; view.update(parsePlan(v)); } } : undefined,
	});
	(window as unknown as { __view: DesignView }).__view = view;
	if (atlas) await atlas.catch(() => null);
	setTimeout(() => document.body.setAttribute("data-ready", "1"), 600);
}
void main();
