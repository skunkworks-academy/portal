import { describe, expect, it } from "vitest";
import { HttpRequest } from "@azure/functions";
import {
  HttpError, privateEmpty, privateFailure, privateJson, privateResponse
} from "../api/http.js";

const request = new HttpRequest({ method: "GET", url: "https://portal.skunkworksacademy.com/api/lms/me/courses" });
describe("Private learner API response policy", () => {
  it("sets no-store and nosniff on authenticated JSON, 204 and typed 4xx errors", () => {
    const replies = [
      privateJson(request, { privateAssessment: "sensitive" }),
      privateEmpty(request),
      privateFailure(request, new HttpError(403, "Not your enrolment"))
    ];
    for (const reply of replies) {
      expect(reply.headers).toMatchObject({
        "Cache-Control": "private, no-store",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff"
      });
    }
    expect(replies[0].jsonBody).toEqual({ privateAssessment: "sensitive" });
    expect(replies[1].status).toBe(204);
    expect(replies[2].status).toBe(403);
    expect(replies[2].body).toBe("Not your enrolment");
  });
  it("never exposes an unexpected provider error to a learner", () => {
    const reply = privateFailure(request, new Error("access key secret and private learner data"));
    expect(reply.status).toBe(500);
    expect(reply.body).toBe("Unexpected server error");
    expect(JSON.stringify(reply)).not.toMatch(/access key secret|private learner data/);
    expect(reply.headers).toMatchObject({ "Cache-Control": "private, no-store" });
  });
  it("preserves status, CORS and content type while rejecting shared caching", () => {
    const reply = privateResponse({
      status: 201,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "https://portal.skunkworksacademy.com", "Cache-Control": "public, max-age=86400" },
      jsonBody: { saved: true }
    });
    expect(reply).toMatchObject({
      status: 201,
      jsonBody: { saved: true },
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "https://portal.skunkworksacademy.com",
        "Cache-Control": "private, no-store"
      }
    });
  });
});
