import { decode } from "@toon-format/toon";

export interface ToonNote {
	line?: number;
	message: string;
	skipped?: boolean;
}
export interface ToonResult {
	data: Record<string, unknown> | null;
	error?: { line?: number; message: string };
	/** gelesen, aber nicht ganz sauber (z. B. falsche Zeilenzahl in [n]); `skipped`: diese Zeile fehlt im Ergebnis */
	notes: ToonNote[];
}

const lineOf = (msg: string) => {
	const m = msg.match(/line (\d+)/i);
	return m ? Number(m[1]) : undefined;
};

/** Die häufigen Meldungen der TOON-Bibliothek auf Deutsch; seltene bleiben, wie sie sind. */
const GERMAN: [RegExp, string][] = [
	[/^Expected (\d+) tabular row values, but got (\d+)$/, "$2 Werte statt $1; Texte mit Komma und leere Felder brauchen Anführungszeichen"],
	[/^Expected (\d+) tabular rows, but got (\d+)$/, "$2 Zeilen statt $1, wie in [n] angegeben"],
	[/^Expected (\d+) tabular rows, but found more$/, "mehr als $1 Zeilen, wie in [n] angegeben"],
	[/^Expected (\d+) list(?:-form)? items, but got (\d+)$/, "$2 Einträge statt $1, wie in [n] angegeben"],
	[/^Expected (\d+) list(?:-form)? items, but found more$/, "mehr als $1 Einträge, wie in [n] angegeben"],
	[/^Unterminated string: missing closing quote$/, "Anführungszeichen am Ende fehlt"],
	[/^Unexpected characters after closing quote$/, "Text hinter dem schließenden Anführungszeichen"],
	[/^Missing colon after key$/, "Doppelpunkt hinter dem Schlüssel fehlt"],
	[/^Blank lines inside .* are not allowed in strict mode$/, "Leerzeile innerhalb einer Tabelle oder Liste"],
	[/^Tabs are not allowed in indentation in strict mode$/, "mit Tabs statt Leerzeichen eingerückt"],
	[/^Indentation must be exact multiple of (\d+), but found (\d+) spaces$/, "mit $2 Leerzeichen eingerückt, erwartet ist ein Vielfaches von $1"],
	[/^(?:Over-indented line|Indentation depth jump): .*$/, "zu weit eingerückt"],
	[/^Invalid array length: "(.*)" .*$/, "in den eckigen Klammern steht „$1“ statt der Zahl der Zeilen"],
	[/^Invalid escape sequence: .*$/, "unbekanntes Zeichen hinter \\ (ein \\ selbst wird als \\\\ geschrieben)"],
	[/^Unexpected content "(.*)" between bracket segment and colon$/, "Tabellenkopf nicht lesbar ab „$1“"],
	[/^Duplicate field name "(.*)" in field list$/, "Spalte „$1“ steht doppelt im Tabellenkopf"],
	[/^Duplicate sibling key "(.*)"$/, "Schlüssel „$1“ steht doppelt"],
];
const german = (msg: string) => {
	for (const [re, text] of GERMAN) if (re.test(msg)) return msg.replace(re, text);
	return msg;
};

