// Formula templates: the built-in ones (builtin.ts) and the user's own. A built-in template can't be
// changed in place: editing one saves a copy among the user's templates, and deleting one hides it,
// which "Restore built-in templates" undoes. No Obsidian imports (tests/unit/templates.test.ts).

import { type LocalizedText, pick } from "../i18n";
import { BUILTIN_TEMPLATES } from "./builtin";
import { cleanTags, newId } from "../favorites/store";

export interface TemplateVariable {
	// LaTeX, such as "\\sigma".
	symbol: string;
	meaning: LocalizedText | string;
	// LaTeX, such as "\\mathrm{N/mm^2}". Empty when it has none.
	unit?: string;
}

export interface FormulaTemplate {
	id: string;
	category: string;
	name: LocalizedText | string;
	latex: string;
	description: LocalizedText | string;
	variables: TemplateVariable[];
	conditions?: LocalizedText | string;
	tags?: string[];
	builtin: boolean;
}

export interface UserTemplate {
	id: string;
	category: string;
	name: string;
	latex: string;
	description: string;
	variables: { symbol: string; meaning: string; unit?: string }[];
	conditions: string;
	tags: string[];
	// The built-in template this one was made from, if any.
	basedOn?: string;
}

export const BUILTIN_CATEGORIES = ["basic", "mechanical", "physics"] as const;

export class TemplateStore {
	constructor(
		private readonly user: () => UserTemplate[],
		private readonly setUser: (templates: UserTemplate[]) => void,
		private readonly hidden: () => string[],
		private readonly setHidden: (ids: string[]) => void,
		private readonly showBuiltin: () => boolean,
		private readonly save: () => Promise<void>
	) {}

	all(): FormulaTemplate[] {
		const hidden = new Set(this.hidden());
		const builtin = this.showBuiltin() ? BUILTIN_TEMPLATES.filter((template) => !hidden.has(template.id)) : [];
		return [...builtin, ...this.user().map(toTemplate)];
	}

	get(id: string): FormulaTemplate | undefined {
		return this.all().find((template) => template.id === id) ?? BUILTIN_TEMPLATES.find((template) => template.id === id);
	}

	categories(): string[] {
		const found = new Set(this.all().map((template) => template.category));
		const ordered: string[] = BUILTIN_CATEGORIES.filter((category) => found.has(category));
		for (const category of found) {
			if (!ordered.includes(category)) {
				ordered.push(category);
			}
		}
		return ordered;
	}

	search(text: string, category?: string): FormulaTemplate[] {
		const words = text.toLowerCase().split(/\s+/).filter(Boolean);
		return this.all().filter((template) => {
			if (category && template.category !== category) {
				return false;
			}
			if (words.length === 0) {
				return true;
			}
			const haystack = searchText(template).toLowerCase();
			return words.every((word) => haystack.includes(word));
		});
	}

	async addUser(input: Omit<UserTemplate, "id">): Promise<UserTemplate> {
		const template: UserTemplate = { ...cleanUser(input), id: newId("tpl") };
		this.setUser([...this.user(), template]);
		await this.save();
		return template;
	}

	// A built-in template is saved as the user's copy, and the original hidden in its place.
	async update(id: string, input: Omit<UserTemplate, "id">): Promise<UserTemplate> {
		const existing = this.user().find((template) => template.id === id);
		if (existing) {
			const updated: UserTemplate = { ...cleanUser(input), id, basedOn: existing.basedOn };
			this.setUser(this.user().map((template) => (template.id === id ? updated : template)));
			await this.save();
			return updated;
		}
		const builtin = BUILTIN_TEMPLATES.find((template) => template.id === id);
		const copy: UserTemplate = { ...cleanUser(input), id: newId("tpl"), basedOn: builtin?.id };
		this.setUser([...this.user(), copy]);
		if (builtin && !this.hidden().includes(builtin.id)) {
			this.setHidden([...this.hidden(), builtin.id]);
		}
		await this.save();
		return copy;
	}

	async remove(id: string): Promise<void> {
		if (this.user().some((template) => template.id === id)) {
			this.setUser(this.user().filter((template) => template.id !== id));
		} else if (BUILTIN_TEMPLATES.some((template) => template.id === id) && !this.hidden().includes(id)) {
			this.setHidden([...this.hidden(), id]);
		}
		await this.save();
	}

	async duplicate(id: string, copySuffix: string): Promise<UserTemplate | undefined> {
		const source = this.get(id);
		if (!source) {
			return undefined;
		}
		const editable = toEditable(source);
		return this.addUser({ ...editable, name: `${editable.name}${copySuffix}`, basedOn: undefined });
	}

	async restoreBuiltins(): Promise<void> {
		this.setHidden([]);
		await this.save();
	}

	hiddenCount(): number {
		return this.hidden().length;
	}
}

export function isBuiltinCategory(category: string): category is (typeof BUILTIN_CATEGORIES)[number] {
	return (BUILTIN_CATEGORIES as readonly string[]).includes(category);
}

function toTemplate(user: UserTemplate): FormulaTemplate {
	return { ...user, builtin: false };
}

// A template's fields as plain text in the current language, for the edit form.
export function toEditable(template: FormulaTemplate): Omit<UserTemplate, "id"> {
	return {
		category: template.category,
		name: pick(template.name),
		latex: template.latex,
		description: pick(template.description),
		variables: template.variables.map((variable) => ({ symbol: variable.symbol, meaning: pick(variable.meaning), unit: variable.unit ?? "" })),
		conditions: pick(template.conditions),
		tags: [...(template.tags ?? [])],
		basedOn: template.builtin ? template.id : undefined,
	};
}

function cleanUser(input: Omit<UserTemplate, "id">): Omit<UserTemplate, "id"> {
	return {
		category: input.category.trim() || "custom",
		name: input.name.trim() || input.latex.trim().slice(0, 40),
		latex: input.latex.trim(),
		description: input.description.trim(),
		variables: input.variables
			.map((variable) => ({ symbol: variable.symbol.trim(), meaning: variable.meaning.trim(), unit: (variable.unit ?? "").trim() }))
			.filter((variable) => variable.symbol || variable.meaning),
		conditions: input.conditions.trim(),
		tags: cleanTags(input.tags),
		basedOn: input.basedOn,
	};
}

function localizedAll(text: LocalizedText | string | undefined): string {
	if (!text) {
		return "";
	}
	return typeof text === "string" ? text : `${text.ja}\n${text.en}`;
}

function searchText(template: FormulaTemplate): string {
	return [
		localizedAll(template.name),
		template.latex,
		localizedAll(template.description),
		localizedAll(template.conditions),
		...(template.tags ?? []),
		...template.variables.flatMap((variable) => [variable.symbol, localizedAll(variable.meaning)]),
	].join("\n");
}

// Variables written as "symbol | meaning | unit", one per line, in the edit form.
export function parseVariableLines(text: string): UserTemplate["variables"] {
	return text
		.split(/\r?\n/)
		.map((line) => line.split("|").map((part) => part.trim()))
		.filter((parts) => parts.some(Boolean))
		.map(([symbol = "", meaning = "", unit = ""]) => ({ symbol, meaning, unit }));
}

export function formatVariableLines(variables: UserTemplate["variables"]): string {
	return variables.map((variable) => [variable.symbol, variable.meaning, variable.unit ?? ""].join(" | ").replace(/\s\|\s$/, "")).join("\n");
}
