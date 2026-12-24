/**
 * DOMException and the errors the algorithms throw by name.
 */


export const DOMException = globalThis.DOMException;

export type DOMException = globalThis.DOMException;

export function domError(name: string, message: string): DOMException {
	return new DOMException(message, name);
}

export function hierarchyRequestError(message: string): DOMException {
	return domError("HierarchyRequestError", message);
}

export function notFoundError(message: string): DOMException {
	return domError("NotFoundError", message);
}

export function indexSizeError(message: string): DOMException {
	return domError("IndexSizeError", message);
}
