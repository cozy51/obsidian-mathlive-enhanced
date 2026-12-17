// Checks the built main.js for anything that could reach the network.
// MathLive Enhanced must work fully offline: no account, cloud OCR, telemetry or update checks.
// The only network call is the optional local formula recognizer (off by default, and only to an
// address the user enters), which goes through Obsidian's requestUrl.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const mainJs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../main.js");
const source = fs.readFileSync(mainJs, "utf8");

// Addresses that appear in the bundle but are never requested.
const ALLOWED_URLS = [
	/^http:\/\/www\.w3\.org\//, // XML namespaces (SVG, MathML)
	/^https:\/\/www\.npmjs\.com\/package\/aws-sdk/, // MathLive's error message for its optional speech engine
	/^https:\/\/esm\.run\/@cortex-js\/compute-engine/, // MathLive's error message: the compute engine is not bundled or loaded
	/^http:\/\/localhost:8502/, // the local recognizer's default address, used only when the user turns it on
	/^https:\/\/github\.com\/MikeMcl\/decimal\.js$/, // decimal.js's license comment (a math.js dependency)
	/^https:\/\/github\.com\/josdejong\/mathjs$/, // math.js's license notice
	/^https:\/\/www\.apache\.org\/licenses\/LICENSE-2\.0$/, // math.js's license notice
];

const problems = [];
const urls = [...new Set(source.match(/(?:https?|wss?):\/\/[a-zA-Z0-9.\-]+[^\s"'`)\\]*/g) ?? [])];
for (const url of urls) {
	if (!ALLOWED_URLS.some((pattern) => pattern.test(url))) {
		problems.push(`unexpected address: ${url}`);
	}
}

const LIMITS = {
	"XMLHttpRequest": 0,
	"new WebSocket": 0,
	"sendBeacon": 0,
	"new EventSource": 0,
	// MathLive's loader for fonts and sounds; both directories are set to null by the plugin.
	"fetch(": 2,
	// The optional local recognizer.
	"requestUrl": 1,
};
for (const [api, max] of Object.entries(LIMITS)) {
	const count = source.split(api).length - 1;
	if (count > max) {
		problems.push(`${api} appears ${count} times (at most ${max} expected)`);
	}
}

for (const banned of ["mathlive.danz.blog", "danz.blog", "mathpix", "posthog", "sentry", "mixpanel", "google-analytics", "accounts.google.com", "stripe.com"]) {
	if (source.toLowerCase().includes(banned)) {
		problems.push(`mentions ${banned}`);
	}
}

if (problems.length > 0) {
	console.error("main.js may reach the network:\n" + problems.map((problem) => `  - ${problem}`).join("\n"));
	process.exit(1);
}
console.log(`main.js is offline: ${urls.length} addresses found, all of them namespaces, messages, license comments or the opt-in local recognizer.`);
