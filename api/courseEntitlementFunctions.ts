import { app } from "@azure/functions";
import { requireStudent } from "./auth.js";
import { HttpError, privateJson, privateFailure } from "./http.js";
import { verifyCourseEntitlement } from "./enrolmentService.js";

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

