/**
 * What the Unicode table and conformance generators share: the version, and
 * the files of the Unicode Character Database.
 */
export const UNICODE_VERSION = "17.0.0";

const BASE = `https://www.unicode.org/Public/${UNICODE_VERSION}/ucd`;

export async function fetchUCD(path: string): Promise<string> {
	const response = await fetch(`${BASE}/${path}`);
	if (!response.ok) {
		throw new Error(`${BASE}/${path}: ${response.status}`);
	}
	return response.text();
}

/** The fields of each line, without comments and blank lines. */
export function getRows(text: string): string[][] {
	const rows: string[][] = [];
	for (const line of text.split("\n")) {
		const body = line.split("#")[0].trim();
		if (body) {
			rows.push(body.split(";").map((part) => part.trim()));
		}
	}
	return rows;
}

/** The first and last code point of `XXXX` or `XXXX..YYYY`. */
export function parseCodeRange(codes: string): [number, number] {
	const [start, end] = codes.split("..");
	return [parseInt(start, 16), parseInt(end ?? start, 16)];
}

/** A long string as source, in pieces of `width` characters. */
export function splitString(text: string, width = 72): string {
	const parts: string[] = [];
	for (let i = 0; i < text.length; i += width) {
		parts.push(JSON.stringify(text.slice(i, i + width)));
	}
	return parts.join(" +\n\t");
}
