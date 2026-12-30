// A note's calculation: every formula that has a calculation block (calc-block.ts), calculated together
// from the top of the note to the bottom, as in Mathcad.
//
// Which value a name has where it is used:
//  1. The formula's own input values (its calculation block) come first.
//  2. Otherwise the nearest definition above it in the note: an input value of an earlier formula, or
//     a result such as "A = b h". A name defined again further down takes the new value from there on.
//  3. Otherwise a definition further down the note is used, with a warning (a forward reference).
// Every definition is calculated once, following what it depends on; a chain that comes back to
// itself (a = b + 1, b = 2a) stops with a "circular reference" error naming the chain. Everything is
// calculated again from the formulas and input values each time: results are never stored.
//
// No Obsidian imports (tests/unit/calc-note.test.ts).

import { type CalcData, CALC_BLOCK_LANGUAGE, type CalcVariable, parseCalcBlock, parseValue } from "./calc-block";
import { describeDimension, evaluate } from "./evaluate";
import { CalcError, type Expr, type Issue, parseFormula, type Statement, variableLatex, variablesOf } from "./latex-parser";
import { isUnit, math, type Quantity } from "./mathjs";
import { convertTo, isDimensionless, siValue, sameDimensions, parseUnit, UnitError } from "./units";
import { collectMathSpans, type MathSpan } from "../latex/math-ranges";

// ---------------------------------------------------------------- finding calculations in a note

export interface CalcBlockRange {
	// The whole fenced block, from the first ``` to the end of the closing ```.
	from: number;
	to: number;
	// The lines between the fences.
	contentFrom: number;
	contentTo: number;
	content: string;
}

export interface NoteCalcUnit {
	math: MathSpan;
	block: CalcBlockRange;
}

// Fenced ```mle-calc blocks in a note.
export function findCalcBlocks(text: string): CalcBlockRange[] {
	const blocks: CalcBlockRange[] = [];
	const lines = text.split("\n");
	let offset = 0;
	let open: { marker: string; length: number; from: number; contentFrom: number; isCalc: boolean } | null = null;
	for (const line of lines) {
		const lineEnd = offset + line.length;
		if (open) {
			const closing = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
			if (closing && closing[1][0] === open.marker && closing[1].length >= open.length) {
				if (open.isCalc) {
					const contentTo = Math.max(open.contentFrom, offset - 1);
					blocks.push({ from: open.from, to: lineEnd, contentFrom: open.contentFrom, contentTo, content: text.slice(open.contentFrom, contentTo) });
				}
				open = null;
			}
		} else {
			const opening = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
			if (opening) {
				open = {
					marker: opening[1][0],
					length: opening[1].length,
					from: offset + line.indexOf(opening[1]),
					contentFrom: Math.min(lineEnd + 1, text.length),
					isCalc: opening[2] === CALC_BLOCK_LANGUAGE,
				};
			}
		}
		offset = lineEnd + 1;
	}
	return blocks;
}

// The calculation block right after a block formula (only blank lines between), if any.
export function calcBlockAfter(text: string, span: { to: number; isInline: boolean }, blocks = findCalcBlocks(text)): CalcBlockRange | null {
	if (span.isInline) {
		return null;
	}
	return blocks.find((block) => block.from >= span.to && text.slice(span.to, block.from).trim() === "") ?? null;
}

// The block formula a calculation block belongs to, if any.
export function formulaBefore(text: string, block: CalcBlockRange, spans = collectMathSpans(text)): MathSpan | null {
	let found: MathSpan | null = null;
	for (const span of spans) {
		if (!span.isInline && span.to <= block.from && text.slice(span.to, block.from).trim() === "") {
			found = span;
		}
	}
	return found;
}

// Every formula with a calculation block, in note order.
export function findCalcUnits(text: string): NoteCalcUnit[] {
	const spans = collectMathSpans(text);
	const units: NoteCalcUnit[] = [];
	for (const block of findCalcBlocks(text)) {
		const math = formulaBefore(text, block, spans);
		if (math) {
			units.push({ math, block });
		}
	}
	return units;
}

// ---------------------------------------------------------------- calculating

export interface VariableHint {
	description: string;
	unit: string;
}

// A template's hints for its variables. `numeric`: the formula holds unit conversions as plain
// numbers (rpm formulas' "/60"), so it is calculated with numbers in the template's units: each
// variable is converted to its template unit and used as a number, and a result gets its
// template unit. Calculating such a formula with units would convert twice.
export type VariableHints = Map<string, VariableHint> & { numeric?: boolean };

