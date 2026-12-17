import { useRef, useState } from "react";
import "./landing-page.css";
import { faculty, requestedTutor } from "./faculty";
import { clearPublicReturn, publicReturnStorage } from "./public-return";

type PortalLandingProps = {
  onSignIn: () => Promise<void> | void;
  onRegister?: () => Promise<void> | void;
  startupNotice?: string;
  jobs?: boolean;
};

/**
 * The anonymous portal entry deliberately renders no workspace navigation,
 * dashboards, module previews, record counts or authenticated UI.
 */
export function PortalLanding({ onSignIn, onRegister = onSignIn, startupNotice = "", jobs = false }: PortalLandingProps) {
  const [signInError, setSignInError] = useState("");
  const [redirecting, setRedirecting] = useState(false);
  const tutorId = jobs ? undefined : requestedTutor();
  const tutor = tutorId && faculty[tutorId];
  const signInInFlight = useRef(false);

  async function beginSignIn(mode: "signin" | "register") {
    if (signInInFlight.current) return;
    signInInFlight.current = true;
    setRedirecting(true);
    setSignInError("");
    try {
      await (mode === "register" ? onRegister() : onSignIn());
    } catch (error) {
      clearPublicReturn(publicReturnStorage());
      console.error("Could not start Microsoft sign-in");
      setSignInError("Microsoft sign-in could not start in this browser. Try again or open the portal directly in Safari or Chrome.");
      signInInFlight.current = false;
      setRedirecting(false);
    }
  }

  return (
    <div className="academy-login">
      <a className="skip-link" href="#main">Skip to sign-in</a>
      <header className="academy-login-header">
        <div className="academy-login-bar">
          <a href="https://www.skunkworksacademy.com/" className="academy-login-brand" aria-label="Skunkworks Academy home">
            <img className="academy-entry-logo-light" src="/images/academy-mark-black.png" width="60" height="60" alt="" />
            <img className="academy-entry-logo-dark" src="/images/academy-mark-white.png" width="60" height="60" alt="" />
            <span>Skunkworks Academy</span>
          </a>
          <a className="academy-login-support" href="mailto:training@skunkworks.africa">Support</a>
        </div>
      </header>

      <main className="academy-login-main" id="main" tabIndex={-1}>
        <div className="academy-login-stage">
          <div className="academy-login-intro">
            <h1>{jobs ? "Academy Jobs" : tutor ? `Learn with ${tutor.name}` : "Academy portal"}</h1>
            <p>{jobs ? "Track your applications, find vacancies and prepare with Skunkie." : tutor ? `${tutor.subject} · Sign in with a Student account to open your AI tutor. All four tutors share your monthly AI allowance.` : "Access your courses, learning records and Academy profile."}</p>
          </div>

          <section className="academy-login-card" aria-labelledby="academy-login-title">
            <h2 id="academy-login-title">Sign in</h2>
            <p>Use a personal Microsoft account or a work or school account through Microsoft Entra ID.</p>
            {(signInError || startupNotice) && <p className="academy-login-auth-error" role="alert">{signInError || startupNotice}</p>}
            <button type="button" className="academy-login-button" disabled={redirecting} onClick={() => void beginSignIn("signin")}>
              <span>{redirecting ? "Opening Microsoft sign-in…" : "Sign in with Microsoft"}</span>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                <path d="M4 12h15m-6-6 6 6-6 6" />
              </svg>
            </button>
            {jobs ? <p className="academy-login-first-visit">You choose which details to save in your jobs profile.</p> : (
              <div className="academy-login-registration">
                <p><strong>New to Skunkworks Academy?</strong> Sign in with Microsoft to begin learner setup. Learning access is assigned by the Academy or your organisation, and saving your profile requires your consent.</p>
                <button type="button" className="academy-login-register-button" disabled={redirecting} onClick={() => void beginSignIn("register")}>
                  {redirecting ? "Opening Microsoft sign-in…" : "Create learner profile"}
                </button>
                <p className="academy-login-register-help">Don't have a Microsoft account? <a href="https://signup.live.com/" target="_blank" rel="noopener noreferrer">Create a free Microsoft account</a>, then return here to sign in.</p>
              </div>
            )}
            <details className="academy-login-help">
              <summary>Having trouble signing in?</summary>
              <p>If you opened the portal inside another app, open it directly in Safari or Chrome and try again.</p>
            </details>
          </section>
        </div>
      </main>

      <footer className="academy-login-footer">
        <div className="academy-login-bar">
          <span>© {new Date().getFullYear()} Skunkworks Academy</span>
          <nav aria-label="Legal">
            <a href="/privacystatement/">Privacy</a>
            <a href="/termsofservice/">Terms of service</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
