import { useEffect, useRef, useState } from "react";
import { validatePublicReturnUrl } from "./public-return";
import "./post-sign-in-choice.css";

type Props = {
  returnTo: string;
  expiresAt: number;
  onReturn: () => void;
  onPortal: () => void;
};

/** Rendered only by bootstrap after MSAL has resolved an authenticated account. */
export function PostSignInChoice({ returnTo, expiresAt, onReturn, onPortal }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [expired, setExpired] = useState(() => Date.now() >= expiresAt);
  const destination = expired ? null : validatePublicReturnUrl(returnTo);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => { setExpired(true); onReturn(); }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt, onReturn]);
  return (
    <main className="post-sign-in" id="main">
      <section className="post-sign-in__card" aria-labelledby="post-sign-in-title">
        <div className="post-sign-in__brand">
          <img className="academy-entry-logo-light" src="/images/academy-mark-black.png" width="60" height="60" alt="" />
          <img className="academy-entry-logo-dark" src="/images/academy-mark-white.png" width="60" height="60" alt="" />
          <span>Skunkworks Academy</span>
        </div>
        <h1 id="post-sign-in-title" ref={heading} tabIndex={-1}>You're signed in to Skunkworks Academy</h1>
        <p>Choose where you'd like to continue.</p>
        <div className="post-sign-in__actions">
          {destination && <a className="post-sign-in__return" href={destination} referrerPolicy="no-referrer" onClick={event => {
            // Recheck on interaction as background tabs can throttle timers.
            if (Date.now() >= expiresAt) { event.preventDefault(); setExpired(true); }
            onReturn();
          }}>
            <strong>Return to page</strong>
            <span>Continue browsing where you signed in.</span>
          </a>}
          <button type="button" className="post-sign-in__portal" onClick={onPortal}>
            <strong>Open my portal</strong>
            <span>Access courses, progress and account tools.</span>
          </button>
        </div>
        {destination && <p className="post-sign-in__destination">Return destination: <span>{destination}</span></p>}
        {expired && <p role="status">Your return link has expired. You can still open your portal.</p>}
        <p className="post-sign-in__note">Your choice does not change your account permissions.</p>
      </section>
    </main>
  );
}