/** Blockstate mit Kommas ohne Anführungszeichen: `hopper[facing=south,enabled=true]` */
const BLOCKSTATE = /(^|,)(\s*(?:[a-z0-9_.-]+:)?[a-z0-9_/]+)\[([a-z0-9_]+=[a-z0-9_]+(?:\s*,\s*[a-z0-9_]+=[a-z0-9_]+)+)\](?=\s*(?:,|$))/g;
/** Kopf einer Tabelle: `haus_steps[4]{phase,seq,op}:` */
const TABLE = /^\s*[^\s"[{:]+\[[^\]]*\]\{[^}]*\}:\s*$/;
const MAX_SKIPPED = 100;

/** Je Zeile: Steht sie eingerückt unter einem Tabellenkopf? */
function tableRows(lines: string[]): boolean[] {
	let head = -1;
	return lines.map((l) => {
		if (!l.trim()) return false;
		const indent = l.length - l.trimStart().length;
		if (head >= 0 && indent > head) return true;
		head = TABLE.test(l) ? indent : -1;
		return false;
	});
}

/** Ersetzt in Tabellenzeilen die Kommas solcher Blockstates durch `;`. Liefert die geänderten Zeilen. */
function fixBlockstates(lines: string[]): number[] {
	const changed: number[] = [];
	const rows = tableRows(lines);
	lines.forEach((l, i) => {
		if (!rows[i]) return;
		const fixed = l.replace(BLOCKSTATE, (_, before: string, id: string, props: string) => `${before}${id}[${props.replace(/\s*,\s*/g, ";")}]`);
		if (fixed === l) return;
		lines[i] = fixed;
		changed.push(i);
	});
	return changed;
}

/**
 * Liest TOON. Zeilen, die mit `#` beginnen, sind Kommentare (in Plänen üblich, in TOON selbst nicht vorgesehen).
 * Erst streng; klappt das nicht, nachsichtig (falsche Zeilenzahl, Leerzeilen) mit Hinweis.
 * Eine unlesbare Tabellenzeile wird repariert oder ausgelassen, damit der Rest des Plans zu sehen ist.
 */
export function readToon(source: string): ToonResult {
	const lines = source.replace(/\r\n?/g, "\n").split("\n");
	const keep: number[] = [];
	const out: string[] = [];
	lines.forEach((l, i) => {
		if (/^\s*#/.test(l)) return;
		keep.push(i + 1);
		// `datei: [[plan.toon]]` ohne Anführungszeichen erlauben (sonst hält TOON `[[` für eine Liste)
		out.push(l.replace(/^(\s*datei:\s*)(\[\[[^\]]+\]\])\s*$/, '$1"$2"'));
	});
	const orig = (msg: string) => {
		const n = lineOf(msg);
		return n !== undefined && keep[n - 1] ? keep[n - 1] : n;
	};
	const tidy = (msg: string) => german(msg.replace(/^line \d+:\s*/i, ""));
	const check = (data: unknown) => (!data || typeof data !== "object" || Array.isArray(data) ? null : (data as Record<string, unknown>));
	const notObject: ToonResult = { data: null, notes: [], error: { message: "Der Inhalt ist kein TOON-Objekt (erwartet: Schlüssel wie plan:, modules[…]:, <modul>_steps[…]:)." } };
	const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
	const notes: ToonNote[] = [];
	let repaired = false;
	for (;;) {
		const clean = out.join("\n");
		let strict: string;
		try {
			const data = check(decode(clean));
			return data ? { data, notes } : notObject;
		} catch (e) { strict = text(e); }
		try {
			const data = check(decode(clean, { strict: false }));
			if (!data) return notObject;
			// Fehlt eine Zeile, stimmt auch die Zahl in [n] nicht mehr; das sagt schon die Meldung zur Zeile
			if (!notes.some((n) => n.skipped)) notes.push({ line: orig(strict), message: `${tidy(strict)} (trotzdem gelesen; bitte korrigieren)` });
			return { data, notes };
		} catch (e) {
			const msg = text(e);
			const fixed = repaired ? [] : fixBlockstates(out).map((i) => keep[i]);
			repaired = true;
			if (fixed.length) {
				const more = fixed.length > 1 ? `, ebenso in ${fixed.length === 2 ? "einer weiteren Zeile" : `${fixed.length - 1} weiteren Zeilen`}` : "";
				notes.push({ line: fixed[0], message: `Blockstate mit Komma ohne Anführungszeichen${more} (trotzdem gelesen; bitte ; statt , schreiben)` });
				continue;
			}
			const i = (lineOf(msg) ?? 0) - 1;
			if (i < 0 || i >= out.length || !tableRows(out)[i] || notes.length > MAX_SKIPPED) return { data: null, notes: [], error: { line: orig(msg), message: tidy(msg) } };
			notes.push({ line: keep[i], message: `${tidy(msg)} (Zeile ausgelassen)`, skipped: true });
			out.splice(i, 1);
			keep.splice(i, 1);
		}
	}
}
