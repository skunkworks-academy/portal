import type { AccountInfo, IPublicClientApplication } from "@azure/msal-browser";
import { apiScope } from "./authConfig";
import { PortalApiError } from "./api-error";
import type { LearnerPreferences } from "./learner-adaptation";
import type { SkunkieLearnerAssessment, SkunkieLearnerProfile } from "./learner-assessment/model";
import type { IdRRoadmap } from "./idr/model";
import type { CurriculumBinding, LearningOutcome, LearningSession, SkunkieContext } from "./skunkie/contracts";
import type { ApplicationRecord, ClassInput, ClassRegistrationRecord, ClassSession, CourseRecord, JobInput, JobPosting, NewApplication, OnboardingTask, PortalHealth, PortalProfile, PortalProfileInput, PortalRole } from "./types";

// Public production origin. Azure Functions reserves the "admin" namespace, so privileged
// operations use the non-reserved /api/staff/* route family.
const productionApiBaseUrl = "https://api.skunkworksacademy.com/api";
// Use the Vite same-origin /api proxy (configured for Azure Functions on port 7071).
const localApiBaseUrl = "/api";

function defaultApiBaseUrl() {
  if (typeof window === "undefined") return productionApiBaseUrl;
  const hostname = window.location.hostname;
  return hostname === "localhost" || hostname === "127.0.0.1" ? localApiBaseUrl : productionApiBaseUrl;
}

const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
const apiBaseUrl = (configuredApiBaseUrl || defaultApiBaseUrl()).replace(/\/$/, "");

