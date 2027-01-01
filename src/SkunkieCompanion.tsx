import { FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMsal } from "@azure/msal-react";
import type { AccountInfo } from "@azure/msal-browser";
import { apiScope } from "./authConfig";
import { isJobsPage, selectedPortalAccount, portalAccountKey } from "./jobs/account";
import { careerExercises, careerGuideReply } from "./jobs/career-guide";
import { PortalApiError } from "./api-error";
import { learningErrorMessage } from "./learning-errors";
import { SkunkieAvatar, useSkunkieMotion } from "./SkunkieAvatar";
import { readSkunkiePreferences, saveSkunkiePreferences } from "./skunkie-preferences";
import { useSkunkieVoice } from "./useSkunkieVoice";
import "./skunkie-companion.css";
import { faculty, requestedTutor } from "./faculty";
import { isTutorId, tutorIds, type TutorId } from "./faculty-ids";

type CourseOption = { id: string; title: string };
type CourseSourceReference = {
  kind: "course" | "lesson";
  courseId: string;
  id: string;
  title: string;
  mediaType?: "pdf" | "video";
};
type ChatMessage = { role: "user" | "assistant"; content: string; sources?: CourseSourceReference[] };
type MonthlyAllowance = { currency: "USD"; limitUsd: 1; remainingUsd: number; resetsAt: string; exhausted: boolean };
type StatusReason = "not_eligible" | "monthly_limit" | "budget_unavailable";
function enrolledCourseOptions(courses: unknown, enrolments: unknown): CourseOption[] {
  if (!Array.isArray(courses) || !Array.isArray(enrolments)) return [];
  const enrolledIds = new Set<string>(enrolments.flatMap(item => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    return typeof record.courseId === "string" && ["active", "completed"].includes(String(record.status))
      ? [record.courseId] : [];
  }));
  return courses.flatMap(item => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    return typeof record.id === "string" && enrolledIds.has(record.id) && record.status === "published" &&
      typeof record.title === "string" && record.title.trim()
      ? [{ id: record.id, title: record.title.trim().slice(0, 200) }] : [];
  });
}
function courseSourceReferences(value: unknown): CourseSourceReference[] {
  if (!Array.isArray(value)) return [];
  const references: CourseSourceReference[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const source = item as Record<string, unknown>;
    if ((source.kind !== "course" && source.kind !== "lesson") ||
        typeof source.courseId !== "string" || source.courseId.length > 128 ||
        typeof source.id !== "string" || source.id.length > 128 ||
        typeof source.title !== "string" || !source.title.trim() || source.title.length > 200) continue;
    if (source.kind === "course") {
      references.push({ kind: "course", courseId: source.courseId, id: source.id, title: source.title });
    } else if (source.mediaType === "pdf" || source.mediaType === "video") {
      references.push({
        kind: "lesson", courseId: source.courseId, id: source.id, title: source.title,
        mediaType: source.mediaType
      });
    }
  }
  return references.slice(0, 41);
}
function monthlyAllowance(value: unknown): MonthlyAllowance | null {
  if (!value || typeof value !== "object") return null;
  const budget = value as Partial<MonthlyAllowance>;
  if (budget.currency !== "USD" || budget.limitUsd !== 1 || typeof budget.remainingUsd !== "number" ||
      !Number.isFinite(budget.remainingUsd) || budget.remainingUsd < 0 || budget.remainingUsd > budget.limitUsd ||
      typeof budget.exhausted !== "boolean" || typeof budget.resetsAt !== "string" || !Number.isFinite(Date.parse(budget.resetsAt))) return null;
  return budget as MonthlyAllowance;
}
function allowanceAmount(value: number) {
  return value > 0 && value < 0.01 ? "less than US$0.01" : `US$${value.toFixed(2)}`;
}
function allowanceReset(value: string) {
  return `${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg" }).format(new Date(value))} SAST`;
}
function greeting(id: TutorId): ChatMessage {
  return { role: "assistant", content: faculty[id].greeting };
}
const productionApiBaseUrl = "https://api.skunkworksacademy.com/api";
function apiBaseUrl() {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  return ["localhost", "127.0.0.1"].includes(window.location.hostname) ? "/api" : productionApiBaseUrl;
}

