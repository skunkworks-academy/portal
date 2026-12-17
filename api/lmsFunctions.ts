import { DefaultAzureCredential } from "@azure/identity";
import { app, type HttpRequest } from "@azure/functions";
import { requireUser, hasPortalRole } from "./auth.js";
import { privateFailure as failure, privateJson as json, readJson, HttpError } from "./http.js";
import { LmsService, type LmsContext, type LmsRole } from "./lmsDomain.js";
import { CosmosLmsStore } from "./lmsCosmosStore.js";
import { ownLearnerContext } from "./learnerCapability.js";
import { requireAcademyLearnerMembership, requireAcademyLearnerProvisioning } from "./academyLearnerMembership.js";

const credential = new DefaultAzureCredential();
function scopedStore() {
  const endpoint = process.env.LMS_COSMOS_ENDPOINT;
  const database = process.env.LMS_COSMOS_DATABASE;
  const container = process.env.LMS_COSMOS_CONTAINER;
  if (!endpoint || !database || !container) throw new HttpError(503, "LMS storage is not configured.");
  return new CosmosLmsStore(endpoint, database, container, async () =>
    (await credential.getToken("https://cosmos.azure.com/.default")).token);
}
async function context(request: HttpRequest): Promise<LmsContext> {
  const principal = await requireUser(request);
  const home = process.env.ENTRA_TENANT_ID ?? "338a8916-80d9-467c-a94a-7f61d04ef7d5";
  const membership = requireAcademyLearnerMembership(principal, home, "LMS organization membership not provisioned.");
  const organizationId = process.env.LMS_HOME_ORGANIZATION_ID;
  if (!organizationId) throw new HttpError(503, "LMS organization is not configured.");
  let role: LmsRole = "student";
  if (membership === "home" && hasPortalRole(principal, ["Portal.Staff", "Portal.Admin"])) role = "staff";
  else if (membership === "home" && hasPortalRole(principal, ["Portal.Instructor"])) role = "instructor";
  return { principal, organizationId, role };
}
async function handle(request: HttpRequest, fn: (lms: LmsService, ctx: LmsContext) => Promise<unknown>, purpose: "management" | "learner" = "management") {
  try {
    const ctx = await context(request);
    const scoped = purpose === "learner" ? ownLearnerContext(ctx) : ctx;
    const store = scopedStore();
    await requireAcademyLearnerProvisioning(store, ctx.organizationId, ctx.principal, process.env.ENTRA_TENANT_ID ?? "338a8916-80d9-467c-a94a-7f61d04ef7d5");
    return json(request, await fn(new LmsService(store), scoped));
  }
  catch (error) { return failure(request, error); }
}
app.http("lmsCoursesList", { methods: ["GET"], authLevel: "anonymous", route: "lms/courses",
  handler: request => handle(request, async (lms, ctx) => lms.listCourses(ctx)) });
app.http("lmsMyCoursesList", { methods: ["GET"], authLevel: "anonymous", route: "lms/me/courses",
  handler: request => handle(request, async (lms, ctx) => lms.listCourses(ctx), "learner") });
app.http("lmsMyEnrolments", { methods: ["GET"], authLevel: "anonymous", route: "lms/me/enrolments",
  handler: request => handle(request, async (lms, ctx) => lms.myEnrolments(ctx), "learner") });
app.http("lmsCourseLessons", { methods: ["GET"], authLevel: "anonymous", route: "lms/courses/{courseId}/lessons",
  handler: request => handle(request, async (lms, ctx) => lms.listLessons(ctx, request.params.courseId)) });
app.http("lmsMyCourseLessons", { methods: ["GET"], authLevel: "anonymous", route: "lms/me/courses/{courseId}/lessons",
  handler: request => handle(request, async (lms, ctx) => lms.listLessons(ctx, request.params.courseId), "learner") });
app.http("lmsCoursesCreate", { methods: ["POST"], authLevel: "anonymous", route: "lms/courses",
  handler: request => handle(request, async (lms, ctx) => lms.createCourse(ctx, await readJson<{title:string;description:string}>(request))) });
app.http("lmsCourseReview", { methods: ["POST"], authLevel: "anonymous", route: "lms/courses/{courseId}/review",
  handler: request => handle(request, async (lms, ctx) => lms.setCourseStatus(ctx, request.params.courseId, "review")) });
app.http("lmsCoursePublish", { methods: ["POST"], authLevel: "anonymous", route: "lms/courses/{courseId}/publish",
  handler: request => handle(request, async (lms, ctx) => lms.setCourseStatus(ctx, request.params.courseId, "published")) });
app.http("lmsLessonCreate", { methods: ["POST"], authLevel: "anonymous", route: "lms/courses/{courseId}/lessons",
  handler: request => handle(request, async (lms, ctx) => lms.addLesson(ctx, request.params.courseId, await readJson<{title:string;mediaType:"video"|"pdf";blobKey:string;mimeType:string}>(request))) });
app.http("lmsEnrol", { methods: ["POST"], authLevel: "anonymous", route: "lms/courses/{courseId}/enrol",
  handler: request => handle(request, async (lms, ctx) => lms.enrol(ctx, request.params.courseId), "learner") });
app.http("lmsLessonComplete", { methods: ["POST"], authLevel: "anonymous", route: "lms/courses/{courseId}/lessons/{lessonId}/complete",
  handler: request => handle(request, async (lms, ctx) => lms.completeLesson(ctx, request.params.courseId, request.params.lessonId), "learner") });
app.http("lmsAssessmentSubmit", { methods: ["POST"], authLevel: "anonymous", route: "lms/courses/{courseId}/assessments/{assessmentId}/submit",
  handler: request => handle(request, async (lms, ctx) => {
    const input = await readJson<{answers:Record<string,number>}>(request);
    return lms.submitAssessment(ctx, request.params.courseId, request.params.assessmentId, input.answers);
  }, "learner") });
app.http("lmsMyProgress", { methods: ["GET"], authLevel: "anonymous", route: "lms/courses/{courseId}/progress",
  handler: request => handle(request, async (lms, ctx) => lms.myProgress(ctx, request.params.courseId), "learner") });
