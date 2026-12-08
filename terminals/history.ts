/**
 * A terminal's history: the release in which it gained each sequence, and
 * the source that says so. See history/README.md.
 */
export interface Entry {
	/** A version, false for not as of `latest`, or null where nothing settles it. */
	since: string | false | null;
	source?: string;
	note?: string;
}

export interface History {
	terminal: string;
	checked: string;
	latest: string;
	features: Record<string, Entry>;
}

const ORDER = [
	"xterm",
	"kitty",
	"ghostty",
	"iterm2",
	"wezterm",
	"alacritty",
	"foot",
	"vte",
	"konsole",
	"windowsterminal",
	"terminalapp",
	"xtermjs",
	"tmux",
	"contour",
	"mintty",
];

function key(name: string): string {
	return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isEntry(value: unknown): value is Entry {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	const {since, source, note} = value as Record<string, unknown>;
	return (
		(typeof since === "string" || since === false || since === null) &&
		(source === undefined || typeof source === "string") &&
		(note === undefined || typeof note === "string")
	);
}

/** A history from a file's parsed JSON, or undefined if it isn't one. */
export function asHistory(value: unknown): History | undefined {
	if (typeof value !== "object" || value === null) {
		return undefined;
	}
	const {terminal, checked, latest, features} = value as Record<
		string,
		unknown
	>;
	if (
		typeof terminal !== "string" ||
		typeof checked !== "string" ||
		typeof latest !== "string" ||
		typeof features !== "object" ||
		features === null
	) {
		return undefined;
	}
	return {
		terminal,
		checked,
		latest,
		features: Object.fromEntries(
			Object.entries(features).filter(([, entry]) => isEntry(entry)),
		) as Record<string, Entry>,
	};
}

/** xterm, kitty, Ghostty and so on, then any others by name. */
export function sortHistories(histories: History[]): History[] {
	const rank = (history: History) => {
		const index = ORDER.indexOf(key(history.terminal));
		return index === -1 ? ORDER.length : index;
	};
	return [...histories].sort(
		(a, b) => rank(a) - rank(b) || a.terminal.localeCompare(b.terminal),
	);
}
