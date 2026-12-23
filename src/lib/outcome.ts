/** What a change answers: a value, or a problem in words the owner can act on. */
export type Outcome<T = undefined> = { ok: true; value: T } | { ok: false; error: string };
