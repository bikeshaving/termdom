/**
 * Gives objects of `type` the values of `defaults` for the fields they don't
 * hold. An object then holds only what differs, which the class marks by
 * declaring such a field with `declare` and not assigning it when it's made.
 *
 * They go on a prototype above the class's own. JavaScriptCore reserves room
 * in every object for each value it finds on its class's prototype.
 */
export function defineDefaults<T extends object>(
	type: {readonly prototype: T},
	defaults: Partial<T>,
): void {
	Object.setPrototypeOf(type.prototype, defaults);
}
