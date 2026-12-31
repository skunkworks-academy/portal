import { CataloguePublisher } from "./CataloguePublisher";
import { NotificationBell } from "./NotificationBell";
import { isJobsPage, selectedPortalAccount, portalAccountKey } from "./jobs/account";
import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import { ContactInbox } from "./ContactInbox";
import { useMsal } from "@azure/msal-react";
import type { AccountInfo } from "@azure/msal-browser";
import {
  apiScope,
  loginRequest,
  msalAuthority,
  portalApplicationIdUri,
  portalApplicationObjectId,
  portalClientId,
  portalCredentialSummary,
  portalManagedApplicationName,
  portalSupportedAccountTypes,
  skunkworksTenantId
} from "./authConfig";
import { PortalApiError } from "./api-error";
import { partnerAccess, portalApi } from "./api";
import { isAcademyLearnerTenant } from "./academy-tenant-policy";
import { classRegistrationFailureMessage, classRegistrationResultFeedback, type ClassRegistrationFeedback } from "./class-registration-ui";
import { loadingServices, resolveAvailability, type PortalServiceAvailability } from "./service-availability";
import { StudentExperience } from "./student-experience";
import { LearnerOnboardingGate } from "./LearnerOnboardingGate";
import { CertificateWallet } from "./CertificateWallet";
import { PortalLanding } from "./landing-page";
import { AcademyWorkspace } from "./academy-workspace";
import { AccountPages, AccountPreferences } from "./AccountPages";
import { PortalAccountLayout } from "./PortalSidebarNavigation";
import { hasStaffRole, landingRoles, roleDefinitions, roleFromClaims } from "./roles";
import type {
  ApplicationRecord,
  ClassInput,
  ClassRegistrationRecord,
  ClassSession,
  CourseRecord,
  JobInput,
  JobPosting,
  NewApplication,
  PortalHealth,
  PortalProfile,
  PortalProfileInput,
  PortalRole,
  UserProfile
} from "./types";

const PORTAL_URL = "https://portal.skunkworksacademy.com/";

const JobsWorkspace = lazy(() => import("./jobs/JobsWorkspace").then(module => ({ default: module.JobsWorkspace })));

const emptyJob: JobInput = {
  title: "",
  programme: "",
  modality: "Hybrid",
  rateBand: "",
  closingDate: "",
  status: "Draft",
  description: ""
};

const emptyClass: ClassInput = {
  courseId: "",
  courseTitle: "",
  title: "",
  schedule: "",
  modality: "Hybrid",
  instructor: "",
  seats: 20,
  status: "Open"
};

const defaultProfileInput: PortalProfileInput = {
  displayName: "",
  portalRole: "Student",
  phone: "",
  location: "",
  bio: "",
  cvFileName: ""
};

const enterpriseAppDetails = [
  ["Display name", portalManagedApplicationName],
  ["Application / client ID", portalClientId],
  ["Object ID", portalApplicationObjectId],
  ["Directory / tenant ID", skunkworksTenantId],
  ["Supported account types", portalSupportedAccountTypes],
  ["Client credentials", portalCredentialSummary],
  ["Redirect URI", `${PORTAL_URL}`],
  ["Application ID URI", portalApplicationIdUri],
  ["Delegated API scope", apiScope],
  ["Authority", msalAuthority]
] as const;

function claimsFromAccount(account?: AccountInfo | null) {
  return (account?.idTokenClaims ?? {}) as Record<string, unknown>;
}

function rolesFromClaims(claims: Record<string, unknown>) {
  return Array.isArray(claims.roles) ? claims.roles.map(String) : [];
}

