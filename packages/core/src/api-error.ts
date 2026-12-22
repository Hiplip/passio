/**
 * The tRPC error code of a failed call, or undefined when the server never
 * answered.
 *
 * Read structurally rather than with `instanceof TRPCClientError`, so this
 * package does not depend on tRPC and two copies of the client cannot disagree.
 */
export function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("data" in error)) return undefined;
  const { data } = error;
  if (typeof data !== "object" || data === null || !("code" in data)) return undefined;
  return typeof data.code === "string" ? data.code : undefined;
}