async function getAccessToken(instance: IPublicClientApplication, account: AccountInfo) {
  const result = await instance.acquireTokenSilent({
    account,
    scopes: [apiScope]
  });
  return result.accessToken;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  auth?: { instance: IPublicClientApplication; account: AccountInfo }
): Promise<T> {
  const headers = new Headers(options.headers);

  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (auth) {
    headers.set("Authorization", `Bearer ${await getAccessToken(auth.instance, auth.account)}`);
  }

  const requestUrl = `${apiBaseUrl}${path}`;
  let response: Response;

  try {
    response = await fetch(requestUrl, {
      ...options,
      headers
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Network request failed";
    throw new Error(`The Portal API could not be reached at ${requestUrl}. ${reason}`);
  }

  if (!response.ok) {
    const message = await response.text();
    throw new PortalApiError(response.status, message || `Portal API request failed with ${response.status}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("Content-Type") ?? "";
  if (!contentType.includes("application/json")) {
    return undefined as T;
  }

  const body = await response.text();
  if (!body.trim()) {
    return undefined as T;
  }

  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`Portal API returned invalid JSON at ${requestUrl}`);
  }
}


export type LmsCourseRecord = {
  id: string; organizationId: string; title: string; description: string;
  status: "draft" | "review" | "published"; ownerSubject: string; createdAt: string;
};
export type LmsLessonRecord = { id: string; title: string; mediaType: "pdf" | "video" };
export type LmsEnrolmentRecord = { courseId: string; organizationId: string; learnerSubject: string; status: "active" | "completed"; enrolledAt: string };
export type LmsProgressRecord = {
  organizationId: string; courseId: string; learnerSubject: string;
  completedLessonIds: string[]; attempts: Array<{ assessmentId: string; percent: number; passed: boolean; at: string }>;
};
type LmsAuth = { instance: IPublicClientApplication; account: AccountInfo };

export type AcademyBeginnerAward={version:1;certificateId:string;courseId:string;learnerName:string;issuedAt:string;knowledgeCorrect:number;capstoneScore:number;criticalSafetyPassed:true;approvedBy:string;issuer:string;certificateSvg:string;badgeSvg:string};
export type AcademyEnrolment={id:string;courseId:string;courseTitle:string;learnerName:string;learnerEmail:string;status:string};

export function jobsRequest<T>(path: string, options: RequestInit, auth: LmsAuth) {
  return request<T>("/jobs-workspace" + path, options, auth);
}

export const portalApi = {
  contactEnquiries: (auth: { instance: IPublicClientApplication; account: AccountInfo }) => request<Array<{ id: string; name: string; email: string; topic: string; message: string; createdAt: string }>>("/staff/contact-enquiries", { cache: "no-store" }, auth),
  skunkieBindCurriculum: (courseId: string, binding: Omit<CurriculumBinding, "courseId">, auth: LmsAuth) => request<CurriculumBinding>(`/staff/skunkie/curriculum/${encodeURIComponent(courseId)}`, { method: "PUT", body: JSON.stringify(binding) }, auth),
  skunkieContext: (auth: LmsAuth) => request<SkunkieContext>("/me/skunkie/context", {}, auth),
  skunkieAssessNetworking: (input: { courseId: string; goal: string; answers: Record<string, number>; consentToStore: boolean }, auth: LmsAuth) =>
    request<LearningSession>("/me/skunkie/networking/assess", { method: "POST", body: JSON.stringify(input) }, auth),
  skunkieEvaluate: (sessionId: string, answer: number, auth: LmsAuth) => request<LearningOutcome>(`/me/skunkie/sessions/${encodeURIComponent(sessionId)}/evaluate`, { method: "POST", body: JSON.stringify({ answer }) }, auth),
  mySkunkieAssessment: (auth: LmsAuth, signal?: AbortSignal) => request<SkunkieLearnerProfile | null>("/me/skunkie/assessment", { signal }, auth),
  saveSkunkieAssessment: (input: SkunkieLearnerAssessment, auth: LmsAuth, signal?: AbortSignal) => request<SkunkieLearnerProfile>("/me/skunkie/assessment", { method: "PUT", body: JSON.stringify(input), signal }, auth),
  deleteSkunkieAssessment: (auth: LmsAuth, signal?: AbortSignal) => request<void>("/me/skunkie/assessment", { method: "DELETE", signal }, auth),
  myIdrRoadmap: (auth: LmsAuth) => request<IdRRoadmap | null>("/me/idr/roadmap", {}, auth),
  learnerPreferences: (auth: LmsAuth) => request<LearnerPreferences | null>("/learner/preferences", {}, auth),
  saveLearnerPreferences: (preferences: LearnerPreferences, auth: LmsAuth) => request<LearnerPreferences>("/learner/preferences", { method: "PUT", body: JSON.stringify(preferences) }, auth),
  deleteLearnerPreferences: (auth: LmsAuth) => request<void>("/learner/preferences", { method: "DELETE" }, auth),
  lmsCourses: (auth: LmsAuth) => request<LmsCourseRecord[]>("/lms/courses", {}, auth),
  lmsLearnerCourses: (auth: LmsAuth) => request<LmsCourseRecord[]>("/lms/me/courses", {}, auth),
  lmsMyEnrolments: (auth: LmsAuth) => request<LmsEnrolmentRecord[]>("/lms/me/enrolments", {}, auth),
  lmsLessons: (courseId: string, auth: LmsAuth) => request<LmsLessonRecord[]>(`/lms/courses/${encodeURIComponent(courseId)}/lessons`, {}, auth),
  lmsLearnerLessons: (courseId: string, auth: LmsAuth) => request<LmsLessonRecord[]>(`/lms/me/courses/${encodeURIComponent(courseId)}/lessons`, {}, auth),
  lmsProgress: (courseId: string, auth: LmsAuth) => request<LmsProgressRecord | null>(`/lms/courses/${encodeURIComponent(courseId)}/progress`, {}, auth),
  lmsAddLesson: (courseId: string, input: { title: string; mediaType: "pdf" | "video"; mimeType: string; blobKey: string }, auth: LmsAuth) =>
    request<LmsLessonRecord>(`/lms/courses/${encodeURIComponent(courseId)}/lessons`, { method: "POST", body: JSON.stringify(input) }, auth),
  lmsEnrol: (courseId: string, auth: LmsAuth) => request<LmsEnrolmentRecord>(`/lms/courses/${encodeURIComponent(courseId)}/enrol`, { method: "POST" }, auth),
  lmsCompleteLesson: (courseId: string, lessonId: string, auth: LmsAuth) => request<LmsProgressRecord>(
    `/lms/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/complete`, { method: "POST" }, auth
  ),
  lmsCreateCourse: (payload: { title: string; description: string }, auth: LmsAuth) => request<LmsCourseRecord>(
    "/lms/courses", { method: "POST", body: JSON.stringify(payload) }, auth
  ),
  lmsReviewCourse: (courseId: string, auth: LmsAuth) => request<LmsCourseRecord>(
    `/lms/courses/${encodeURIComponent(courseId)}/review`, { method: "POST" }, auth
  ),
  lmsPublishCourse: (courseId: string, auth: LmsAuth) => request<LmsCourseRecord>(
    `/lms/courses/${encodeURIComponent(courseId)}/publish`, { method: "POST" }, auth
  ),
  requestBeginnerAssessment:(courseId:string,learnerName:string,auth:{instance:IPublicClientApplication;account:AccountInfo})=>request<AcademyEnrolment>('/enrolments',{method:'POST',body:JSON.stringify({courseId,learnerName,source:'portal',gateway:'manual'})},auth),
  myBeginnerCertificate:(courseId:string,auth:{instance:IPublicClientApplication;account:AccountInfo})=>request<AcademyBeginnerAward>('/me/beginner-certificates/'+encodeURIComponent(courseId),{},auth),
  staffBeginnerEnrolments:(courseId:string,auth:{instance:IPublicClientApplication;account:AccountInfo})=>request<AcademyEnrolment[]>('/staff/enrolments?courseId='+encodeURIComponent(courseId),{},auth),
  issueBeginnerCertificate:(id:string,payload:{knowledgeCorrect:number;capstoneScore:number;criticalSafetyPassed:boolean;evidenceReviewed:boolean;reviewerNotes:string},auth:{instance:IPublicClientApplication;account:AccountInfo})=>request<AcademyBeginnerAward>('/staff/beginner-certificates/'+encodeURIComponent(id)+'/issue',{method:'POST',body:JSON.stringify(payload)},auth),
  health: () => request<PortalHealth>("/health"),
  jobs: () => request<JobPosting[]>("/jobs"),
  courses: () => request<CourseRecord[]>("/courses"),
  classes: () => request<ClassSession[]>("/classes"),
  registerClass: (id: string, auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<ClassRegistrationRecord>(`/classes/${id}/register`, { method: "POST" }, auth),
  assignInstructor: (id: string, auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<ClassSession>(`/classes/${id}/assign-instructor`, { method: "POST" }, auth),
  myClasses: (auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<ClassRegistrationRecord[]>("/me/classes", {}, auth),
  myProfile: (auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<PortalProfile | null>("/me/profile", {}, auth),
  updateProfile: (payload: PortalProfileInput, auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<PortalProfile>("/me/profile", { method: "PATCH", body: JSON.stringify(payload) }, auth),
  adminProfiles: (auth: { instance: IPublicClientApplication; account: AccountInfo }, role?: PortalRole) =>
    request<PortalProfile[]>(`/staff/profiles${role ? `?role=${encodeURIComponent(role)}` : ""}`, {}, auth),
  adminClassRegistrations: (auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<ClassRegistrationRecord[]>("/staff/class-registrations", {}, auth),
  createClass: (payload: ClassInput, auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<ClassSession>("/staff/classes", { method: "POST", body: JSON.stringify(payload) }, auth),
  updateClass: (id: string, payload: Partial<ClassInput>, auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<ClassSession>(`/staff/classes/${id}`, { method: "PATCH", body: JSON.stringify(payload) }, auth),
  submitApplication: (
    payload: NewApplication,
    auth: { instance: IPublicClientApplication; account: AccountInfo }
  ) => request<ApplicationRecord>("/applications", { method: "POST", body: JSON.stringify(payload) }, auth),
  myApplications: (auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<ApplicationRecord[]>("/me/applications", {}, auth),
  adminApplications: (auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<ApplicationRecord[]>("/staff/applications", {}, auth),
  updateApplication: (
    id: string,
    payload: Partial<Pick<ApplicationRecord, "status" | "owner">>,
    auth: { instance: IPublicClientApplication; account: AccountInfo }
  ) => request<ApplicationRecord>(`/staff/applications/${id}`, { method: "PATCH", body: JSON.stringify(payload) }, auth),
  adminJobs: (auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<JobPosting[]>("/staff/jobs", {}, auth),
  createJob: (payload: JobInput, auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<JobPosting>("/staff/jobs", { method: "POST", body: JSON.stringify(payload) }, auth),
  updateJob: (
    id: string,
    payload: Partial<JobInput>,
    auth: { instance: IPublicClientApplication; account: AccountInfo }
  ) => request<JobPosting>(`/staff/jobs/${id}`, { method: "PATCH", body: JSON.stringify(payload) }, auth),
  adminTasks: (auth: { instance: IPublicClientApplication; account: AccountInfo }) =>
    request<OnboardingTask[]>("/staff/tasks", {}, auth),
  updateTask: (
    id: string,
    payload: Partial<OnboardingTask>,
    auth: { instance: IPublicClientApplication; account: AccountInfo }
  ) => request<OnboardingTask>(`/staff/tasks/${id}`, { method: "PATCH", body: JSON.stringify(payload) }, auth)
};

export function partnerAccess(auth: LmsAuth) {
  return request<{organisation:string}>("/partner/access", {method:"GET",cache:"no-store"}, auth);
}

export function catalogueRelease(auth:LmsAuth, revision?:string) {
 return request<{id:string;version:string;results:Array<{code:string;title:string;days:number;status:string}>}>("/release",
 {method:revision?"POST":"GET",headers:revision?{"If-Match":revision}:{},redirect:"error",cache:"no-store"},auth)
}
