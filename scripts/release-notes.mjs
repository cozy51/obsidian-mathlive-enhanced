// Prints the release notes of the version in manifest.json: its section of CHANGELOG.md, then
// .github/release-notes.md. Fails when the version isn't the same everywhere or has no section, so
// that a half-prepared version is never released.
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const { version, minAppVersion } = JSON.parse(read("manifest.json"));
const fail = (message) => {
	console.error(message);
	process.exit(1);
};

if (JSON.parse(read("package.json")).version !== version) {
	fail(`package.json is not ${version}, the version in manifest.json.`);
}
if (JSON.parse(read("versions.json"))[version] !== minAppVersion) {
	fail(`versions.json has no "${version}": "${minAppVersion}".`);
}
const section = read("CHANGELOG.md")
	.split(/^(?=## \[)/m)
	.find((part) => part.startsWith(`## [${version}]`));
if (!section) {
	fail(`CHANGELOG.md has no section for ${version}.`);
}
console.log(`${section.slice(section.indexOf("\n") + 1).trim()}\n\n${read(".github/release-notes.md").trim()}`);
