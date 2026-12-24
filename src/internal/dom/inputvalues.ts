/**
 * Input values: the microsyntaxes each type reads, and its range and step.
 */

export function parseWeekString(value: string): Date | null {
	const match = /^(\d{4,})-W(\d{2})$/.exec(value);
	if (match === null) {
		return null;
	}
	const year = Number(match[1]);
	const week = Number(match[2]);
	if (week < 1 || week > 53) {
		return null;
	}
	const january4 = new Date(Date.UTC(year, 0, 4));
	const monday =
		january4.getTime() -
		((january4.getUTCDay() || 7) - 1) * 86400000 +
		(week - 1) * 7 * 86400000;
	return new Date(monday);
}

export function getInputValueMode(
	type: string,
): "value" | "default" | "on" | "filename" {
	switch (type) {
		case "hidden":
		case "submit":
		case "image":
		case "reset":
		case "button":
			return "default";
		case "checkbox":
		case "radio":
			return "on";
		case "file":
			return "filename";
		default:
			return "value";
	}
}

export const VALID_DATE = /^[0-9]{4,}-[0-9]{2}-[0-9]{2}$/;
export const VALID_MONTH = /^[0-9]{4,}-[0-9]{2}$/;
export const VALID_WEEK = /^[0-9]{4,}-W[0-9]{2}$/;
export const VALID_TIME = /^[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,3})?)?$/;
export const VALID_DATETIME_LOCAL =
	/^[0-9]{4,}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,3})?)?$/;
export const VALID_FLOAT = /^-?(?:[0-9]+|[0-9]*\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
export const VALID_SIMPLE_COLOR = /^#[0-9a-fA-F]{6}$/;

export function parseFloatingPoint(value: string): number | null {
	if (!VALID_FLOAT.test(value)) {
		return null;
	}
	const number = Number(value);
	return Number.isFinite(number) ? number : null;
}

// The number a value stands for, on the scale its type steps in: number
// and range as themselves, date and datetime-local and week in
// milliseconds, month in months, time in milliseconds since midnight. A
// value that has been sanitized is in its canonical form, so each parses
// by position.
export function getInputValueNumber(
	type: string,
	value: string,
): number | null {
	if (value === "") {
		return null;
	}
	let number: number;
	switch (type) {
		case "number":
		case "range":
			number = Number(value);
			break;
		case "date":
			number = Date.parse(`${value}T00:00:00Z`);
			break;
		case "month": {
			const [year, month] = value.split("-").map(Number);
			number = (year - 1970) * 12 + (month - 1);
			break;
		}
		case "week":
			number = parseWeekString(value)?.getTime() ?? NaN;
			break;
		case "time":
			number = Date.parse(`1970-01-01T${value}Z`);
			break;
		case "datetime-local":
			number = Date.parse(`${value}Z`);
			break;
		default:
			return null;
	}
	return Number.isFinite(number) ? number : null;
}

// HTML's step scale factor and default step, per type, and the default
// step base, which is the first Monday for weeks and zero otherwise.
export const STEP_RULES: Record<
	string,
	{scale: number; defaultStep: number; defaultBase: number}
> = {
	number: {scale: 1, defaultStep: 1, defaultBase: 0},
	range: {scale: 1, defaultStep: 1, defaultBase: 0},
	date: {scale: 86400000, defaultStep: 1, defaultBase: 0},
	month: {scale: 1, defaultStep: 1, defaultBase: 0},
	week: {scale: 604800000, defaultStep: 1, defaultBase: -259200000},
	time: {scale: 1000, defaultStep: 60, defaultBase: 0},
	"datetime-local": {scale: 1000, defaultStep: 60, defaultBase: 0},
};
