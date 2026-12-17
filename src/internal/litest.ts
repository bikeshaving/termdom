/**
 * What the engine tells the tests running it, apart from what a test
 * asks. Called under `import.meta.litest` alone, so none of it is built.
 */

interface TestScope {
	termdomEngineErrors?: unknown[];
}

/**
 * Notes an error of the engine's own, so the harness fails the test it
 * came in: a frame no test awaits and a listener's caller both drop what
 * is thrown through them.
 */
export function noteEngineError(error: unknown): void {
	const errors = ((globalThis as TestScope).termdomEngineErrors ??= []);
	if (!errors.includes(error)) {
		errors.push(error);
	}
}

/** An error for an invariant found broken, noted as it is made. */
export function createInvariantError(message: string): Error {
	const error = new Error(message);
	noteEngineError(error);
	return error;
}

/** The errors noted since the last call. */
export function takeEngineErrors(): unknown[] {
	const scope = globalThis as TestScope;
	const errors = scope.termdomEngineErrors ?? [];
	scope.termdomEngineErrors = [];
	return errors;
}
