/**
 * Corners of the DOM's own algorithms: which document an attribute belongs to,
 * what a registry reads off a constructor and when, and which exception a
 * member throws.
 */
import {expect, test} from "@b9g/libuild/test";

import {type Document, HTMLElement} from "../src/internal/dom.ts";
import {createWindow} from "../src/internal/window.ts";

// The realm the tests reach constructors through: a window of this DOM
// exposes them, as the platform does.
const realm = createWindow("<!doctype html>");

// The door a test document comes through. The parser is the one that hands
// a document the realm's custom element registry, as it does the engine's.
function createHTMLDocument(title?: string): Document {
	return new realm.DOMParser().parseFromString(
		title === undefined
			? "<!doctype html>"
			: `<!doctype html><title>${title}</title>`,
		"text/html",
	) as unknown as Document;
}

const customElements = realm.customElements;

test("an attribute joins the document of the element it lands on", () => {
	const document = createHTMLDocument("") as any;
	const other = createHTMLDocument("other") as any;
	const element = document.createElement("p");

	const appended = other.createAttribute("data-first");
	expect(appended.ownerDocument === other).toBe(true);
	element.setAttributeNode(appended);
	expect(appended.ownerDocument === document).toBe(true);

	// And so does the attribute that replaces one already there.
	const replacement = other.createAttribute("data-first");
	replacement.value = "second";
	const displaced = element.setAttributeNode(replacement);
	expect(displaced === appended).toBe(true);
	expect(replacement.ownerDocument === document).toBe(true);
	expect(element.getAttribute("data-first")).toBe("second");

	// The namespaced spelling takes the same path.
	const namespaced = other.createAttributeNS("urn:x", "x:third");
	element.setAttributeNodeNS(namespaced);
	expect(namespaced.ownerDocument === document).toBe(true);
});

test("an unset ARIA element reflection reads back as null", () => {
	const document = createHTMLDocument("") as any;
	const element = document.createElement("p");
	const target = document.createElement("p");
	target.id = "t";
	document.body.append(element, target);

	expect(element.ariaControlsElements).toBe(null);
	expect(element.ariaLabelledByElements).toBe(null);
	expect(element.ariaActiveDescendantElement).toBe(null);

	// An attribute naming nothing findable is still a reflection, and reads
	// back as the empty list rather than as nothing at all.
	element.setAttribute("aria-controls", "nobody");
	expect(element.ariaControlsElements).toEqual([]);

	element.ariaControlsElements = [target];
	expect(element.ariaControlsElements).toEqual([target]);

	// Setting null takes the attribute away, and the answer is null again.
	element.ariaControlsElements = null;
	expect(element.hasAttribute("aria-controls")).toBe(false);
	expect(element.ariaControlsElements).toBe(null);
});

test("getName wants a constructor", () => {
	for (const value of [undefined, null, "foo-bar", 1, {}, []]) {
		expect(() => (customElements as any).getName(value)).toThrow(TypeError);
	}
	expect(customElements.getName(class extends HTMLElement {})).toBe(null);
});

test("define reads prototype once, and only after the name is valid", () => {
	const reads: string[] = [];

	function watched(): typeof HTMLElement {
		// The test observes which keys define() reads; only a trap sees reads.
		// eslint-disable-next-line no-restricted-globals
		return new Proxy(class extends HTMLElement {}, {
			get(target, key, receiver) {
				reads.push(String(key));
				return Reflect.get(target, key, receiver);
			},
		});
	}

	// An invalid name is rejected before the constructor is touched at all.
	expect(() =>
		customElements.define("Invalid Name", watched() as any),
	).toThrow();
	expect(reads).toEqual([]);

	// A valid one reads prototype exactly once, then the two class text controls.
	customElements.define("x-read-once", watched() as any);
	expect(reads).toEqual(["prototype", "disabledFeatures", "formAssociated"]);
});

test("attachInternals refuses with a NotSupportedError", () => {
	const document = createHTMLDocument("") as any;
	const plain = document.createElement("div");
	let thrown: any = null;
	try {
		plain.attachInternals();
	} catch (error) {
		thrown = error;
	}
	expect(thrown?.name).toBe("NotSupportedError");
	expect(thrown instanceof TypeError).toBe(false);
});

