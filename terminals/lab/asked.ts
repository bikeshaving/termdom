import {createHash} from "node:crypto";

import {ADVANCES, OBSERVATIONS, QUERIES, WRAPS} from "../queries.ts";

/**
 * Names the questions a report answers. A report made before the
 * questions changed carries another name, and its row is due again.
 */
export const ASKED = createHash("sha256")
	.update(
		JSON.stringify([
			QUERIES,
			OBSERVATIONS.map((observation) => [observation.id, observation.does]),
			ADVANCES,
			WRAPS.map((wrap) => [wrap.id, wrap.bytes(24, 80)]),
		]),
	)
	.digest("hex")
	.slice(0, 12);
