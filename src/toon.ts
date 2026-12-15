import { decode } from "@toon-format/toon";

export interface ToonResult {
	data: Record<string, unknown> | null;
	error?: { line?: number; message: string };
	/** gelesen, aber nicht ganz sauber (z. B. falsche Zeilenzahl in [n]) */
	warning?: { line?: number; message: string };
}

const lineOf = (msg: string) => {
	const m = msg.match(/line (\d+)/i);
	return m ? Number(m[1]) : undefined;
};

/**
 * Liest TOON. Zeilen, die mit `#` beginnen, sind Kommentare (in Plänen üblich, in TOON selbst nicht vorgesehen).
 * Erst streng; klappt das nicht, nachsichtig (falsche Zeilenzahl, Leerzeilen) mit Hinweis.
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
	const clean = out.join("\n");
	const orig = (msg: string) => {
		const n = lineOf(msg);
		return n !== undefined && keep[n - 1] ? keep[n - 1] : n;
	};
	const tidy = (msg: string) => msg.replace(/^line \d+:\s*/i, "");
	const check = (data: unknown) => (!data || typeof data !== "object" || Array.isArray(data) ? null : (data as Record<string, unknown>));
	const notObject = { data: null, error: { message: "Der Inhalt ist kein TOON-Objekt (erwartet: Schlüssel wie plan:, modules[…]:, <modul>_steps[…]:)." } };
	try {
		const data = check(decode(clean));
		return data ? { data } : notObject;
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		try {
			const data = check(decode(clean, { strict: false }));
			if (!data) return notObject;
			return { data, warning: { line: orig(msg), message: `${tidy(msg)} (trotzdem gelesen; bitte korrigieren)` } };
		} catch {
			return { data: null, error: { line: orig(msg), message: tidy(msg) } };
		}
	}
}
