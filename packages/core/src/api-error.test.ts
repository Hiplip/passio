import { describe, expect, it } from "vitest";

import { errorCode } from "./api-error";

describe("errorCode", () => {
  it("reads the code tRPC puts on a client error", () => {
    const error = Object.assign(new Error("no"), { data: { code: "FORBIDDEN" } });
    expect(errorCode(error)).toBe("FORBIDDEN");
  });

  it.each([null, "x", new Error("fetch failed"), { data: null }, { data: { code: 403 } }])(
    "is undefined when the server never answered (%s)",
    (error) => expect(errorCode(error)).toBeUndefined(),
  );
});
