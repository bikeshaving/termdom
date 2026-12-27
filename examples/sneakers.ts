import {TermDOM} from "@b9g/termdom";

// The decryption from the film Sneakers: each page types itself out as
// gibberish, then its letters come clear one by one. It only changes the
// characters of text nodes, and a custom highlight colors the ones that
// are still scrambled.
//
// Arrows, digits, Enter or the mouse choose a row, Escape goes back, r
// scrambles the page again and q quits. One system wants a passphrase.
const term = new TermDOM();
term.attach();
const {document, window} = term;

interface System {
  name: string;
  subtitle: string;
  // Each row's label, then the states that choosing it goes through.
  rows: Array<[string, ...string[]]>;
  locked?: boolean;
}

const SYSTEMS: System[] = [
  {
    name: "Federal Reserve Transfer Node",
    subtitle: "Pending transfers",
    rows: [
      ["Republican National Committee", "$1,250,000", "REROUTED"],
      ["Greenpeace", "$12", "$1,250,012"],
      ["United Negro College Fund", "$40", "$2,000,040"],
      ["Parking tickets, Berkeley", "$385", "FORGIVEN"],
    ],
  },
  {
    name: "National Power Grid",
    subtitle: "Regional switches",
    rows: [
      ["New England", "ONLINE", "DARK"],
      ["Great Lakes", "ONLINE", "DARK"],
      ["Gulf Coast", "ONLINE", "DARK"],
      ["Pacific Northwest", "ONLINE", "DARK"],
      ["Your building", "ONLINE", "DARK"],
    ],
  },
  {
    name: "Air Traffic Control",
    subtitle: "Holding over San Francisco",
    rows: [
      ["PA 103  heavy", "HOLD", "CLEARED", "GO AROUND"],
      ["UA 88   from Denver", "HOLD", "CLEARED", "GO AROUND"],
      ["N1992S  small, lost", "HOLD", "CLEARED", "GO AROUND"],
    ],
  },
  {
    name: "Playtronics Payroll",
    subtitle: "Week 37",
    rows: [
      ["Toy design", "$412", "$41,200"],
      ["Security, night shift", "$298", "ON BREAK"],
      ["Office, top floor", "REDACTED", "COSMO"],
    ],
  },
  {
    name: "Winnebago Dealer Inventory",
    subtitle: "On the lot",
    locked: true,
    rows: [
      ["Winnebago, burgundy interior", "$55,000", "SOLD"],
      ["Trip to Tahiti, two people", "OUT OF STOCK", "BOOKED"],
      ["Peace on earth", "OUT OF STOCK", "ON ORDER"],
    ],
  },
];
const PASSPHRASE = "My voice is my passport. Verify me.";

document.body.innerHTML = `
  <style>
    main {
      box-sizing: border-box;
      width: 58ch;
      height: 15lh;
      border: 1px solid #5fafff;
      padding: 1lh 1ch;
    }
    h1, p, button { white-space: pre; }
    h1 { margin: 0; text-align: center; color: #5fafff; }
    p { margin: 0 0 1lh; text-align: center; }
    button {
      display: flex;
      justify-content: space-between;
      width: 100%;
      border: 0;
      padding: 0 1ch;
      background: none;
      color: inherit;
    }
    button:focus { outline: none; background: #1c3a5e; color: #fff; }
    b { color: #ffaf5f; }
    form { padding: 0 1ch; }
    input { box-sizing: border-box; width: 100%; }
    footer { width: 58ch; text-align: center; color: #888; }
    ::highlight(scrambled) { color: #5faf5f; }
  </style>
  <main></main>
  <footer>↑↓ choose  ⏎ open  esc back  r scramble  q quit</footer>
`;
const main = document.querySelector("main")!;

// One-cell characters from the IBM PC's character set.
const GLYPHS = [
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
  ..."!#$%&()*+-/:;<=>?@[]^_{|}~¡¢£¥ª«¬°±µ·º»¼½¿ÄÅÆÇÉÑÖÜßàâäåæçèêëìîïñòôöùûüÿ",
  ..."░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀",
];
const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

interface Letter {
  text: string;
  scrambled: string;
  // When it is typed and when it comes clear.
  typed: number;
  clear: number;
}

interface Line {
  node: Text;
  letters: Letter[];
  // When its page starts to come clear, and the rest of it flickers.
  dissolving: number;
}

let lines: Line[] = [];
const scrambled = new window.Highlight();
window.CSS.highlights.set("scrambled", scrambled);