test("a window's location takes the document's URL apart", () => {
	const window = createWindow(
		"<!doctype html>",
		"https://example.com:8443/a/b?q=1#top",
	) as any;
	const location = window.location;
	expect(location.href).toBe("https://example.com:8443/a/b?q=1#top");
	expect(location.protocol).toBe("https:");
	expect(location.host).toBe("example.com:8443");
	expect(location.hostname).toBe("example.com");
	expect(location.port).toBe("8443");
	expect(location.pathname).toBe("/a/b");
	expect(location.search).toBe("?q=1");
	expect(location.hash).toBe("#top");
	expect(location.origin).toBe("https://example.com:8443");
	expect(String(location)).toBe(location.href);

	// One object per window, and the document's is the window's.
	expect(window.location).toBe(location);
	expect(window.document.location).toBe(location as never);

	// A terminal document is nobody's frame.
	expect(location.ancestorOrigins.length).toBe(0);
	expect(location.ancestorOrigins.item(0)).toBe(null);
	expect(location.ancestorOrigins.contains("https://example.com:8443")).toBe(
		false,
	);
});

test("a location navigates only to a fragment, and an unmounted document has none", () => {
	const window = createWindow("<!doctype html>") as any;
	const location = window.location;
	expect(location.href).toBe("about:blank");

	for (const navigate of [
		() => location.reload(),
		() => location.assign("https://example.com/"),
		() => location.replace("https://example.com/"),
		() => (location.href = "https://example.com/"),
		() => (location.search = "?q"),
	]) {
		let thrown: any = null;
		try {
			navigate();
		} catch (error) {
			thrown = error;
		}
		expect(thrown?.name).toBe("NotSupportedError");
	}
	// about:blank has an opaque path, so it has no path to change.
	location.pathname = "/elsewhere";
	expect(location.href).toBe("about:blank");
	// A fragment of the document itself is the one place it can go.
	location.hash = "#elsewhere";
	expect(location.href).toBe("about:blank#elsewhere");

	// A document nobody displays is in no browsing context, so it is nowhere.
	expect(createHTMLDocument().location).toBe(null as never);
});

/* ------------------------------------ what the element tables construct */

test("a tag the HTML Standard dropped constructs as unknown", () => {
	// webref still lists menuitem, with the interface the spec it came from
	// gave it. No browser knows the element.
	const window = createWindow("<!doctype html>") as any;
	const menuitem = window.document.createElement("menuitem");
	expect(menuitem instanceof window.HTMLUnknownElement).toBe(true);
});

test("the element tables reflect headers, lowsrc and scrollAmount", () => {
	const window =
		createWindow("<!doctype html>", "https://example.com/a/b") as any;
	const document = window.document;

	// A cell's headers is a string, not a token list.
	const td = document.createElement("td");
	td.setAttribute("headers", "a b");
	expect(td.headers).toBe("a b");

	// lowsrc resolves against the base URL, as src does.
	const img = document.createElement("img");
	img.setAttribute("lowsrc", "x.png");
	expect(img.lowsrc).toBe("https://example.com/a/x.png");

	const marquee = document.createElement("marquee");
	expect(marquee.scrollAmount).toBe(6);
	marquee.setAttribute("scrollamount", "12");
	expect(marquee.scrollAmount).toBe(12);
});

test("document.fonts is an empty set that is already loaded", async () => {
	const {document} = createWindow("<!DOCTYPE html><body></body>");
	const fonts = document.fonts;
	expect(String(fonts)).toBe("[object FontFaceSet]");
	expect(document.fonts).toBe(fonts);
	expect(fonts.status).toBe("loaded");
	expect(fonts.size).toBe(0);
	expect([...fonts]).toEqual([]);
	expect(fonts.check("12px serif")).toBe(true);
	expect(await fonts.ready).toBe(fonts);
	expect(await fonts.load("12px serif")).toEqual([]);
	expect(() => fonts.add({} as FontFace)).toThrow(TypeError);
});

test("editing commands answer as a browser does for ones it does not support", () => {
	const document = createHTMLDocument();
	expect(document.queryCommandSupported("copy")).toBe(false);
	expect(document.queryCommandEnabled("bold")).toBe(false);
	expect(document.queryCommandState("bold")).toBe(false);
	expect(document.queryCommandIndeterm("bold")).toBe(false);
	expect(document.queryCommandValue("fontName")).toBe("");
	expect(document.execCommand("copy")).toBe(false);
	const xml = new realm.DOMParser().parseFromString("<a/>", "application/xml");
	expect(() => xml.queryCommandSupported("copy")).toThrow();
});

