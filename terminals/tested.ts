/**
 * What TermDOM's own checks found in each emulator, as
 * scripts/terminal-conformance.ts writes it to terminals/tested/.
 */
export type Result = "pass" | "fail" | "untestable" | "observed";

// An untestable check always says why: what the emulator gives no way to
// do, or what the build or setup run here leaves out. An observation is
// for what no specification settles, and says what the emulator did.
export type Outcome =
	{check: string; says: string} & (
		{result: "pass" | "fail"; detail?: string} |
	{result: "untestable" | "observed"; detail: string}
	);

export interface Tested {
	emulator: string;
	version: string;
	how: string;
	date: string;
	features: Record<string, Outcome[]>;
}

export type ReplayResult = "pass" | "fail" | "not run";

/** The lifecycle scenarios of tests/replay-scenarios.ts, in each emulator. */
export interface Replay {
	date: string;
	emulators: Array<{name: string; version: string}>;
	scenarios: Array<{name: string; results: Record<string, ReplayResult>}>;
}

export const EMULATOR_ORDER = ["xterm.js", "libghostty", "kitty", "tmux"];

/** How the reference names an emulator, where its own name could mislead. */
export const EMULATOR_LABELS: Record<string, string> =
	{libghostty: "libghostty-vt in ghostty-web"};

export function emulatorLabel(name: string): string {
	return EMULATOR_LABELS[name] ?? name;
}

export const CHECKS_SOURCE = "tests/conformance.ts";

export const SOURCE_URL = "https://github.com/bikeshaving/termdom/blob/main/";

/** The line of tests/conformance.ts that defines each check, by id. */
export function checkLines(source: string): Map<string, number> {
	const lines = new Map<string, number>();
	for (const [index, line] of source.split("\n").entries()) {
		const match = /^\s*id: "([^"]+)",$/.exec(line);
		if (match) {
			lines.set(match[1], index + 1);
		}
	}
	return lines;
}
