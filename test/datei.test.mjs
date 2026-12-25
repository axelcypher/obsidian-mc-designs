import { test } from "node:test";
import assert from "node:assert/strict";
import { openFile, plan, start } from "./plugin.mjs";
import { wait } from "./stubs/page.mjs";

const HAUS = plan("1,1,set,0 0 0,,stone", "1,2,set,1 0 0,,glass");
const TURM = plan("1,1,set,0 0 0,,obsidian").replace("haus_steps", "turm_steps");
const files = { "haus.toon": HAUS, "turm.toon": TURM };

const field = (tab) => tab.contentEl.querySelector("textarea");
const title = (tab) => tab.contentEl.querySelector(".mcd-title").textContent;
const problems = (tab) => tab.contentEl.querySelectorAll(".mcd-problems li").map((li) => li.textContent);
/** Klickt einen Reiter an und liefert dessen Fläche. */
function show(tab, name) {
	tab.contentEl.querySelectorAll(".mcd-tabs button").find((b) => b.textContent === name).click();
	return tab.contentEl.querySelectorAll(".mcd-pane").find((p) => p.style.display !== "none");
}
/** Tippt: das Feld hat den Fokus und danach diesen Inhalt. */
function type(tab, text) {
	field(tab).focus();
	field(tab).value = text;
	field(tab).fire("input");
}

test("Eine .toon-Datei öffnet als Ansicht mit Textfeld; Ansehen allein ändert die Datei nicht", async () => {
	const s = await start(files);
	const tab = await openFile(s, "haus.toon");
	assert.equal(tab.getViewType(), s.plugin.extensions.toon);
	assert.equal(tab.getDisplayText(), "haus");
	assert.equal(title(tab), "haus");
	assert.equal(field(tab).value, HAUS);
	assert.equal(tab.contentEl.querySelector(".mcd-3d").style.height, "520px");
	for (const name of ["Ebenen", "Schritte", "Material", "Text", "3D"]) show(tab, name);
	await wait(10_000);
	await tab.close();
	assert.deepEqual(s.vault.writes, []);
	assert.equal(tab.contentEl.childNodes.length, 0);
});

test("Tippen aktualisiert die Ansicht nach einer halben Sekunde und landet danach in der Datei", async () => {
	const s = await start(files);
	const tab = await openFile(s, "haus.toon");
	const edited = HAUS.replace("glass", "hopper");
	type(tab, edited);
	await wait(400);
	assert.match(show(tab, "Material").textContent, /Glas/);
	await wait(200);
	assert.match(show(tab, "Material").textContent, /Trichter/);
	assert.deepEqual(s.vault.writes, []);
	await wait(2000);
	assert.deepEqual(s.vault.writes, [["haus.toon", edited]]);
	assert.equal(field(tab).value, edited);
});

test("Schnelles Tippen rechnet und sichert nur den letzten Stand", async () => {
	const s = await start(files);
	const tab = await openFile(s, "haus.toon");
	for (const text of ["h", "ho", "hopper"]) {
		type(tab, HAUS.replace("glass", text));
		await wait(300);
		assert.match(show(tab, "Material").textContent, /Glas/);
	}
	await wait(5000);
	assert.deepEqual(s.vault.writes, [["haus.toon", HAUS.replace("glass", "hopper")]]);
});

test("Ein beim Tippen kaputter Plan zeigt den Fehler, der Text bleibt stehen und wird gesichert", async () => {
	const s = await start(files);
	const tab = await openFile(s, "haus.toon");
	const broken = HAUS.replace("0 0 0", "0 0");
	type(tab, broken);
	await wait(3000);
	assert.match(problems(tab)[0], /haus_steps Zeile 1 .*Koordinate a „0 0“/);
	assert.equal(field(tab).value, broken);
	assert.equal(s.vault.texts.get("haus.toon"), broken);
	type(tab, HAUS);
	await wait(3000);
	assert.deepEqual(problems(tab), []);
	assert.equal(s.vault.texts.get("haus.toon"), HAUS);
});

