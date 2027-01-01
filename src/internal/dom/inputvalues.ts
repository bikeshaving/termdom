/**
 * Parsing, ranges and steps for input values.
 */

const DAY = 86400000;

/** The last time in a day, in milliseconds. */
export const LAST_TIME = DAY - 1;
const TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9](?:\.[0-9]{1,3})?))?$/;

// Date.UTC() takes the years 0 to 99 as 1900 to 1999.
function getDay(year: number, month: number, day: number): number {
	return new Date(0).setUTCFullYear(year, month - 1, day);
}

// Returns null for a day the month doesn't have.
function parseDate(value: string): number | null {
	const match = /^([0-9]{4,})-([0-9]{2})-([0-9]{2})$/.exec(value);
	if (match === null) {
		return null;
	}
	const [year, month, day] = match.slice(1).map(Number);
	const time = getDay(year, month, day);
	const date = new Date(time);
	return year > 0 &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day
		? time
		: null;
}

function parseMonth(value: string): number | null {
	const match = /^([0-9]{4,})-([0-9]{2})$/.exec(value);
	if (match === null) {
		return null;
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	return year > 0 && month >= 1 && month <= 12
		? (year - 1970) * 12 + (month - 1)
		: null;
}

// Returns the week's Monday. A week belongs to the year its Thursday is in,
// so only some years have a week 53.
function parseWeek(value: string): number | null {
	const match = /^([0-9]{4,})-W([0-9]{2})$/.exec(value);
	if (match === null) {
		return null;
	}
	const year = Number(match[1]);
	const week = Number(match[2]);
	const january4 = getDay(year, 1, 4);
	const weekday = new Date(january4).getUTCDay() || 7;
	const monday = january4 + ((week - 1) * 7 - (weekday - 1)) * DAY;
	return year > 0 &&
		week >= 1 &&
		new Date(monday + 3 * DAY).getUTCFullYear() === year
		? monday
		: null;
}

function parseTime(value: string): number | null {
	const match = TIME.exec(value);
	return match === null
		? null
		: Number(match[1]) * 3600000 +
		Number(match[2]) * 60000 +
		Math.round(Number(match[3] ?? 0) * 1000);
}

function parseLocalDateTime(value: string): number | null {
	const [date, time, ...rest] = value.split(/[T ]/);
	const day = parseDate(date);
	const clock = parseTime(time ?? "");
	return day === null || clock === null || rest.length > 0 ? null : day + clock;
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

export const VALID_FLOAT = /^-?(?:[0-9]+|[0-9]*\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
export const VALID_SIMPLE_COLOR = /^#[0-9a-fA-F]{6}$/;

export function parseFloatingPoint(value: string): number | null {
	if (!VALID_FLOAT.test(value)) {
		return null;
	}
	const number = Number(value);
	return Number.isFinite(number) ? number : null;
}

// Converts an input's value to the number its steps are counted in:
// milliseconds for date, datetime-local and week, months for month,
// milliseconds since midnight for time. Null for a value the type can't hold,
// and for a type that holds no number.
export function getInputValueNumber(
	type: string,
	value: string,
): number | null {
	switch (type) {
		case "number":
		case "range":
			return parseFloatingPoint(value);
		case "date":
			return parseDate(value);
		case "month":
			return parseMonth(value);
		case "week":
			return parseWeek(value);
		case "time":
			return parseTime(value);
		case "datetime-local":
			return parseLocalDateTime(value);
		default:
			return null;
	}
}

// Returns "" for an invalid date.
export function formatInputDate(type: string, date: Date): string {
	if (Number.isNaN(date.getTime())) {
		return "";
	}
	// A year past 9999 is written +010000.
	const [day, clock] = date.toISOString().replace(/^\+0?/, "").split("T");
	const time = clock.replace(/(:00)?\.000Z$|0*Z$/, "");
	switch (type) {
		case "date":
			return day;
		case "month":
			return day.slice(0, -3);
		case "week":
			return formatWeek(date);
		case "time":
			return time;
		default:
			return `${day}T${time}`;
	}
}

function formatWeek(date: Date): string {
	const weekday = date.getUTCDay() || 7;
	const thursday = new Date(date.getTime() + (4 - weekday) * DAY);
	const year = thursday.getUTCFullYear();
	const days = (thursday.getTime() - getDay(year, 1, 1)) / DAY;
	const week = Math.floor(days / 7) + 1;
	return `${String(year).padStart(4, "0")}-W${String(week).padStart(2, "0")}`;
}

/** The value that getInputValueNumber() reads as `number`. */
export function formatInputNumber(type: string, number: number): string {
	if (Number.isNaN(number)) {
		return "";
	}
	if (type === "number" || type === "range") {
		return String(number);
	}
	return formatInputDate(
		type,
		new Date(type === "month" ? getDay(1970, number + 1, 1) : number),
	);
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
