// Optional formula recognition from a clipboard image, by a recognizer the user runs on their own
// computer, such as LaTeX-OCR's API server (https://github.com/lukas-blecher/LaTeX-OCR). It is off
// unless turned on in the settings, nothing is bundled or installed, and it only ever talks to the
// address set there (localhost by default). The rest of the plugin never needs it.
//
// The request format, POST {address}/predict/ with the image as multipart "file" and a JSON string
// back, is the one the original MathLive plugin used for its self-hosted scanner.

import { Notice, requestUrl } from "obsidian";
import { t } from "../i18n";

const TIMEOUT_MS = 30000;

export function isLocalAddress(url: string): boolean {
	try {
		const host = new URL(url).hostname;
		return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
	} catch {
		return false;
	}
}

async function readClipboardImage(): Promise<Blob | null> {
	try {
		const items = await navigator.clipboard.read();
		for (const item of items) {
			const type = item.types.find((each) => each.startsWith("image/"));
			if (type) {
				return await item.getType(type);
			}
		}
	} catch (error) {
		console.warn("MathLive Enhanced: couldn't read the clipboard", error);
	}
	return null;
}

async function multipart(field: string, image: Blob): Promise<{ body: ArrayBuffer; contentType: string }> {
	const boundary = `----mle${Math.random().toString(16).slice(2)}`;
	const head = new TextEncoder().encode(
		`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="image.png"\r\nContent-Type: ${image.type || "image/png"}\r\n\r\n`
	);
	const tail = new TextEncoder().encode(`\r\n--${boundary}--\r\n`);
	const data = new Uint8Array(await image.arrayBuffer());
	const body = new Uint8Array(head.length + data.length + tail.length);
	body.set(head, 0);
	body.set(data, head.length);
	body.set(tail, head.length + data.length);
	return { body: body.buffer, contentType: `multipart/form-data; boundary=${boundary}` };
}

export async function recognizeClipboardImage(address: string): Promise<string | null> {
	const image = await readClipboardImage();
	if (!image) {
		new Notice(t("recognition.noImage"));
		return null;
	}
	const notice = new Notice(t("recognition.working"), 0);
	try {
		const { body, contentType } = await multipart("file", image);
		const response = await Promise.race([
			requestUrl({ url: `${address.replace(/\/+$/, "")}/predict/`, method: "POST", contentType, body, throw: false }),
			new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS)),
		]);
		if (response.status >= 400) {
			throw new Error(`status ${response.status}`);
		}
		const latex: unknown = response.json;
		if (typeof latex !== "string" || !latex.trim()) {
			new Notice(t("recognition.noMath"));
			return null;
		}
		return latex.trim();
	} catch (error) {
		console.warn("MathLive Enhanced: recognition failed", error);
		new Notice(t("recognition.failed", { address }));
		return null;
	} finally {
		notice.hide();
	}
}