test("Eine andere Datei im selben Tab beginnt von vorn und zeigt nur ihren eigenen Text", async () => {
	const s = await start(files);
	const tab = await openFile(s, "haus.toon");
	show(tab, "Material");
	await tab.open("turm.toon");
	assert.equal(title(tab), "turm");
	assert.equal(field(tab).value, TURM);
	assert.equal(tab.contentEl.querySelectorAll(".mcd").length, 1);
	assert.equal(tab.contentEl.querySelector(".mcd-tabs .on").textContent, "3D");
	assert.deepEqual(s.vault.writes, []);
});

test("Kurz nach dem Tippen in eine andere Datei gewechselt: beide Dateien behalten ihren Inhalt", async () => {
	const s = await start(files);
	const tab = await openFile(s, "haus.toon");
	type(tab, HAUS.replace("glass", "hopper"));
	await wait(300);
	await tab.open("turm.toon");
	await wait(5000);
	assert.equal(s.vault.texts.get("turm.toon"), TURM);
});

test("Die Datei ändert sich von außen: Ansicht und Text ziehen nach, Reiter und Modul bleiben", async () => {
	const two = `${HAUS}${TURM}`;
	const s = await start({ "beide.toon": two });
	const tab = await openFile(s, "beide.toon");
	const select = tab.contentEl.querySelector(".mcd-ctrl select");
	select.value = "turm";
	select.fire("change");
	show(tab, "Material");
	const other = two.replace("obsidian", "hopper");
	await s.vault.changeOutside("beide.toon", other);
	assert.equal(select.value, "turm");
	assert.match(show(tab, "Material").textContent, /Trichter/);
	assert.equal(field(tab).value, other);
	assert.deepEqual(s.vault.writes, []);
});

test("Ändert sich die Datei von außen, während die Schreibmarke im Text steht, bleibt die Änderung beim Weitertippen erhalten", async () => {
	const s = await start(files);
	const tab = await openFile(s, "haus.toon");
	show(tab, "Text");
	field(tab).focus();
	await s.vault.changeOutside("haus.toon", HAUS.replace("stone", "hopper"));
	type(tab, `${field(tab).value}# Notiz\n`);
	await wait(5000);
	assert.match(s.vault.texts.get("haus.toon"), /hopper/);
});

for (const [where, before, after] of [["davor", "# Oben\n", ""], ["dahinter", "", "# Unten\n"]]) {
	test(`Kommt von außen Text ${where} dazu, bleibt die Schreibmarke an ihrer Stelle`, async () => {
		const s = await start(files);
		const tab = await openFile(s, "haus.toon");
		show(tab, "Text");
		field(tab).focus();
		const at = HAUS.indexOf("glass");
		field(tab).setSelectionRange(at, at + 5);
		await s.vault.changeOutside("haus.toon", `${before}${HAUS}${after}`);
		const { value, selectionStart, selectionEnd } = field(tab);
		assert.equal(value, `${before}${HAUS}${after}`);
		assert.equal(value.slice(selectionStart, selectionEnd), "glass");
	});
}

for (const [what, leave] of [["Schließen", (tab) => tab.close()], ["Wechsel der Datei", (tab) => tab.open("turm.toon")]]) {
	test(`${what} direkt nach dem Tippen: auch die letzten Buchstaben sind gesichert`, async () => {
		const s = await start(files);
		const tab = await openFile(s, "haus.toon");
		type(tab, HAUS.replace("glass", "hopper"));
		await wait(300);
		await leave(tab);
		await wait(5000);
		assert.equal(s.vault.texts.get("haus.toon"), HAUS.replace("glass", "hopper"));
	});
}

test("Schließen nach der halben Sekunde sichert sofort, ohne auf die zwei Sekunden zu warten", async () => {
	const s = await start(files);
	const tab = await openFile(s, "haus.toon");
	type(tab, HAUS.replace("glass", "hopper"));
	await wait(600);
	await tab.close();
	assert.deepEqual(s.vault.writes, [["haus.toon", HAUS.replace("glass", "hopper")]]);
});