export interface CalcInput {
	latex: string;
	data: CalcData;
}

export interface EvaluateOptions {
	// What a template says about the formula's variables (description, unit), by name.
	hints?: (latex: string, templateId: string | undefined) => VariableHints | null;
}

export type RowSource = "own" | "inherited" | "forward" | "missing" | "constant";

export interface VariableRow {
	name: string;
	latex: string;
	role: "input" | "result" | "unused";
	// The row in the calculation block, if there is one.
	saved?: CalcVariable;
	hint?: VariableHint;
	description: string;
	// An input's unit, or the unit a result is shown in.
	unit: string;
	// Inputs: where the value comes from.
	source?: RowSource;
	value?: Quantity;
	// For inherited values: the formula (index) it comes from.
	fromUnit?: number;
	issue?: Issue;
	warnings: Issue[];
}

export interface StatementResult {
	statement: Statement;
	// The name it defines, or "#1", "#2"… for an expression shown with its value.
	key: string;
	latex: string;
	value?: Quantity;
	issue?: Issue;
	warnings: Issue[];
	// The unit to show it in.
	unit: string;
	// The unit is only a template's suggestion: shown when it gives a readable number.
	unitFromHint?: boolean;
	// The value is a plain number that was given its unit by the user's result unit.
	unitAdded?: boolean;
}

export interface UnitResult {
	index: number;
	statements: StatementResult[];
	rows: VariableRow[];
}

interface Definition {
	id: number;
	name: string;
	unit: number;
	// Order in the note: inputs come before the formula's own statements.
	position: number;
	kind: "input" | "formula";
	variable?: CalcVariable;
	effectiveUnit?: string;
	statement?: Statement & { kind: "define" };
	statementIndex?: number;
}

interface Outcome {
	value?: Quantity;
	issue?: Issue;
	cycle?: number[];
	// Index of the right-hand side used, for a chain a = … = ….
	used?: number;
	unitAdded?: boolean;
}

const POSITION_STEP = 1_000_000;

function position(unit: number, order: number): number {
	return unit * POSITION_STEP + order + 1;
}