function AstrixPortrait({ open }: { open: boolean }) {
  const { reduced, visible } = useSkunkieMotion();
  const [waving, setWaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setWaving(open); }, [open]);
  useEffect(() => {
    if (!visible || reduced) setWaving(false);
  }, [open, visible, reduced]);
  const animate = open && visible && !reduced && waving;
  useEffect(() => {
    if (!animate) { setLoaded(false); return; }
    if (!loaded) return;
    // The supplied looping GIF has 20 frames of 160 ms each.
    const timer = window.setTimeout(() => setWaving(false), 3200);
    return () => window.clearTimeout(timer);
  }, [animate, loaded]);
  return <img className="skunkie-avatar skunkie__portrait skunkie__astrix" alt=""
    src={animate ? "/assets/faculty/astrix-wave.gif" : faculty.astrix.portrait}
    onLoad={animate ? () => setLoaded(true) : undefined}
    onError={animate ? () => setWaving(false) : undefined} />;
}

export function SkunkieCompanion() {
  const { accounts, instance } = useMsal();
  const [onboarding, setOnboarding] = useState(() => typeof document !== "undefined" && document.body.hasAttribute("data-portal-onboarding"));
  useEffect(() => {
    const update = (event: Event) => setOnboarding((event as CustomEvent<{ active: boolean }>).detail?.active === true);
    window.addEventListener("skunkworksacademy:onboarding-state", update);
    // App's child gate may publish before this sibling's effect subscribes.
    setOnboarding(document.body.hasAttribute("data-portal-onboarding"));
    return () => window.removeEventListener("skunkworksacademy:onboarding-state", update);
  }, []);
  const account = selectedPortalAccount(accounts, instance);
  // Keying destroys all conversation/voice/request state before another account renders.
  return account ? <AccountSkunkie key={portalAccountKey(account)} account={account} suppressed={onboarding} /> : null;
}

