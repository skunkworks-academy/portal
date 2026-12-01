import { describe, expect, it } from "vitest";
import { LmsService, type LmsContext, type LmsStore } from "../api/lmsDomain.js";

const memoryStore = (): LmsStore => {
  const data = new Map<string, unknown>();
  return {
    async get<T>(c: string, k: string) { return (data.get(c + "/" + k) as T) ?? null; },
    async put<T>(c: string, k: string, value: T, opts?: { ifAbsent?: boolean }) {
      if (opts?.ifAbsent && data.has(c + "/" + k)) throw Error("Duplicate");
      data.set(c + "/" + k, structuredClone(value));
    },
    async list<T>(c: string, prefix: string) {
      return [...data].filter(([k]) => k.startsWith(c + "/" + prefix)).map(([,v]) => structuredClone(v) as T);
    }
  };
};
const ctx = (role: LmsContext["role"], organizationId = "org-a"): LmsContext => ({
  role, organizationId,
  principal: { subject: role, tenantId: "tenant-a", email: "", name: "", roles: role === "staff" ? ["Portal.Staff"] : [] }
});
describe("LMS domain", () => {
  it("isolates organization courses and enrolments", async () => {
    const lms = new LmsService(memoryStore());
    const course = await lms.createCourse(ctx("instructor"), { title: "Security", description: "" });
    await lms.setCourseStatus(ctx("instructor"), course.id, "review");
    await lms.setCourseStatus(ctx("staff"), course.id, "published");
    expect(await lms.listCourses(ctx("student", "org-b"))).toEqual([]);
    await expect(lms.enrol(ctx("student", "org-b"), course.id)).rejects.toThrow();
    expect((await lms.enrol(ctx("student"), course.id)).status).toBe("active");
  });
  it("requires review and staff publication", async () => {
    const lms = new LmsService(memoryStore());
    const course = await lms.createCourse(ctx("instructor"), { title: "API", description: "" });
    await expect(lms.setCourseStatus(ctx("instructor"), course.id, "published")).rejects.toThrow();
    await expect(lms.setCourseStatus(ctx("staff"), course.id, "published")).rejects.toThrow();
    await lms.setCourseStatus(ctx("instructor"), course.id, "review");
    await lms.setCourseStatus(ctx("staff"), course.id, "published");
    expect(await lms.listCourses(ctx("student"))).toHaveLength(1);
  });
  it("requires enrolment for lesson progress", async () => {
    const lms = new LmsService(memoryStore());
    const course = await lms.createCourse(ctx("instructor"), { title: "Azure", description: "" });
    const lesson = await lms.addLesson(ctx("instructor"), course.id, { title: "PDF", mediaType: "pdf", mimeType: "application/pdf", blobKey: "org-a/lesson.pdf" });
    await expect(lms.completeLesson(ctx("student"), course.id, lesson.id)).rejects.toThrow();
    await lms.setCourseStatus(ctx("instructor"), course.id, "review");
    await lms.setCourseStatus(ctx("staff"), course.id, "published");
    await lms.enrol(ctx("student"), course.id);
    await lms.completeLesson(ctx("student"), course.id, lesson.id);
    expect((await lms.myProgress(ctx("student"), course.id))?.completedLessonIds).toEqual([lesson.id]);
  });
  it("lists only the signed-in learner's enrolments in the correct organisation", async () => {
    const lms = new LmsService(memoryStore());
    const author = ctx("instructor");
    const c = await lms.createCourse(author, { title: "Academy Networks", description: "" });
    await lms.setCourseStatus(author, c.id, "review");
    await lms.setCourseStatus(ctx("staff"), c.id, "published");
    await lms.enrol(ctx("student"), c.id);
    const otherLearner: LmsContext = { ...ctx("student"), principal: { ...ctx("student").principal, subject: "other-student" } };
    expect((await lms.myEnrolments(ctx("student"))).map(row => row.courseId)).toEqual([c.id]);
    expect(await lms.myEnrolments(otherLearner)).toEqual([]);
    expect(await lms.myEnrolments(ctx("student", "org-b"))).toEqual([]);
    await expect(lms.myEnrolments(ctx("instructor"))).rejects.toThrow();
  });

  it("reveals no protected lesson keys, blocks unenrolled learners and instructor peers", async () => {
    const lms = new LmsService(memoryStore());
    const author = ctx("instructor");
    const course = await lms.createCourse(author, { title: "Private labs", description: "" });
    const lesson = await lms.addLesson(author, course.id, { title: "Secure PDF", mediaType: "pdf", mimeType: "application/pdf", blobKey: "org-a/private/secret.pdf" });
    await lms.setCourseStatus(author, course.id, "review");
    await lms.setCourseStatus(ctx("staff"), course.id, "published");
    await expect(lms.listLessons(ctx("student"), course.id)).rejects.toThrow();
    const otherInstructor: LmsContext = { ...ctx("instructor"), principal: { ...ctx("instructor").principal, subject: "different-instructor" } };
    await expect(lms.listLessons(otherInstructor, course.id)).rejects.toThrow();
    await lms.enrol(ctx("student"), course.id);
    const metadata = await lms.listLessons(ctx("student"), course.id);
    expect(metadata).toEqual([{ id: lesson.id, title: "Secure PDF", mediaType: "pdf" }]);
    expect(JSON.stringify(metadata)).not.toContain("blobKey");
    expect(JSON.stringify(metadata)).not.toContain("secret.pdf");
    expect((await lms.listLessons(ctx("staff"), course.id))).toEqual(metadata);
    await expect(lms.listLessons(ctx("student", "org-b"), course.id)).rejects.toThrow();
  });

});

describe("tenant-qualified Africa learner record isolation", () => {
  const africa = "972e8de4-e365-43a3-99ec-c86a0cc249e8";
  const digital = "338a8916-80d9-467c-a94a-7f61d04ef7d5";
  const oid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const africaLearner: LmsContext = { ...ctx("student"), principal: { ...ctx("student").principal, tenantId: africa, subject: africa + ":" + oid }};
  const digitalLearner: LmsContext = { ...ctx("student"), principal: { ...ctx("student").principal, tenantId: digital, subject: oid }};
  it("persists enrolment and progress without combining accounts with the same oid", async () => {
    const lms = new LmsService(memoryStore());
    const author = ctx("instructor");
    const course = await lms.createCourse(author, { title: "Cross-tenant Academy pilot", description: "" });
    const lesson = await lms.addLesson(author, course.id, { title: "Lesson", mediaType: "pdf", mimeType: "application/pdf", blobKey: "org-a/lesson.pdf" });
    await lms.setCourseStatus(author, course.id, "review");
    await lms.setCourseStatus(ctx("staff"), course.id, "published");
    await lms.enrol(africaLearner, course.id);
    await lms.completeLesson(africaLearner, course.id, lesson.id);
    expect((await lms.myEnrolments(africaLearner))[0].learnerSubject).toBe(africa + ":" + oid);
    expect((await lms.myProgress(africaLearner, course.id))?.completedLessonIds).toEqual([lesson.id]);
    expect(await lms.myEnrolments(digitalLearner)).toEqual([]);
    await expect(lms.myProgress(digitalLearner, course.id)).rejects.toMatchObject({ status: 403 });
    await lms.enrol(digitalLearner, course.id);
    expect(await lms.myProgress(digitalLearner, course.id)).toBeNull();
    await expect(lms.enrol({ ...africaLearner, principal: { ...africaLearner.principal, subject: digital + ":" + oid } }, course.id)).rejects.toMatchObject({ status: 403 });
  });
});
