/**
 * Flexbox Layout Tests
 *
 * Comprehensive tests for flexbox layouts to ensure they continue
 * to work correctly, especially the examples/flexbox-demo.ts
 */

import {expect, test} from "@b9g/libuild/test";

import {TermDOM} from "../src/index.ts";
import {MockProcess, nextFrame} from "./test-utils";

test("flexbox-demo layout renders correctly", async () => {
	const terminal = new MockProcess({cols: 80, rows: 24});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	// Recreate the flexbox-demo layout
	const mainContainer = document.createElement("div");
	mainContainer.style.display = "flex";
	mainContainer.style.flexDirection = "column";
	mainContainer.style.padding = "1px 2px";
	mainContainer.style.backgroundColor = "darkblue";
	document.body.appendChild(mainContainer);

	// Header
	const header = document.createElement("div");
	header.style.display = "flex";
	header.style.flexDirection = "row";
	header.style.justifyContent = "space-between";
	header.style.backgroundColor = "magenta";
	header.style.padding = "1px 1px 1px 1px";
	mainContainer.appendChild(header);

	const headerTitle = document.createElement("span");
	headerTitle.textContent = "🚀 TTY Flexbox Demo";
	headerTitle.style.color = "white";
	header.appendChild(headerTitle);

	const headerSubtitle = document.createElement("span");
	headerSubtitle.textContent = "Terminal Object Model";
	headerSubtitle.style.textAlign = "right";
	headerSubtitle.style.color = "white";
	header.appendChild(headerSubtitle);

	// Content area
	const contentArea = document.createElement("div");
	contentArea.style.display = "flex";
	contentArea.style.flexDirection = "row";
	contentArea.style.padding = "1px 0 0";
	mainContainer.appendChild(contentArea);

	// Sidebar
	const sidebar = document.createElement("div");
	sidebar.style.display = "flex";
	sidebar.style.flexDirection = "column";
	sidebar.style.backgroundColor = "darkgreen";
	sidebar.style.padding = "1px";
	sidebar.style.flexShrink = "0";
	contentArea.appendChild(sidebar);

	const sidebarTitle = document.createElement("span");
	sidebarTitle.textContent = "📋 Navigation";
	sidebarTitle.style.color = "white";
	sidebarTitle.style.textAlign = "center";
	sidebarTitle.style.whiteSpace = "nowrap";
	sidebar.appendChild(sidebarTitle);

	const menuItems = ["• Home", "• About", "• Services", "• Contact"];
	for (const item of menuItems) {
		const menuItem = document.createElement("span");
		menuItem.textContent = item;
		menuItem.style.color = "white";
		menuItem.style.padding = "0px 1px 0px 1px";
		sidebar.appendChild(menuItem);
	}

	// Main content
	const mainContent = document.createElement("div");
	mainContent.style.display = "flex";
	mainContent.style.flexDirection = "column";
	mainContent.style.backgroundColor = "darkgray";
	mainContent.style.padding = "1px 2px 1px 2px";
	contentArea.appendChild(mainContent);

	const contentTitle = document.createElement("span");
	contentTitle.textContent = "📄 Main Content Area";
	contentTitle.style.color = "white";
	contentTitle.style.textAlign = "center";
	mainContent.appendChild(contentTitle);

	const contentText = document.createElement("span");
	contentText.textContent =
		"This demonstrates flexbox layout with nested containers. The layout automatically adjusts based on flexDirection properties: column for vertical stacking, row for horizontal arrangement.";
	contentText.style.color = "white";
	mainContent.appendChild(contentText);

	// Feature cards
	const featuresContainer = document.createElement("div");
	featuresContainer.style.display = "flex";
	featuresContainer.style.flexDirection = "row";
	featuresContainer.style.padding = "1px 0px 0px 0px";
	mainContent.appendChild(featuresContainer);

	const features = [
		{title: "🎨 Styling", desc: "Rich terminal colors and formatting"},
		{title: "📐 Layout", desc: "Flexbox-based positioning system"},
		{title: "⚡ Performance", desc: "Efficient ScreenBuffer rendering"},
	];

	for (const feature of features) {
		const featureCard = document.createElement("div");
		featureCard.style.display = "flex";
		featureCard.style.flexDirection = "column";
		featureCard.style.backgroundColor = "darkcyan";
		featureCard.style.padding = "1px 1px 1px 1px";
		featureCard.style.flex = "1";
		featuresContainer.appendChild(featureCard);

		const featureTitle = document.createElement("span");
		featureTitle.textContent = feature.title;
		featureTitle.style.color = "white";
		featureTitle.style.textAlign = "center";
		featureCard.appendChild(featureTitle);

		const featureDesc = document.createElement("span");
		featureDesc.textContent = feature.desc;
		featureDesc.style.color = "white";
		featureDesc.style.textAlign = "center";
		featureCard.appendChild(featureDesc);
	}

	// Footer
	const footer = document.createElement("div");
	footer.style.display = "flex";
	footer.style.flexDirection = "row-reverse";
	footer.style.backgroundColor = "darkred";
	footer.style.padding = "1px 2px 1px 2px";
	mainContainer.appendChild(footer);

	const footerText = document.createElement("span");
	footerText.textContent = "© 2024 Terminal Object Model";
	footerText.style.color = "white";
	footer.appendChild(footerText);

	const footerVersion = document.createElement("span");
	footerVersion.textContent = "v1.0.0";
	footerVersion.style.color = "white";
	footer.appendChild(footerVersion);

	await nextFrame(dom);

	// Test content expectations
	const visibleText = terminal.getVisibleText();
	expect(visibleText).toContain("🚀 TTY Flexbox Demo");
	expect(visibleText).toContain("Terminal Object Model");
	expect(visibleText).toContain("📋 Navigation");
	expect(visibleText).toContain("• Home");
	expect(visibleText).toContain("• About");
	expect(visibleText).toContain("• Services");
	expect(visibleText).toContain("• Contact");
	expect(visibleText).toContain("📄 Main Content Area");
	expect(visibleText).toContain("Rich terminal");
	expect(visibleText).toContain("Flexbox-based");
	expect(visibleText).toContain("Efficient");
	expect(visibleText).toContain("© 2024 Terminal Object Model");
	expect(visibleText).toContain("v1.0.0");

	// Test width constraint
	const lines = visibleText.split("\n");
	for (const line of lines) {
		expect(line.length).toBeLessThanOrEqual(80);
	}

	expect(terminal.getStaticANSI()).toMatchSnapshot();

	dom.dispose();
});

