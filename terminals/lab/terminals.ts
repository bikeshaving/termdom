/**
 * The terminals the lab can run: how each is installed, how its version is
 * read, and how it is started with the report inside it. Every snippet is
 * POSIX sh with lib.sh sourced. Installing sees $VERSION, $URL and $LAB;
 * launching sees $REPORT, a whole command line for `sh -c`, as well as
 * $LAB and $TERMINAL_DIR.
 */
export type OS = "linux" | "macos" | "windows";

// x11 is Xvfb, wayland is cage (or weston), desktop is the runner's own
// session, and none is for tmux, which needs no window.
export type Display = "x11" | "wayland" | "desktop" | "none";

export interface Terminal {
	id: string;
	os: OS;
	// The report's name, which is its history file's terminal.
	name: string;
	display: Display;
	install: Record<string, string>;
	// Prints the version the report is named for.
	version: string;
	// Prints the program's name and version, where the report is named for
	// something inside it, as VTE is inside xfce4-terminal.
	frontend?: string;
	launch: string;
	// A macOS app's process name. The lab quits it after the report, and
	// will not start it beside a copy already running.
	app?: string;
	// Run once the report is in, to end what the launch left running.
	stop?: string;
	// Said in the report's `how`, after the display.
	setting?: string;
}

const LINUX = {os: "linux", display: "x11"} as const;
const MAC = {os: "macos", display: "desktop"} as const;

const TMUX = {
	name: "tmux",
	display: "none",
	version: "tmux -V | cut -d' ' -f2",
	launch:
		'tmux -L termdom-lab -f /dev/null new-session -d -x 80 -y 24 "$REPORT; sleep 2"',
	stop: "tmux -L termdom-lab kill-server 2>/dev/null || true",
	setting: "detached",
} as const;

// The .command file Terminal.app, iTerm2 and Ghostty open runs $REPORT.
const COMMAND_FILE =
	'f="$TERMINAL_DIR/report.command"; printf \'#!/bin/sh\\n%s\\nexit\\n\' "$REPORT" > "$f"; chmod +x "$f"';

// iTerm2 asks before it runs a file it is told to open, so on a runner the
// file is its default profile's command.
const ITERM2_PROFILE =
	'profiles="$HOME/Library/Application Support/iTerm2/DynamicProfiles" && mkdir -p "$profiles" && ' +
	'printf \'{"Profiles":[{"Name":"lab","Guid":"termdom-lab","Custom Command":"Yes","Command":"%s"}]}\' ' +
	'"$TERMINAL_DIR/report.command" > "$profiles/lab.json" && ' +
	'defaults write com.googlecode.iterm2 "Default Bookmark Guid" -string termdom-lab';