function AccountSkunkie({ account, suppressed }: { account: AccountInfo; suppressed: boolean }) {
  const { instance } = useMsal();
  const jobs = isJobsPage();
  const [entry] = useState(requestedTutor);
  const [language, setLanguage] = useState("en-ZA");
  const [tutorId, setTutorId] = useState<TutorId>(entry ?? "skunky");
  const tutor = faculty[tutorId];
  const companion = jobs ? "Skunkie" : tutor.name;
  const conversations = useRef<Partial<Record<TutorId, { input: string; messages: ChatMessage[] }>>>({});
  const [supported, setSupported] = useState<TutorId[]>([]);
  const specialist = !jobs && tutorId !== "skunky";
  const waitingForTutor = specialist && !supported.includes(tutorId);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!jobs || suppressed) return;
    const show = () => setOpen(true);
    window.addEventListener("academy:open-jobs-companion", show);
    return () => window.removeEventListener("academy:open-jobs-companion", show);
  }, [jobs, suppressed]);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [chatError, setChatError] = useState("");
  const [statusError, setStatusError] = useState("");
  const [allowance, setAllowance] = useState<MonthlyAllowance | null>(null);
  const [allowanceStale, setAllowanceStale] = useState(false);
  const [statusReason, setStatusReason] = useState<StatusReason | null>(null);
  const [checkingAllowance, setCheckingAllowance] = useState(false);
  const [statusRequest, setStatusRequest] = useState(0);
  const [preferenceNotice, setPreferenceNotice] = useState("");
  const [preferences, setPreferences] = useState(() => readSkunkiePreferences(portalAccountKey(account)));
  const preferenceRef = useRef(preferences); preferenceRef.current = preferences;
  const [serviceState, setServiceState] = useState<"unknown" | "configured" | "ready" | "unavailable">("unknown");
  const [messages, setMessages] = useState<ChatMessage[]>([jobs ? { role: "assistant", content: "What would you like to work on? Choose a career exercise or write a question about your job search." } : greeting(tutorId)]);
  const [courseOptions, setCourseOptions] = useState<CourseOption[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [courseLoading, setCourseLoading] = useState(false);
  const [courseRequested, setCourseRequested] = useState(false);
  const [courseError, setCourseError] = useState("");
  const [guideMessages, setGuideMessages] = useState<ChatMessage[]>([{ role: "assistant", content: "What are you working on in your job search? Ask about vacancies, CVs, interviews, pay or following up." }]);
  const [useJobsAi, setUseJobsAi] = useState(false);
  const canUseJobsAi = (serviceState === "configured" || serviceState === "ready") && !allowance?.exhausted && statusReason !== "not_eligible";
  const guided = jobs && !useJobsAi;
  const visibleMessages = guided ? guideMessages : messages;
  const [wave, setWave] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const allowanceGeneration = useRef(0);
  const voice = useSkunkieVoice(`${portalAccountKey(account)}:${tutorId}`, open && !suppressed, text => setInput(current => `${current}${current.trim() ? " " : ""}${text}`.slice(0, 4000)), jobs ? undefined : { ...tutor.voice, language: tutorId === "xefinia" ? language : undefined });
  const pageContext = useMemo(() => {
    if (jobs) return { mode: "jobs", title: "Academy Jobs", path: "/", heading: "Career workspace" };
    const course = selectedCourseId ? { courseId: selectedCourseId } : {};
    return specialist ? { tutor: tutorId, ...course } : {
      tutor: tutorId, title: document.title, path: window.location.pathname,
      heading: document.querySelector("h1")?.textContent?.trim() || undefined, ...course
    };
  }, [open, jobs, specialist, tutorId, selectedCourseId]);

  function changeCourse(courseId: string) {
    if (busy || selectedCourseId === courseId) return;
    setSelectedCourseId(courseId);
    conversations.current = {};
    setMessages([greeting(tutorId)]);
    setChatError("");
  }

  function changeTutor(id: string) {
    if (jobs || busy || !isTutorId(id) || tutorId === id) return;
    voice.stopAudio();
    conversations.current[tutorId] = { input, messages };
    const saved = conversations.current[id];
    setTutorId(id);
    setMessages(saved?.messages ?? [greeting(id)]);
    setInput(saved?.input ?? "");
    setChatError("");
  }

  function cancelRequest() {
    if (requestRef.current) setAllowanceStale(true);
    generation.current++; requestRef.current?.abort(); requestRef.current = null; setBusy(false);
  }
  function close() {
    cancelRequest(); voice.stopAudio(); setOpen(false);
    const trigger = jobs ? document.getElementById("jobs-open-skunkie") : launcherRef.current;
    trigger?.focus({ preventScroll: true });
  }
  function changePreference(change: Partial<typeof preferences>) {
    const next = { ...preferences, ...change }; setPreferences(next);
    setPreferenceNotice(saveSkunkiePreferences(portalAccountKey(account), next) ? "" : "This browser cannot remember the choice. It still applies for this session.");
    if (change.readReplies === false) voice.stopAudio();
  }
  useEffect(() => () => { generation.current++; requestRef.current?.abort(); }, []);
  useEffect(() => {
    if (suppressed) { cancelRequest(); setOpen(false); }
    else {
      setPreferences(readSkunkiePreferences(portalAccountKey(account)));
      if (entry && !document.body.hasAttribute("data-portal-onboarding")) setOpen(true);
    }
  }, [entry, suppressed, portalAccountKey(account)]);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true }); setWave(true);
    const timer = window.setTimeout(() => setWave(false), 1200);
    function onEscape(event: KeyboardEvent) { if (event.key === "Escape") close(); }
    window.addEventListener("keydown", onEscape);
    return () => { window.clearTimeout(timer); window.removeEventListener("keydown", onEscape); };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || suppressed) return;
    // Measure after React commits the new reply; instant scrolling respects reduced motion.
    const log = logRef.current;
    log?.scrollTo({ top: log.scrollHeight, behavior: "instant" });
  }, [visibleMessages, open, suppressed]);

  useEffect(() => {
    if (!open || jobs || !courseRequested) return;
    let cancelled = false;
    const controller = new AbortController();
    setCourseLoading(true); setCourseError("");
    void (async () => {
      try {
        const token = await instance.acquireTokenSilent({ account, scopes: [apiScope] });
        if (cancelled) return;
        const headers = { Authorization: `Bearer ${token.accessToken}` };
        const [coursesResponse, enrolmentsResponse] = await Promise.all([
          fetch(`${apiBaseUrl()}/lms/me/courses`, { headers, signal: controller.signal }),
          fetch(`${apiBaseUrl()}/lms/me/enrolments`, { headers, signal: controller.signal })
        ]);
        if (!coursesResponse.ok || !enrolmentsResponse.ok) throw new Error("LMS access unavailable");
        const [courses, enrolments] = await Promise.all([coursesResponse.json(), enrolmentsResponse.json()]);
        if (cancelled) return;
        const options = enrolledCourseOptions(courses, enrolments);
        setCourseOptions(options);
        setSelectedCourseId(current => options.some(course => course.id === current) ? current : "");
      } catch {
        if (!cancelled) {
          setCourseOptions([]);
          setSelectedCourseId("");
          setCourseError("Enrolled course context is unavailable. General chat remains available.");
        }
      } finally {
        if (!cancelled) setCourseLoading(false);
      }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [open, jobs, courseRequested, instance, account]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const controller = new AbortController();
    const current = ++allowanceGeneration.current;
    setStatusError(""); setCheckingAllowance(true); setSupported([]);
    void (async () => {
      try {
        const token = await instance.acquireTokenSilent({ account, scopes: [apiScope] });
        if (cancelled) return;
        const response = await fetch(`${apiBaseUrl()}/skunkie/status`, { headers: { Authorization: `Bearer ${token.accessToken}` }, signal: controller.signal });
        if (!response.ok) throw new PortalApiError(response.status, "Service status request failed");
        const result = await response.json() as { available?: boolean; budget?: unknown; tutors?: unknown; reason?: StatusReason };
        if (cancelled) return;
        // A reply can supersede this budget without superseding the API's tutor list.
        setSupported(Array.isArray(result.tutors) ? result.tutors.filter(isTutorId) : []);
        if (current !== allowanceGeneration.current) return;
        const budget = monthlyAllowance(result.budget);
        const reason = ["not_eligible", "monthly_limit", "budget_unavailable"].includes(result.reason || "") ? result.reason! : null;
        setStatusReason(reason);
        if (budget) { setAllowance(budget); setAllowanceStale(false); }
        else if (reason === "not_eligible") { setAllowance(null); setAllowanceStale(false); }
        else setAllowanceStale(true);
        setServiceState(result.available === true || (reason === "monthly_limit" && budget?.exhausted) ? "configured" : "unavailable");
        if (reason === "budget_unavailable") setStatusError("Your monthly AI allowance could not be checked. Try again later. Your question stays here.");
      } catch (error) {
        if (!cancelled && current === allowanceGeneration.current) {
          setServiceState("unknown"); setAllowanceStale(true); setStatusError(learningErrorMessage(error, "skunkie"));
        }
      } finally {
        if (!cancelled && current === allowanceGeneration.current) setCheckingAllowance(false);
      }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [open, portalAccountKey(account), instance, statusRequest]);

  function guide(question: string) {
    voice.stopAudio();
    const reply = careerGuideReply(question);
    setGuideMessages(previous => [...previous, { role: "user", content: question }, { role: "assistant", content: reply }]);
    if (preferenceRef.current.readReplies) voice.speak(reply);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = input.trim();
    if (!message || busy || waitingForTutor) return;
    if (guided) { guide(message); setInput(""); return; }
    if (allowance?.exhausted || statusReason === "not_eligible") return;
    // A delayed opening-status response must not replace the budget returned by this chat.
    allowanceGeneration.current++; setCheckingAllowance(false);
    voice.stopAudio(); setBusy(true); setChatError("");
    const current = ++generation.current;
    const controller = new AbortController(); requestRef.current = controller;
    const timeout = window.setTimeout(() => {
      if (current !== generation.current) return;
      controller.abort(); generation.current++; requestRef.current = null; setBusy(false);
      setAllowanceStale(true);
      setChatError("The learning service took too long to respond. Your question is still available to retry.");
    }, 30000);
    try {
      const token = await instance.acquireTokenSilent({ account, scopes: [apiScope] });
      if (current !== generation.current || controller.signal.aborted) return;
      const response = await fetch(`${apiBaseUrl()}/skunkie/chat`, {
        method: "POST", headers: { Authorization: `Bearer ${token.accessToken}`, "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ message, history: messages.slice(-8), context: pageContext })
      });
      if (current !== generation.current) return;
      const body = await response.json().catch(() => null) as { reply?: unknown; tutor?: unknown; code?: unknown; budget?: unknown; sources?: unknown } | null;
      if (current !== generation.current) return;
      const budget = monthlyAllowance(body?.budget);
      if (!response.ok) {
        if (response.status === 429 && body?.code === "monthly_ai_limit" && budget?.exhausted) {
          setAllowance(budget); setAllowanceStale(false); setStatusReason("monthly_limit");
          setServiceState("configured"); setStatusError(""); return;
        }
        setAllowanceStale(true);
        setServiceState(response.status === 401 || response.status === 403 ? "unknown" : "unavailable");
        const reason = response.status === 404 ? "The Academy chat endpoint is unavailable. The service deployment needs attention." : learningErrorMessage(new PortalApiError(response.status, "Chat request failed"), "skunkie");
        setChatError(reason); return;
      }
      if (typeof body?.reply !== "string" || !body.reply.trim()) throw new Error("Empty learning service response");
      if (specialist && body.tutor !== tutorId) {
        setSupported([]); setAllowanceStale(true);
        setChatError("The service could not confirm this tutor. Check your allowance before trying again.");
        return;
      }
      const reply = body.reply;
      const sources = courseSourceReferences(body.sources);
      if (budget) { setAllowance(budget); setAllowanceStale(false); }
      else setAllowanceStale(true);
      setStatusReason(null);
      setMessages(value => [...value, { role: "user", content: message }, {
        role: "assistant", content: reply, ...(sources.length ? { sources } : {})
      }]);
      setInput(value => value.trim() === message ? "" : value);
      setServiceState("ready"); setStatusError("");
      if (preferenceRef.current.readReplies) voice.speak(reply);
    } catch (error) {
      if (current !== generation.current) return;
      setServiceState("unavailable"); setAllowanceStale(true);
      setChatError(error instanceof Error && error.name === "AbortError" ? "The learning service took too long to respond. Your question is still available to retry." : learningErrorMessage(error, "skunkie"));
    } finally {
      window.clearTimeout(timeout);
      if (current === generation.current) { requestRef.current = null; setBusy(false); }
    }
  }

  const activity = voice.listening ? "listening" : voice.speaking ? "speaking" : busy ? "thinking" : wave ? "wave" : "idle";
  if (suppressed || (jobs && !open)) return null;
  return <aside className={`skunkie ${open ? "skunkie--open" : ""} ${preferences.showAvatar ? "" : "skunkie--chat-only"}`} aria-label={companion + " AI learning companion"}>
    {open && <section id="skunkie-panel" className="skunkie__panel" role="dialog" aria-modal="false" aria-labelledby="skunkie-title">
      <header className="skunkie__header"><div><strong id="skunkie-title">{companion}</strong><span>{jobs ? "Jobs companion" : tutor.subject}</span></div>
        {!jobs && <select className="skunkie__tutor" aria-label="Faculty tutor" value={tutorId} disabled={busy} onChange={event => changeTutor(event.target.value)}>
          {tutorIds.map(id => <option key={id} value={id}>{faculty[id].name}</option>)}
        </select>}
        <button type="button" ref={closeRef} onClick={close} aria-label={"Close " + companion}>×</button></header>
      <div className="skunkie__messages" ref={logRef} role="log" aria-live="polite" aria-relevant="additions text">
        {visibleMessages.map((item, index) => <div key={`${item.role}-${index}`} className={`skunkie__message skunkie__message--${item.role}`}>
          {item.content}
          {item.role === "assistant" && item.sources?.length ? <div className="skunkie__sources">
            <strong>Course outline references · metadata only</strong>
            <ul>{item.sources.map(source => <li key={`${source.kind}-${source.courseId}-${source.id}`}>
              {source.kind === "course" ? "Course" : `Lesson · ${source.mediaType}`}: {source.title} <code>{source.id}</code>
            </li>)}</ul>
          </div> : null}
        </div>)}
        {busy && <p role="status">Thinking… <button type="button" onClick={cancelRequest}>Cancel response</button></p>}
      </div>
      {chatError && <div className="skunkie__error" role="alert"><p>{chatError}</p><button type="button" onClick={() => setChatError("")}>Dismiss</button></div>}
      {serviceState === "unavailable" && !chatError && !statusError && statusReason !== "not_eligible" && <p className="skunkie__service-notice" role="status">The learning service is currently unavailable. Your question will be retained if sending fails.</p>}
      {statusError && !chatError && !guided && <p className="skunkie__service-notice" role="status">{statusError}</p>}
      {waitingForTutor && !checkingAllowance && !allowance?.exhausted && !statusReason && !statusError && !chatError && serviceState !== "unavailable" &&
        <p className="skunkie__service-notice" role="status">{companion} is unavailable. Choose Skunky or check your allowance again later.</p>}
      <div id="skunkie-allowance" className="skunkie__allowance" aria-label="Monthly AI allowance">
        <div role="status" aria-live="polite">
          {statusReason === "not_eligible" ? <p>{jobs ? "Guided career exercises are available. AI chat uses the Academy student allowance." : "The monthly AI allowance is available to Student accounts. This account is not eligible."}</p> : allowance ? <>
            <p><strong>{allowanceStale ? "Last confirmed allowance" : "Monthly AI allowance"}:</strong> {allowanceAmount(allowance.remainingUsd)} of US$1.00 available.</p>
            <p>{!jobs && "Shared by all tutors. "}Available allowance excludes pending reply reservations. Resets <time dateTime={allowance.resetsAt}>{allowanceReset(allowance.resetsAt)}</time>.</p>
            {allowance.exhausted && <p>You cannot start another reply under this month’s allowance. You can keep editing your question.</p>}
          </> : <p>Monthly AI allowance: {checkingAllowance ? "checking…" : "not currently available."}</p>}
        </div>
        <button type="button" disabled={busy || checkingAllowance} onClick={() => setStatusRequest(value => value + 1)}>{checkingAllowance ? "Checking allowance…" : "Check allowance"}</button>
      </div>
      {jobs && (canUseJobsAi || useJobsAi) && <div className="skunkie__quick-actions"><button type="button" disabled={busy} onClick={() => {
        setUseJobsAi(!useJobsAi); setInput(""); setChatError(""); voice.stopAudio();
      }}>{guided ? "Switch to Azure AI chat" : "Switch to the career guide"}</button></div>}
      {!jobs && <div className="skunkie__course-context">
        <label htmlFor="skunkie-course-context">Course context</label>
        <select id="skunkie-course-context" aria-label="Course context" value={selectedCourseId} disabled={busy || courseLoading} onFocus={() => setCourseRequested(true)} onChange={event => changeCourse(event.target.value)}>
          <option value="">{courseLoading ? "Loading enrolled courses…" : "General chat"}</option>
          {courseOptions.map(course => <option key={course.id} value={course.id}>{course.title}</option>)}
        </select>
        {courseError ? <p role="status">{courseError}</p> : !courseLoading && courseRequested && courseOptions.length === 0 ? <p>No authorised course enrolments were returned.</p> : !courseRequested ? <p>Choose a course to load your enrolments.</p> : null}
      </div>}
      <p id="skunkie-processing" className="skunkie__notice">{guided ? "Career guide. Your typed questions stay in this browser. Choose an exercise or ask a question below." : specialist ? "When you send, Azure AI processes your message, tutor choice and recent chat with this tutor globally. Selected course context is included when chosen. Microphone input is a separate browser feature." : "When you send, Azure AI processes your message, recent chat history and page context globally. Selected course context is included when chosen. Microphone input is a separate browser feature."}</p>
      {guided && <div className="skunkie__quick-actions" aria-label="Guided career exercises">{Object.keys(careerExercises).map(label =>
        <button type="button" key={label} disabled={busy} onClick={() => guide(label)}>{label}</button>)}</div>}
      {!jobs && <div className="skunkie__quick-actions" aria-label="Suggested prompts">{tutor.prompts.map(prompt => <button key={prompt} type="button" onClick={() => setInput(prompt)}>{prompt}</button>)}</div>}
      <form className="skunkie__form" onSubmit={event => void send(event)}><label htmlFor="skunkie-input" className="sr-only">Ask {companion}</label>
        <textarea id="skunkie-input" value={input} onChange={event => setInput(event.target.value)} aria-describedby="skunkie-allowance skunkie-processing" maxLength={4000} rows={2} placeholder={"Ask " + companion + "…"} />
        <button type="submit" disabled={busy || waitingForTutor || !input.trim() || (!guided && (allowance?.exhausted || statusReason === "not_eligible"))}>Send</button></form>
      <div className="skunkie__voice-controls">
        {tutorId === "xefinia" && (voice.canSpeak || voice.canListen) && <label>Speech language
          <select className="skunkie__tutor" value={language} disabled={busy} onChange={event => { voice.stopAudio(); setLanguage(event.target.value); }}>
            <option value="en-ZA">English</option><option value="zu-ZA">isiZulu</option><option value="af-ZA">Afrikaans</option>
            <option value="xh-ZA">isiXhosa</option><option value="fr-FR">Français</option><option value="pt-PT">Português</option>
          </select>
        </label>}
        {voice.canListen ? <button type="button" onClick={voice.starting || voice.listening ? voice.stopListening : voice.startListening} disabled={busy}>{voice.starting ? "Cancel microphone startup" : voice.listening ? "Stop microphone" : "Use microphone"}</button> : <span>{voice.unavailableReason}</span>}
        {voice.canSpeak && <label><input type="checkbox" checked={preferences.readReplies} onChange={event => changePreference({ readReplies: event.target.checked })} /> Read replies aloud</label>}
        {!jobs && voice.canSpeak && !voice.speaking && !voice.listening && !voice.starting && <button type="button" disabled={busy} onClick={() => voice.speak(tutor.greeting, "en-ZA")}>Hear {companion}’s introduction</button>}
        {voice.speaking && <button type="button" onClick={voice.stopAudio}>Stop reading</button>}
      </div>
      {voice.starting && <p role="status" className="skunkie__notice">Starting microphone… Check your browser for a permission prompt. You can cancel while it starts.</p>}
      <p className="skunkie__notice">{voice.listening ? "Listening. Your words fill the message box; review them before sending. " : ""}Voice is provided by your browser and may use its online speech service. The microphone starts only when you choose it.</p>
      {(voice.notice || preferenceNotice) && <p role="status" className="skunkie__notice">{voice.notice || preferenceNotice}</p>}
      <div className="skunkie__preferences"><button type="button" onClick={() => changePreference({ showAvatar: !preferences.showAvatar })}>{preferences.showAvatar ? "Hide avatar · chat only" : `Show ${companion} avatar`}</button><small>AI can make mistakes. Verify important information.</small></div>
    </section>}
    <button type="button" className="skunkie__launcher" ref={launcherRef} onClick={() => open ? close() : setOpen(true)} aria-expanded={open} aria-controls="skunkie-panel" aria-label={(open ? "Close " : "Open ") + companion + " AI learning companion"}>
      {preferences.showAvatar && (!specialist ? <SkunkieAvatar activity={activity} /> :
        tutorId === "astrix" ? <AstrixPortrait open={open} /> :
        <img className="skunkie-avatar skunkie__portrait" alt="" src={tutor.portrait} />)}
      <span className={`skunkie__status skunkie__status--${serviceState}`} aria-hidden="true" />
      <span className="skunkie__label">{voice.listening ? "Listening…" : voice.speaking ? "Speaking…" : busy ? "Thinking…" : open ? companion : "Ask " + companion}</span>
    </button>
  </aside>;
}
