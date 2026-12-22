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

interface TestProcess {
	env: Record<string, string | undefined>;
	pid?: number;
	getBuiltinModule?(id: string): unknown;
	on?(name: string, listener: () => void): void;
}

function getTestProcess(): TestProcess | undefined {
	return (globalThis as {process?: TestProcess}).process;
}

/** The process's environment variable, where there is a process. */
export function getEnvVar(name: string): string | undefined {
	return getTestProcess()?.env[name];
}

/**
 * Writes a file beside the path TERMDOM_TRACE names, one per process,
 * now and, with `atExit`, again as the process ends.
 */
export function writeTraceFile(
	extension: string,
	getText: () => string,
	atExit = false,
): void {
	const process = getTestProcess()!;
	const fs = process.getBuiltinModule?.("node:fs") as
		{writeFileSync(path: string, text: string): void} | undefined;
	const write = (): void => {
		fs?.writeFileSync(
			`${process.env.TERMDOM_TRACE}.${process.pid}.${extension}`,
			getText(),
		);
	};
	if (atExit) {
		process.on?.("exit", write);
	}
	write();
}

/** The element's local name and id, as a selector would name them. */
export function getElementLabel(
	element: {localName: string; id: string},
): string {
	return `${element.localName}${element.id ? `#${element.id}` : ""}`;
}