function getProfile(account?: AccountInfo | null): UserProfile | null {
  if (!account) return null;
  const claims = claimsFromAccount(account);
  const tenantId = (typeof claims.tid === "string" ? claims.tid : account.tenantId).toLowerCase();
  // External accounts always start as learners, even if another tenant emits
  // an identically named Portal.Staff, Portal.Admin or Portal.Instructor claim.
  const roles = tenantId === skunkworksTenantId.toLowerCase() ? rolesFromClaims(claims) : [];
  const isAdmin = tenantId === skunkworksTenantId.toLowerCase() && hasStaffRole(roles);

  return {
    name: account.name ?? account.username,
    username: account.username,
    tenantId,
    roles,
    isAdmin,
    portalRole: roleFromClaims(roles, isAdmin)
  };
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function formatRole(profile: UserProfile | null, selectedRole: PortalRole) {
  if (!profile) return selectedRole;
  if (profile.isAdmin) return profile.roles.map((role) => role.toLowerCase()).includes("portal.admin") ? "Portal.Admin" : "Portal.Staff";
  return profile.portalRole;
}

export function App({ startupNotice = "" }: { startupNotice?: string }) {
  const { accounts, instance } = useMsal();
  const account = selectedPortalAccount(accounts, instance);
  const accountKey = portalAccountKey(account);
  return <><AccountPreferences accountId={accountKey ?? null} /><PortalContent key={accountKey ?? "signed-out"} startupNotice={startupNotice} /></>;
}

function PortalContent({ startupNotice = "" }: { startupNotice?: string }) {
  const { instance, accounts } = useMsal();
  const account = selectedPortalAccount(accounts, instance);
  const accountKey = portalAccountKey(account);
  const profile = useMemo(() => getProfile(account), [account]);
  const requestedAccountPage = new URLSearchParams(window.location.search).get("account");
  const accountPage = requestedAccountPage === "profile" || requestedAccountPage === "settings" ? requestedAccountPage : null;
  const jobsPage = isJobsPage();
  const partnerPage = new URLSearchParams(window.location.search).get("workspace") === "partner";
  const independentPage = Boolean(accountPage || jobsPage || partnerPage);
  const [roleChoice, setRoleChoice] = useState<{ role: PortalRole; accountId: string | null } | null>(() => {
    try {
      const role = localStorage.getItem("portalRoleOverride");
      const accountId = localStorage.getItem("portalRoleAccount");
      return accountId && (role === "Instructor" || role === "Staff" || role === "Student") ? { role, accountId } : null;
    } catch { return null; }
  });
  const selectedRole = roleChoice?.role ?? "Student";
  // A workspace choice is a UI preference, never a permission grant.
  const availableRoles: PortalRole[] = !profile ? ["Student"] : [
    ...(profile.portalRole === "Student" || profile.roles.some(role => role.toLowerCase() === "portal.student") ? ["Student" as const] : []),
    ...(profile.isAdmin || profile.roles.some(role => role.toLowerCase() === "portal.instructor") ? ["Instructor" as const] : []),
    ...(profile.isAdmin ? ["Staff" as const] : [])
  ];
  const storedChoiceApplies = Boolean(profile && roleChoice?.accountId === accountKey);
  const activeRole: PortalRole = profile
    ? (storedChoiceApplies && availableRoles.includes(selectedRole) ? selectedRole : profile.portalRole)
    : "Student";
  const roleDefinition = roleDefinitions[activeRole];
  const auth = account ? { instance, account } : undefined;

  const [health, setHealth] = useState<PortalHealth | null>(null);
  const [services, setServices] = useState<PortalServiceAvailability>(loadingServices);
  const [refreshServices, setRefreshServices] = useState(0);
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [courses, setCourses] = useState<CourseRecord[]>([]);
  const [classes, setClasses] = useState<ClassSession[]>([]);
  const [registrations, setRegistrations] = useState<ClassRegistrationRecord[]>([]);
  const [registrationBusyClassId, setRegistrationBusyClassId] = useState<string | null>(null);
  const [registrationFeedback, setRegistrationFeedback] = useState<ClassRegistrationFeedback | null>(null);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [adminApplications, setAdminApplications] = useState<ApplicationRecord[]>([]);
  const [adminProfiles, setAdminProfiles] = useState<PortalProfile[]>([]);
  const [portalProfile, setPortalProfile] = useState<PortalProfileInput>(defaultProfileInput);
  const [jobDraft, setJobDraft] = useState<JobInput>(emptyJob);
  const [classDraft, setClassDraft] = useState<ClassInput>(emptyClass);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showLegacyManagement, setShowLegacyManagement] = useState(false);

  function selectRole(role: PortalRole) {
    if (profile && !availableRoles.includes(role)) return;
    // A blocked preference store must never prevent Microsoft sign-in. Clear
    // the owner first so a partial write cannot apply a choice to another user.
    try {
      localStorage.removeItem("portalRoleAccount");
      if (account) {
        localStorage.setItem("portalRoleOverride", role);
        localStorage.setItem("portalRoleAccount", portalAccountKey(account));
      } else {
        localStorage.removeItem("portalRoleOverride");
      }
    } catch { /* Keep the explicit choice in memory for this account. */ }
    setRoleChoice({ role, accountId: accountKey ?? null });
    setShowLegacyManagement(false);
  }

  async function signIn(role?: PortalRole) {
    if (role) selectRole(role);
    await instance.loginRedirect(loginRequest);
  }

  async function signOut() {
    await instance.logoutRedirect();
  }

  async function run(action: () => Promise<void>, success?: string) {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await action();
      if (success) setNotice(success);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "The portal operation failed.";
      setError(message.includes("Failed to fetch") ? "The Academy service could not be reached. Please try again." : message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Do not request workspace records before a Microsoft session exists.
    if (!account || independentPage) {
      setServices(loadingServices);
      return;
    }
    let cancelled = false;
    // Clear previously loaded records immediately on account changes and retries,
    // rather than displaying another session's stale cards while fetching.
    setServices(loadingServices);
    setHealth(null);
    setJobs([]);
    setCourses([]);
    setClasses([]);

    async function loadPublicData() {
      const results = await Promise.allSettled([
        portalApi.health(),
        portalApi.jobs(),
        portalApi.courses(),
        portalApi.classes()
      ] as const);

      if (cancelled) return;
      const [healthResult, jobsResult, coursesResult, classesResult] = results;
      setServices(resolveAvailability(results));
      setHealth(healthResult.status === "fulfilled" ? healthResult.value : null);
      // Never reuse another account's old records when a request fails.
      setJobs(jobsResult.status === "fulfilled" ? jobsResult.value : []);
      setCourses(coursesResult.status === "fulfilled" ? coursesResult.value : []);
      setClasses(classesResult.status === "fulfilled" ? classesResult.value : []);
    }

    void loadPublicData();
    return () => {
      cancelled = true;
    };
  }, [accountKey, refreshServices, independentPage]);

  useEffect(() => {
    // Account pages load their own profile and write only on explicit Save.
    if (!auth || !profile || independentPage) return;
    let cancelled = false;
    void run(async () => {
      const existingProfile = await portalApi.myProfile(auth);
      if (cancelled) return;
      // The first verified Microsoft sign-in is also learner registration.
      // Persist only genuine identity details; do not seed sample courses or
      // grant privileged roles. The API derives the role from verified claims.
      const saved = existingProfile ?? await portalApi.updateProfile({
        ...defaultProfileInput,
        displayName: profile.name,
        portalRole: profile.portalRole
      }, auth);
      if (cancelled) return;
      setPortalProfile(
        saved
          ? {
              displayName: saved.displayName,
              portalRole: saved.portalRole,
              phone: saved.phone,
              location: saved.location,
              bio: saved.bio,
              cvFileName: saved.cvFileName
            }
          : {
              ...defaultProfileInput,
              displayName: profile.name,
              portalRole: activeRole
            }
      );
    });
    return () => { cancelled = true; };
  }, [accountKey, independentPage]);

  useEffect(() => {
    if (!auth || independentPage || activeRole !== "Student") return;
    void run(async () => {
      setRegistrations(await portalApi.myClasses(auth));
    });
  }, [accountKey, activeRole, independentPage]);

  useEffect(() => {
    if (!auth || independentPage || activeRole !== "Instructor") return;
    void run(async () => {
      setApplications(await portalApi.myApplications(auth));
    });
  }, [accountKey, activeRole, independentPage]);

  useEffect(() => {
    if (!auth || independentPage || !profile?.isAdmin) return;
    void run(async () => {
      const [nextApplications, nextProfiles] = await Promise.all([portalApi.adminApplications(auth), portalApi.adminProfiles(auth)]);
      setAdminApplications(nextApplications);
      setAdminProfiles(nextProfiles);
    });
  }, [accountKey, profile?.isAdmin, independentPage]);

  async function registerForClass(classId: string) {
    if (!auth) {
      await signIn("Student");
      return;
    }
    // Disable repeat submissions while the POST is pending. The API also
    // enforces idempotency for the authenticated Microsoft subject.
    if (registrationBusyClassId) return;
    setRegistrationBusyClassId(classId);
    setRegistrationFeedback(null);
    try {
      const savedRegistration = await portalApi.registerClass(classId, auth);
      // The POST response is the authoritative acknowledgement. Show it even
      // when a subsequent read-back request is temporarily unavailable.
      setRegistrations((previous) => [
        ...previous.filter((item) => item.classId !== classId),
        savedRegistration
      ]);
      setRegistrationFeedback(classRegistrationResultFeedback(savedRegistration));

      const [registrationsResult, classesResult] = await Promise.allSettled([
        portalApi.myClasses(auth),
        portalApi.classes()
      ]);
      if (registrationsResult.status === "fulfilled") setRegistrations(registrationsResult.value);
      if (classesResult.status === "fulfilled") setClasses(classesResult.value);
    } catch (caught) {
      setRegistrationFeedback({
        classId,
        type: "error",
        message: classRegistrationFailureMessage(caught)
      });
    } finally {
      setRegistrationBusyClassId(null);
    }
  }

  async function assignClass(classId: string) {
    if (!auth) {
      await signIn("Instructor");
      return;
    }

    await run(async () => {
      await portalApi.assignInstructor(classId, auth);
      const nextClasses = await portalApi.classes();
      setClasses(nextClasses);
    }, "Class assigned to your instructor profile.");
  }

  async function submitApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth) {
      await signIn("Instructor");
      return;
    }

    const form = event.currentTarget;
    const data = new FormData(form);
    const resume = data.get("resume") as File | null;
    const payload: NewApplication = {
      jobId: String(data.get("jobId")),
      applicantName: String(data.get("applicantName")),
      applicantEmail: String(data.get("applicantEmail")),
      phone: String(data.get("phone")),
      discipline: String(data.get("discipline")),
      availability: String(data.get("availability")),
      experience: String(data.get("experience")),
      resumeFileName: resume?.name || undefined,
      resumeBase64: resume && resume.size > 0 ? await readFileAsBase64(resume) : undefined
    };

    await run(async () => {
      await portalApi.submitApplication(payload, auth);
      setApplications(await portalApi.myApplications(auth));
      form.reset();
    }, "Instructor application submitted.");
  }

  async function createJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth || !profile?.isAdmin) return;

    await run(async () => {
      await portalApi.createJob(jobDraft, auth);
      setJobDraft(emptyJob);
      const nextJobs = await portalApi.jobs();
      setJobs(nextJobs);
    }, "Job posting saved.");
  }

  async function createClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth || !profile?.isAdmin) return;

    await run(async () => {
      await portalApi.createClass(classDraft, auth);
      setClassDraft(emptyClass);
      const nextClasses = await portalApi.classes();
      setClasses(nextClasses);
    }, "Class schedule saved.");
  }

  const visibleJobs = jobs.filter((job) => job.status === "Live");
  const registeredClassIds = new Set(registrations.map((registration) => registration.classId));
  const roleBadge = formatRole(profile, activeRole);

  useEffect(() => {
    const host = window as typeof window & {
      SKUNKWORKS_ACADEMY_NAV_ACCOUNT?: {
        source: "portal";
        authenticated: boolean;
        userName?: string;
        workspaceRole?: PortalRole;
        workspaceNavigation?: "sidebar";
        availableWorkspaces?: PortalRole[];
        selectWorkspace?: (role: PortalRole) => void;
        profileUrl?: string;
        settingsUrl?: string;
        signInLabel: string;
        signOutLabel: string;
        signIn: () => void;
        signOut: () => void;
      };
    };

    host.SKUNKWORKS_ACADEMY_NAV_ACCOUNT = {
      source: "portal",
      authenticated: Boolean(profile),
      userName: profile?.name,
      workspaceRole: profile ? activeRole : undefined,
      workspaceNavigation: profile ? "sidebar" : undefined,
      availableWorkspaces: profile ? availableRoles : [],
      selectWorkspace: role => { if (!availableRoles.includes(role)) return; selectRole(role); if (window.location.search) window.location.assign("/"); },
      profileUrl: profile ? new URL("/?account=profile", window.location.origin).href : undefined,
      settingsUrl: profile ? new URL("/?account=settings", window.location.origin).href : undefined,
      signInLabel: "Sign in",
      signOutLabel: "Sign out",
      signIn: () => { void signIn(activeRole); },
      signOut: () => { void signOut(); }
    };
    window.dispatchEvent(new Event("skunkworksacademy:account-change"));

    return () => {
      if (host.SKUNKWORKS_ACADEMY_NAV_ACCOUNT?.source === "portal") {
        delete host.SKUNKWORKS_ACADEMY_NAV_ACCOUNT;
        window.dispatchEvent(new Event("skunkworksacademy:account-change"));
      }
    };
  }, [activeRole, profile?.name, accountKey, instance, availableRoles.join(",")]);

  if (partnerPage) return <main id="main" className="portal-main">
    <h1>Partner portal</h1>
    {auth ? <PartnerAccess key={accountKey} auth={auth} logout={() => void signOut()} /> :
      <button type="button" onClick={() => void instance.loginRedirect({...loginRequest,redirectStartPage:window.location.origin+"/?workspace=partner"})}>Sign in with your partner account</button>}
  </main>;

  if (new URLSearchParams(window.location.search).get("workspace") === "releases") {
    return auth ? <CataloguePublisher key={auth.account.homeAccountId} auth={auth} onExit={()=>void signOut()} /> :
      <main className="portal-main"><h1>Academy publishing</h1><button className="primary-action" onClick={()=>void instance.loginRedirect({...loginRequest,redirectStartPage:window.location.origin+"/?workspace=releases"})}>Sign in with Microsoft</button></main>;
  }
  if (!profile) {
    return <PortalLanding jobs={jobsPage} startupNotice={startupNotice} onSignIn={() => jobsPage ? instance.loginRedirect({ ...loginRequest, redirectStartPage: window.location.origin + "/?workspace=jobs" }) : signIn("Student")} onRegister={() => signIn("Student")} />;
  }

  if (jobsPage && auth) return <Suspense fallback={<main id="main" role="status">Opening your career workspace…</main>}><JobsWorkspace auth={auth} onSignOut={() => void signOut()} /></Suspense>;

  const notifications = auth ? <NotificationBell key={accountKey} auth={auth} isStaff={Boolean(profile.isAdmin)} loadEvents={Boolean(availableRoles.includes("Student") && (accountPage || activeRole !== "Student"))} classes={classes} registrations={registrations} /> : null;
  if (accountPage && auth) return <PortalAccountLayout>{notifications}<AccountPages page={accountPage} auth={auth} profile={profile} activeRole={activeRole} /></PortalAccountLayout>;
  if (new URLSearchParams(window.location.search).get("inbox") === "contact" && auth) return <PortalAccountLayout>{notifications}<ContactInbox auth={auth} isStaff={Boolean(profile.isAdmin)} /></PortalAccountLayout>;

  const requestedAward = new URLSearchParams(window.location.search).get("certificate");
  if(requestedAward)return <PortalAccountLayout>{notifications}<CertificateWallet courseId={requestedAward} auth={auth} isStaff={Boolean(profile.isAdmin)} onSignOut={()=>void signOut()}/></PortalAccountLayout>;



  if (activeRole === "Student") {
    return (
      <>
      {notifications}
      <PortalRequestStatus notice={notice} error={error} loading={loading} />
      <LearnerOnboardingGate enabled={isAcademyLearnerTenant(profile.tenantId, skunkworksTenantId)}>
      {(savedLearnerProfile, editSetup) => <StudentExperience
        savedLearnerProfile={savedLearnerProfile}
        onEditLearnerProfile={editSetup}
        profile={profile}
        portalProfile={portalProfile}
        courses={courses}
        classes={classes}
        registrations={registrations}
        onSignIn={() => void signIn("Student")}
        onSignOut={() => void signOut()}
        onRegister={registerForClass}
        registrationBusyClassId={registrationBusyClassId}
        registrationFeedback={registrationFeedback}
        services={services}
        onRetryServices={() => setRefreshServices((value) => value + 1)}
      />}
      </LearnerOnboardingGate>
      </>
    );
  }

  if (!showLegacyManagement && (activeRole === "Staff" || activeRole === "Instructor")) {
    return <>{notifications}<PortalRequestStatus notice={notice} error={error} loading={loading} /><AcademyWorkspace
      profile={profile}
      role={activeRole}
      courses={courses}
      classes={classes}
      jobs={visibleJobs}
      applications={activeRole === "Staff" ? adminApplications : applications}
      people={activeRole === "Staff" ? adminProfiles : []}
      onManage={() => setShowLegacyManagement(true)}
      services={services}
      onRetryServices={() => setRefreshServices((value) => value + 1)}
      onSignOut={() => void signOut()}
    /></>;
  }

  return (
    <PortalAccountLayout><div className="portal-page">
      {notifications}
      <main id="main" className="portal-main">
        <div className="legacy-portal-toolbar"><button type="button" className="primary-action" onClick={() => setShowLegacyManagement(false)}>← Back to Academy workspace</button><span>Existing management tools · Microsoft Entra secured</span></div>
        <section className="portal-hero" id="overview">
          <div className="hero-copy">
            <p>Skunkworks Academy Portal</p>
            <h1>One operational front door for learners, instructors, staff and Entra-connected Academy services.</h1>
            <span>
              The rebuilt portal exposes the global Academy menu, Microsoft sign-in, Entra Enterprise Application details, course registration, instructor applications, profile capture and staff operations readiness from one responsive interface.
            </span>
            <div className="landing-actions">
              <button type="button" className="primary-action large" onClick={() => void signIn(activeRole)}>
                {profile ? "Refresh Microsoft session" : "Sign in with Microsoft"}
              </button>
              <a className="ghost-action large" href="https://skunkworksacademy.com/self-paced/">Browse self-paced catalogue</a>
            </div>
          </div>
          <div className="landing-stats" aria-label="Portal summary">
            <Metric value={courses.length} label="Courses" />
            <Metric value={classes.length} label="Scheduled classes" />
            <Metric value={visibleJobs.length} label="Instructor roles" />
          </div>
        </section>

        <PortalRequestStatus notice={notice} error={error} loading={loading} />

        <section className="workspace-grid" aria-label="Portal workspaces">
          <div className="section-head full-span">
            <div>
              <p className="eyebrow">Workspace selection</p>
              <h2>{profile ? `${profile.name}'s ${activeRole} workspace` : "Choose your entry path"}</h2>
              <span>Current access: {roleBadge}. Entra roles override the manual preview role after sign-in.</span>
            </div>
          </div>
          {landingRoles.map((item) => (
            <article className={item.role === activeRole ? "role-entry selected" : "role-entry"} key={item.role}>
              <div>
                <p className="eyebrow">{item.role}</p>
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
              </div>
              <button type="button" onClick={() => selectRole(item.role)}>
                Use {item.role} view
              </button>
            </article>
          ))}
        </section>

        <section className="dashboard-grid" aria-label="Portal dashboard">
          <CommandPanel title={roleDefinition.headline} eyebrow="Role capability map">
            <p>{roleDefinition.summary}</p>
            <div className="pill-grid">
              {roleDefinition.capabilities.map((capability) => <span className="pill" key={capability}>{capability}</span>)}
            </div>
            <div className="resource-list">
              {roleDefinition.resources.map((resource) => (
                <article key={resource.title}>
                  <strong>{resource.title}</strong>
                  <span>{resource.detail}</span>
                </article>
              ))}
            </div>
          </CommandPanel>

          <EnterpriseAppPanel health={health} />
        </section>

        <section className="content-grid" aria-label="Courses and classes">
          <CourseSection courses={courses} />
          <ClassSection classes={classes} registeredClassIds={registeredClassIds} activeRole={activeRole} registerForClass={registerForClass} assignClass={assignClass} />
        </section>

        <section className="content-grid" aria-label="Instructor jobs and profile">
          <JobSection jobs={visibleJobs} profile={profile} submitApplication={submitApplication} />
          <ProfilePanel profile={profile} activeRole={activeRole} />
        </section>

        <section className="content-grid" aria-label="Role-specific operations">
          {activeRole === "Instructor" && <ApplicationsPanel applications={applications} />}
          {(activeRole === "Staff" || profile?.isAdmin) && (
            <StaffOperations
              profile={profile}
              applications={adminApplications}
              profiles={adminProfiles}
              jobDraft={jobDraft}
              setJobDraft={setJobDraft}
              classDraft={classDraft}
              setClassDraft={setClassDraft}
              createJob={createJob}
              createClass={createClass}
            />
          )}
        </section>
      </main>
    </div></PortalAccountLayout>
  );
}