test("nested flexbox containers", async () => {
	const terminal = new MockProcess({cols: 60, rows: 20});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	// Create nested flex containers
	const outer = document.createElement("div");
	outer.style.display = "flex";
	outer.style.flexDirection = "column";
	outer.style.backgroundColor = "blue";
	outer.style.padding = "1px";
	document.body.appendChild(outer);

	const row1 = document.createElement("div");
	row1.style.display = "flex";
	row1.style.flexDirection = "row";
	outer.appendChild(row1);

	const box1 = document.createElement("span");
	box1.textContent = "Box 1";
	box1.style.backgroundColor = "red";
	box1.style.color = "white";
	box1.style.padding = "1px";
	row1.appendChild(box1);

	const box2 = document.createElement("span");
	box2.textContent = "Box 2";
	box2.style.backgroundColor = "green";
	box2.style.color = "white";
	box2.style.padding = "1px";
	row1.appendChild(box2);

	const row2 = document.createElement("div");
	row2.style.display = "flex";
	row2.style.flexDirection = "row";
	row2.style.justifyContent = "space-between";
	outer.appendChild(row2);

	const box3 = document.createElement("span");
	box3.textContent = "Left";
	box3.style.backgroundColor = "cyan";
	box3.style.color = "black";
	row2.appendChild(box3);

	const box4 = document.createElement("span");
	box4.textContent = "Right";
	box4.style.backgroundColor = "magenta";
	box4.style.color = "white";
	row2.appendChild(box4);

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();
	expect(visibleText).toContain("Box 1");
	expect(visibleText).toContain("Box 2");
	expect(visibleText).toContain("Left");
	expect(visibleText).toContain("Right");

	expect(terminal.getStaticANSI()).toMatchSnapshot();

	dom.dispose();
});

