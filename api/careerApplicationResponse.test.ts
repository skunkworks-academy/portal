import { describe, expect, it } from "vitest";
import { careerPrivateResponse } from "./careerApplicationFunctions.js";
describe("Career tracker privacy headers", () => {
  it("disables cache storage while preserving other API headers", () => {
    const response = careerPrivateResponse({ status: 200, headers: { "Content-Type": "application/json" }, jsonBody: [{ title: "Private" }] });
    expect(response.headers).toMatchObject({
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff"
    });
    expect(response.status).toBe(200);
  });
});
