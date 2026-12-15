import { test } from "node:test";
import assert from "node:assert/strict";
import { MeshBuilder, emitBlock } from "../build/test/geometry.mjs";

// Texturseite ohne Atlas (kein DOM nötig)
const page = { find: () => null, rects: { __noise: [0, 0, 16, 16] }, W: 16, H: 16, hasAtlas: false };

/** Welt-Begrenzung der Dreiecke eines Eigentümers. */
function bounds(mb, owner) {
	const b = mb.bufs.opaque;
	const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
	b.owner.forEach((o, tri) => {
		if (o !== owner) return;
		for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) {
			const val = b.pos[(tri * 3 + v) * 3 + k];
			min[k] = Math.min(min[k], val); max[k] = Math.max(max[k], val);
		}
	});
	return { min, max };
}
const cw = { north: "east", east: "south", south: "west", west: "north" };
const ccw = { north: "west", west: "south", south: "east", east: "north" };
const step = { east: [1, 0], west: [-1, 0], south: [0, 1], north: [0, -1] };
const near = (a, b) => Math.abs(a - b) < 1e-6;

for (const facing of ["north", "east", "south", "west"]) {
	test(`Doppeltruhe facing=${facing}: Hälften schließen ohne Lücke an`, () => {
		// Minecraft: Partner von left liegt facing im Uhrzeigersinn
		const [dx, dz] = step[cw[facing]];
		const left = { id: "chest", ns: "minecraft", raw: "", props: { facing, type: "left" }, x: 0, y: 0, z: 0, phase: 1, seq: 1, note: "", name: "" };
		const right = { ...left, props: { facing, type: "right" }, x: dx, z: dz };
		assert.equal(ccw[facing] === cw[facing], false);
		const mb = new MeshBuilder(page);
		const ol = mb.owner({ kind: "block", block: left, tile: 0 });
		const or = mb.owner({ kind: "block", block: right, tile: 0 });
		emitBlock(mb, left, left.x, ol, () => null);
		emitBlock(mb, right, right.x, or, () => null);
		const L = bounds(mb, ol), R = bounds(mb, or);
		const axis = dx ? 0 : 2;
		const seam = dx ? Math.max(0, dx) : Math.max(0, dz);
		// beide Hälften reichen bis an die Naht zwischen den Blöcken
		const lEdge = (dx || dz) > 0 ? L.max[axis] : L.min[axis];
		const rEdge = (dx || dz) > 0 ? R.min[axis] : R.max[axis];
		assert.ok(near(lEdge, seam), `left endet bei ${lEdge}, Naht ${seam}`);
		assert.ok(near(rEdge, seam), `right beginnt bei ${rEdge}, Naht ${seam}`);
	});
}
