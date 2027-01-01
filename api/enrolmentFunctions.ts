import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from "@azure/functions";
import { config } from "./config.js";
import {coursePublicationSnapshot} from "./coursePublication.js";
import { requireAdmin, requireStudent } from "./auth.js";
import { corsHeaders, failure, HttpError, json, readJson, privateJson, privateFailure } from "./http.js";
import {
  listAdminEnrolments,
  listAdminSubscriptions,
  listMyEnrolments,
  resolveCourseAccess,
  verifyCourseEntitlement,
  submitAnonymousEnrolment,
  submitAuthenticatedEnrolment,
  updateAdminEnrolment,
  issueBeginnerAward,
  myBeginnerAward,
  verifyBeginnerAward,
  beginnerAwardSvg,
  type EnrolmentRequestInput
} from "./enrolmentService.js";

/** Read-only public publication status; never exposes protected course bodies. */
app.http("coursePublicationStatus", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "course-publication",
  handler: async (request) => ({
    ...json(request, coursePublicationSnapshot()),
    headers: {...corsHeaders(request), "Content-Type": "application/json", "Cache-Control": "no-store"}
  })
});

app.http("submitAnonymousCourseEnrolment", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "enrolments/requests",
  handler: async (request, context) => handle(request, context, async () => {
    requireAllowedOrigin(request);
    const payload = await readJson<EnrolmentRequestInput>(request);
    return json(request, await submitAnonymousEnrolment(payload), 201);
  })
});

app.http("submitAuthenticatedCourseEnrolment", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "enrolments",
  handler: async (request, context) => handle(request, context, async () => {
    const principal = await requireStudent(request);
    const payload = await readJson<EnrolmentRequestInput>(request);
    return json(request, await submitAuthenticatedEnrolment(payload, principal), 201);
  })
});

app.http("myCourseEnrolments", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "me/enrolments",
  handler: async (request, context) => handle(request, context, async () => {
    const principal = await requireStudent(request);
    return json(request, await listMyEnrolments(principal));
  })
});

app.http("courseAccess", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "course-access",
  handler: async (request, context) => handle(request, context, async () => {
    const principal = await requireStudent(request);
    const result = await resolveCourseAccess(request.query.get("courseId"), principal);
    return {
      status: 200,
      headers: {
        ...corsHeaders(request),
        "Content-Type": "application/json",
        "Cache-Control": "no-store, private"
      },
      jsonBody: result
    };
  })
});

/** Existing persisted entitlement verification; never delegates to the mutating access resolver. */
app.http("verifyCourseEntitlement", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "course-entitlement",
  handler: async (request, context) => {
    try {
      const principal = await requireStudent(request);
      return privateJson(request, await verifyCourseEntitlement(request.query.get("courseId"), principal));
    } catch (error) {
      // Keep authentication and provider failures non-cacheable, without leaking records.
      context.error("Course entitlement verification failed", error instanceof HttpError ? error.status : 500);
      return privateFailure(request, error);
    }
  }
});

app.http("staffCourseEnrolments", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "staff/enrolments",
  handler: async (request, context) => handle(request, context, async () => {
    await requireAdmin(request);
    const records = await listAdminEnrolments({
      courseId: request.query.get("courseId") ?? undefined,
      status: request.query.get("status") ?? undefined,
      email: request.query.get("email") ?? undefined
    });
    return json(request, records);
  })
});

app.http("staffCourseEnrolmentUpdate", {
  methods: ["PATCH"],
  authLevel: "anonymous",
  route: "staff/enrolments/{id}",
  handler: async (request, context) => handle(request, context, async () => {
    const principal = await requireAdmin(request);
    const payload = await readJson<{
      status?: string;
      notes?: string;
      paymentTransactionId?: string;
      entitlementId?: string;
      providerReference?: string;
    }>(request);
    return json(request, await updateAdminEnrolment(request.params.id, payload, principal));
  })
});

app.http("staffSubscriptions", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "staff/subscriptions",
  handler: async (request, context) => handle(request, context, async () => {
    await requireAdmin(request);
    const records = await listAdminSubscriptions({
      email: request.query.get("email") ?? undefined,
      status: request.query.get("status") ?? undefined
    });
    return json(request, records);
  })
});


app.http("issueBeginnerCertificate",{
 methods:["POST"],authLevel:"anonymous",route:"staff/beginner-certificates/{enrolmentId}/issue",
 handler:async(request,context)=>handle(request,context,async()=>{
  const principal=await requireAdmin(request);
  const payload=await readJson<{knowledgeCorrect?:number;capstoneScore?:number;criticalSafetyPassed?:boolean;evidenceReviewed?:boolean;reviewerNotes?:string}>(request);
  return json(request,await issueBeginnerAward(request.params.enrolmentId,payload,principal),201);
 })
});
app.http("myBeginnerCertificate",{
 methods:["GET"],authLevel:"anonymous",route:"me/beginner-certificates/{courseId}",
 handler:async(request,context)=>handle(request,context,async()=>{
  const principal=await requireStudent(request);
  const award=await myBeginnerAward(request.params.courseId,principal);
  return json(request,{...award,issuer:"Raydo Matthee",certificateSvg:beginnerAwardSvg(award,"certificate"),badgeSvg:beginnerAwardSvg(award,"badge")});
 })
});
app.http("verifyBeginnerCertificate",{
 methods:["GET"],authLevel:"anonymous",route:"certificates/verify/{certificateId}",
 handler:async(request,context)=>handle(request,context,async()=>{
  const result=await verifyBeginnerAward(request.params.certificateId);
  return json(request,result,result.valid?200:404);
 })
});

function requireAllowedOrigin(request: HttpRequest) {
  const origin = (request.headers.get("origin") ?? "").replace(/\/$/, "");
  if (origin && !config.allowedOrigins.includes(origin)) {
    throw new HttpError(403, "This origin is not permitted to submit enrolment requests.");
  }
}

async function handle(
  request: HttpRequest,
  context: InvocationContext,
  action: () => Promise<HttpResponseInit>
): Promise<HttpResponseInit> {
  try {
    return await action();
  } catch (error) {
    context.error(error);
    return failure(request, error);
  }
}
