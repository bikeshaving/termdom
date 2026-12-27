/**
 * Which versions the lab measures, and the claim in terminals/history/ each
 * one tests. `version` is what is installed for a release or a build, and
 * what the distribution is expected to have for a distro package; the
 * report is named for the version the terminal itself says.
 */
import type {OS} from "./terminals.ts";

export interface Row {
	terminal: string;
	os: OS;
	install: string;
	version: string;
	tests: string;
	image?: string;
	url?: string;
	runner?: string;
}

const KITTY = "https://github.com/kovidgoyal/kitty/releases/download";
const WEZTERM = "https://github.com/wezterm/wezterm/releases/download";
const CONTOUR = "https://github.com/contour-terminal/contour/releases/download";
const ALACRITTY = "https://github.com/alacritty/alacritty/releases/download";
const GHOSTTY =
	"https://github.com/pkgforge-dev/ghostty-appimage/releases/download";
const WT = "https://github.com/microsoft/terminal/releases/download";

const kitty = (version: string, tests: string): Row => ({
	terminal: "kitty",
	os: "linux",
	install: "release",
	version,
	image: "ubuntu:24.04",
	url: `${KITTY}/v${version}/kitty-${version}-x86_64.txz`,
	tests,
});

const wezterm = (version: string, build: string, tests: string): Row => ({
	terminal: "wezterm",
	os: "linux",
	install: "release",
	version,
	image: "ubuntu:24.04",
	url: `${WEZTERM}/${version}/WezTerm-${version}-${build}.AppImage`,
	tests,
});

// Ghostty releases no Linux binary; these are the ones its download page
// links to.
const ghostty = (
	version: string,
	tag: string,
	image: string,
	tests: string,
): Row => ({
	terminal: "ghostty",
	os: "linux",
	install: "release",
	version,
	image,
	url: `${GHOSTTY}/${tag}/Ghostty-${version}-x86_64.AppImage`,
	tests,
});

const distro = (
	terminal: string,
	image: string,
	version: string,
	tests: string,
): Row => ({terminal, os: "linux", install: "distro", image, version, tests});

const build = (
	terminal: string,
	image: string,
	version: string,
	tests: string,
): Row => ({terminal, os: "linux", install: "build", image, version, tests});

const mac = (
	terminal: string,
	version: string,
	url: string,
	tests: string,
): Row => ({terminal, os: "macos", install: "release", version, url, tests});

