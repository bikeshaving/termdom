/**
 * The window's performance timeline past marks and measures: observers,
 * the document's loads and first paint, and Navigation Timing's
 * interfaces, which pages read to report how they loaded.
 */
import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame, until} from "./test-utils.ts";

type Global = typeof globalThis;

function create(options: {html?: string; url?: string; csp?: string} = {}): {
	dom: TermDOM;
	window: Global;
} {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 12}).transport,
		...options,
	});
	return {dom, window: dom.window as unknown as Global};
}

function tick(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 5));
}

test("an observer hears the marks and measures made after it, in a task", async () => {
	const {dom, window} = create();
	const {performance, PerformanceObserver} = window;
	expect([...PerformanceObserver.supportedEntryTypes]).toEqual([
		"mark",
		"measure",
		"navigation",
		"paint",
		"resource",
	]);
	expect(Object.isFrozen(PerformanceObserver.supportedEntryTypes)).toBe(true);
	const calls: Array<{names: string[]; dropped: unknown; same: boolean}> = [];
	const observer = new PerformanceObserver(
		(list: PerformanceObserverEntryList, self: PerformanceObserver, ...rest: unknown[]) => {
			const options = rest[0];
			calls.push({
				names: list
					.getEntries()
					.map((entry) => `${entry.entryType}:${entry.name}`),
				dropped:
					(options as {droppedEntriesCount?: number}).droppedEntriesCount,
				same: self === observer,
			});
			expect(list.getEntriesByType("mark").length).toBe(
				list.getEntries().filter((entry) => entry.entryType === "mark").length,
			);
			expect(list.getEntriesByName("a", "mark").length).toBeLessThanOrEqual(1);
		},
	);
	observer.observe({entryTypes: ["mark", "measure", "nonsense"]});
	performance.mark("a", {startTime: 5});
	performance.mark("b", {startTime: 9});
	performance.measure("a-b", "a", "b");
	expect(calls).toEqual([]);
	await tick();
	expect(calls).toEqual([
		{names: ["mark:a", "measure:a-b", "mark:b"], dropped: 0, same: true},
	]);
	performance.mark("c");
	expect(observer.takeRecords().map((entry) => entry.name)).toEqual(["c"]);
	await tick();
	expect(calls.length).toBe(1);
	performance.mark("d");
	await tick();
	expect(calls[1]).toEqual({names: ["mark:d"], dropped: undefined, same: true});
	observer.disconnect();
	performance.mark("e");
	await tick();
	expect(calls.length).toBe(2);
	dom.dispose();
});

test("observe takes a type with buffered, and refuses to mix the two forms", async () => {
	const {dom, window} = create();
	const {performance, PerformanceObserver} = window;
	performance.mark("early");
	const seen: string[] = [];
	const observer = new PerformanceObserver((list) => {
		seen.push(...list.getEntries().map((entry) => entry.name));
	});
	observer.observe({type: "mark", buffered: true});
	observer.observe({type: "measure"});
	performance.measure("span", "early");
	await tick();
	expect(seen).toEqual(["early", "span"]);
	expect(() => observer.observe({entryTypes: ["mark"]})).toThrow(
		window.DOMException,
	);
	expect(() => observer.observe({})).toThrow(TypeError);
	expect(() => observer.observe({entryTypes: ["mark"], type: "mark"}))
		.toThrow(TypeError);
	expect(() => new (PerformanceObserver as unknown as new () => unknown)())
		.toThrow(TypeError);
	// A type the timeline never holds is ignored.
	const other = new PerformanceObserver(() => {
		seen.push("never");
	});
	other.observe({type: "largest-contentful-paint", buffered: true});
	performance.mark("late");
	await tick();
	expect(seen).toEqual(["early", "span", "late"]);
	dom.dispose();
});

test("what an observer's callback throws is the window's error", async () => {
	const {dom, window} = create();
	const errors: unknown[] = [];
	window.addEventListener("error", (event) => {
		errors.push((event as ErrorEvent).error);
		event.preventDefault();
	});
	const failure = new Error("observer");
	new window.PerformanceObserver(() => {
		throw failure;
	}).observe({type: "mark"});
	window.performance.mark("m");
	await tick();
	expect(errors).toEqual([failure]);
	dom.dispose();
});

test("the timeline starts with the navigation, and the first frame paints", async () => {
	const {dom, window} = create({
		html: "<p>hello</p>",
		url: "https://example.test/page",
	});
	const {performance} = window;
	const [navigation] = performance.getEntriesByType("navigation") as
		PerformanceNavigationTiming[];
	expect(navigation instanceof window.PerformanceNavigationTiming).toBe(true);
	expect(navigation instanceof window.PerformanceResourceTiming).toBe(true);
	expect([
		navigation.name,
		navigation.entryType,
		navigation.startTime,
		navigation.duration,
		navigation.type,
		navigation.initiatorType,
		navigation.redirectCount,
		navigation.domInteractive,
		navigation.loadEventEnd,
	]).toEqual([
		"https://example.test/page",
		"navigation",
		0,
		0,
		"navigate",
		"navigation",
		0,
		0,
		0,
	]);
	expect(navigation.toJSON().type).toBe("navigate");
	expect(performance.getEntriesByType("paint")).toEqual([]);

	const painted: string[] = [];
	new window.PerformanceObserver((list) => {
		painted.push(...list.getEntries().map((entry) => entry.name));
	}).observe({type: "paint"});
	await nextFrame(dom);
	await tick();
	expect(painted).toEqual(["first-paint", "first-contentful-paint"]);
	const paints = performance.getEntriesByType("paint") as
		PerformancePaintTiming[];
	expect(paints.length).toBe(2);
	expect(paints[0] instanceof window.PerformancePaintTiming).toBe(true);
	expect(paints[0].startTime).toBeGreaterThan(0);
	expect(paints[0].duration).toBe(0);
	dom.document.body.append("more");
	await nextFrame(dom);
	expect(performance.getEntriesByType("paint").length).toBe(2);
	dom.dispose();
});

