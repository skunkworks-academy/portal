import React from "react";
import ReactDOM from "react-dom/client";
import { EventType, PublicClientApplication } from "@azure/msal-browser";
import { MsalProvider } from "@azure/msal-react";
import { App } from "./App";
import { SkunkieCompanion } from "./SkunkieCompanion";
import { PostSignInChoice } from "./PostSignInChoice";
import { capturePublicReturn, clearPublicReturn, publicReturnStorage, readPublicReturnHint, PUBLIC_RETURN_TTL } from "./public-return";
import { selectedPortalAccount } from "./jobs/account";
import { msalConfig } from "./authConfig";
import { clearAuthResponseFromAddressBar } from "./auth-response-cleanup";
import "./styles.css";
import "./academy-brand-theme.css";
import "./instructor-account-navigation";
import "./staff-account-navigation";
import "./workspace-card-navigation";
import "./form-field-metadata";

// Load the Academy-wide menu only after Microsoft Entra has returned a valid account.
// This prevents a pre-auth navigation leak or flash of workspace links.
const academyNavigationUrl = "https://skunkworksacademy.com/assets/academy-navigation.js?v=2026.08.14.2&nav=2026.11.24.1";
const msalInstance = new PublicClientApplication(msalConfig);
const rootElement = document.getElementById("root");

function renderStartupError(error?: unknown) {
  if (!rootElement) return;
  rootElement.innerHTML = `
    <main class="portal-startup-fallback" id="main" tabindex="-1">
      <section class="portal-startup-card" role="alert">
        <div class="portal-startup-brand">
          <img class="academy-entry-logo-light" src="/images/academy-mark-black.png" width="60" height="60" alt="" />
          <img class="academy-entry-logo-dark" src="/images/academy-mark-white.png" width="60" height="60" alt="" />
          <span>Skunkworks Academy</span>
        </div>
        <h1>Microsoft sign-in could not start</h1>
        <p>Your browser could not initialise the secure sign-in session. Your account has not been changed.</p>
        <p>If you opened this page inside another app, use its menu to open
        <strong>portal.skunkworksacademy.com</strong> directly in Safari or Chrome.</p>
        <div class="portal-startup-actions">
          <button type="button" data-reload-page>Try again</button>
          <a href="mailto:training@skunkworks.africa?subject=Academy%20portal%20sign-in%20startup">Contact support</a>
        </div>
      </section>
    </main>`;
  console.error("Microsoft sign-in startup could not initialise");
  rootElement.querySelector<HTMLButtonElement>("[data-reload-page]")?.addEventListener("click", () => window.location.reload());
  rootElement.querySelector<HTMLElement>("#main")?.focus();
}

async function bootstrapPortal() {
  const returnStorage = publicReturnStorage();
  const capturedAt = Date.now();
  let { destination, cleanHref } = capturePublicReturn(window.location.href, returnStorage, capturedAt);
  const returnExpiresAt = readPublicReturnHint(returnStorage, capturedAt)?.expiresAt ?? capturedAt + PUBLIC_RETURN_TTL;
  if (cleanHref !== window.location.href) window.history.replaceState(window.history.state, "", cleanHref);

  await msalInstance.initialize();
  msalInstance.addEventCallback(event => {
    if (event.eventType === EventType.LOGOUT_START) clearPublicReturn(returnStorage);
  });
  // Authentication response errors are recoverable. Render the public sign-in
  // page so users can retry or open the portal in a full mobile browser.
  let redirectResult: Awaited<ReturnType<typeof msalInstance.handleRedirectPromise>> = null;
  let startupNotice = "";
  try {
    redirectResult = await msalInstance.handleRedirectPromise();
  } catch (error) {
    clearPublicReturn(returnStorage);
    destination = null;
    // A failed account switch must never restore a previously selected identity.
    msalInstance.setActiveAccount(null);
    console.error("Microsoft redirect sign-in could not finish");
    startupNotice = "Microsoft sign-in could not finish in this browser. Try again or open the portal directly in Safari or Chrome.";
  } finally {
    clearAuthResponseFromAddressBar();
  }
  if (redirectResult?.account) msalInstance.setActiveAccount(redirectResult.account);
  const activeAccount = selectedPortalAccount(msalInstance.getAllAccounts(), msalInstance);
  if (activeAccount) msalInstance.setActiveAccount(activeAccount);
  if (Date.now() >= returnExpiresAt) {
    clearPublicReturn(returnStorage);
    destination = null;
  }
  if (!rootElement) throw new Error("Portal root element is missing.");
  const root = ReactDOM.createRoot(rootElement);

  function renderPortal() {
    if (activeAccount && !document.querySelector('script[data-skunkworks-global-nav="v9"]')) {
      const menu = document.createElement("script");
      menu.src = academyNavigationUrl;
      menu.defer = true;
      menu.dataset.skunkworksGlobalNav = "v9";
      menu.onerror = () => console.warn("Academy navigation script could not load.");
      document.head.append(menu);
    }
    root.render(
      <React.StrictMode>
        <MsalProvider instance={msalInstance}>
          <App startupNotice={startupNotice} />
          <SkunkieCompanion />
        </MsalProvider>
      </React.StrictMode>
    );
  }

  // A public navigation hint is not proof of authentication or authorization.
  // Do not render the private workspace or companion before the user's choice.
  if (activeAccount && destination) {
    root.render(<React.StrictMode><PostSignInChoice
      returnTo={destination}
      expiresAt={returnExpiresAt}
      onReturn={() => clearPublicReturn(returnStorage)}
      onPortal={() => { clearPublicReturn(returnStorage); renderPortal(); }}
    /></React.StrictMode>);
  } else {
    renderPortal();
  }
}

void bootstrapPortal().catch((error) => {
  clearPublicReturn(publicReturnStorage());
  clearAuthResponseFromAddressBar();
  renderStartupError(error);
});