export function evaluateNote(inputs: CalcInput[], options: EvaluateOptions = {}): UnitResult[] {
	const parsed = inputs.map((input) => parseFormula(input.latex));
	const hints: VariableHints[] = inputs.map((input) => options.hints?.(input.latex, input.data.template) ?? new Map<string, VariableHint>());

	// Names each formula uses before defining them itself (its inputs), and those it defines.
	const freeVariables: string[][] = [];
	const definedNames: string[][] = [];
	const latexOf: Map<string, string>[] = [];
	parsed.forEach((statements) => {
		const defined = new Set<string>();
		const free: string[] = [];
		const latex = new Map<string, string>();
		for (const statement of statements) {
			const exprs: Expr[] = statement.kind === "define" ? statement.rhs : statement.kind === "evaluate" ? [statement.expr] : [];
			for (const expr of exprs) {
				variableLatex(expr, latex);
				for (const name of variablesOf(expr)) {
					if (!defined.has(name) && !free.includes(name)) {
						free.push(name);
					}
				}
			}
			if (statement.kind === "define") {
				defined.add(statement.name);
				if (!latex.has(statement.name)) {
					latex.set(statement.name, statement.latex);
				}
			}
		}
		freeVariables.push(free);
		definedNames.push([...defined]);
		latexOf.push(latex);
	});

	// Definitions, in note order.
	const definitions: Definition[] = [];
	inputs.forEach((input, unit) => {
		for (const name of freeVariables[unit]) {
			const variable = input.data.variables.find((each) => each.name === name);
			if (variable && variable.value.trim()) {
				definitions.push({
					id: definitions.length,
					name,
					unit,
					position: position(unit, -1),
					kind: "input",
					variable,
					effectiveUnit: variable.unit.trim() || hints[unit].get(name)?.unit || "",
				});
			}
		}
		parsed[unit].forEach((statement, index) => {
			if (statement.kind === "define") {
				definitions.push({ id: definitions.length, name: statement.name, unit, position: position(unit, index), kind: "formula", statement, statementIndex: index });
			}
		});
	});
	const byName = new Map<string, Definition[]>();
	for (const definition of definitions) {
		const list = byName.get(definition.name) ?? [];
		list.push(definition);
		byName.set(definition.name, list);
	}

	// Whether a formula treats "e" as a variable: it lists it, or a template does.
	const declaresE = (unit: number) => inputs[unit].data.variables.some((each) => each.name === "e") || hints[unit].has("e");

	const resolve = (name: string, at: number, self: number | null): { definition: Definition; forward: boolean } | null => {
		const candidates = (byName.get(name) ?? []).filter((definition) => definition.id !== self);
		let before: Definition | null = null;
		let after: Definition | null = null;
		for (const definition of candidates) {
			if (definition.position < at) {
				if (!before || definition.position > before.position) {
					before = definition;
				}
			} else if (definition.position > at) {
				if (!after || definition.position < after.position) {
					after = definition;
				}
			}
		}
		if (before) {
			return { definition: before, forward: false };
		}
		return after ? { definition: after, forward: true } : null;
	};

	const outcomes = new Map<number, Outcome>();
	const stack: number[] = [];

	// Calculates an expression used at a place in the note. `self` is the definition being
	// calculated, which never refers to itself.
	const calculate = (expr: Expr, unit: number, at: number, self: number | null, warnings: Issue[]): Quantity =>
		evaluate(expr, (name) => {
			const found = resolve(name, at, self);
			if (!found) {
				if (name === "e" && !declaresE(unit)) {
					return Math.E;
				}
				if (self !== null && definitions[self].name === name) {
					throw new CalcError({ code: "circular", params: { path: `${name} → ${name}` } });
				}
				throw new CalcError({ code: "undefined", params: { name } });
			}
			if (found.forward && !warnings.some((warning) => warning.code === "forwardReference" && warning.params?.name === name)) {
				warnings.push({ code: "forwardReference", params: { name } });
			}
			const outcome = outcomeOf(found.definition);
			if (outcome.issue) {
				if (outcome.issue.code === "circular" && self !== null && outcome.cycle?.includes(self)) {
					throw new CycleError(outcome.issue, outcome.cycle);
				}
				if (outcome.issue.code === "undefined" || outcome.issue.code === "incomplete") {
					// Not entered yet further up: the same "not entered" here, not an error.
					throw new CalcError(outcome.issue);
				}
				throw new CalcError({ code: "dependency", params: { name } });
			}
			return hints[unit].numeric ? inTemplateUnit(outcome.value as Quantity, hints[unit].get(name)?.unit) : (outcome.value as Quantity);
		});

	// A numeric formula's variable: a number in its template unit.
	const inTemplateUnit = (value: Quantity, unitText: string | undefined): Quantity => {
		const target = unitText ? parseUnit(unitText) : null;
		if (target === null || typeof value === "number") {
			return value;
		}
		const number = convertTo(value, target);
		if (number === null) {
			throw new CalcError({ code: "unitMismatch", params: { left: describeDimension(value), right: describeDimension(target) } });
		}
		return number;
	};

	// The unit a user gave a result calculated from plain numbers only ("x = 2", result in mm): the
	// number is taken to be in that unit. Null when it doesn't apply: a value that already has a
	// unit is converted instead, and one whose units cancelled out (mm/mm) stays a plain number.
	const addedUnit = (expr: Expr, value: Quantity, unit: number, name: string, at: number, self: number | null): Quantity | null => {
		const text = inputs[unit].data.variables.find((each) => each.name === name)?.unit.trim();
		if (!text || typeof value !== "number" || hints[unit].numeric || hasUnit(expr)) {
			return null;
		}
		for (const used of variablesOf(expr)) {
			const found = resolve(used, at, self);
			if (found && isUnit(outcomeOf(found.definition).value ?? 0)) {
				return null;
			}
		}
		try {
			const parsedUnit = parseUnit(text);
			return parsedUnit !== null && isUnit(parsedUnit) && !isDimensionless(parsedUnit) ? parsedUnit : null;
		} catch {
			// Not a unit: reported where the result is shown.
			return null;
		}
	};

	const outcomeOf = (definition: Definition): Outcome => {
		const known = outcomes.get(definition.id);
		if (known) {
			return known;
		}
		const onStack = stack.indexOf(definition.id);
		if (onStack >= 0) {
			const cycle = stack.slice(onStack);
			const path = [...cycle, definition.id].map((id) => definitions[id].name).join(" → ");
			throw new CycleError({ code: "circular", params: { path } }, cycle);
		}
		stack.push(definition.id);
		let outcome: Outcome;
		try {
			outcome = compute(definition);
		} catch (error) {
			if (error instanceof CycleError) {
				outcome = { issue: error.issue, cycle: error.cycle };
			} else {
				throw error;
			}
		} finally {
			stack.pop();
		}
		outcomes.set(definition.id, outcome);
		return outcome;
	};

	const definitionWarnings = new Map<number, Issue[]>();

	const compute = (definition: Definition): Outcome => {
		if (definition.kind === "input") {
			const variable = definition.variable as CalcVariable;
			const number = parseValue(variable.value);
			if (number === null) {
				return { issue: { code: "invalidValue", params: { name: definition.name, detail: variable.value } } };
			}
			try {
				const unit = definition.effectiveUnit ? parseUnit(definition.effectiveUnit) : null;
				return { value: unit === null ? number : multiplyUnit(number, unit) };
			} catch (error) {
				if (error instanceof UnitError) {
					return { issue: { code: error.code, params: { detail: error.detail } } };
				}
				throw error;
			}
		}
		const statement = definition.statement as Statement & { kind: "define" };
		const warnings: Issue[] = [];
		definitionWarnings.set(definition.id, warnings);
		const at = position(definition.unit, definition.statementIndex as number);
		let first: Outcome | null = null;
		let result: Outcome | null = null;
		const values: Quantity[] = [];
		statement.rhs.forEach((expr, index) => {
			try {
				const value = calculate(expr, definition.unit, at, definition.id, warnings);
				values.push(value);
				if (!result) {
					const templateUnit = hints[definition.unit].numeric ? hints[definition.unit].get(definition.name)?.unit : undefined;
					const parsedUnit = templateUnit && typeof value === "number" ? parseUnit(templateUnit) : null;
					const added = addedUnit(expr, value, definition.unit, definition.name, at, definition.id);
					const factor = parsedUnit ?? added;
					result = { value: factor === null || typeof value !== "number" ? value : multiplyUnit(value, factor), used: index, unitAdded: added !== null };
				}
			} catch (error) {
				if (error instanceof CycleError) {
					throw error;
				}
				if (!first) {
					first = { issue: issueOf(error) };
				}
			}
		});
		// a = x = y: the right-hand sides that could be calculated should agree.
		for (const value of values.slice(1)) {
			if (!agrees(values[0], value)) {
				warnings.push({ code: "chainMismatch" });
				break;
			}
		}
		return result ?? first ?? { issue: { code: "syntax" } };
	};

	// ---------------------------------------------------------------- results by formula

	return inputs.map((input, unit) => {
		const statements: StatementResult[] = [];
		let evaluateCount = 0;
		parsed[unit].forEach((statement, index) => {
			if (statement.kind === "define") {
				const definition = definitions.find((each) => each.kind === "formula" && each.unit === unit && each.statementIndex === index) as Definition;
				let outcome: Outcome;
				try {
					outcome = outcomeOf(definition);
				} catch (error) {
					outcome = { issue: error instanceof CycleError ? error.issue : issueOf(error) };
				}
				const saved = input.data.variables.find((each) => each.name === statement.name);
				statements.push({
					statement,
					key: statement.name,
					latex: statement.latex,
					value: outcome.value,
					issue: outcome.issue,
					warnings: definitionWarnings.get(definition.id) ?? [],
					unit: saved?.unit.trim() || hints[unit].get(statement.name)?.unit || "",
					unitAdded: outcome.unitAdded,
					unitFromHint: !saved?.unit.trim() && !hints[unit].numeric && Boolean(hints[unit].get(statement.name)?.unit),
				});
				return;
			}
			if (statement.kind === "evaluate") {
				evaluateCount += 1;
				const key = `#${evaluateCount}`;
				const warnings: Issue[] = [];
				const saved = input.data.variables.find((each) => each.name === key);
				let value: Quantity | undefined;
				let issue: Issue | undefined;
				let added: Quantity | null = null;
				try {
					value = calculate(statement.expr, unit, position(unit, index), null, warnings);
					added = addedUnit(statement.expr, value, unit, key, position(unit, index), null);
					if (added !== null && typeof value === "number") {
						value = multiplyUnit(value, added);
					}
				} catch (error) {
					issue = error instanceof CycleError ? error.issue : issueOf(error);
				}
				statements.push({ statement, key, latex: statement.source, value, issue, warnings, unit: saved?.unit.trim() ?? "", unitAdded: added !== null });
				return;
			}
			statements.push({ statement, key: "", latex: statement.source, issue: statement.issue, warnings: [], unit: "" });
		});

		const rows: VariableRow[] = [];
		const firstStatement = position(unit, 0) - 0.5;
		for (const name of freeVariables[unit]) {
			const saved = input.data.variables.find((each) => each.name === name);
			const hint = hints[unit].get(name);
			const row: VariableRow = {
				name,
				latex: latexOf[unit].get(name) ?? name,
				role: "input",
				saved,
				hint,
				description: saved?.description.trim() || hint?.description || "",
				unit: saved?.unit.trim() || hint?.unit || "",
				warnings: [],
			};
			const own = definitions.find((each) => each.kind === "input" && each.unit === unit && each.name === name);
			if (own) {
				row.source = "own";
				const outcome = outcomeOf(own);
				row.value = outcome.value;
				row.issue = outcome.issue;
				const earlier = resolve(name, own.position, own.id);
				if (earlier && !earlier.forward && earlier.definition.unit < unit) {
					row.warnings.push({ code: "redefined", params: { name } });
				}
			} else {
				const found = resolve(name, firstStatement, null);
				if (found) {
					row.source = found.forward ? "forward" : "inherited";
					row.fromUnit = found.definition.unit;
					let outcome: Outcome;
					try {
						outcome = outcomeOf(found.definition);
					} catch (error) {
						outcome = { issue: error instanceof CycleError ? error.issue : issueOf(error) };
					}
					row.value = outcome.value;
					if (outcome.issue) {
						row.issue = outcome.issue.code === "undefined" ? outcome.issue : { code: "dependency", params: { name } };
					}
				} else if (name === "e" && !declaresE(unit)) {
					row.source = "constant";
					row.value = Math.E;
				} else {
					row.source = "missing";
				}
			}
			rows.push(row);
		}
		for (const name of definedNames[unit]) {
			if (freeVariables[unit].includes(name)) {
				continue;
			}
			const saved = input.data.variables.find((each) => each.name === name);
			const hint = hints[unit].get(name);
			rows.push({
				name,
				latex: latexOf[unit].get(name) ?? name,
				role: "result",
				saved,
				hint,
				description: saved?.description.trim() || hint?.description || "",
				unit: saved?.unit.trim() || hint?.unit || "",
				warnings: [],
			});
		}
		for (const variable of input.data.variables) {
			if (variable.name.startsWith("#") || rows.some((row) => row.name === variable.name)) {
				continue;
			}
			rows.push({ name: variable.name, latex: variable.name, role: "unused", saved: variable, description: variable.description, unit: variable.unit, warnings: [] });
		}
		return { index: unit, statements, rows };
	});
}

