// The plugin's words, by language. Each language is a resource of its own (locales/*.ts); code only
// ever asks for a key. English is the reference: Japanese must have every key, which TypeScript
// checks, and tests/unit/i18n.test.ts checks that none is empty.

import { en, type MessageKey } from "./locales/en";
import { ja } from "./locales/ja";

export type { MessageKey };
export type LanguageSetting = "auto" | "ja" | "en";
export type Language = "ja" | "en";

const RESOURCES: Record<Language, Record<MessageKey, string>> = { en, ja };

let current: Language = "en";

// `obsidian` is Obsidian's own language code, such as "ja" or "en" (see main.ts).
export function resolveLanguage(setting: LanguageSetting, obsidian: string): Language {
	if (setting === "ja" || setting === "en") {
		return setting;
	}
	return obsidian.toLowerCase().startsWith("ja") ? "ja" : "en";
}

export function setLanguage(language: Language) {
	current = language;
}

export function getLanguage(): Language {
	return current;
}

// The message for a key, with {name} placeholders filled in.
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
	const message = RESOURCES[current][key] ?? en[key] ?? key;
	if (!vars) {
		return message;
	}
	return message.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

// A text that is stored with both languages, such as a built-in template's name.
export interface LocalizedText {
	ja: string;
	en: string;
}

export function pick(text: LocalizedText | string | undefined): string {
	if (text === undefined) {
		return "";
	}
	if (typeof text === "string") {
		return text;
	}
	return text[current] || text.en || text.ja;
}

export function allResources(): Record<Language, Record<MessageKey, string>> {
	return RESOURCES;
}