test("the parser takes two low surrogates in a row anywhere in markup", () => {
	const low = "\udc00\udc00";
	const document = createHTMLDocument();
	for (const markup of [
		`<p ${low}=1>text</p>`,
		`<p title="${low}">text</p>`,
		`<x${low}>text</x${low}>`,
		`<!doctype ${low}><p>text</p>`,
		`<!--${low}--><p>text</p>`,
	]) {
		document.body.innerHTML = markup;
		expect(document.body.textContent).toBe("text");
		const parsed = new realm.DOMParser().parseFromString(markup, "text/html");
		expect(parsed.body.textContent).toBe("text");
	}
});

test("XML takes a hexadecimal character reference only with a small x", () => {
	const parse = (text: string) =>
		new realm.DOMParser().parseFromString(text, "application/xml");
	expect(parse("<a>&#x41;&#66;</a>").documentElement.textContent).toBe("AB");
	expect(parse("<a>&#X41;</a>").querySelector("parsererror")).not.toBe(null);
});

test("an elapsedTime that is not a number is refused", () => {
	for (const type of ["TransitionEvent", "AnimationEvent"]) {
		expect(new (realm as any)[type]("x", {elapsedTime: 2}).elapsedTime).toBe(2);
		expect(() => new (realm as any)[type]("x", {elapsedTime: NaN})).toThrow(
			TypeError,
		);
	}
});

test("dataset reads, writes, lists and deletes data-* attributes", () => {
	const document = createHTMLDocument("") as any;
	const element = document.createElement("p");
	element.setAttribute("data-foo-1", "a");
	element.setAttribute("data-date-of-birth", "b");
	element.setAttribute("data-id-", "c");
	const {dataset} = element;
	expect(Object.keys(dataset)).toEqual(["foo-1", "dateOfBirth", "id-"]);
	expect({...dataset}).toEqual({"foo-1": "a", dateOfBirth: "b", "id-": "c"});

	dataset.newName = 1;
	expect(element.getAttribute("data-new-name")).toBe("1");
	Object.defineProperty(dataset, "defined", {value: "d"});
	expect(element.getAttribute("data-defined")).toBe("d");
	dataset.toString = "own";
	expect(dataset.toString).toBe("own");

	delete dataset.dateOfBirth;
	expect(element.hasAttribute("data-date-of-birth")).toBe(false);
	expect("dateOfBirth" in dataset).toBe(false);
	expect(dataset.dateOfBirth).toBe(undefined);
	expect("valueOf" in dataset).toBe(true);
	expect(delete dataset.missing).toBe(true);

	expect(dataset["a-b"]).toBe(undefined);
	expect(() => dataset["a-b"] = "x").toThrow("a-b");
	expect(() => dataset["a b"] = "x").toThrow();
	expect(element.dataset).toBe(dataset);
});

test("a dataset change is a mutation and a custom element reaction", async () => {
	const changes: unknown[] = [];

	class Watched extends (realm.HTMLElement as any) {
		static observedAttributes = ["data-state"];
		attributeChangedCallback(...change: unknown[]): void {
			changes.push(change.slice(0, 3));
		}
	}

	customElements.define("x-dataset", Watched as any);
	const element = new (Watched as any)();
	const observer = new realm.MutationObserver(() => {});
	observer.observe(element, {attributes: true});
	element.dataset.state = "open";
	delete element.dataset.state;
	expect(changes).toEqual([
		["data-state", null, "open"],
		["data-state", "open", null],
	]);
	expect(observer.takeRecords().map((record) => record.attributeName))
		.toEqual(["data-state", "data-state"]);
});

test("an ARIA element is reachable from a shadow tree, and not into one", () => {
	const document = createHTMLDocument("") as any;
	document.body.innerHTML = "<p id=light></p><div id=host></div>";
	const light = document.getElementById("light");
	const root = document.getElementById("host").attachShadow({mode: "closed"});
	root.innerHTML = "<input>";
	const inner = root.firstChild;
	inner.ariaLabelledByElements = [light];
	inner.ariaActiveDescendantElement = light;
	light.ariaLabelledByElements = [inner];
	light.ariaActiveDescendantElement = inner;
	expect(inner.ariaLabelledByElements).toEqual([light]);
	expect(inner.ariaActiveDescendantElement).toBe(light);
	expect(light.ariaLabelledByElements).toEqual([]);
	expect(light.ariaActiveDescendantElement).toBe(null);
});

test("rootElement is the svg root of an SVG document", () => {
	const document = createHTMLDocument("") as any;
	expect(document.rootElement).toBe(null);
	const svg = document.implementation.createDocument(
		"http://www.w3.org/2000/svg",
		"svg",
		null,
	);
	expect(svg.rootElement).toBe(svg.documentElement);
});
