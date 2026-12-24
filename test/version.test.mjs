import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const json = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));

test("manifest.json, package.json und versions.json nennen dieselbe Version", () => {
	const { version, minAppVersion } = json("manifest.json");
	assert.equal(json("package.json").version, version);
	assert.equal(json("package-lock.json").version, version);
	assert.equal(json("versions.json")[version], minAppVersion);
});
