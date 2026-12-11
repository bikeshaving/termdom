/**
 * Hand-built WebP files for the decoder's limits: VP8L bits written low
 * end first, chunks, and RIFF around them.
 */
export class BitWriter {
	bytes: number[];
	value: number;
	count: number;

	constructor() {
		this.bytes = [];
		this.value = 0;
		this.count = 0;
	}

	write(value: number, bits: number): void {
		for (let i = 0; i < bits; i++) {
			this.value |= ((value >> i) & 1) << this.count;
			if (++this.count === 8) {
				this.bytes.push(this.value);
				this.value = 0;
				this.count = 0;
			}
		}
	}

	done(): Uint8Array {
		if (this.count > 0) {
			this.bytes.push(this.value);
		}
		return Uint8Array.from(this.bytes);
	}
}

/** A simple prefix code of one symbol. */
export function simpleCode(bits: BitWriter, symbol = 0): void {
	bits.write(1, 1);
	bits.write(0, 1);
	if (symbol < 2) {
		bits.write(0, 1);
		bits.write(symbol, 1);
	} else {
		bits.write(1, 1);
		bits.write(symbol, 8);
	}
}

const CODE_LENGTH_ORDER = [
	17,
	18,
	0,
	1,
	2,
	3,
	4,
	5,
	16,
	6,
	7,
	8,
	9,
	10,
	11,
	12,
	13,
	14,
	15,
];

/**
 * A normal prefix code whose every symbol has `length` bits, its
 * code-length code a single symbol, optionally read for `limit` symbols.
 */
export function flatCode(
	bits: BitWriter,
	length: number,
	limit?: number,
): void {
	bits.write(0, 1);
	const count = Math.max(4, CODE_LENGTH_ORDER.indexOf(length) + 1);
	bits.write(count - 4, 4);
	for (let i = 0; i < count; i++) {
		bits.write(CODE_LENGTH_ORDER[i] === length ? 1 : 0, 3);
	}
	if (limit === undefined) {
		bits.write(0, 1);
		return;
	}
	bits.write(1, 1);
	let n = 0;
	while (limit - 2 >= 2 ** (2 + 2 * n)) {
		n++;
	}
	bits.write(n, 3);
	bits.write(limit - 2, 2 + 2 * n);
}

/** A VP8L image, by default all transparent black in zero-bit codes. */
export function vp8l(
	width: number,
	height: number,
	body?: (bits: BitWriter) => void,
): Uint8Array {
	const bits = new BitWriter();
	bits.write(0x2f, 8);
	bits.write(width - 1, 14);
	bits.write(height - 1, 14);
	bits.write(1, 1);
	bits.write(0, 3);
	if (body) {
		body(bits);
	} else {
		bits.write(0, 1);
		bits.write(0, 1);
		bits.write(0, 1);
		for (const symbol of [0, 0, 0, 255, 0]) {
			simpleCode(bits, symbol);
		}
	}
	return bits.done();
}

const le24 = (value: number) => [
	value & 255,
	(value >> 8) & 255,
	(value >> 16) & 255,
];
const le32 = (value: number) => [...le24(value), (value >>> 24) & 255];

export function chunk(tag: string, body: Uint8Array | number[]): number[] {
	const out = [
		...[...tag].map((char) => char.charCodeAt(0)),
		...le32(body.length),
		...body,
	];
	if (body.length & 1) {
		out.push(0);
	}
	return out;
}

export function vp8x(width: number, height: number): number[] {
	return chunk("VP8X", [
		0x02,
		0,
		0,
		0,
		...le24(width - 1),
		...le24(height - 1),
	]);
}

export function anmf(
	inner: number[],
	width: number,
	height: number,
	left = 0,
	top = 0,
): number[] {
	return chunk("ANMF", [
		...le24(left / 2),
		...le24(top / 2),
		...le24(width - 1),
		...le24(height - 1),
		...le24(100),
		0,
		...inner,
	]);
}

export function riff(chunks: number[]): Uint8Array {
	const tag = (text: string) => [...text].map((char) => char.charCodeAt(0));
	return Uint8Array.from([
		...tag("RIFF"),
		...le32(chunks.length + 4),
		...tag("WEBP"),
		...chunks,
	]);
}