export const TERMINALS: Terminal[] = [
	{
		...LINUX,
		id: "xterm",
		name: "xterm",
		install: {
			distro: "pkg xterm",
			build:
				"pkg build-essential libxaw7-dev libxft-dev libxkbfile-dev libncurses-dev pkg-config && " +
				"build_autotools https://invisible-island.net/archives/xterm/xterm-$VERSION.tgz && " +
				"ln -sf $LAB/bin/xterm /usr/local/bin/xterm",
		},
		version: "xterm -version | sed 's/[^0-9]*\\([0-9]*\\).*/\\1/'",
		launch: 'xterm -e sh -c "$REPORT"',
	},
	{
		...LINUX,
		id: "kitty",
		name: "kitty",
		install: {
			release:
				"fetch $URL $LAB/kitty.txz && mkdir -p $LAB/kitty && tar -xJf $LAB/kitty.txz -C $LAB/kitty && " +
				"ln -sf $LAB/kitty/bin/kitty /usr/local/bin/kitty",
		},
		version: "kitty --version | cut -d' ' -f2",
		launch: 'kitty --config NONE sh -c "$REPORT"',
	},
	{
		...LINUX,
		id: "alacritty",
		name: "Alacritty",
		install: {distro: "pkg alacritty"},
		version: "alacritty --version | cut -d' ' -f2",
		launch: 'alacritty -e sh -c "$REPORT"',
	},
	{
		...LINUX,
		id: "wezterm",
		name: "WezTerm",
		install: {release: "appimage $URL wezterm"},
		version: "wezterm --version | cut -d' ' -f2",
		launch: 'wezterm start -- sh -c "$REPORT"',
	},
	{
		...LINUX,
		id: "ghostty",
		name: "Ghostty",
		install: {distro: "pkg ghostty", release: "appimage $URL ghostty"},
		version:
			"ghostty +version | head -n 1 | sed 's/^Ghostty \\([0-9.]*\\).*/\\1/'",
		// Ghostty 1.1 splits what -e gives it at the spaces.
		launch:
			`${COMMAND_FILE} && ` +
			"dbus-run-session -- ghostty --config-default-files=false --gtk-single-instance=false " +
			'--command="$f"',
	},
	{
		...LINUX,
		id: "foot",
		name: "foot",
		display: "wayland",
		install: {distro: "pkg foot"},
		version: "foot --version | sed 's/^foot version: \\([^ ]*\\).*/\\1/'",
		launch: 'foot sh -c "$REPORT"',
	},
	{
		...LINUX,
		id: "vte",
		name: "VTE",
		install: {distro: "pkg xfce4-terminal"},
		version:
			"if command -v dpkg-query >/dev/null; then dpkg-query -W -f '${Version}\\n' 'libvte-2.91-0*'; else pacman -Q vte3 | cut -d' ' -f2; fi | head -n 1 | sed 's/-.*//'",
		frontend:
			"echo xfce4-terminal $(xfce4-terminal --version | head -n 1 | cut -d' ' -f2)",
		launch:
			'dbus-run-session -- xfce4-terminal --disable-server -x sh -c "$REPORT"',
	},
	{
		...LINUX,
		id: "konsole",
		name: "Konsole",
		install: {distro: "pkg konsole"},
		version: "konsole --version | cut -d' ' -f2",
		launch:
			'QT_QPA_PLATFORM=xcb dbus-run-session -- konsole --nofork -e sh -c "$REPORT"',
	},
	{
		...LINUX,
		id: "contour",
		name: "Contour",
		// The older packages leave out libraries they load.
		install: {
			release:
				"deb $URL && if ldd $(command -v contour) | grep 'not found'; then pkg libyaml-cpp0.7 libssh2-1; fi",
		},
		version: "contour version | grep -o '[0-9][0-9.]*' | head -n 1",
		launch: 'QT_QPA_PLATFORM=xcb contour terminal sh -c "$REPORT"',
	},
	{
		...TMUX,
		id: "tmux",
		os: "linux",
		install: {
			distro: "pkg tmux",
			build:
				"pkg build-essential libevent-dev libncurses-dev bison pkg-config && " +
				"build_autotools https://github.com/tmux/tmux/releases/download/$VERSION/tmux-$VERSION.tar.gz '' && " +
				"ln -sf $LAB/bin/tmux /usr/local/bin/tmux",
		},
	},
	{
		...MAC,
		id: "kitty",
		name: "kitty",
		app: "kitty",
		install: {
			local: "ln -s /Applications/kitty.app $LAB/kitty.app",
			release: "mac_app $URL kitty",
		},
		version: "$LAB/kitty.app/Contents/MacOS/kitty --version | cut -d' ' -f2",
		launch:
			'"$LAB/kitty.app/Contents/MacOS/kitty" --config NONE -o macos_quit_when_last_window_closed=yes sh -c "$REPORT"',
	},
	{
		...MAC,
		id: "ghostty",
		name: "Ghostty",
		app: "ghostty",
		install: {
			local: "ln -s /Applications/Ghostty.app $LAB/Ghostty.app",
			release: "mac_app $URL Ghostty",
		},
		version:
			"$LAB/Ghostty.app/Contents/MacOS/ghostty +version | head -n 1 | sed 's/^Ghostty //'",
		// Ghostty asks before it runs what -e gives it, but not `command`.
		launch:
			`${COMMAND_FILE} && ` +
			'open -na "$LAB/Ghostty.app" --args --config-default-files=false --quit-after-last-window-closed=true ' +
			'--wait-after-command=false --abnormal-command-exit-runtime=0 --command="$f"',
	},
	{
		...MAC,
		id: "wezterm",
		name: "WezTerm",
		app: "wezterm-gui",
		install: {
			local: "ln -s /Applications/WezTerm.app $LAB/WezTerm.app",
			release: "mac_app $URL WezTerm",
		},
		version:
			"$LAB/WezTerm.app/Contents/MacOS/wezterm --version | cut -d' ' -f2",
		launch:
			'HOME="$TERMINAL_DIR" "$LAB/WezTerm.app/Contents/MacOS/wezterm" start -- sh -c "$REPORT"',
	},
	{
		...MAC,
		id: "alacritty",
		name: "Alacritty",
		app: "alacritty",
		install: {
			local: "ln -s /Applications/Alacritty.app $LAB/Alacritty.app",
			release: "mac_app $URL Alacritty",
		},
		version:
			"$LAB/Alacritty.app/Contents/MacOS/alacritty --version | cut -d' ' -f2",
		launch:
			'HOME="$TERMINAL_DIR" "$LAB/Alacritty.app/Contents/MacOS/alacritty" -e sh -c "$REPORT"',
	},
	{
		...MAC,
		id: "iterm2",
		name: "iTerm2",
		app: "iTerm2",
		install: {
			local: "ln -s /Applications/iTerm.app $LAB/iTerm.app",
			release:
				"mac_app $URL iTerm && " +
				"defaults write com.googlecode.iterm2 SUEnableAutomaticChecks -bool false && " +
				"defaults write com.googlecode.iterm2 PromptOnQuit -bool false && " +
				"defaults write com.googlecode.iterm2 NoSyncOnboardingWindowHasBeenShown -bool true && " +
				"defaults write com.googlecode.iterm2 moveToApplicationsFolderAlertSuppress -bool true && " +
				ITERM2_PROFILE,
		},
		version:
			"defaults read $LAB/iTerm.app/Contents/Info.plist CFBundleShortVersionString",
		launch:
			`${COMMAND_FILE} && ` +
			'if [ -n "$URL" ]; then open -a "$LAB/iTerm.app"; else open -a "$LAB/iTerm.app" "$f"; fi',
	},
	{
		...MAC,
		id: "terminal-app",
		name: "Terminal.app",
		app: "Terminal",
		install: {local: "true"},
		version:
			"defaults read /System/Applications/Utilities/Terminal.app/Contents/Info.plist CFBundleShortVersionString",
		launch: `${COMMAND_FILE} && open -a Terminal "$f"`,
	},
	{
		...TMUX,
		id: "tmux",
		os: "macos",
		install: {local: "true", brew: "brew install tmux"},
	},
	{
		id: "windows-terminal",
		os: "windows",
		name: "Windows Terminal",
		display: "desktop",
		install: {
			release:
				"fetch $URL $LAB/wt.zip && mkdir $LAB/wt && /c/Windows/System32/tar.exe -xf $LAB/wt.zip -C $LAB/wt && " +
				'mv "$(dirname "$(find $LAB/wt -name WindowsTerminal.exe | head -n 1)")" $LAB/wt-app && touch $LAB/wt-app/.portable',
		},
		version: "echo $VERSION",
		launch: '"$LAB/wt-app/WindowsTerminal.exe" -w new sh -c "$REPORT"',
		app: "WindowsTerminal",
	},
];

export function findTerminal(id: string, os: OS): Terminal | undefined {
	return TERMINALS.find((terminal) => terminal.id === id && terminal.os === os);
}
