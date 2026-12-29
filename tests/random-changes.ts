import {expect, test} from "@b9g/libuild/test";

import {firstMismatch, type Page, record} from "./fuzz-pages.ts";

/** Checks a page after each of 12 random changes, for 24 seeds. */
export function testRandomChanges(page: Page): void {
	for (let seed = 1; seed <= 24; seed++) {
		test(`seeded changes to the ${page.name} page render as a fresh page does: seed ${seed}`, async () => {
			expect(await firstMismatch(page, await record(page, seed, 12))).toBe(
				null,
			);
		});
	}
}