function decrypt(
  root: Element,
  typing: number,
  hold: number,
  dissolve: number,
): void {
  const walker = document.createTreeWalker(root, window.NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let count = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    nodes.push(node);
    count += node.data.length;
  }
  const now = window.performance.now();
  const dissolving = now + typing + hold;
  let typed = 0;
  for (const node of nodes) {
    const letters = [...node.data].map((text) => ({
      text,
      scrambled: glyph(),
      typed: now + typing * typed++ / count,
      clear: dissolving + Math.random() * dissolve,
    }));
    lines.push({node, letters, dissolving});
  }
  draw(now);
}

function draw(now: number): void {
  scrambled.clear();
  lines = lines.filter(({node}) => node.isConnected);
  for (const {node, letters, dissolving} of lines) {
    let data = "";
    const hidden: number[] = [];
    for (const letter of letters) {
      if (now > dissolving && Math.random() < 0.15) {
        letter.scrambled = glyph();
      }
      if (now < letter.typed) {
        data += " ";
      } else if (now < letter.clear && letter.text !== " ") {
        hidden.push(data.length);
        data += letter.scrambled;
      } else {
        data += letter.text;
      }
    }
    if (node.data !== data) {
      node.data = data;
    }
    for (const at of hidden) {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      scrambled.add(range);
    }
  }
  lines = lines.filter(({letters}) =>
    letters.some(({clear}) => now < clear));
}

function tick(now: number): void {
  if (lines.length > 0) {
    draw(now);
  }
  window.requestAnimationFrame(tick);
}

function addElement(
  name: string,
  text: string,
  parent: Element = main,
): HTMLElement {
  const element = document.createElement(name);
  element.textContent = text;
  parent.append(element);
  return element;
}

function addRow(label: string, state: string, choose: () => void): HTMLElement {
  const row = addElement("button", "");
  addElement(
    "span",
    `[${main.querySelectorAll("button").length}] ${label}`,
    row,
  );
  addElement("b", state, row);
  row.addEventListener("click", choose);
  return row;
}

let open: System | null = null;
// How many times each row has been chosen.
const chosen = new Map<System["rows"][number], number>();

function show(system: System | null, typing = 300, hold = 300): void {
  const from = open;
  open = system;
  main.textContent = "";
  addElement("h1", system === null ? "SETEC ASTRONOMY" : system.name);
  if (system === null) {
    addElement("p", "Remote Access Terminal 7");
    for (const item of SYSTEMS) {
      const row = addRow(item.name, item.locked ? "LOCKED" : "OPEN", () =>
        show(item));
      if (item === from) {
        row.focus();
      }
    }
  } else if (system.locked) {
    askPassphrase(system);
  } else {
    addElement("p", system.subtitle);
    for (const item of system.rows) {
      const [label, ...states] = item;
      const getState = () => states[(chosen.get(item) ?? 0) % states.length];
      const row = addRow(label, getState(), () => {
        chosen.set(item, (chosen.get(item) ?? 0) + 1);
        row.lastElementChild!.textContent = getState();
        decrypt(row.lastElementChild!, 0, 200, 700);
      });
    }
  }
  if (!main.contains(document.activeElement)) {
    main.querySelector<HTMLElement>("button, input")!.focus();
  }
  decrypt(main, typing, hold, system === null ? 3000 : 1500);
}

function askPassphrase(system: System): void {
  const prompt = addElement("p", "Voice print required");
  const form = addElement("form", "");
  const input = document.createElement("input");
  input.placeholder = PASSPHRASE;
  form.append(input);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const letters = (text: string) => text.toLowerCase().replace(/[^a-z]/g, "");
    if (letters(input.value) === letters(PASSPHRASE)) {
      system.locked = false;
      show(system);
    } else {
      input.value = "";
      prompt.textContent = "ACCESS DENIED";
      decrypt(prompt, 0, 200, 700);
    }
  });
}

document.addEventListener("keydown", (event) => {
  const {key} = event as KeyboardEvent;
  if (key === "Escape") {
    show(null);
    return;
  }
  if (document.activeElement?.localName === "input") {
    return;
  }
  const rows = [...main.querySelectorAll("button")];
  const at = rows.indexOf(document.activeElement as HTMLButtonElement);
  if (key === "q") {
    window.close();
  } else if (key === "r") {
    show(open);
  } else if (key === "ArrowDown") {
    rows[(at + 1) % rows.length].focus();
  } else if (key === "ArrowUp") {
    rows[(at - 1 + rows.length) % rows.length].focus();
  } else if (rows[Number(key) - 1] !== undefined) {
    rows[Number(key) - 1].focus();
    rows[Number(key) - 1].click();
  }
});

show(null, 1000, 1200);
window.requestAnimationFrame(tick);
