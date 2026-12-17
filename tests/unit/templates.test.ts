import { describe, expect, it } from "vitest";
import { BUILTIN_TEMPLATES } from "../../src/templates/builtin";
import { BUILTIN_CATEGORIES, TemplateStore, formatVariableLines, parseVariableLines, type UserTemplate } from "../../src/templates/store";
import { structuralLatexError } from "../../src/latex/validate";

describe("built-in templates", () => {
	it("have unique ids, both languages, valid LaTeX and variables", () => {
		const ids = new Set<string>();
		for (const template of BUILTIN_TEMPLATES) {
			expect(ids.has(template.id), template.id).toBe(false);
			ids.add(template.id);
			expect(BUILTIN_CATEGORIES as readonly string[]).toContain(template.category);
			expect(typeof template.name === "object" && template.name.ja && template.name.en, template.id).toBeTruthy();
			expect(typeof template.description === "object" && template.description.ja && template.description.en, template.id).toBeTruthy();
			expect(structuralLatexError(template.latex), template.id).toBeNull();
			expect(template.latex).not.toContain("$");
			expect(template.variables.length, template.id).toBeGreaterThan(0);
			for (const variable of template.variables) {
				expect(structuralLatexError(variable.symbol), `${template.id} ${variable.symbol}`).toBeNull();
				expect(structuralLatexError(variable.unit ?? ""), `${template.id} ${variable.unit}`).toBeNull();
			}
		}
	});

	it("cover the requested formulas", () => {
		const ids = BUILTIN_TEMPLATES.map((template) => template.id);
		const required = [
			"basic.fraction", "basic.quadratic-formula", "basic.pythagorean", "basic.trig-identity", "basic.derivative-definition",
			"basic.definite-integral", "basic.matrix-2x2", "basic.vector-dot",
			"mech.normal-stress", "mech.tensile-stress", "mech.shear-stress", "mech.bending-stress", "mech.torsion-stress",
			"mech.second-moment-rect", "mech.section-modulus-rect", "mech.deflection-cantilever", "mech.euler-buckling",
			"mech.torque", "mech.power", "mech.angular-velocity", "mech.moment-of-inertia", "mech.natural-frequency",
			"mech.hooke", "mech.friction", "mech.safety-factor", "mech.bearing-life", "mech.thermal-expansion",
			"phys.ohm", "phys.electric-power", "phys.newton-second", "phys.kinetic-energy", "phys.potential-energy",
			"phys.acceleration", "phys.velocity", "phys.pressure", "phys.density",
		];
		for (const id of required) {
			expect(ids, id).toContain(id);
		}
	});

	it("state well-known formulas correctly", () => {
		const latex = (id: string) => BUILTIN_TEMPLATES.find((template) => template.id === id)?.latex.replace(/\\,|\s+/g, "");
		expect(latex("mech.second-moment-rect")).toContain("\\frac{bh^3}{12}");
		expect(latex("mech.section-modulus-rect")).toContain("\\frac{bh^2}{6}");
		expect(latex("mech.deflection-cantilever")).toContain("\\frac{PL^3}{3EI}");
		expect(latex("mech.deflection-simple-center")).toContain("\\frac{PL^3}{48EI}");
		expect(latex("mech.deflection-simple-uniform")).toContain("\\frac{5wL^4}{384EI}");
		expect(latex("mech.torsion-stress")).toContain("\\frac{16T}{\\pid^3}");
		expect(latex("basic.quadratic-formula")).toContain("\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}");
	});
});

function store(initial: UserTemplate[] = [], hidden: string[] = []) {
	let user = initial;
	let hiddenIds = hidden;
	let saves = 0;
	const s = new TemplateStore(
		() => user,
		(next) => (user = next),
		() => hiddenIds,
		(next) => (hiddenIds = next),
		() => true,
		async () => {
			saves++;
		}
	);
	return { s, user: () => user, hidden: () => hiddenIds, saves: () => saves };
}

describe("TemplateStore", () => {
	const input = { name: "Mine", latex: "a=b", category: "custom", description: "", variables: [], conditions: "", tags: [] } as Omit<UserTemplate, "id">;

	it("adds, edits and deletes user templates", async () => {
		const { s, user } = store();
		const added = await s.addUser(input);
		expect(s.get(added.id)?.name).toBe("Mine");
		await s.update(added.id, { ...input, latex: "c=d" });
		expect(user()[0].latex).toBe("c=d");
		await s.remove(added.id);
		expect(user()).toEqual([]);
	});

	it("edits a built-in template as a copy and hides the original", async () => {
		const { s, user, hidden } = store();
		await s.update("phys.ohm", { ...input, latex: "V=IR" });
		expect(user()).toHaveLength(1);
		expect(user()[0].basedOn).toBe("phys.ohm");
		expect(hidden()).toContain("phys.ohm");
		expect(s.all().some((template) => template.id === "phys.ohm")).toBe(false);
		await s.restoreBuiltins();
		expect(s.all().some((template) => template.id === "phys.ohm")).toBe(true);
	});

	it("hides instead of deleting built-in templates", async () => {
		const { s, hidden } = store();
		await s.remove("phys.ohm");
		expect(hidden()).toEqual(["phys.ohm"]);
	});

	it("searches names, descriptions and variables in both languages", () => {
		const { s } = store();
		expect(s.search("オーム").map((template) => template.id)).toContain("phys.ohm");
		expect(s.search("ohm").map((template) => template.id)).toContain("phys.ohm");
		expect(s.search("座屈", "mechanical").map((template) => template.id)).toContain("mech.euler-buckling");
		expect(s.search("座屈", "physics")).toEqual([]);
	});
});

describe("variable lines", () => {
	it("round-trip", () => {
		const variables = parseVariableLines("F | 力 | \\mathrm{N}\nA | 断面積\n\n");
		expect(variables).toEqual([
			{ symbol: "F", meaning: "力", unit: "\\mathrm{N}" },
			{ symbol: "A", meaning: "断面積", unit: "" },
		]);
		expect(parseVariableLines(formatVariableLines(variables))).toEqual(variables);
	});
});