export const ROWS: Row[] = [
	build("xterm", "ubuntu:20.04", "261", "decrqm since 262: no"),
	build("xterm", "ubuntu:20.04", "262", "decrqm since 262: yes"),
	build("xterm", "ubuntu:20.04", "331", "xtwinops-16 since 332: no"),
	build("xterm", "ubuntu:20.04", "332", "xtwinops-16 since 332: yes"),
	distro("xterm", "ubuntu:20.04", "353", "xtversion since 354: no"),
	distro("xterm", "debian:11", "366", "xtversion since 354: yes"),
	distro(
		"xterm",
		"ubuntu:26.04",
		"407",
		"2026, 2027, kitty-keyboard, sgr-53 false",
	),
	build("xterm", "ubuntu:24.04", "414", "the history's latest"),

	kitty("0.10.1", "xtwinops-16 since 0.11.0: no; osc-52 since 0.10.0: seen"),
	kitty("0.11.3", "xtwinops-16 since 0.11.0: yes"),
	kitty("0.19.3", "kitty-keyboard since 0.20.0: no"),
	kitty(
		"0.20.3",
		"kitty-keyboard since 0.20.0: yes; xtversion since 0.21.2: no",
	),
	kitty("0.21.1", "xtversion since 0.21.2: no; decset-2026 since 0.22.0: no"),
	kitty("0.21.2", "xtversion since 0.21.2: yes"),
	kitty("0.22.0", "decset-2026 since 0.22.0: yes"),
	kitty("0.51.1", "the history's latest; xtmodkeys, sgr-53, sm-8 false"),

	distro(
		"alacritty",
		"debian:12",
		"0.11.0",
		"decrqm, decset-2026, kitty-keyboard since 0.13.0: no",
	),
	distro(
		"alacritty",
		"ubuntu:24.04",
		"0.13.2",
		"decrqm, decset-2026, kitty-keyboard since 0.13.0: yes",
	),
	distro(
		"alacritty",
		"ubuntu:26.04",
		"0.16.1",
		"xtversion, xtgettcap, decrqss false",
	),
	distro("alacritty", "archlinux:latest", "0.17.0", "the newest Arch has"),

	wezterm(
		"20200505-083000-e6d9183e",
		"Ubuntu16.04",
		"xtversion since 20200505: yes; xtwinops-16 and decrqss since 20200620: no",
	),
	wezterm(
		"20200620-160318-e00b076c",
		"Ubuntu16.04",
		"xtwinops-16, decrqss, decset-1003 since 20200620: yes",
	),
	wezterm(
		"20210502-154244-3f7122cb",
		"Ubuntu16.04",
		"decrqm, decset-2026, xtgettcap, kitty-graphics since 20210814: no",
	),
	wezterm(
		"20210814-124438-54e29167",
		"Ubuntu16.04",
		"decrqm, decset-2026, xtgettcap since 20210814: yes",
	),
	wezterm(
		"20220408-101518-b908e2dd",
		"Ubuntu18.04",
		"kitty-keyboard since 20220624: no",
	),
	wezterm(
		"20220624-141144-bd1b7c5d",
		"Ubuntu18.04",
		"kitty-keyboard since 20220624 (off by default)",
	),
	wezterm(
		"20230712-072601-f4abf8fd",
		"Ubuntu20.04",
		"decset-2027 since 20240127: no",
	),
	wezterm(
		"20240203-110809-5046fc22",
		"Ubuntu20.04",
		"decset-2027 since 20240127: yes; the history's latest",
	),

	ghostty("1.0.1", "v1.0.1%2B4", "ubuntu:24.04", "every claim, which is 1.0.0"),
	ghostty("1.1.3", "v1.1.3%2B3", "ubuntu:24.04", "every claim, which is 1.0.0"),
	ghostty("1.2.3", "v1.2.3", "archlinux:latest", "every claim, which is 1.0.0"),
	distro("ghostty", "ubuntu:26.04", "1.3.0", "every claim, which is 1.0.0"),
	distro("ghostty", "archlinux:latest", "1.4.0", "the newest Arch has"),

	distro(
		"foot",
		"debian:11",
		"1.6.4",
		"xtversion since 1.7.0, decset-2026 since 1.8.0, xtgettcap since 1.11.0: no",
	),
	distro(
		"foot",
		"ubuntu:22.04",
		"1.11.0",
		"kitty-keyboard since 1.10.2, xtgettcap and decrqss since 1.11.0: yes",
	),
	distro("foot", "debian:12", "1.13.1", "decset-2027 since 1.16.0: no"),
	distro("foot", "ubuntu:24.04", "1.16.2", "decset-2027 since 1.16.0: yes"),
	distro(
		"foot",
		"ubuntu:26.04",
		"1.25.0",
		"sgr-53, kitty-graphics, sm-8 false",
	),
	distro("foot", "archlinux:latest", "1.28.0", "the newest Arch has"),

	distro(
		"vte",
		"ubuntu:20.04",
		"0.60.1",
		"decrqm, decrqss since 0.54.0 and sm-8 since 0.58.0: yes",
	),
	distro("vte", "ubuntu:22.04", "0.68.0", "xtversion since 0.76.0: no"),
	distro("vte", "debian:12", "0.70.6", "xtversion since 0.76.0: no"),
	distro(
		"vte",
		"ubuntu:24.04",
		"0.76.0",
		"xtversion since 0.76.0: yes; xtgettcap since 0.82.0: no",
	),
	distro(
		"vte",
		"ubuntu:26.04",
		"0.84.0",
		"xtgettcap since 0.82.0: yes; decset-2026 and 2027 false",
	),
	distro("vte", "archlinux:latest", "0.84.3", "the newest Arch has"),

	distro(
		"konsole",
		"ubuntu:20.04",
		"19.12.3",
		"decset-1003 since 21.08.0; decrqm false",
	),
	distro(
		"konsole",
		"ubuntu:22.04",
		"21.12.3",
		"xtversion and kitty-graphics since 22.04.0: no",
	),
	distro(
		"konsole",
		"debian:12",
		"22.12.3",
		"xtversion, kitty-graphics since 22.04.0 and xtwinops-16 since 22.08.0: yes",
	),
	distro(
		"konsole",
		"ubuntu:24.04",
		"23.08.5",
		"osc-52 since 24.12.0: not seen",
	),
	distro(
		"konsole",
		"ubuntu:26.04",
		"25.12.3",
		"osc-52 since 24.12.0: seen; kitty-keyboard since 26.08.0: no",
	),
	distro(
		"konsole",
		"archlinux:latest",
		"26.08.3",
		"kitty-keyboard since 26.08.0: yes",
	),

	{
		terminal: "contour",
		os: "linux",
		install: "release",
		version: "0.3.12.262",
		image: "ubuntu:22.04",
		url: `${CONTOUR}/v0.3.12.262/contour-0.3.12.262-ubuntu22.04-amd64.deb`,
		tests: "kitty-keyboard since 0.4.0: no; decset-2027 since 0.3.4: yes",
	},
	{
		terminal: "contour",
		os: "linux",
		install: "release",
		version: "0.4.3.6442",
		image: "ubuntu:22.04",
		url: `${CONTOUR}/v0.4.3.6442/contour-0.4.3.6442-ubuntu22.04-amd64.deb`,
		tests: "kitty-keyboard since 0.4.0: yes",
	},
	{
		terminal: "contour",
		os: "linux",
		install: "release",
		version: "0.6.3.8249",
		image: "ubuntu:24.04",
		url: `${CONTOUR}/v0.6.3.8249/contour-0.6.3.8249-ubuntu24.04-amd64.deb`,
		tests: "kitty-graphics since 0.7.0: no",
	},
	{
		terminal: "contour",
		os: "linux",
		install: "release",
		version: "0.7.0.8982",
		image: "ubuntu:26.04",
		url: `${CONTOUR}/v0.7.0.8982/contour-0.7.0.8982-ubuntu26.04-amd64.deb`,
		tests: "kitty-graphics since 0.7.0: yes",
	},
	{
		terminal: "contour",
		os: "linux",
		install: "release",
		version: "0.8.0.9335",
		image: "ubuntu:26.04",
		url: `${CONTOUR}/v0.8.0.9335/contour-0.8.0.9335-ubuntu26.04-amd64.deb`,
		tests: "the history's latest; sm-8 false",
	},

	distro("tmux", "ubuntu:20.04", "3.0a", "xtversion and osc-11 since 3.2: no"),
	distro(
		"tmux",
		"ubuntu:22.04",
		"3.2a",
		"xtversion since 3.2: yes; xtwinops-16 since 3.4: no",
	),
	distro("tmux", "ubuntu:24.04", "3.4", "xtwinops-16 since 3.4: yes"),
	build("tmux", "ubuntu:24.04", "3.5a", "decrqm and decrqss since 3.6: no"),
	build(
		"tmux",
		"ubuntu:24.04",
		"3.6",
		"decrqm since 3.6: yes; decset-2026 since 3.7: no",
	),
	build("tmux", "ubuntu:24.04", "3.7", "decset-2026 since 3.7: yes"),
	build(
		"tmux",
		"ubuntu:24.04",
		"3.8",
		"the history's latest; kitty-keyboard, xtgettcap, sm-8 false",
	),

	mac(
		"kitty",
		"0.51.1",
		`${KITTY}/v0.51.1/kitty-0.51.1.dmg`,
		"the history's latest, on macOS",
	),
	mac(
		"ghostty",
		"1.0.0",
		"https://release.files.ghostty.org/1.0.0/Ghostty.dmg",
		"every claim, which is 1.0.0",
	),
	mac(
		"ghostty",
		"1.4.0",
		"https://release.files.ghostty.org/1.4.0/Ghostty.dmg",
		"the history's latest",
	),
	mac(
		"wezterm",
		"20200503-171512-b13ef15f",
		`${WEZTERM}/20200503-171512-b13ef15f/WezTerm-macos-20200503-171512-b13ef15f.zip`,
		"xtversion since 20200505: no",
	),
	mac(
		"wezterm",
		"20240203-110809-5046fc22",
		`${WEZTERM}/20240203-110809-5046fc22/WezTerm-macos-20240203-110809-5046fc22.zip`,
		"the history's latest, on macOS",
	),
	mac(
		"alacritty",
		"0.12.3",
		`${ALACRITTY}/v0.12.3/Alacritty-v0.12.3.dmg`,
		"decrqm, decset-2026, kitty-keyboard since 0.13.0: no",
	),
	mac(
		"alacritty",
		"0.13.0",
		`${ALACRITTY}/v0.13.0/Alacritty-v0.13.0.dmg`,
		"decrqm, decset-2026, kitty-keyboard since 0.13.0: yes",
	),
	mac(
		"alacritty",
		"0.17.0",
		`${ALACRITTY}/v0.17.0/Alacritty-v0.17.0.dmg`,
		"the history's latest",
	),
	mac(
		"iterm2",
		"3.4.23",
		"https://iterm2.com/downloads/stable/iTerm2-3_4_23.zip",
		"decset-2026 since 3.5.0: no; xtversion since 3.4.0: yes",
	),
	mac(
		"iterm2",
		"3.5.5",
		"https://iterm2.com/downloads/stable/iTerm2-3_5_5.zip",
		"decset-2026 since 3.5.0: yes; kitty-keyboard since 3.5.6: no",
	),
	mac(
		"iterm2",
		"3.5.6",
		"https://iterm2.com/downloads/stable/iTerm2-3_5_6.zip",
		"kitty-keyboard and kitty-graphics since 3.5.6: yes",
	),
	mac(
		"iterm2",
		"3.7.4",
		"https://iterm2.com/downloads/stable/iTerm2-3_7_4.zip",
		"xtwinops-16 and sm-8 since 3.7.5: no",
	),
	mac(
		"iterm2",
		"3.7.9",
		"https://iterm2.com/downloads/stable/iTerm2-3_7_9.zip",
		"xtwinops-16 since 3.7.5: yes; the history's latest",
	),
	{
		terminal: "terminal-app",
		os: "macos",
		install: "local",
		version: "macOS 15",
		runner: "macos-15",
		tests: "sgr-38-2 since macOS 26: no",
	},
	{
		terminal: "terminal-app",
		os: "macos",
		install: "local",
		version: "macOS 26",
		runner: "macos-26",
		tests: "sgr-38-2 since macOS 26: yes",
	},
	{
		terminal: "tmux",
		os: "macos",
		install: "brew",
		version: "3.8",
		tests: "the same tmux as on Linux, on macOS",
	},

	...[
		[
			"1.18.10301.0",
			"decrqm since 1.17: yes; osc-11, xtwinops-16 and decset-2027 since 1.22: no",
		],
		["1.21.10351.0", "osc-11, xtwinops-16 and decset-2027 since 1.22: no"],
		["1.22.12111.0", "osc-11, xtwinops-16 and decset-2027 since 1.22: yes"],
		["1.23.20211.0", "decset-2026, backported to 1.23.20211.0: yes"],
		[
			"1.24.12741.0",
			"decset-2026 since 1.24: yes; kitty-keyboard since 1.25: no",
		],
		["1.25.3131.0", "kitty-keyboard since 1.25: yes; the history's latest"],
	].map(([version, tests]): Row => ({
		terminal: "windows-terminal",
		os: "windows",
		install: "release",
		version,
		url: `${WT}/v${version}/Microsoft.WindowsTerminal_${version}_x64.zip`,
		tests,
	})),
];

const RUNNERS: Record<OS, string> = {
	linux: "ubuntu-24.04",
	macos: "macos-15",
	windows: "windows-2025",
};

export function runnerOf(row: Row): string {
	return row.runner ?? RUNNERS[row.os];
}

/** A name for the row, unique in ROWS, for a job and its artifact. */
export function rowId(row: Row): string {
	const where = row.os === "linux" ? row.image : runnerOf(row);
	return `${row.terminal}-${row.version}-${where}`
		.toLowerCase()
		.replace(/[^a-z0-9.]+/g, "-");
}
