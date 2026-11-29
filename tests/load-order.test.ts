/**
 * The engine works whichever of its modules an application reaches
 * first. Several modules define members on classes another module
 * declares, as cssom.ts defines an element's `style`, so each is loaded
 * first in a Bun process of its own, through run-module-first.ts.
 */
import {spawn} from "node:child_process";
import {readdirSync} from "node:fs";
import {fileURLToPath} from "node:url";

import {expect, test} from "@b9g/libuild/test";

const internal = fileURLToPath(new URL("../src/internal", import.meta.url));
const runner = fileURLToPath(new URL("./run-module-first.ts", import.meta.url));
const NAMES = readdirSync(internal)
	.filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
	.map((name) => `internal/${name}`);

const bun = (globalThis as {Bun?: unknown}).Bun === undefined
	? null
	: process.execPath;
const run = bun === null ? test.skip : test;

interface Outcome {
	status: number | null;
	stderr: string;
}

function load(name: string): Promise<Outcome> {
	return new Promise((resolve) => {
		const child = spawn(
			bun!,
			[runner, name],
			{stdio: ["ignore", "ignore", "pipe"]},
		);
		let stderr = "";
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (text: string) => {
			stderr += text;
		});
		const timer = setTimeout(() => child.kill(), 60000);
		child.on("close", (status) => {
			clearTimeout(timer);
			resolve({status, stderr});
		});
	});
}

// Six at a time, started as the file loads.
const outcomes = new Map<string, Promise<Outcome>>();
const finish = new Map<string, (outcome: Outcome) => void>();
for (const name of NAMES) {
	outcomes.set(name, new Promise((resolve) => finish.set(name, resolve)));
}
if (bun !== null) {
	const queue = [...NAMES];
	const work = async (): Promise<void> => {
		for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
			finish.get(name)!(await load(name));
		}
	};
	for (let i = 0; i < 6; i++) {
		void work();
	}
}

for (const name of NAMES) {
	run(`the engine works with ${name} loaded first`, async () => {
		const {status, stderr} = await outcomes.get(name)!;
		expect(stderr.trim()).toBe("");
		expect(status).toBe(0);
	});
}
