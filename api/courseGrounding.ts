import type { Principal } from "./auth.js";
import { HttpError } from "./http.js";
import { withLmsPrincipal } from "./lmsRuntime.js";

export const MAX_SKUNKIE_GROUNDING_LESSONS = 40;

export type CourseGrounding = {
  course: { id: string; title: string; description: string };
  lessons: Array<{ id: string; title: string; mediaType: "pdf" | "video" }>;
  truncated: boolean;
};

export type CourseSourceReference =
  | { kind: "course"; courseId: string; id: string; title: string }
  | { kind: "lesson"; courseId: string; id: string; title: string; mediaType: "pdf" | "video" };

/**
 * Reuses the LMS learner context and lesson list service. The LMS currently
 * stores private media keys but its learner route intentionally exposes only
 * lesson metadata; this function never reads or returns a storage key or file.
 */
export async function loadLearnerCourseGrounding(courseId: string, principal: Principal): Promise<CourseGrounding> {
  return withLmsPrincipal(principal, async (lms, context) => {
    const course = (await lms.listCourses(context)).find(item => item.id === courseId);
    if (!course) throw new HttpError(403, "Course access is required.");
    const lessons = await lms.listLessons(context, courseId);
    return {
      course: {
        id: course.id,
        title: course.title.slice(0, 200),
        description: course.description.slice(0, 1500)
      },
      lessons: lessons.slice(0, MAX_SKUNKIE_GROUNDING_LESSONS).map(lesson => ({
        id: lesson.id,
        title: lesson.title.slice(0, 200),
        mediaType: lesson.mediaType
      })),
      truncated: lessons.length > MAX_SKUNKIE_GROUNDING_LESSONS
    };
  }, "learner");
}

export function courseSourceReferences(grounding: CourseGrounding): CourseSourceReference[] {
  return [
    { kind: "course", courseId: grounding.course.id, id: grounding.course.id, title: grounding.course.title },
    ...grounding.lessons.map(lesson => ({
      kind: "lesson" as const,
      courseId: grounding.course.id,
      id: lesson.id,
      title: lesson.title,
      mediaType: lesson.mediaType
    }))
  ];
}