test("flexbox with flex-grow", async () => {
	const terminal = new MockProcess({cols: 80, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const container = document.createElement("div");
	container.style.display = "flex";
	container.style.flexDirection = "row";
	container.style.backgroundColor = "darkblue";
	document.body.appendChild(container);

	const item1 = document.createElement("div");
	item1.textContent = "Fixed";
	item1.style.backgroundColor = "red";
	item1.style.color = "white";
	item1.style.padding = "1px";
	container.appendChild(item1);

	const item2 = document.createElement("div");
	item2.textContent = "This item grows to fill available space";
	item2.style.backgroundColor = "green";
	item2.style.color = "white";
	item2.style.flex = "1 1 auto";
	item2.style.padding = "1px";
	container.appendChild(item2);

	const item3 = document.createElement("div");
	item3.textContent = "Fixed";
	item3.style.backgroundColor = "blue";
	item3.style.color = "white";
	item3.style.padding = "1px";
	container.appendChild(item3);

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();
	expect(visibleText).toContain("Fixed");
	expect(visibleText).toContain("This item grows to fill available space");

	expect(terminal.getStaticANSI()).toMatchSnapshot();

	dom.dispose();
});

test("flexbox with align-items and justify-content", async () => {
	const terminal = new MockProcess({cols: 60, rows: 15});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	// Center alignment test
	const centerContainer = document.createElement("div");
	centerContainer.style.display = "flex";
	centerContainer.style.height = "5";
	centerContainer.style.alignItems = "center";
	centerContainer.style.justifyContent = "center";
	centerContainer.style.backgroundColor = "darkgray";
	document.body.appendChild(centerContainer);

	const centerText = document.createElement("span");
	centerText.textContent = "Centered";
	centerText.style.backgroundColor = "yellow";
	centerText.style.color = "black";
	centerContainer.appendChild(centerText);

	// Space-around test
	const spaceContainer = document.createElement("div");
	spaceContainer.style.display = "flex";
	spaceContainer.style.justifyContent = "space-around";
	spaceContainer.style.backgroundColor = "darkgreen";
	spaceContainer.style.marginTop = "1px";
	document.body.appendChild(spaceContainer);

	for (let i = 1; i <= 3; i++) {
		const item = document.createElement("span");
		item.textContent = `Item ${i}`;
		item.style.backgroundColor = "white";
		item.style.color = "black";
		item.style.padding = "0 1px";
		spaceContainer.appendChild(item);
	}

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();
	expect(visibleText).toContain("Centered");
	expect(visibleText).toContain("Item 1");
	expect(visibleText).toContain("Item 2");
	expect(visibleText).toContain("Item 3");

	expect(terminal.getStaticANSI()).toMatchSnapshot();

	dom.dispose();
});

test("flexbox wrapping behavior", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const container = document.createElement("div");
	container.style.display = "flex";
	container.style.flexWrap = "wrap";
	container.style.backgroundColor = "navy";
	document.body.appendChild(container);

	const items = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
	for (const text of items) {
		const item = document.createElement("span");
		item.textContent = text;
		item.style.backgroundColor = "lightblue";
		item.style.color = "black";
		item.style.padding = "0 1px";
		item.style.margin = "1px";
		container.appendChild(item);
	}

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();
	for (const item of items) {
		expect(visibleText).toContain(item);
	}

	// Test width constraint
	const lines = visibleText.split("\n");
	for (const line of lines) {
		expect(line.length).toBeLessThanOrEqual(40);
	}

	expect(terminal.getStaticANSI()).toMatchSnapshot();

	dom.dispose();
});

test("flexbox column with mixed content", async () => {
	const terminal = new MockProcess({cols: 50, rows: 20});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const container = document.createElement("div");
	container.style.display = "flex";
	container.style.flexDirection = "column";
	container.style.backgroundColor = "darkslategray";
	container.style.padding = "1px";
	document.body.appendChild(container);

	// Header with emoji
	const header = document.createElement("div");
	header.textContent = "📊 Dashboard";
	header.style.backgroundColor = "teal";
	header.style.color = "white";
	header.style.padding = "1px";
	header.style.textAlign = "center";
	container.appendChild(header);

	// Stats row
	const statsRow = document.createElement("div");
	statsRow.style.display = "flex";
	statsRow.style.flexDirection = "row";
	statsRow.style.justifyContent = "space-between";
	statsRow.style.margin = "1px 0";
	container.appendChild(statsRow);

	const stats = [
		{label: "Users", value: "1,234"},
		{label: "Revenue", value: "$5,678"},
		{label: "Growth", value: "+12%"},
	];

	for (const stat of stats) {
		const statBox = document.createElement("div");
		statBox.style.display = "flex";
		statBox.style.flexDirection = "column";
		statBox.style.backgroundColor = "darkgreen";
		statBox.style.padding = "1px";
		statBox.style.flex = "1";
		statBox.style.margin = "0 1px";
		statBox.style.textAlign = "center";
		statsRow.appendChild(statBox);

		const label = document.createElement("span");
		label.textContent = stat.label;
		label.style.color = "lightgray";
		statBox.appendChild(label);

		const value = document.createElement("span");
		value.textContent = stat.value;
		value.style.color = "white";
		value.style.fontWeight = "bold";
		statBox.appendChild(value);
	}

	// Content area
	const content = document.createElement("div");
	content.textContent =
		"Welcome to the dashboard! Here you can monitor all your key metrics.";
	content.style.backgroundColor = "dimgray";
	content.style.color = "white";
	content.style.padding = "2px";
	content.style.flex = "1";
	container.appendChild(content);

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();
	expect(visibleText).toContain("📊 Dashboard");
	expect(visibleText).toContain("Users");
	expect(visibleText).toContain("1,234");
	expect(visibleText).toContain("Revenue");
	expect(visibleText).toContain("$5,678");
	expect(visibleText).toContain("Growth");
	expect(visibleText).toContain("+12%");
	expect(visibleText).toContain("Welcome to the dashboard");

	expect(terminal.getStaticANSI()).toMatchSnapshot();

	dom.dispose();
});

test("flexbox column children should have different Y positions", async () => {
	const terminal = new MockProcess({cols: 20, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	// Create tight constraints that trigger the bug
	const outerContainer = document.createElement("div");
	outerContainer.style.display = "flex";
	outerContainer.style.flexDirection = "column";
	outerContainer.style.height = "8px";
	outerContainer.style.padding = "1px";
	document.body.appendChild(outerContainer);

	// Add header to consume space
	const header = document.createElement("div");
	header.textContent = "Header";
	header.style.padding = "1px";
	outerContainer.appendChild(header);

	// Create row container
	const rowContainer = document.createElement("div");
	rowContainer.style.display = "flex";
	rowContainer.style.flexDirection = "row";
	rowContainer.style.flex = "1";
	outerContainer.appendChild(rowContainer);

	// Create the problematic flexbox column card
	const card = document.createElement("div");
	card.style.display = "flex";
	card.style.flexDirection = "column";
	card.style.flex = "1";
	card.style.padding = "1px";
	rowContainer.appendChild(card);

	const title = document.createElement("span");
	title.textContent = "Title";
	title.style.textAlign = "center";
	title.style.flexShrink = "0";
	card.appendChild(title);

	const description = document.createElement("span");
	description.textContent = "Description";
	description.style.textAlign = "center";
	description.style.flexShrink = "0";
	card.appendChild(description);

	await nextFrame(dom);

	// Test the bug: title and description should have different Y positions
	const titleRect = title.getBoundingClientRect();
	const descRect = description.getBoundingClientRect();

	// Debug info: In flex column, title and description should be at different Y positions
	// Currently both are at Y=5, which suggests they're positioned horizontally instead of vertically

	// The main assertion: title and description should NOT be at same Y position
	expect(titleRect.y).not.toBe(descRect.y);

	// Description should be positioned after title
	expect(descRect.y).toBeGreaterThan(titleRect.y);

	// There should be no gap larger than title height between them
	expect(descRect.y).toBeLessThanOrEqual(titleRect.y + titleRect.height);

	dom.dispose();
});

test("flexbox two columns: fixed width + flexible width with text wrapping", async () => {
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	// Create flex row container
	const container = document.createElement("div");
	container.style.display = "flex";
	container.style.flexDirection = "row";
	container.style.width = "38px"; // Slightly less than terminal width for padding
	container.style.height = "8px";
	container.style.padding = "1px";
	document.body.appendChild(container);

	// Fixed width column
	const fixedColumn = document.createElement("div");
	fixedColumn.style.width = "10px";
	fixedColumn.style.flexShrink = "0"; // Should not shrink
	fixedColumn.style.backgroundColor = "red";
	fixedColumn.textContent = "Fixed";
	container.appendChild(fixedColumn);

	// Flexible column with lots of text
	const flexColumn = document.createElement("div");
	flexColumn.style.flex = "1"; // Should take remaining space
	flexColumn.style.flexShrink = "0"; // NO shrinking - this should cause overflow
	flexColumn.style.backgroundColor = "blue";
	flexColumn.textContent =
		"This is a long text that should wrap within the remaining space after the fixed column takes its 10px width";
	container.appendChild(flexColumn);

	await nextFrame(dom);

	const visibleText = terminal.getVisibleText();
	const fixedRect = fixedColumn.getBoundingClientRect();
	const flexRect = flexColumn.getBoundingClientRect();

	// Fixed column should be exactly 10px wide
	expect(fixedRect.width).toBe(10);

	// Flex column should start after fixed column
	expect(flexRect.x).toBe(fixedRect.x + fixedRect.width);

	// Text should be present
	expect(visibleText).toContain("Fixed");
	expect(visibleText).toContain("This is a long text");

	dom.dispose();
});

test("an inline-block flex item does not swallow the next item's content into its measurement", async () => {
	// An inline-block flex item is its own inline-run head. Collecting its
	// leaves ends with a nextSibling() "skip children" step -- and since the
	// item is also the walker's root, the walker used to escape the item and
	// pull the NEXT flex item's text into this one's break result. The item
	// then measured itself as wide as both ("[x]" + "Buy milk" = 11 cells),
	// pushing every later sibling that far right on the main axis.
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;

	const row = document.createElement("div");
	row.style.display = "flex";
	row.style.flexDirection = "row";
	(row.style as any).gap = "1ch";
	const box = document.createElement("span");
	box.style.display = "inline-block";
	box.textContent = "[x]";
	const label = document.createElement("label");
	label.textContent = "Buy milk";
	row.append(box, label);
	document.body.appendChild(row);
	await nextFrame(dom);

	expect(box.getBoundingClientRect().width).toBe(3);
	// 3 cells of box + 1 cell of gap.
	expect(label.getBoundingClientRect().x).toBe(4);
	expect(terminal.getPlainText()).toContain("[x] Buy milk");

	dom.dispose();
});

test("order lays flex items out in order-modified document order", async () => {
	// The stable sort: explicit values position around the default 0, and
	// equal values keep document order.
	const terminal = new MockProcess({cols: 40, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display: flex; flex-direction: row; gap: 1ch\">" +
		"<span style=\"order: 1\">last</span><span>mid1</span>" +
		"<span style=\"order: -1\">first</span><span>mid2</span></div>";
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe(
		"first mid1 mid2 last",
	);
	dom.dispose();
});

test("order is inert outside a flex formatting context", async () => {
	// Browsers ignore order on block-level children even though this
	// engine models block layout with flex nodes.
	const terminal = new MockProcess({cols: 40, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `
		<div>
			<div style="order: 1">alpha</div>
			<div style="order: -1">beta</div>
		</div>`;
	await nextFrame(dom);
	const rows = terminal.getPlainText().split("\n");
	expect(rows[0].trimEnd()).toBe("alpha");
	expect(rows[1].trimEnd()).toBe("beta");
	dom.dispose();
});

test("a runtime order change reorders live flex items", async () => {
	// TodoMVC's editing row: the destroy button precedes the editor in
	// the DOM but orders after it while editing, so the editor takes the
	// label's visual slot.
	const terminal = new MockProcess({cols: 40, rows: 4});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `
		<style>.row { display: flex; flex-direction: row; gap: 1ch }
		       .row.flipped .b { order: 1 }</style>
		<div class="row"><span class="b">bee</span><span>ay</span></div>`;
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("bee ay");

	dom.document.querySelector(".row")!.classList.add("flipped");
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("ay bee");

	dom.document.querySelector(".row")!.classList.remove("flipped");
	await nextFrame(dom);
	expect(terminal.getPlainText().split("\n")[0].trimEnd()).toBe("bee ay");
	dom.dispose();
});

test("text between flex items forms its own anonymous item", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<p style=\"display: flex\">text <input> more</p>";

	await nextFrame(dom);

	// The text's item used to measure the following <input> into itself -- a
	// 21-cell item for five cells of text -- which pushed " more" clean off a
	// line with room to spare for all three.
	const output = terminal.getPlainText();
	expect(output).toContain("text");
	expect(output).toContain("more");

	dom.dispose();
});

test("a flex item's width applies even when it is an inline box", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div style=\"display: flex\"><span style=\"width: 30ch\">aaaa</span><span style=\"width: 30ch\">bbbb</span></div>";

	await nextFrame(dom);

	// Flex items are getBlockifiedDisplay (css-display-3 §2.7), so `width` is theirs to
	// keep; treating them as pure inlines let the measure answer with the text
	// size instead. 30 + 30 in 40 columns shrinks to 20 and 20.
	const [first, second] = [...dom.document.querySelectorAll("span")].map((el) =>
		el.getBoundingClientRect(),
	);
	expect(first.width).toBe(20);
	expect(second.width).toBe(20);
	expect(second.x).toBe(20);

	dom.dispose();
});

test("flex-shrink: 0 keeps an item at its width while the rest give way", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div style=\"display: flex\"><div style=\"width: 30ch; flex-shrink: 0\">aaaa</div><div style=\"width: 30ch\">bbbb</div></div>";

	await nextFrame(dom);

	const [first, second] = [...dom.document.querySelectorAll("div div")].map(
		(el) => el.getBoundingClientRect(),
	);
	expect(first.width).toBe(30);
	expect(second.width).toBe(10);

	dom.dispose();
});

test("an inline element that becomes a flex item keeps its padding", async () => {
	// A flex item is getBlockifiedDisplay (css-display-3 §2.7): `display: inline` on a
	// flex container's child computes to block-level and carries its box model
	// like any block. The engine used to clear the inline element's padding,
	// so `.row{display:flex} .row span{padding:0 2ch}` collapsed to no gap --
	// the reason examples/form.ts had to use block <div> labels.
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const style = document.createElement("style");
	style.textContent = `.row{display:flex;flex-direction:row}
.row span{padding:0 2ch}`;
	document.head.appendChild(style);
	document.body.innerHTML = "<div class=\"row\"><span id=\"s\">LBL</span><span>val</span></div>";
	await nextFrame(dom);

	// 3 cells of text plus 2ch padding on each side = 7 cells wide.
	const rect = document.getElementById("s")!.getBoundingClientRect();
	expect(rect.width).toBe(7);

	// And the padding shows as a real gap before the sibling, not "LBLval".
	const firstRow = terminal.getPlainText().split("\n")[0];
	expect(firstRow).toContain("LBL    val");

	dom.dispose();
});

test("a getBlockifiedDisplay inline flex item offsets its content by padding", async () => {
	// The getBlockifiedDisplay inline flex item reserves its padding in its box, and its
	// content must sit inside that padding, not at the border edge. The box was
	// reserved but the text painted at the corner -- horizontally ("LBL" flush
	// left inside a padded box) and vertically (padding-top ignored).
	const terminal = new MockProcess({cols: 30, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const style = document.createElement("style");
	style.textContent = `.row{display:flex;flex-direction:row}
.pad{padding:2ch}`;
	document.head.appendChild(style);
	document.body.innerHTML = "<div class=\"row\"><span class=\"pad\">Z</span></div>";
	await nextFrame(dom);

	// 2ch padding on every side: the "Z" lands at row 2, column 2, not (0,0).
	const rows = terminal.getPlainText().split("\n");
	expect(rows[0]).not.toContain("Z");
	expect(rows[2]?.[2]).toBe("Z");

	dom.dispose();
});

test("the flex shorthand in a stylesheet expands: flex 1 grows", async () => {
	// css-flexbox-1 §7.1.1: `flex: 1` means 1 1 0% -- the everyday grow-to-fill
	// declaration. It must work from a stylesheet, not only element.style.
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = "<style>.grow { flex: 1; }</style>";
	dom.document.body.innerHTML =
		"<div style=\"display:flex;width:40ch\">" +
		"<span>x</span><div id=\"g\" class=\"grow\">y</div></div>";
	await nextFrame(dom);

	const g = dom.document.getElementById("g")!;
	expect(g.getBoundingClientRect().width).toBe(39);
	dom.dispose();
});

test("flex: none from a stylesheet pins the item", async () => {
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.head.innerHTML = "<style>.pin { flex: none; width: 10ch; }</style>";
	dom.document.body.innerHTML =
		"<div style=\"display:flex;width:20ch\">" +
		"<div id=\"p\" class=\"pin\">abc</div><div style=\"width:30ch\">overflow</div></div>";
	await nextFrame(dom);

	// flex: none = 0 0 auto -- the item neither grows nor shrinks.
	expect(dom.document.getElementById("p")!.getBoundingClientRect().width).toBe(
		10,
	);
	dom.dispose();
});

test("whitespace-only text between flex items is not an item", async () => {
	// css-flexbox-1 §4: an anonymous flex item containing only collapsible
	// white space is not rendered. Multi-line markup is the normal way to
	// write flex rows; the indentation must not become phantom items that
	// eat gap and justify-content space.
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `<div style="display:flex;gap:2ch">
		<div id="a">A</div>
		<div id="b">B</div>
	</div><div style="display:flex;justify-content:space-between;width:20ch">
		<div id="c">C</div>
		<div id="d">D</div>
	</div>`;
	await nextFrame(dom);

	const rect = (id: string) =>
		dom.document.getElementById(id)!.getBoundingClientRect();
	expect(rect("a").left).toBe(0);
	expect(rect("b").left).toBe(3); // A(1) + gap(2)
	expect(rect("c").left).toBe(0);
	expect(rect("d").left).toBe(19); // flushed to the far edge
	dom.dispose();
});

test("whitespace next to inline flex items is not an item either", async () => {
	// Every element child of a flex container is an item of its own, so an
	// inline sibling does not lend the whitespace run content: browsers
	// drop the run whatever flanks it. A masthead written as multi-line
	// markup must justify its spans to the edges.
	const terminal = new MockProcess({cols: 40, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = `<div style="display:flex;justify-content:space-between;width:20ch">
		<span id="l">brand</span>
		<span id="r">nav</span>
	</div>`;
	await nextFrame(dom);

	const rect = (id: string) =>
		dom.document.getElementById(id)!.getBoundingClientRect();
	expect(rect("l").left).toBe(0);
	expect(rect("r").left).toBe(17); // flushed: 20 - "nav".length
	dom.dispose();
});

test("a flex container takes the alignment keywords css-align-3 names", async () => {
	// css-align-3 §4/§6: `start`/`end` and their writing-mode-relative and
	// physical spellings are the same alignments `flex-start`/`flex-end` name
	// on a flex container in a left-to-right row. A grid container and
	// align-self already read them; a flex container has to read them too.
	const terminal = new MockProcess({cols: 40, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex;align-items:start;width:20ch;height:5px\">" +
		"<div id=\"s\">a</div></div>" +
		"<div style=\"display:flex;align-items:end;width:20ch;height:5px\">" +
		"<div id=\"e\">a</div></div>" +
		"<div style=\"display:flex;justify-content:end;width:20ch\">" +
		"<div id=\"j\">ab</div></div>" +
		"<div style=\"display:flex;justify-content:right;width:20ch\">" +
		"<div id=\"r\">ab</div></div>";
	await nextFrame(dom);

	const rect = (id: string) =>
		dom.document.getElementById(id)!.getBoundingClientRect();
	// start is flex-start, not the stretch an unread keyword falls back to:
	// the item keeps its own one-row height at the top of a five-row line.
	expect(rect("s").height).toBe(1);
	expect(rect("s").top).toBe(0);
	// end is flex-end: the last of the second container's five rows.
	expect(rect("e").height).toBe(1);
	expect(rect("e").top).toBe(9); // five rows above it, then four

	// end and right both flush the two-cell item against the far edge.
	expect(rect("j").left).toBe(18);
	expect(rect("r").left).toBe(18);
	dom.dispose();
});

test("white-space: pre keeps whitespace items, per spec", async () => {
	// The suppression correctly spares this item (pre is not collapsible),
	// but a pre-existing quirk measures whitespace-only runs at zero width,
	// so the preserved spaces occupy no cells. The ITEM part of §4 is
	// honored; the measurement is a separate bug.
	// Non-collapsible white space DOES generate an anonymous item.
	const terminal = new MockProcess({cols: 40, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML = "<div style=\"display:flex;white-space:pre\"><div id=\"a\">A</div>  <div id=\"b\">B</div></div>";
	await nextFrame(dom);
	expect(dom.document.getElementById("b")!.getBoundingClientRect().left).toBe(
		3, // A(1) + two preserved spaces
	);
	dom.dispose();
});

test("children of a display: contents element are the flex container's items", async () => {
	const terminal = new MockProcess({rows: 6, cols: 40});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML = `
		<div style="display: flex; gap: 1ch">
			<div style="display: contents"><span style="order: 1">A</span><span>B</span></div>
			<span>C</span>
		</div>
		<div style="display: flex; gap: 1ch">
			<div style="display: contents"><input type="checkbox"><button style="order: 1">x</button></div>
			<input type="text" value="edit" style="width: auto">
		</div>
	`;
	await nextFrame(dom);
	const lines = terminal.getPlainText().split("\n").map((l) => l.trimEnd());
	expect(lines[0]).toBe("B C A");
	expect(lines[1]).toBe("[ ] edit [ x ]");
	dom.dispose();
});

test("an inline flex or grid item is a block container, not split around its blocks", async () => {
	const cases: Array<[string, string[]]> = [
		[
			"<div style='display:flex;gap:1ch'><span>ab<div>cd</div>ef</span><b>g</b></div>",
			["ab g", "cd", "ef"],
		],
		[
			"<div style='display:flex;gap:1ch'><span style='padding-left:1ch'>hi<div>yo</div></span><b>g</b></div>",
			[" hi g", " yo"],
		],
		[
			"<div style='display:grid;grid-template-columns:4ch 4ch'><span>ab<div>cd</div>ef</span><b>g</b></div>",
			["ab  g", "cd", "ef"],
		],
	];
	for (const [html, expected] of cases) {
		const terminal = new MockProcess({cols: 20, rows: 8});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML = html;
		await nextFrame(dom);
		const lines = terminal.getVisibleText()
			.split("\n")
			.map((line: string) => line.trimEnd())
			.filter(Boolean);
		expect(lines).toEqual(expected);
		dom.dispose();
	}
});

test("text in an inline flex item is where its range says it is", async () => {
	const terminal = new MockProcess({cols: 30, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style='display:flex'><div id='item' style='display:inline'>" +
		"<div style='display:inline-block'>t000</div>t001</div></div>";
	await nextFrame(dom);
	const text = dom.document.getElementById("item")!.lastChild!;
	const range = dom.document.createRange();
	range.selectNodeContents(text);
	expect(range.getBoundingClientRect().left).toBe(4);
	expect(terminal.getVisibleText().split("\n")[0].indexOf("t001")).toBe(4);
	dom.dispose();
});

test("a padded inline flex item's text is inside its padding, painted and measured", async () => {
	const terminal = new MockProcess({cols: 20, rows: 6});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style='display:flex;flex-direction:column'>" +
		"<em id='item' style='padding:1em 1ch'>t000</em></div>";
	await nextFrame(dom);
	const range = dom.document.createRange();
	range.selectNodeContents(dom.document.getElementById("item")!.firstChild!);
	const rect = range.getBoundingClientRect();
	expect([rect.left, rect.top]).toEqual([1, 1]);
	expect(terminal.getVisibleText().split("\n")[1].indexOf("t000")).toBe(1);
	dom.dispose();
});

test("an inline-flex box sits on its line and lays its children out in a row", () => {
	const rows = (body: string): string[] => {
		const dom =
			new TermDOM({html: `<!DOCTYPE html><html><body>${body}</body></html>`});
		return dom.renderANSI()
			.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
			.split("\n")
			.map((line) => line.trimEnd())
			.filter((line) => line.length > 0);
	};
	expect(rows("a<span style=\"display:inline-flex\"><b>X</b><b>Y</b></span>b"))
		.toEqual(["aXYb"]);
	// A flex item's own inline-flex is a flex container too, as an icon
	// button in a toolbar is: its brackets and label stay on one row.
	expect(
		rows(
			"<div style=\"display:flex\"><button style=\"" +
				"display:inline-flex;align-items:center;height:48px\">" +
				"<span>Search</span></button></div>",
		).join("\n"),
	).toContain("[Search]");
});

test("an inline-flex box's inline children are flex items", () => {
	const rows = (body: string): string[] => {
		const dom =
			new TermDOM({html: `<!DOCTYPE html><html><body>${body}</body></html>`});
		return dom.renderANSI()
			.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
			.split("\n")
			.map((line) => line.trimEnd())
			.filter((line) => line.length > 0);
	};
	// One that grows takes the room, and pushes the next to the far edge.
	expect(
		rows(
			"<span style=\"display:inline-flex;width:20ch\">" +
			"<span style=\"flex:1\">a</span><span>b</span></span>|",
		),
	).toEqual(["a                  b|"]);
	// One that may shrink is cut to the room it is given, and does not
	// paint over what follows it. This is a truncated commit title beside
	// its hash.
	const title =
		"ci: stage releases on npm instead of publishing directly from CI";
	const truncated =
		"min-width:1ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
	expect(
		rows(
			"<div style=\"display:flex;width:40ch\">" +
			"<div style=\"display:inline-flex;min-width:0;max-width:100%\">" +
			`<span style="${truncated}">${title}</span></div>` +
			"<span style=\"flex-shrink:0\">a26f854</span></div>",
		),
	).toEqual(["ci: stage releases on npm instea\u2026a26f854"]);
	expect(
		rows(
			"<span style=\"display:inline-flex;width:20ch\">" +
			`<span style="${truncated}">${title}</span><span>END</span></span>`,
		),
	).toEqual(["ci: stage releas\u2026END"]);
	// Text between the items is an item of its own, without the spaces at
	// its ends.
	expect(rows("x <span style=\"display:inline-flex\">a <b>b</b> c</span> y"))
		.toEqual(["x abc y"]);
});

test("a fit-content flex container is as wide as its growing items' content, not their zero bases", () => {
	// flex: 1 is a basis of 0, so a container fitting the bases came out
	// as wide as its padding and squeezed every label to nothing. It fits
	// their content, then shares its width evenly, whatever the room it has.
	// The expected boxes are Chromium's.
	const measure = (
		parentWidth: string,
		item = "min-width: 0; overflow: hidden",
	): {width: number; text: string} => {
		const dom = new TermDOM({
			html:
				"<!DOCTYPE html><html><head><style>" +
				".row { display: flex; width: fit-content }" +
				`.row span { flex: 1; ${item} }` +
				"</style></head><body>" +
				`<div style="width: ${parentWidth}"><div class="row">` +
				"<span>Search</span><span>Duck</span></div></div></body></html>",
		});
		const text = dom.renderANSI().replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
		const row = dom.document.querySelector(".row")!;
		return {width: row.getBoundingClientRect().width, text: text.trim()};
	};
	const roomy = measure("40ch");
	expect(roomy.width).toBe(10);
	expect(roomy.text).toBe("SearcDuck");
	expect(measure("6ch").width).toBe(10);
	expect(measure("40ch", "").text).toBe("SearchDuck");
});

// The boxes of every element with an id, as "x y width height".
async function boxes(html: string): Promise<Record<string, string>> {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 60, rows: 24}).transport,
	});
	dom.document.body.innerHTML = html;
	await nextFrame(dom);
	const found: Record<string, string> = {};
	for (const element of dom.document.querySelectorAll("[id]")) {
		const {x, y, width, height} = element.getBoundingClientRect();
		found[element.id] = `${x} ${y} ${width} ${height}`;
	}
	dom.dispose();
	return found;
}

// The expected boxes in the tests below are Chromium's.
test("items share a row by their full content, not by what fits in it", async () => {
	const words = (count: number): string => "word ".repeat(count);
	expect(
		await boxes(
			"<div style=\"display: flex; width: 40ch\">" +
			`<div id="a">${words(20)}</div><div id="b">${words(6)}</div></div>` +
			"<div style=\"display: flex; width: 40ch\">" +
			`<div id="c" style="flex: none">${words(12)}</div>` +
			"<div id=\"d\">x</div></div>",
		),
	).toEqual({a: "0 0 31 4", b: "31 0 9 4", c: "0 4 59 1", d: "59 4 1 1"});
});

test("a line break stays in the flex item its text is in", async () => {
	expect(
		await boxes(
			"<div id=\"row\" style=\"display: flex\">one<br>two three<b id=\"a\">x</b></div>" +
			"<div id=\"column\" style=\"display: flex; flex-direction: column\">" +
			"one<br>two<b id=\"b\">x</b></div>",
		),
	).toEqual({row: "0 0 60 2", a: "9 0 1 2", column: "0 2 60 3", b: "0 4 60 1"});
});

test("a row's min-content and max-content widths follow its items' flex", async () => {
	const width = async (
		keyword: string,
		flex: string,
		text: string,
	): Promise<number> => {
		const {row} = await boxes(
			`<div id="row" style="display: flex; width: ${keyword}">` +
			`<div style="flex: ${flex}">${text}</div></div>`,
		);
		return Number(row.split(" ")[2]);
	};
	const hidden = "; overflow: hidden";
	for (const [flex, least, most] of [
		["none", 3, 6],
		["0 0 5ch", 5, 5],
		["0 1 5ch", 3, 5],
		["0 0 1ch", 3, 3],
		[`0 0 1ch${hidden}`, 1, 1],
		[`0 1 1ch${hidden}`, 1, 1],
		["1 0 5ch", 5, 6],
		["1 1 5ch", 3, 6],
		["1 1 0px", 3, 6],
		["0 1 20ch", 3, 6],
		["0 0 20ch", 20, 20],
		["0 1 1ch; width: 4ch", 3, 3],
	] as const) {
		expect([flex, await width("min-content", flex, "aa bbb")])
			.toEqual([flex, least]);
		expect([flex, await width("max-content", flex, "aa bbb")])
			.toEqual([flex, most]);
	}
});

test("a row is no narrower than its content needs, but keeps its maximum", async () => {
	const label = "overflow: hidden; white-space: nowrap";
	expect(
		await boxes(
			"<div style=\"width: 6ch\"><div id=\"a\" style=\"display: inline-flex\">" +
			`<span style="${label}">Search Duck</span></div></div>` +
			"<div style=\"width: 30ch\">" +
			"<div id=\"b\" style=\"display: inline-flex; max-width: 8ch\">" +
			`<span id="c" style="${label}">Search Duck</span></div></div>`,
		),
	).toEqual({a: "0 0 11 1", b: "0 1 8 1", c: "0 1 8 1"});
});

test("a single line in a definite height centers in that height, though an item overflows it", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 40, rows: 12}).transport,
	});
	dom.document.body.innerHTML =
		"<div style=\"display: flex; align-items: center; height: 4px\">" +
		"<span id=\"icon\" style=\"display: flex\"></span>" +
		"<span style=\"display: block; height: 8px; width: 4ch\"></span>" +
		"<span id=\"short\" style=\"display: block; height: 2px; width: 4ch\"></span>" +
		"</div>";
	await nextFrame(dom);
	const top = (id: string): number =>
		dom.document.getElementById(id)!.getBoundingClientRect().top -
		dom.document.body.getBoundingClientRect().top;
	expect([top("icon"), top("short")]).toEqual([2, 1]);
	dom.dispose();
});

for (const display of ["inline", "inline-block", "block"]) {
	test(`a flex item with display: ${display} aligns its text by its own text-align`, async () => {
		const terminal = new MockProcess({cols: 50, rows: 3});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML =
			"<div style=\"display: flex; width: 40ch\">" +
			"<span style=\"flex: 1\">s</span>" +
			`<span id="date" style="display: ${display}; flex: none; ` +
			"width: 8ch; text-align: right\">19:28</span></div>";
		await nextFrame(dom);
		expect(terminal.getPlainText().split("\n")[0].indexOf("19:28")).toBe(35);
		const range = dom.document.createRange();
		range.selectNodeContents(dom.document.getElementById("date")!.firstChild!);
		expect(range.getBoundingClientRect().left).toBe(35);
		dom.dispose();
	});
}

// An icon button: an inline-flex anchor that centers what it holds.
test("a flex box sized to its content justifies within its own width", () => {
	const terminal = new MockProcess({cols: 80, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<a id=\"fit\" style=\"display: inline-flex; justify-content: center\">" +
		"<span id=\"icon\" style=\"display: block; width: 2px; height: 1px\">" +
		"</span><span>Search</span></a>" +
		"<div><a id=\"wide\" style=\"display: inline-flex; min-width: 12px; " +
		"justify-content: flex-end\"><span id=\"end\">ab</span></a></div>";
	const left = (id: string) =>
		document.getElementById(id)!.getBoundingClientRect().left;
	// Eight cells of content in eight cells: nothing to center in.
	expect(document.getElementById("fit")!.getBoundingClientRect().width)
		.toBe(8);
	expect(left("icon")).toBe(left("fit"));
	// Two cells of content in a minimum of twelve, at its end.
	expect(left("end") - left("wide")).toBe(10);
	dom.dispose();
});

test("a column flex box centers within a minimum height", () => {
	const terminal = new MockProcess({cols: 80, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	document.body.innerHTML =
		"<div id=\"box\" style=\"display: flex; flex-direction: column; " +
		"justify-content: center; min-height: 5px\"><div id=\"item\">x</div></div>";
	const top = (id: string) =>
		document.getElementById(id)!.getBoundingClientRect().top;
	expect(top("item") - top("box")).toBe(2);
	dom.dispose();
});

// Its margins are the item's, around the box, and were also counted into
// the box: a button a cell over its neighbor lost a cell of padding.
test("a flex item declared inline-block keeps its width whatever its margins", () => {
	const terminal = new MockProcess({cols: 80, rows: 10});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const rect = (margin: string) => {
		document.body.innerHTML =
			"<div style=\"display: flex\"><i>xx</i><span id=\"item\" " +
			"style=\"display: inline-block; padding: 0 1px; border: 1px solid; " +
			`margin: ${margin}">Go</span></div>`;
		const {left, top, width} = document.getElementById("item")!
			.getBoundingClientRect();
		return [left, top, width];
	};
	expect(rect("0")).toEqual([2, 0, 6]);
	expect(rect("0 0 0 -1px")).toEqual([1, 0, 6]);
	expect(rect("1px 3px 0 2px")).toEqual([4, 1, 6]);
	dom.dispose();
});

// A single line is as tall as its container came to, minimum included
// (css-flexbox-1 §9.4 step 8), so the items align within that.
async function minimumBox(
	style: string,
): Promise<{box: string; kid: string; rows: string[]; dispose(): void}> {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"position:relative;width:12px;min-height:5px\">" +
		`<div id="box" style="${style}">` +
		"<span id=\"kid\" style=\"display:block;width:2px;height:1px\">xx</span>" +
		"</div></div>";
	await nextFrame(dom);
	const rect = (id: string) => {
		const box = dom.document.getElementById(id)!.getBoundingClientRect();
		return `${box.x},${box.y} ${box.width}x${box.height}`;
	};
	return {
		box: rect("box"),
		kid: rect("kid"),
		rows: terminal.getPlainText().split("\n").slice(0, 2)
			.map((row) => row.trimEnd()),
		dispose: () => dom.dispose(),
	};
}

test("a flex box in flow centers its item within its min-height", async () => {
	const page = await minimumBox(
		"display:flex;min-height:3px;align-items:center;justify-content:center",
	);
	expect(page.box).toBe("0,0 12x3");
	expect(page.kid).toBe("5,1 2x1");
	expect(page.rows).toEqual(["", "     xx"]);
	page.dispose();
});

test("an absolutely positioned flex box centers its item within its minimums", async () => {
	const page = await minimumBox(
		"position:absolute;left:0;top:0;display:flex;min-height:3px;min-width:6px;" +
		"align-items:center;justify-content:center",
	);
	expect(page.box).toBe("0,0 6x3");
	expect(page.kid).toBe("2,1 2x1");
	page.dispose();
});

test("a column flex box sized to its content centers its item within its min-width", async () => {
	const page = await minimumBox(
		"position:absolute;left:0;top:0;display:flex;flex-direction:column;" +
		"min-width:6px;align-items:center",
	);
	expect(page.box).toBe("0,0 6x1");
	expect(page.kid).toBe("2,0 2x1");
	page.dispose();
});

test("an item pinned to the end of a flex box sits at the end of its min-height", async () => {
	const page =
		await minimumBox("display:flex;min-height:3px;align-items:flex-end");
	expect(page.kid).toBe("0,2 2x1");
	page.dispose();
});

test("a wrapping flex box with a min-height keeps its lines as tall as their items", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex;flex-wrap:wrap;align-content:flex-start;" +
		"align-items:center;width:2px;min-height:6px\">" +
		"<span id=\"one\" style=\"width:2px;height:1px\">a</span>" +
		"<span id=\"two\" style=\"width:2px;height:1px\">b</span></div>";
	await nextFrame(dom);
	const top = (id: string) =>
		dom.document.getElementById(id)!.getBoundingClientRect().y;
	expect([top("one"), top("two")]).toEqual([0, 1]);
	dom.dispose();
});

// css-flexbox-1 §9.2.3: a column item's content-based basis is its
// max-content height. Ink sets min-height: 0 on every box, which let the
// rows shrink inside an item measured against its container's height.
test("a column item that may not shrink is as tall as its content, though its children may shrink", async () => {
	for (const overflow of ["auto", "visible"]) {
		const terminal = new MockProcess({cols: 20, rows: 12});
		const dom = new TermDOM({transport: terminal.transport});
		const row = "<div style=\"display:flex;margin-bottom:1px;min-height:0;flex-shrink:1\">row</div>";
		dom.document.body.innerHTML =
			`<div id="o" style="display:flex;flex-direction:column;height:6px;overflow-y:${overflow}">` +
			`<div id="c" style="display:flex;flex-direction:column;flex-shrink:0">${row.repeat(5)}</div></div>`;
		await nextFrame(dom);
		const c = dom.document.getElementById("c")!;
		expect(c.getBoundingClientRect().height).toBe(10);
		expect([...c.children].map((each) => each.getBoundingClientRect().y))
			.toEqual([0, 2, 4, 6, 8]);
		if (overflow === "auto") {
			expect(dom.document.getElementById("o")!.scrollHeight).toBe(10);
		}
		dom.dispose();
	}
});

// css-flexbox-1 §9.4: a stretched item is clamped by its own min and
// max cross size. A flex container as the item stretched past it.
test("a stretched flex item stops at its max cross size, in a column and in a row", async () => {
	const cases: Array<[string, string, string]> = [
		[
			"display:flex;flex-direction:column;width:30px",
			"display:flex;max-width:8px",
			"8x6",
		],
		["display:flex;height:6px", "display:flex;max-height:2px", "30x2"],
		[
			"display:flex;flex-direction:column;width:30px",
			"display:flex;max-width:50%",
			"15x2",
		],
	];
	for (const [parent, child, expected] of cases) {
		const terminal = new MockProcess({cols: 30, rows: 10});
		const dom = new TermDOM({transport: terminal.transport});
		dom.document.body.innerHTML =
			`<div style="${parent}"><div id="c" style="${child}">The quick brown fox jumps over</div></div>`;
		await nextFrame(dom);
		const box = dom.document.getElementById("c")!.getBoundingClientRect();
		expect(`${box.width}x${box.height}`).toBe(expected);
		dom.dispose();
	}
});

// A cell flex alignment leaves over goes after the items, as Yoga does:
// centred in an odd space a box sits a cell left of the middle, and
// space-between widens its later gaps. Other fractions round to the
// nearest cell.
test("a cell left over by centring or space-between goes after the items", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	dom.document.body.innerHTML =
		"<div style=\"display:flex;justify-content:center;width:20px\"><span id=\"c\" style=\"width:3px\">abc</span></div>" +
		"<div style=\"display:flex;justify-content:space-between;width:20px\">" +
		"<span id=\"a\" style=\"width:1px\">a</span><span id=\"b\" style=\"width:1px\">b</span><span id=\"z\" style=\"width:1px\">z</span></div>" +
		"<div style=\"display:flex;align-items:center;height:4px\"><span id=\"m\" style=\"height:1px\">m</span></div>";
	await nextFrame(dom);
	const x =
		(id: string) => dom.document.getElementById(id)!.getBoundingClientRect().x;
	expect(x("c")).toBe(8);
	expect([x("a"), x("b"), x("z")]).toEqual([0, 9, 19]);
	const m = dom.document.getElementById("m")!.getBoundingClientRect();
	const row =
		m.y -
		dom.document.getElementById("m")!.parentElement!.getBoundingClientRect().y;
	expect(row).toBe(1);
	dom.dispose();
});

// Squeezed below a cell each, items would round to none and drop out of
// the middle of the line. Each keeps a cell, and the line overflows.
test("items squeezed below a cell keep one each, and the line overflows at its end", async () => {
	const terminal = new MockProcess({cols: 20, rows: 8});
	const dom = new TermDOM({transport: terminal.transport});
	const item = (text: string) =>
		`<div style="min-height:0;flex-shrink:1;height:1px">${text}</div>`;
	dom.document.body.innerHTML =
		"<div style=\"display:flex;flex-direction:column;height:2px;overflow:hidden\">" +
		item("one") +
		item("two") +
		item("three") +
		"</div>" +
		"<div style=\"display:flex;flex-direction:column;height:2px\">" +
		"<div style=\"height:1px;max-height:0.5px;flex-shrink:1\"></div>" +
		"<div style=\"height:0;flex-shrink:1\"></div></div>";
	await nextFrame(dom);
	expect(
		terminal
			.getVisibleText()
			.split("\n")
			.slice(0, 2)
			.map((line) => line.trimEnd()),
	)
		.toEqual(["one", "two"]);
	await dom.dispose();
});

test("a flex item holding a row of clipped text keeps the text's width beside one that can shrink", async () => {
	const clip = "overflow: hidden; white-space: nowrap";
	const cases: Array<[pill: string, content: string, width: number]> = [
		[
			"display: inline-flex",
			`<span style="display: flex"><span style="display: inline-block; ${clip}">` +
			"r/mildlyinfuriating</span></span>",
			19,
		],
		["display: flex", `<span style="${clip}">r/mildlyinfuriating</span>`, 19],
		[
			"display: flex",
			`<span style="flex: 1; ${clip}">r/mildlyinfuriating</span>`,
			19,
		],
		[
			"display: flex",
			`<span style="width: 100%; ${clip}">r/mildlyinfuriating</span>`,
			19,
		],
		[
			"display: flex",
			`<span style="max-width: 8ch; ${clip}">r/mildlyinfuriating</span>`,
			8,
		],
		["display: flex", "<span style=\"width: 19ch\">a</span>", 19],
		[
			"display: flex; gap: 1ch",
			`<span style="${clip}">one</span><span style="${clip}">two</span>`,
			7,
		],
		[
			"display: flex; flex-wrap: wrap",
			`<span style="${clip}">r/mildlyinfuriating</span><b>ab</b>`,
			19,
		],
		// Its own minimum given up, the item shrinks with the rest.
		[
			"display: flex; min-width: 0",
			`<span style="${clip}">r/mildlyinfuriating</span>`,
			12,
		],
	];
	for (const [pill, content, width] of cases) {
		const dom = new TermDOM({
			transport: new MockProcess({cols: 40, rows: 6}).transport,
		});
		dom.document.body.innerHTML =
			`<div style="display: flex; width: 30ch"><span id=pill style="${pill}">` +
			`${content}</span><span style="display: flex; width: 100%">Search</span></div>`;
		await nextFrame(dom);
		const pillWidth =
			dom.document.getElementById("pill")!.getBoundingClientRect().width;
		expect([pill, content, Math.round(pillWidth)])
			.toEqual([pill, content, width]);
		dom.dispose();
	}
});

// A maximum on its own left the items packed at the start.
test("a column flex box justifies what overflows its maximum height", () => {
	const terminal = new MockProcess({cols: 80, rows: 12});
	const dom = new TermDOM({transport: terminal.transport});
	const {document} = dom;
	const tops = (style: string) => {
		document.body.innerHTML =
			`<div style="display: flex; flex-direction: column; ${style}">` +
			"<p style=\"margin: 0; flex-shrink: 0\">x</p>".repeat(8) +
			"</div>";
		return [...document.querySelectorAll("p")].map(
			(item) => item.getBoundingClientRect().top,
		);
	};
	for (const justify of ["flex-start", "flex-end", "center", "space-between"]) {
		const style = `justify-content: ${justify}; overflow: hidden;`;
		expect(tops(`${style} max-height: 4px`)).toEqual(
			tops(`${style} height: 4px`),
		);
	}
	expect(tops("justify-content: flex-end; max-height: 4px")[0]).toBe(-4);
	expect(
		tops("justify-content: flex-end; max-height: 4px; row-gap: 1px")[7],
	).toBe(3);
	dom.dispose();
});

test("a column's item is as tall as its content is at the item's own width", async () => {
	const dom = new TermDOM({
		transport: new MockProcess({cols: 20, rows: 10}).transport,
	});
	const {document} = dom;
	const height = async (column: string, item: string, text: string) => {
		document.body.innerHTML =
			`<div style="display: flex; flex-direction: column; ${column}">` +
			`<div id="item" style="${item}">${text}</div></div>`;
		await nextFrame(dom);
		return document.getElementById("item")!.getBoundingClientRect().height;
	};
	// Wider than the column, so it doesn't wrap.
	expect(await height("width: 3ch", "width: 11ch", "two words")).toBe(1);
	// Narrower, so it wraps, and a full column can't shrink it.
	expect(await height("height: 1lh", "width: 6ch", "two words")).toBe(2);
	expect(await height("height: 1lh", "width: 6ch; min-height: 0", "two words"))
		.toBe(1);
	// The same where the item's basis or height is stated.
	expect(await height("width: 3ch", "width: 11ch; flex: 0 1 0px", "two words"))
		.toBe(1);
	expect(await height("height: 1lh", "width: 6ch; flex: 1", "two words"))
		.toBe(2);
	expect(await height("height: 1lh", "width: 6ch; height: 4lh", "two words"))
		.toBe(2);
	dom.dispose();
});
