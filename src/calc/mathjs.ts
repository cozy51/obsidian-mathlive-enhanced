// The part of math.js the calculator uses: physical units and the arithmetic on them. Only these
// functions are bundled (math.js is modular), and "predictable" keeps results real numbers: the
// square root of a negative number is NaN, reported as an error, never a complex number.
//
// math.js (Apache-2.0, https://mathjs.org) is used for its unit system: units are stored with their
// physical dimensions, so conversions and consistency checks follow the dimensions, not the text.
// Formulas are never given to math.js as text: the LaTeX is parsed by latex-parser.ts and evaluated
// by evaluate.ts, which call these functions.

import {
	absDependencies,
	acosDependencies,
	addDependencies,
	asinDependencies,
	atanDependencies,
	cosDependencies,
	create,
	divideDependencies,
	expDependencies,
	logDependencies,
	log10Dependencies,
	multiplyDependencies,
	powDependencies,
	sinDependencies,
	sqrtDependencies,
	subtractDependencies,
	tanDependencies,
	unaryMinusDependencies,
	unitDependencies,
	type Unit,
} from "mathjs";

export const math = create(
	{
		absDependencies,
		acosDependencies,
		addDependencies,
		asinDependencies,
		atanDependencies,
		cosDependencies,
		divideDependencies,
		expDependencies,
		logDependencies,
		log10Dependencies,
		multiplyDependencies,
		powDependencies,
		sinDependencies,
		sqrtDependencies,
		subtractDependencies,
		tanDependencies,
		unaryMinusDependencies,
		unitDependencies,
	},
	{ predictable: true }
);

export type { Unit };

// A value in a calculation: a plain number (dimensionless) or a number with a unit.
export type Quantity = number | Unit;

export function isUnit(value: Quantity): value is Unit {
	return typeof value !== "number";
}
