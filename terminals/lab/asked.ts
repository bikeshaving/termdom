import {createHash} from "node:crypto";

import {OBSERVATIONS, QUERIES, WIDTH_BYTES} from "../queries.ts";

/**
 * Names the questions a report answers. A report made before the
 * questions changed carries another name, and its row is due again.
 */
export const ASKED = createHash("sha256")
	.update(
		JSON.stringify([
			QUERIES,
			WIDTH_BYTES,
			OBSERVATIONS.map((observation) => [observation.id, observation.does]),
		]),
	)
	.digest("hex")
	.slice(0, 12);
