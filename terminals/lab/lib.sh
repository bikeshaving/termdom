# Helpers for the install steps in terminals.ts. Sourced, not run.
# $LAB is the install prefix: binaries go in $LAB/bin, apps in $LAB.

set -eu

pkg() {
	if command -v apt-get >/dev/null; then
		apt-get update -qq
		DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "$@"
	elif command -v pacman >/dev/null; then
		pacman -Sy --noconfirm --needed "$@"
	else
		echo "No apt-get or pacman here" >&2
		return 1
	fi
}

# The first of the packages the distribution has.
pkg_first() {
	for name in "$@"; do
		if pkg "$name"; then
			return 0
		fi
	done
	return 1
}

fetch() {
	curl -fsSL --retry 3 -o "$2" "$1"
}

display_x11() {
	if command -v apt-get >/dev/null; then
		pkg xvfb xauth xdotool xclip x11-utils netpbm dbus dbus-x11 \
			libgl1-mesa-dri libegl1 libxkbcommon-x11-0 fonts-dejavu-core \
			libxcursor1 libxi6 libxrandr2 libxinerama1
		pkg fonts-noto-core || true
	else
		pkg xorg-server-xvfb xdotool xclip xorg-xprop xorg-xwd netpbm dbus mesa \
			libxkbcommon-x11 ttf-dejavu libxcursor libxi libxrandr libxinerama
		pkg noto-fonts || true
	fi
}

display_wayland() {
	if command -v apt-get >/dev/null; then
		pkg_first cage weston
		pkg wl-clipboard dbus fonts-dejavu-core
		pkg wtype grim || true
		pkg fonts-noto-core || true
	else
		pkg cage wtype wl-clipboard grim dbus ttf-dejavu
		pkg noto-fonts || true
	fi
}

# An AppImage, unpacked: there is no FUSE in a container.
appimage() {
	fetch "$1" "$LAB/app.AppImage"
	chmod +x "$LAB/app.AppImage"
	(cd "$LAB" && ./app.AppImage --appimage-extract >/dev/null)
	mkdir -p "$LAB/bin"
	ln -sf "$LAB/squashfs-root/AppRun" "$LAB/bin/$2"
}

deb() {
	fetch "$1" "$LAB/package.deb"
	apt-get update -qq
	DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$LAB/package.deb"
}

# A release tarball with a configure script.
build_autotools() {
	fetch "$1" "$LAB/src.tar.gz"
	mkdir -p "$LAB/src"
	tar -xzf "$LAB/src.tar.gz" -C "$LAB/src" --strip-components=1
	(cd "$LAB/src" && ./configure --prefix="$LAB" ${2:-} >/dev/null && make -j"$(nproc)" >/dev/null && make install >/dev/null)
}

# A macOS app from a disk image or a zip, copied to $LAB/<name>.app.
mac_app() {
	case "$1" in
	*.dmg)
		fetch "$1" "$LAB/app.dmg"
		mount=$(mktemp -d)
		hdiutil attach -nobrowse -readonly -mountpoint "$mount" "$LAB/app.dmg" >/dev/null
		cp -R "$mount/$2.app" "$LAB/"
		hdiutil detach "$mount" >/dev/null
		;;
	*)
		fetch "$1" "$LAB/app.zip"
		mkdir -p "$LAB/zip"
		ditto -x -k "$LAB/app.zip" "$LAB/zip"
		found=$(find "$LAB/zip" -maxdepth 3 -name "$2.app" -type d | head -n 1)
		cp -R "$found" "$LAB/"
		;;
	esac
	xattr -dr com.apple.quarantine "$LAB/$2.app" 2>/dev/null || true
}