class CycleError extends Error {
	constructor(
		readonly issue: Issue,
		readonly cycle: number[]
	) {
		super("circular");
	}
}

function issueOf(error: unknown): Issue {
	if (error instanceof CalcError) {
		return error.issue;
	}
	if (error instanceof UnitError) {
		return { code: error.code, params: { detail: error.detail } };
	}
	const message = error instanceof Error ? error.message : String(error);
	return { code: "syntax", params: { detail: message } };
}

// Whether an expression has a unit written in it ("30\,\mathrm{mm}").
function hasUnit(expr: Expr): boolean {
	switch (expr.type) {
		case "unit":
			return true;
		case "neg":
			return hasUnit(expr.arg);
		case "bin":
			return hasUnit(expr.left) || hasUnit(expr.right);
		case "call":
			return expr.args.some(hasUnit);
		default:
			return false;
	}
}

function multiplyUnit(value: number, unit: Quantity): Quantity {
	if (typeof unit === "number") {
		return value * unit;
	}
	return math.multiply(value, unit) as Quantity;
}

function agrees(a: Quantity, b: Quantity): boolean {
	if (!sameDimensions(a, b)) {
		return false;
	}
	const x = siValue(a);
	const y = siValue(b);
	return Math.abs(x - y) <= 1e-9 * Math.max(Math.abs(x), Math.abs(y), 1e-300);
}

// The calculations of a whole note, read from its text.
export function evaluateNoteText(text: string, options: EvaluateOptions = {}): { units: NoteCalcUnit[]; results: UnitResult[] } {
	const units = findCalcUnits(text);
	const results = evaluateNote(
		units.map((unit) => ({ latex: unit.math.latex, data: parseCalcBlock(unit.block.content) })),
		options
	);
	return { units, results };
}
