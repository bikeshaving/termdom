/**
 * The thread images decode on, in a web Worker. Its messages are marked with
 * MESSAGE_TYPE, since an app can run it in a worker of its own, and others
 * are left alone. It takes `{id, bytes}` and answers `{id, width, height,
 * naturalWidth, naturalHeight, data, full}` with the pixels' buffers
 * transferred: those kept to draw cells from, at most MAX_KEPT_PIXELS, and
 * the full ones when those are fewer. Or it answers `{id, error}`. It says
 * `{ready: true}` when it starts, so the page can tell a worker that never
 * did from one that failed on an image, and again when a message has no id.
 */
import {DECODE_TIMEOUT_MS, decodeImageForPage, MESSAGE_TYPE} from "./images.ts";

interface WorkerScope {
	postMessage(message: unknown, transfer?: Transferable[]): void;
	addEventListener(
		type: "message",
		listener: (event: {data: unknown}) => void,
	): void;
}

const scope = globalThis as unknown as WorkerScope;

async function answer(data: unknown): Promise<void> {
	const {type, id, bytes} = (data ?? {}) as {
		type?: unknown;
		id?: string;
		bytes?: ArrayBuffer;
	};
	if (type !== MESSAGE_TYPE) {
		return;
	}
	if (id === undefined) {
		scope.postMessage({type, ready: true});
		return;
	}
	try {
		const bitmap = await decodeImageForPage(
			new Uint8Array(bytes!),
			Date.now() + DECODE_TIMEOUT_MS,
		);
		const pixels = bitmap.data.buffer as ArrayBuffer;
		const full = bitmap.full?.buffer as ArrayBuffer | undefined;
		scope.postMessage({
			type,
			id,
			width: bitmap.width,
			height: bitmap.height,
			naturalWidth: bitmap.naturalWidth,
			naturalHeight: bitmap.naturalHeight,
			data: pixels,
			full,
		}, full === undefined ? [pixels] : [pixels, full]);
	} catch (error) {
		scope.postMessage({
			type,
			id,
			error: error instanceof Error ? error.message : String(error),
		});
	}
}

scope.addEventListener("message", (event) => {
	answer(event.data).catch(() => {});
});
scope.postMessage({type: MESSAGE_TYPE, ready: true});
