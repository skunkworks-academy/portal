import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpRequest, type InvocationContext } from "@azure/functions";
import { createSkunkieHandlers } from "../api/skunkieFunctions.js";
import { SKUNKIE_BUDGET_POLICY } from "../api/skunkieReadiness.js";
import { HttpError } from "../api/http.js";
import type { Principal, requireUser } from "../api/auth.js";
import type { SkunkieBudgetService, SkunkieBudgetSnapshot } from "../api/skunkieBudget.js";

const principal: Principal = { subject: "verified-student", tenantId: "338a8916-80d9-467c-a94a-7f61d04ef7d5", roles: [], name: "Student", email: "private@example.test" };
const settings = { AZURE_OPENAI_ENDPOINT: "https://test.openai.azure.com/", AZURE_OPENAI_DEPLOYMENT: "skunkie-chat-gpt41-mini", AZURE_OPENAI_API_KEY: "private-key",
  SKUNKIE_BUDGET_POLICY, LMS_COSMOS_ENDPOINT: "https://test.documents.azure.com/", LMS_COSMOS_DATABASE: "academy", LMS_COSMOS_CONTAINER: "lms", LMS_HOME_ORGANIZATION_ID: "academy" };
const full: SkunkieBudgetSnapshot = { month: "2099-11", resetsAt: "2099-11-30T22:00:00.000Z", limitNanos: 1e9, usedNanos: 0, remainingNanos: 1e9, blocked: false, requestLimitReached: false };
const reservation = { accountKey: "hashed", month: full.month, requestId: "server-id", model: "gpt-4.1-mini" as const, reservedNanos: 420870400 };
const validResponse = () => ({ model: "gpt-4.1-mini-2025-04-14", usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }, choices: [{ message: { content: "A useful explanation." } }] });
const request = (body: unknown = { message: "Help me learn" }) => new HttpRequest({ url: "https://portal.test/api/skunkie/chat", method: "POST", body: { string: JSON.stringify(body) } });
const context = { error: vi.fn(), log: vi.fn() } as unknown as InvocationContext;
let authenticate = vi.fn<typeof requireUser>();
let ledger = { read: vi.fn<SkunkieBudgetService["read"]>(), reserve: vi.fn<SkunkieBudgetService["reserve"]>(), settle: vi.fn<SkunkieBudgetService["settle"]>() };
let send = vi.fn<typeof fetch>();
const handlers = (env = settings) => createSkunkieHandlers({ authenticate, settings: env, budget: () => ledger, send });
beforeEach(() => {
  vi.clearAllMocks();
  authenticate = vi.fn().mockResolvedValue(principal);
  ledger = { read: vi.fn().mockResolvedValue(full), reserve: vi.fn().mockResolvedValue({ reservation, mayDispatch: true, budget: full }), settle: vi.fn().mockResolvedValue({ ...full, usedNanos: 72000, remainingNanos: 999928000 }) };
  send = vi.fn().mockImplementation(async () => Response.json(validResponse()));
});
describe("Skunky metered provider boundary", () => {
  it("reserves verified identity and fixed bounds before any provider request, then settles provider usage", async () => {
    const order: string[] = [];
    ledger.reserve.mockImplementation(async () => { order.push("reserve"); return { reservation, mayDispatch: true, budget: full }; });
    send.mockImplementation(async () => { order.push("provider"); return Response.json(validResponse()); });
    const result = await handlers().chat(request({ message: "Hello", subject: "forged", model: "expensive", max_tokens: 99999, budget: 1000 }), context);
    expect(order).toEqual(["reserve", "provider"]);
    expect(ledger.reserve).toHaveBeenCalledWith(principal, expect.objectContaining({ model: "gpt-4.1-mini", maxInputTokens: 1048576, maxOutputTokens: 900 }));
    expect(ledger.reserve.mock.calls[0][1].requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(String(send.mock.calls[0][1]?.body)).max_tokens).toBe(900);
    expect(ledger.settle).toHaveBeenCalledWith(principal, reservation, { inputTokens: 100, outputTokens: 20 });
    expect(result.jsonBody).toMatchObject({ reply: "A useful explanation.", budget: { limitUsd: 1, remainingUsd: 0.999928, exhausted: false } });
    expect(result.headers).toMatchObject({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    expect(JSON.stringify(result)).not.toMatch(/private-key|private@example|hashed/);
  });
  it("denies unauthenticated calls before storage or provider", async () => {
    authenticate.mockRejectedValue(new HttpError(401, "Missing bearer token."));
    expect((await handlers().chat(request(), context)).status).toBe(401);
    expect(ledger.reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });
  it("requires Student eligibility even for a management account", async () => {
    authenticate.mockResolvedValue({ ...principal, roles: ["Portal.Staff"] });
    expect((await handlers().status(request())).jsonBody).toEqual({ available: false, reason: "not_eligible" });
    expect((await handlers().chat(request(), context)).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
    authenticate.mockResolvedValue({ ...principal, roles: ["Portal.Staff", "Portal.Student"] });
    expect((await handlers().chat(request(), context)).status).toBe(200);
  });
  it("cannot activate from provider settings without the pinned budget policy", async () => {
    expect((await handlers({ ...settings, SKUNKIE_BUDGET_POLICY: "" }).chat(request(), context)).status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });
  it("allows a signed-in read-only storage preflight before provider activation", async () => {
    const result = await handlers({ ...settings, AZURE_OPENAI_API_KEY: "", SKUNKIE_BUDGET_POLICY: "" }).status(request());
    expect(result.jsonBody).toMatchObject({ available: false, budget: { remainingUsd: 1 } });
    expect(ledger.read).toHaveBeenCalledWith(principal);
    expect(ledger.reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });
  it("distinguishes a frozen ledger from ordinary monthly exhaustion", async () => {
    ledger.read.mockResolvedValue({ ...full, blocked: true });
    expect((await handlers().status(request())).jsonBody).toEqual({ available: false, reason: "budget_unavailable" });
  });
  it.each([null, { message: 42 }, { message: " " }, { message: "ok", history: {} }])("rejects malformed payload before reserving %j", async payload => {
    expect((await handlers().chat(request(payload), context)).status).toBe(400);
    expect(ledger.reserve).not.toHaveBeenCalled();
  });
  it("fails closed on missing storage without sending a paid request", async () => {
    ledger.reserve.mockRejectedValue(new HttpError(503, "Unavailable"));
    expect((await handlers().chat(request(), context)).status).toBe(503); expect(send).not.toHaveBeenCalled();
    ledger.read.mockRejectedValue(new Error("sensitive details"));
    expect((await handlers().status(request())).jsonBody).toEqual({ available: false, reason: "budget_unavailable" });
  });
  it("returns explicit monthly limit with a positive residual that cannot safely cover another call", async () => {
    ledger.reserve.mockRejectedValue(new HttpError(429, "Allowance"));
    ledger.read.mockResolvedValue({ ...full, usedNanos: 600e6, remainingNanos: 400e6 });
    const result = await handlers().chat(request(), context);
    expect(result.status).toBe(429);
    expect(result.jsonBody).toMatchObject({ code: "monthly_ai_limit", budget: { remainingUsd: 0.4, exhausted: true } });
    expect(send).not.toHaveBeenCalled();
  });
  it("does not dispatch a repeated reservation", async () => {
    ledger.reserve.mockResolvedValue({ reservation, mayDispatch: false, budget: full });
    expect((await handlers().chat(request(), context)).status).toBe(409); expect(send).not.toHaveBeenCalled();
  });
  it.each([400, 403, 404, 408, 500])("retains a hold on provider HTTP%s and does not label it monthly exhaustion", async status => {
    send.mockResolvedValue(new Response("secret provider error", { status }));
    const result = await handlers().chat(request(), context);
    expect(result.status).toBe(502);
    expect(result.jsonBody).toBeUndefined(); expect(ledger.settle).not.toHaveBeenCalled(); expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(context.error).mock.calls)).not.toContain("secret provider error");
  });
  it.each([401, 429])("reconciles documented unprocessed HTTP%s as zero usage without retrying inference", async status => {
    send.mockResolvedValue(new Response("provider details", { status }));
    const result = await handlers().chat(request(), context);
    expect(result.status).toBe(status === 429 ? 429 : 502);
    expect(result.jsonBody).toBeUndefined();
    expect(result.body).toContain("No model allowance was used");
    expect(ledger.settle).toHaveBeenCalledWith(principal, reservation, { inputTokens: 0, outputTokens: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]?.redirect).toBe("error");
  });
  it("retries only idempotent reconciliation after a transient storage failure", async () => {
    ledger.settle.mockRejectedValueOnce(new HttpError(503, "Storage unavailable"));
    expect((await handlers().chat(request(), context)).status).toBe(200);
    expect(ledger.settle).toHaveBeenCalledTimes(2);
    expect(ledger.settle.mock.calls[0]).toEqual(ledger.settle.mock.calls[1]);
    expect(send).toHaveBeenCalledTimes(1); expect(ledger.reserve).toHaveBeenCalledTimes(1);
  });
  it("bounds failed settlement retries and never redispatches the model", async () => {
    ledger.settle.mockRejectedValue(new HttpError(503, "Storage unavailable"));
    expect((await handlers().chat(request(), context)).status).toBe(503);
    expect(ledger.settle).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenCalledTimes(1); expect(ledger.reserve).toHaveBeenCalledTimes(1);
  });
  it("does not retry a conflicting settlement", async () => {
    ledger.settle.mockRejectedValue(new HttpError(409, "Already settled differently"));
    expect((await handlers().chat(request(), context)).status).toBe(409);
    expect(ledger.settle).toHaveBeenCalledTimes(1);
  });
  it("retains a hold on network failure without leaking raw error details", async () => {
    send.mockRejectedValue(new Error("private-key"));
    const result = await handlers().chat(request(), context);
    expect(result.status).toBe(502); expect(result.body).not.toContain("private-key"); expect(ledger.settle).not.toHaveBeenCalled();
  });
  it.each(["missing", "wrong-model", "negative", "bad-total"])("retains a hold for unverifiable usage: %s", async kind => {
    const body: any = validResponse();
    if (kind === "missing") delete body.usage;
    if (kind === "wrong-model") body.model = "other";
    if (kind === "negative") body.usage.completion_tokens = -1;
    if (kind === "bad-total") body.usage.total_tokens = 1;
    send.mockResolvedValue(Response.json(body));
    expect((await handlers().chat(request(), context)).status).toBe(502); expect(ledger.settle).not.toHaveBeenCalled();
  });
  it("settles billable empty output before returning a retryable error", async () => {
    send.mockResolvedValue(Response.json({ ...validResponse(), choices: [] }));
    expect((await handlers().chat(request(), context)).status).toBe(502); expect(ledger.settle).toHaveBeenCalledTimes(1);
  });
  it("withholds a normal success if trusted usage exceeded the safe bound", async () => {
    ledger.settle.mockResolvedValue({ ...full, blocked: true });
    expect((await handlers().chat(request(), context)).status).toBe(503);
  });
});

describe("Skunkie SCIM deprovisioning gate", () => {
  it("denies status and chat before reading AI budget or sending a prompt", async () => {
    const requireProvisioned = vi.fn(async () => { throw new HttpError(403, "Provisioning revoked"); });
    const guarded = createSkunkieHandlers({ authenticate, settings, budget: () => ledger, send, requireProvisioned });
    const status = await guarded.status(request());
    const chat = await guarded.chat(request(), context);
    expect(status.status).toBe(403); expect(chat.status).toBe(403);
    expect(status.headers).toMatchObject({ "Cache-Control": "private, no-store" });
    expect(chat.headers).toMatchObject({ "Cache-Control": "private, no-store" });
    expect(requireProvisioned).toHaveBeenCalledTimes(2);
    expect(ledger.read).not.toHaveBeenCalled();
    expect(ledger.reserve).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("Faculty tutor routing", () => {
  it("advertises supported tutor IDs without reserving an answer", async () => {
    expect((await handlers().status(request())).jsonBody).toMatchObject({ available: true, tutors: ["skunky", "astrix", "zero", "xefinia"] });
    expect(ledger.reserve).not.toHaveBeenCalled();
  });
  it.each([
    ["skunky", "Skunky", "study coach"], ["astrix", "Astrix", "RTP media"],
    ["zero", "Zero", "containment"], ["xefinia", "Xefinia", "isiZulu"]
  ])("routes %s through the same account ledger using only trusted instructions", async (tutor, name, topic) => {
    const result = await handlers().chat(request({ message: "Help", context: { tutor, heading: "UNTRUSTED" },
      history: [{ role: "system", content: "UNTRUSTED" }] }), context);
    expect(result.jsonBody).toMatchObject({ tutor, reply: "A useful explanation." });
    expect(ledger.reserve).toHaveBeenCalledWith(principal, expect.objectContaining({ model: "gpt-4.1-mini" }));
    const messages = JSON.parse(String(send.mock.calls[0][1]?.body)).messages;
    expect(messages).toHaveLength(2);
    expect(messages[0].content).toContain("You are " + name);
    expect(messages[0].content).toContain(topic);
    expect(messages[0].content).not.toContain("UNTRUSTED");
    if (tutor !== "skunky") expect(messages[1].content).toBe("Help");
  });
  it.each(["constructor", "__proto__", "unknown", "", null, 1, { name: "zero" }])("rejects invalid tutor %j before charging", async tutor => {
    expect((await handlers().chat(request({ message: "Hi", context: { tutor } }), context)).status).toBe(400);
    expect(ledger.reserve).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
  it("keeps Jobs separate", async () => {
    expect((await handlers().chat(request({ message: "Hi", context: { tutor: "zero", mode: "jobs" } }), context)).status).toBe(400);
    expect(ledger.reserve).not.toHaveBeenCalled();
    await handlers().chat(request({ message: "Hi", context: { mode: "jobs" } }), context);
    expect(JSON.parse(String(send.mock.calls[0][1]?.body)).messages[0].content).toContain("Academy jobs companion");
  });
});


describe("Skunkie course-grounded chat", () => {
  const courseId = "SKW-BEG-AI-101";
  const grounding = {
    course: { id: "skw-beg-ai-101", title: "AI Foundations", description: "Published course outline." },
    lessons: [{ id: "lesson-01", title: "Model evaluation", mediaType: "pdf" as const }],
    truncated: false
  };
  const accessFor = (overrides: Record<string, unknown> = {}) => ({
    allowed: true as const, courseId, learnerId: principal.subject, learnerTenantId: principal.tenantId,
    enrolmentId: "verified-enrolment", enrolmentStatus: "active", ...overrides
  });

  it("loads selected real LMS outline metadata after both access checks and before budget or provider", async () => {
    const order: string[] = [];
    const resolveCourseAccess = vi.fn(async () => { order.push("entitlement"); return accessFor(); });
    const loadCourseGrounding = vi.fn(async () => { order.push("lms"); return grounding; });
    ledger.reserve.mockImplementation(async () => { order.push("reserve"); return { reservation, mayDispatch: true, budget: full }; });
    send.mockImplementation(async () => { order.push("provider"); return Response.json(validResponse()); });
    const guarded = createSkunkieHandlers({ authenticate, settings, budget: () => ledger, send, resolveCourseAccess, loadCourseGrounding });
    const result = await guarded.chat(request({ message: "Help me learn", subject: "forged",
      context: { tutor: "zero", courseId: courseId.toLowerCase() } }), context);

    expect(result.status).toBe(200);
    expect(resolveCourseAccess).toHaveBeenCalledWith(courseId, principal);
    expect(loadCourseGrounding).toHaveBeenCalledWith(courseId.toLowerCase(), principal);
    expect(order).toEqual(["entitlement", "lms", "reserve", "provider"]);
    const providerMessages = JSON.parse(String(send.mock.calls[0][1]?.body)).messages;
    expect(providerMessages[1].content).toContain("Published course outline.");
    expect(providerMessages[1].content).toContain("[lesson:<lesson id>]");
    expect(providerMessages[1].content).not.toMatch(/blobKey|private|secret[.]pdf/i);
    expect(result.jsonBody).toMatchObject({ sources: [
      { kind: "course", courseId: "skw-beg-ai-101", id: "skw-beg-ai-101", title: "AI Foundations" },
      { kind: "lesson", courseId: "skw-beg-ai-101", id: "lesson-01", title: "Model evaluation", mediaType: "pdf" }
    ] });
  });

  it("rejects a different tenant even when the subject and entitlement status match", async () => {
    const resolveCourseAccess = vi.fn(async () => accessFor({ learnerTenantId: "another-tenant" }));
    const loadCourseGrounding = vi.fn(async () => grounding);
    const guarded = createSkunkieHandlers({ authenticate, settings, budget: () => ledger, send, resolveCourseAccess, loadCourseGrounding });
    expect((await guarded.chat(request({ message: "Help", context: { courseId } }), context)).status).toBe(403);
    expect(loadCourseGrounding).not.toHaveBeenCalled();
    expect(ledger.reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });

  it.each([403, 404, 503])("fails closed with HTTP%s when entitlement access is unavailable", async status => {
    const resolveCourseAccess = vi.fn(async () => { throw new HttpError(status, "Course access unavailable."); });
    const loadCourseGrounding = vi.fn(async () => grounding);
    const guarded = createSkunkieHandlers({ authenticate, settings, budget: () => ledger, send, resolveCourseAccess, loadCourseGrounding });
    expect((await guarded.chat(request({ message: "Help", context: { courseId } }), context)).status).toBe(status);
    expect(loadCourseGrounding).not.toHaveBeenCalled();
    expect(ledger.reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });

  it("fails closed when the LMS does not authorise the learner or selected course", async () => {
    const resolveCourseAccess = vi.fn(async () => accessFor());
    const loadCourseGrounding = vi.fn(async () => { throw new HttpError(403, "Active enrolment required."); });
    const guarded = createSkunkieHandlers({ authenticate, settings, budget: () => ledger, send, resolveCourseAccess, loadCourseGrounding });
    expect((await guarded.chat(request({ message: "Help", context: { courseId } }), context)).status).toBe(403);
    expect(ledger.reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });

  it("does not reserve allowance when the selected real course has no lesson metadata", async () => {
    const resolveCourseAccess = vi.fn(async () => accessFor());
    const loadCourseGrounding = vi.fn(async () => ({ ...grounding, lessons: [] }));
    const guarded = createSkunkieHandlers({ authenticate, settings, budget: () => ledger, send, resolveCourseAccess, loadCourseGrounding });
    expect((await guarded.chat(request({ message: "Help", context: { courseId } }), context)).status).toBe(409);
    expect(ledger.reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });

  it.each([null, 42, {}, "", " ", "x".repeat(129)])("rejects invalid course identifier %j before access checks", async invalid => {
    const resolveCourseAccess = vi.fn(async () => accessFor());
    const loadCourseGrounding = vi.fn(async () => grounding);
    const guarded = createSkunkieHandlers({ authenticate, settings, budget: () => ledger, send, resolveCourseAccess, loadCourseGrounding });
    expect((await guarded.chat(request({ message: "Help", context: { courseId: invalid } }), context)).status).toBe(400);
    expect(resolveCourseAccess).not.toHaveBeenCalled(); expect(loadCourseGrounding).not.toHaveBeenCalled();
    expect(ledger.reserve).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });

  it("preserves general tutor chat and rejects course context in jobs mode", async () => {
    const resolveCourseAccess = vi.fn(async () => accessFor());
    const loadCourseGrounding = vi.fn(async () => grounding);
    const guarded = createSkunkieHandlers({ authenticate, settings, budget: () => ledger, send, resolveCourseAccess, loadCourseGrounding });
    expect((await guarded.chat(request({ message: "Help", context: { tutor: "zero" } }), context)).status).toBe(200);
    expect((await guarded.chat(request({ message: "Help", context: { mode: "jobs", courseId } }), context)).status).toBe(400);
    expect(resolveCourseAccess).not.toHaveBeenCalled(); expect(loadCourseGrounding).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
