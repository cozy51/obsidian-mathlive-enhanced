// A quick check of hand-typed LaTeX before it replaces a formula: braces, \left…\right and
// \begin…\end must pair up. MathLive's own check (validateLatex) runs as well in the editor window;
// this one needs nothing loaded, so it is unit tested and also guards the note operations.

export type StructuralError =
	| { code: "unbalanced-braces"; position: number }
	| { code: "unexpected-close-brace"; position: number }
	| { code: "unbalanced-left-right"; position: number }
	| { code: "unbalanced-environment"; position: number; name: string }
	| { code: "dollar-in-math"; position: number }
	| { code: "dangling-script"; position: number };

export function structuralLatexError(latex: string): StructuralError | null {
	const braces: number[] = [];
	const lefts: number[] = [];
	const environments: { name: string; position: number }[] = [];
	for (let index = 0; index < latex.length; index += 1) {
		const char = latex[index];
		if (char === "\\") {
			const rest = latex.slice(index + 1);
			const command = /^[a-zA-Z]+/.exec(rest)?.[0];
			if (!command) {
				// An escaped character such as \{ or \$ or \\.
				index += 1;
				continue;
			}
			if (command === "left") {
				lefts.push(index);
			} else if (command === "right") {
				if (lefts.pop() === undefined) {
					return { code: "unbalanced-left-right", position: index };
				}
			} else if (command === "begin" || command === "end") {
				const name = /^\s*\{([^}]*)\}/.exec(rest.slice(command.length))?.[1];
				if (name !== undefined) {
					if (command === "begin") {
						environments.push({ name, position: index });
					} else {
						const open = environments.pop();
						if (!open || open.name !== name) {
							return { code: "unbalanced-environment", position: index, name };
						}
					}
				}
			}
			index += command.length;
			continue;
		}
		if (char === "{") {
			braces.push(index);
		} else if (char === "}") {
			if (braces.pop() === undefined) {
				return { code: "unexpected-close-brace", position: index };
			}
		} else if (char === "$") {
			return { code: "dollar-in-math", position: index };
		} else if ((char === "^" || char === "_") && /^\s*$/.test(latex.slice(index + 1))) {
			return { code: "dangling-script", position: index };
		}
	}
	if (braces.length > 0) {
		return { code: "unbalanced-braces", position: braces[braces.length - 1] };
	}
	if (lefts.length > 0) {
		return { code: "unbalanced-left-right", position: lefts[lefts.length - 1] };
	}
	if (environments.length > 0) {
		const open = environments[environments.length - 1];
		return { code: "unbalanced-environment", position: open.position, name: open.name };
	}
	return null;
}