function PortalRequestStatus({ notice, error, loading }: { notice: string; error: string; loading: boolean }) {
  return <div className="portal-request-status">
    {error && <div className="alert error" role="alert">{error}</div>}
    {notice && !error && <div className="alert" role="status">{notice}</div>}
    {loading && <div className="alert warning" role="status">Working on your Academy request…</div>}
  </div>;
}

function Metric({ value, label }: { value: number | string; label: string }) {
  return (
    <div>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function CommandPanel({ title, eyebrow, children }: { title: string; eyebrow: string; children: React.ReactNode }) {
  return (
    <article className="command-panel">
      <p className="eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      {children}
    </article>
  );
}

function EnterpriseAppPanel({ health }: { health: PortalHealth | null }) {
  return (
    <CommandPanel title="Microsoft Entra connection" eyebrow="Enterprise application details">
      <p>The portal is wired for MSAL sign-in and API access tokens using the configured Entra application details below.</p>
      <dl className="detail-list">
        {enterpriseAppDetails.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
        <div>
          <dt>API health</dt>
          <dd>{health ? (health.missingSettings.length ? `Missing: ${health.missingSettings.join(", ")}` : "Healthy") : "Not checked"}</dd>
        </div>
      </dl>
    </CommandPanel>
  );
}

function CourseSection({ courses }: { courses: CourseRecord[] }) {
  return (
    <section className="command-panel">
      <p className="eyebrow">Learning catalogue</p>
      <h2>Courses</h2>
      <div className="card-grid">
        {courses.map((course) => (
          <article className="card" key={course.id}>
            <span className="pill">{course.level}</span>
            <h3>{course.title}</h3>
            <p>{course.description}</p>
            <dl>
              <div><dt>Duration</dt><dd>{course.duration}</dd></div>
              <div><dt>Status</dt><dd>{course.status}</dd></div>
            </dl>
          </article>
        ))}
      </div>
    </section>
  );
}

function ClassSection({
  classes,
  registeredClassIds,
  activeRole,
  registerForClass,
  assignClass
}: {
  classes: ClassSession[];
  registeredClassIds: Set<string>;
  activeRole: PortalRole;
  registerForClass: (classId: string) => Promise<void>;
  assignClass: (classId: string) => Promise<void>;
}) {
  return (
    <section className="command-panel">
      <p className="eyebrow">Scheduling</p>
      <h2>Classes</h2>
      <div className="card-grid">
        {classes.map((classItem) => (
          <article className="card" key={classItem.id}>
            <span className="pill success">{classItem.status}</span>
            <h3>{classItem.title}</h3>
            <p>{classItem.courseTitle}</p>
            <dl>
              <div><dt>Schedule</dt><dd>{classItem.schedule}</dd></div>
              <div><dt>Mode</dt><dd>{classItem.modality}</dd></div>
              <div><dt>Instructor</dt><dd>{classItem.instructor}</dd></div>
              <div><dt>Seats</dt><dd>{classItem.enrolled}/{classItem.seats}</dd></div>
            </dl>
            {activeRole === "Student" && (
              <button type="button" disabled={registeredClassIds.has(classItem.id)} onClick={() => void registerForClass(classItem.id)}>
                {registeredClassIds.has(classItem.id) ? "Registered" : "Register"}
              </button>
            )}
            {activeRole === "Instructor" && <button type="button" onClick={() => void assignClass(classItem.id)}>Assign to me</button>}
          </article>
        ))}
      </div>
    </section>
  );
}

function JobSection({ jobs, profile, submitApplication }: { jobs: JobPosting[]; profile: UserProfile | null; submitApplication: (event: FormEvent<HTMLFormElement>) => Promise<void> }) {
  return (
    <section className="command-panel">
      <p className="eyebrow">Instructor pipeline</p>
      <h2>Open roles</h2>
      <div className="card-grid">
        {jobs.map((job) => (
          <article className="card" key={job.id}>
            <span className="pill">{job.modality}</span>
            <h3>{job.title}</h3>
            <p>{job.description}</p>
            <dl>
              <div><dt>Programme</dt><dd>{job.programme}</dd></div>
              <div><dt>Rate</dt><dd>{job.rateBand || "TBC"}</dd></div>
              <div><dt>Applicants</dt><dd>{job.applicants}</dd></div>
            </dl>
          </article>
        ))}
      </div>

      <form className="form-panel" onSubmit={(event) => void submitApplication(event)}>
        <h3 className="full">Apply for an instructor role</h3>
        <label>Role
          <select name="jobId" required>
            {jobs.map((job) => <option value={job.id} key={job.id}>{job.title}</option>)}
          </select>
        </label>
        <label>Name<input name="applicantName" required defaultValue={profile?.name ?? ""} /></label>
        <label>Email<input name="applicantEmail" required type="email" defaultValue={profile?.username ?? ""} /></label>
        <label>Phone<input name="phone" /></label>
        <label>Discipline<input name="discipline" placeholder="Microsoft, IBM, Cisco, AI, Security..." /></label>
        <label>Availability<input name="availability" placeholder="Weekdays, evenings, remote, onsite..." /></label>
        <label className="full">Experience<textarea name="experience" required placeholder="Summarise delivery capability, certifications, labs, and preferred courses." /></label>
        <label className="full">CV / resume<input name="resume" type="file" /></label>
        <button type="submit">Submit application</button>
      </form>
    </section>
  );
}

function ProfilePanel({ profile, activeRole }: { profile: UserProfile | null; activeRole: PortalRole }) {
  return (
    <section className="command-panel">
      <p className="eyebrow">Identity and profile</p>
      <h2>{profile ? "Connected Microsoft profile" : "Profile capture"}</h2>
      <dl className="detail-list compact">
        <div><dt>Name</dt><dd>{profile?.name ?? "Not signed in"}</dd></div>
        <div><dt>Email</dt><dd>{profile?.username ?? "Sign in required"}</dd></div>
        <div><dt>Tenant</dt><dd>{profile?.tenantId ?? skunkworksTenantId}</dd></div>
        <div><dt>Role</dt><dd>{formatRole(profile, activeRole)}</dd></div>
      </dl>
      <p>Manage your Academy details on your account pages. Microsoft sign-in and permissions are administered separately.</p>
      <div className="landing-actions"><a className="primary-action" href="/?account=profile">Edit profile</a><a className="ghost-action" href="/?account=settings">Settings</a></div>
    </section>
  );
}

function ApplicationsPanel({ applications }: { applications: ApplicationRecord[] }) {
  return (
    <section className="command-panel full-width">
      <p className="eyebrow">Instructor status</p>
      <h2>My applications</h2>
      <RecordList empty="No applications submitted yet." records={applications.map((application) => ({
        id: application.id,
        title: application.jobTitle,
        detail: `${application.status} · ${application.owner || "Unassigned"} · ${application.submittedAt}`
      }))} />
    </section>
  );
}

function RegistrationsPanel({ registrations }: { registrations: ClassRegistrationRecord[] }) {
  return (
    <section className="command-panel full-width">
      <p className="eyebrow">Student status</p>
      <h2>My class registrations</h2>
      <RecordList empty="No class registrations yet." records={registrations.map((registration) => ({
        id: registration.id,
        title: registration.classTitle,
        detail: `${registration.courseTitle} · ${registration.status} · ${registration.registeredAt}`
      }))} />
    </section>
  );
}

function StaffOperations({
  profile,
  applications,
  profiles,
  jobDraft,
  setJobDraft,
  classDraft,
  setClassDraft,
  createJob,
  createClass
}: {
  profile: UserProfile | null;
  applications: ApplicationRecord[];
  profiles: PortalProfile[];
  jobDraft: JobInput;
  setJobDraft: React.Dispatch<React.SetStateAction<JobInput>>;
  classDraft: ClassInput;
  setClassDraft: React.Dispatch<React.SetStateAction<ClassInput>>;
  createJob: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  createClass: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  return (
    <section className="command-panel full-width">
      <p className="eyebrow">Staff operations</p>
      <h2>Admin control surface</h2>
      {!profile?.isAdmin && <div className="alert warning">Staff writes require `Portal.Admin` or `Portal.Staff` app role assignment in the Enterprise Application.</div>}
      <div className="content-grid embedded">
        <form className="form-panel" onSubmit={(event) => void createJob(event)}>
          <h3 className="full">Create job posting</h3>
          <label>Title<input value={jobDraft.title} onChange={(event) => setJobDraft((current) => ({ ...current, title: event.target.value }))} required /></label>
          <label>Programme<input value={jobDraft.programme} onChange={(event) => setJobDraft((current) => ({ ...current, programme: event.target.value }))} /></label>
          <label>Modality<input value={jobDraft.modality} onChange={(event) => setJobDraft((current) => ({ ...current, modality: event.target.value }))} /></label>
          <label>Rate band<input value={jobDraft.rateBand} onChange={(event) => setJobDraft((current) => ({ ...current, rateBand: event.target.value }))} /></label>
          <label>Status
            <select value={jobDraft.status} onChange={(event) => setJobDraft((current) => ({ ...current, status: event.target.value as JobInput["status"] }))}>
              <option value="Draft">Draft</option>
              <option value="Live">Live</option>
              <option value="Closed">Closed</option>
            </select>
          </label>
          <label>Closing date<input type="date" value={jobDraft.closingDate} onChange={(event) => setJobDraft((current) => ({ ...current, closingDate: event.target.value }))} /></label>
          <label className="full">Description<textarea value={jobDraft.description} onChange={(event) => setJobDraft((current) => ({ ...current, description: event.target.value }))} /></label>
          <button type="submit" disabled={!profile?.isAdmin}>Save job</button>
        </form>

        <form className="form-panel" onSubmit={(event) => void createClass(event)}>
          <h3 className="full">Create class schedule</h3>
          <label>Course ID<input value={classDraft.courseId} onChange={(event) => setClassDraft((current) => ({ ...current, courseId: event.target.value }))} required /></label>
          <label>Course title<input value={classDraft.courseTitle} onChange={(event) => setClassDraft((current) => ({ ...current, courseTitle: event.target.value }))} required /></label>
          <label>Class title<input value={classDraft.title} onChange={(event) => setClassDraft((current) => ({ ...current, title: event.target.value }))} required /></label>
          <label>Schedule<input value={classDraft.schedule} onChange={(event) => setClassDraft((current) => ({ ...current, schedule: event.target.value }))} /></label>
          <label>Instructor<input value={classDraft.instructor} onChange={(event) => setClassDraft((current) => ({ ...current, instructor: event.target.value }))} /></label>
          <label>Seats<input type="number" min="1" value={classDraft.seats} onChange={(event) => setClassDraft((current) => ({ ...current, seats: Number(event.target.value) }))} /></label>
          <button type="submit" disabled={!profile?.isAdmin}>Save class</button>
        </form>
      </div>
      <div className="content-grid embedded">
        <RecordList empty="No admin applications loaded." records={applications.map((application) => ({ id: application.id, title: application.applicantName, detail: `${application.jobTitle} · ${application.status}` }))} />
        <RecordList empty="No profiles loaded." records={profiles.map((portalProfile) => ({ id: portalProfile.id, title: portalProfile.displayName, detail: `${portalProfile.portalRole} · ${portalProfile.email}` }))} />
      </div>
    </section>
  );
}

function RecordList({ empty, records }: { empty: string; records: Array<{ id: string; title: string; detail: string }> }) {
  if (records.length === 0) return <p>{empty}</p>;
  return (
    <div className="record-list">
      {records.map((record) => (
        <article key={record.id}>
          <strong>{record.title}</strong>
          <span>{record.detail}</span>
        </article>
      ))}
    </div>
  );
}

function PartnerAccess({auth,logout}:{auth:Parameters<typeof partnerAccess>[0];logout:()=>void}) {
  const {instance,account}=auth;
  const [message,setMessage]=useState("Checking partner access…");
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let current=true;
    setMessage("Checking partner access…");
    partnerAccess({instance,account}).then(result=>{
      if(current) setMessage(result.organisation ? "Approved organisation · "+result.organisation : "Organisation name unavailable.");
    }).catch((error:unknown)=>{
      if(current) setMessage(error instanceof PortalApiError && error.status===403 ?
        "Access denied. An approved organisation and active membership are required." :
        error instanceof PortalApiError && error.status===401 ? "Please sign out and sign in again." :
        "Partner access is temporarily unavailable. Please try again.");
    });
    return ()=>{current=false};
  },[instance,account,attempt]);
  return <section><p role="status">{message}</p>
    <button type="button" onClick={()=>retry(n=>n+1)}>Check again</button>
    <button type="button" onClick={logout}>Sign out</button>
  </section>;
}