test("performance.timing and performance.navigation say when and how", () => {
	const {dom, window} = create();
	const {performance} = window;
	const timing = performance.timing;
	expect(timing).toBe(performance.timing);
	expect(timing instanceof window.PerformanceTiming).toBe(true);
	const origin = Math.round(performance.timeOrigin);
	expect([
		timing.navigationStart,
		timing.fetchStart,
		timing.responseEnd,
		timing.domInteractive,
		timing.loadEventEnd,
	]).toEqual([origin, origin, origin, origin, origin]);
	expect([
		timing.redirectStart,
		timing.unloadEventEnd,
		timing.secureConnectionStart,
	])
		.toEqual([0, 0, 0]);
	expect(Object.keys(timing.toJSON()).length).toBe(21);
	expect(timing.loadEventEnd - timing.navigationStart).toBe(0);
	const navigation = performance.navigation;
	expect([navigation.type, navigation.redirectCount]).toEqual([0, 0]);
	expect(window.PerformanceNavigation.TYPE_RELOAD).toBe(1);
	expect(navigation.TYPE_BACK_FORWARD).toBe(2);
	expect(() => new (window.PerformanceTiming as unknown as new () => unknown)())
		.toThrow(TypeError);
	dom.dispose();
});

test("a load the document asks for is a resource entry, kept while there is room", async () => {
	const {dom, window} = create({
		url: "https://example.test/",
		csp: "connect-src https:",
	});
	const {performance} = window;
	dom.addEventListener("fetch", (event) => {
		const {request} = event as unknown as {request: Request};
		(event as unknown as {respondWith(response: Response): void}).respondWith(
			request.url.endsWith("/missing")
				? new Response("no", {status: 404})
				: new Response("12345", {
					headers: {"content-type": "text/plain", "content-length": "5"},
				}),
		);
	});
	const observed: string[] = [];
	new window.PerformanceObserver((list) => {
		observed.push(...list.getEntries().map((entry) => entry.name));
	}).observe({type: "resource"});
	const before = performance.now();
	await window.fetch("/data");
	await window.fetch("/missing");
	await tick();
	const entries = performance.getEntriesByType("resource") as
		PerformanceResourceTiming[];
	expect(entries.map((entry) => entry.name)).toEqual([
		"https://example.test/data",
		"https://example.test/missing",
	]);
	expect(observed).toEqual(entries.map((entry) => entry.name));
	const [data, missing] = entries;
	expect(data instanceof window.PerformanceResourceTiming).toBe(true);
	expect([
		data.initiatorType,
		data.responseStatus,
		data.decodedBodySize,
		(data as unknown as {contentType: string}).contentType,
		missing.responseStatus,
	]).toEqual(["fetch", 200, 5, "text/plain", 404]);
	expect(data.startTime).toBeGreaterThanOrEqual(before);
	expect(data.responseEnd).toBe(data.startTime + data.duration);
	expect(data.fetchStart).toBe(data.startTime);
	expect(data.toJSON().initiatorType).toBe("fetch");

	// A full buffer says so once, and what comes after is not kept.
	performance.clearResourceTimings();
	expect(performance.getEntriesByType("resource")).toEqual([]);
	performance.setResourceTimingBufferSize(1);
	let full = 0;
	performance.onresourcetimingbufferfull = () => {
		full++;
	};
	await window.fetch("/one");
	await window.fetch("/two");
	await window.fetch("/three");
	await tick();
	expect(performance.getEntriesByType("resource").map((entry) => entry.name))
		.toEqual(["https://example.test/one"]);
	expect(full).toBe(1);
	expect(observed.length).toBe(5);
	dom.dispose();
});

test("an image's load names the element that asked for it", async () => {
	const {dom, window} = create({
		html: "<img id=\"i\" src=\"https://example.test/a.png\">",
		url: "https://example.test/",
		csp: "img-src https:",
	});
	dom.addEventListener("fetch", (event) => {
		(event as unknown as {respondWith(response: Response): void}).respondWith(
			new Response("not an image", {status: 200}),
		);
	});
	const image = dom.document.getElementById("i") as HTMLImageElement;
	await until(() => image.complete);
	const [entry] = window.performance.getEntriesByType("resource") as
		PerformanceResourceTiming[];
	expect([entry.name, entry.initiatorType]).toEqual([
		"https://example.test/a.png",
		"img",
	]);
	dom.dispose();
});
