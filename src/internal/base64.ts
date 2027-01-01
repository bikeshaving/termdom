/** Base64, as data: URLs, images and the clipboard carry it. */

const BASE64_ALPHABET =
	"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_CODES = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE64_ALPHABET.length; i++) {
	BASE64_CODES[BASE64_ALPHABET.charCodeAt(i)] = i;
}

/** `bytes` in base64. */
export function toBase64(bytes: Uint8Array | Uint8ClampedArray): string {
	const view = new Uint8Array(
		bytes.buffer,
		bytes.byteOffset,
		bytes.byteLength,
	) as Uint8Array &
		{toBase64?: () => string};
	if (typeof view.toBase64 === "function") {
		return view.toBase64();
	}
	let out = "";
	// btoa takes a binary string, built a slice at a time so no call
	// spreads more arguments than a stack holds. A slice a multiple of
	// three bytes long encodes with no padding, so the pieces join.
	for (let at = 0; at < bytes.length; at += 0x6000) {
		out += btoa(String.fromCharCode(...bytes.subarray(at, at + 0x6000)));
	}
	return out;
}

/** The bytes of base64 text. Throws for text that isn't base64. */
export function fromBase64(text: string): Uint8Array {
	return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

// Tolerant, since terminals differ. Bytes outside the alphabet are
// skipped and an unpadded tail decodes. Null when the digit count
// carries no byte.
export function decodeBase64(text: string): Uint8Array | null {
	const bytes = new Uint8Array((text.length * 3) >> 2);
	let held = 0;
	let bits = 0;
	let length = 0;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		const value = code < 128 ? BASE64_CODES[code] : -1;
		if (value < 0) {
			continue;
		}
		held = (held << 6) | value;
		bits += 6;
		if (bits >= 8) {
			bits -= 8;
			bytes[length++] = (held >> bits) & 0xff;
		}
	}
	if (bits >= 6) {
		return null;
	}
	return bytes.subarray(0, length);
}
