// Prüft TOON-Pläne wie das Plugin: node scripts/check-designs.mjs datei.toon … (ohne Angabe: test/fixtures)
// Ausgabe je Datei: Module, Blöcke, Fehler und Hinweise. Exit 1 bei Fehlern.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parsePlan } from "../build/test/core.mjs";

const files = process.argv.slice(2);
if (!files.length) for (const f of readdirSync("test/fixtures")) if (f.endsWith(".toon")) files.push(join("test/fixtures", f));
let bad = 0;
for (const f of files) {
	const p = parsePlan(readFileSync(f, "utf8"));
	const err = p.problems.filter((x) => x.level === "fehler");
	bad += err.length;
	console.log(`${f}: ${p.modules.map((m) => `${m.id} (${m.blocks.length} Blöcke)`).join(", ") || "keine Module"}`);
	for (const x of p.problems) console.log(`  ${x.level === "fehler" ? "FEHLER" : "Hinweis"} ${x.where}: ${x.message}`);
}
console.log(bad ? `${bad} Fehler` : "ok");
process.exit(bad ? 1 : 0);
