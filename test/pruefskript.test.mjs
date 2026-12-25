import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Ruft scripts/check-designs.mjs mit Plänen auf; Namen mit Inhalt werden vorher angelegt. */
function check(t, files) {
	const dir = mkdtempSync(join(tmpdir(), "mc-designs-"));
	t.after(() => rmSync(dir, { recursive: true }));
	const paths = Object.entries(files).map(([name, text]) => {
		const path = join(dir, name);
		if (text !== null) writeFileSync(path, text);
		return path;
	});
	const run = spawnSync(process.execPath, [join("scripts", "check-designs.mjs"), ...paths], { cwd: root, encoding: "utf8" });
	return { code: run.status, out: run.stdout.replaceAll(dir, "").replaceAll("\\", "/"), err: run.stderr };
}
const GOOD = 'a_steps[1]{phase,seq,op,a,b,block,note}:\n  1,1,set,0 0 0,,stone,""\n';

test("Gute Pläne: Übersicht je Datei und Exit 0, auch mit Hinweisen", (t) => {
	const r = check(t, { "gut.toon": GOOD, "hinweis.toon": GOOD.replace("stone", "stoone") });
	assert.equal(r.code, 0);
	assert.equal(r.out, "/gut.toon: a (1 Blöcke)\n/hinweis.toon: a (1 Blöcke)\n  Hinweis a_steps Zeile 1 (1.1): unbekannter Block „stoone“ (Minecraft 26.2)\nok\n");
});

test("Ein Fehler in einer von mehreren Dateien: Exit 1, die übrigen werden trotzdem geprüft", (t) => {
	const r = check(t, { "schlecht.toon": GOOD.replace("0 0 0", "0 0"), "leer.toon": "", "gut.toon": GOOD });
	assert.equal(r.code, 1);
	assert.match(r.out, /schlecht\.toon: a \(0 Blöcke\)\n {2}FEHLER a_steps Zeile 1/);
	assert.match(r.out, /leer\.toon: keine Module\n {2}FEHLER Plan/);
	assert.match(r.out, /gut\.toon: a \(1 Blöcke\)\n2 Fehler\n$/);
});

test("Ohne Angabe prüft es die Beispielpläne", (t) => {
	const r = check(t, {});
	assert.equal(r.code, 0);
	assert.match(r.out, /bahnhof\.toon: entlader \(\d+ Blöcke\), entlader-ende \(\d+ Blöcke\), huette \(\d+ Blöcke\)\nok\n$/);
});

test("Eine Datei, die es nicht gibt, endet nicht mit Exit 0", (t) => {
	const r = check(t, { "weg.toon": null });
	assert.notEqual(r.code, 0);
	assert.match(r.err, /ENOENT/);
});
