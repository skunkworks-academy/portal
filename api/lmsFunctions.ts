import { app, type HttpRequest } from "@azure/functions";
import { requireUser } from "./auth.js";
import { privateFailure as failure, privateJson as json, readJson } from "./http.js";
import { LmsService, type LmsContext } from "./lmsDomain.js";
import { withLmsPrincipal } from "./lmsRuntime.js";

async function handle(request: HttpRequest, fn: (lms: LmsService, ctx: LmsContext) => Promise<unknown>, purpose: "management" | "learner" = "management") {
  try {
    const principal = await requireUser(request);
    return json(request, await withLmsPrincipal(principal, fn, purpose));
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
