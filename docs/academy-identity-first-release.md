# Academy registration and public-page return release

Status: PR #177 reconciled with current Portal identity and brand behaviour on 2 December 2026. The new registration and return flow remains a release candidate; synthetic tests do not establish live Microsoft acceptance.

The existing-runtime account-isolation and preference-storage repair is tracked separately in PR #207. This candidate retains that repair and the newer tenant protections.

## Identity and access contract

Microsoft Entra/MSAL remains the only sign-in authority. The existing `/common` configuration supports configured personal and work/school accounts. **Create learner profile** invokes the same Microsoft sign-in as the existing sign-in action; users without a Microsoft account can follow the official `signup.live.com` link. The Academy does not collect passwords.

A Microsoft account, a saved Academy profile, and provisioned learning access are separate states. Learning onboarding remains restricted to the verified Digital/Africa tenant policy and API membership/SCIM checks. A personal Microsoft account must not acquire protected learning, Instructor or Staff access merely by using the registration action. Assessment/profile consent and successful server persistence must be observed before claiming completed onboarding.

The selected Microsoft account is used consistently across Portal, learner and companion requests. Browser drafts, preferences, pending responses and workspace state are scoped to the complete MSAL account/tenant profile. A cached account is usable only when Microsoft explicitly selects it. A missing or removed active selection fails closed, even when one other account remains cached. A blocked preference store cannot block Microsoft sign-in; verified claims still determine the default workspace and permitted choices.

## Public-page return

PR #177 accepts a validated navigation-only `returnTo`, removes it before Microsoft records the login request URL, and retains it for at most 30 minutes in tab-scoped session storage. After account resolution, the user can choose **Return to page** or **Open my portal**. Expiry is rechecked after authentication and while the chooser is open. Cancellation, startup failure, logout and a completed choice clear the hint. If storage is blocked, an immediate in-memory choice can still work; a hint is not promised to survive a full Microsoft redirect.

Exact HTTPS host matching, path validation, OAuth parameter rejection and duplicate-hint rejection remain mandatory. Returning to a public page does not establish a session on that origin or change permissions. The hint never becomes an OIDC callback or a BFF login return path.

## Dependency and rollout order

| Change | Gate |
| --- | --- |
| Portal #177 registration and return chooser | Current CI/review plus observed Microsoft authentication, cancellation, permission isolation, profile persistence and mobile/desktop acceptance before merge and deployment |
| Public helper in www #149, with acceptance coverage in #148 | Code is merged; production remains opt-in. Enable only after Portal #177 has been deployed and the real end-to-end flow is accepted |
| Same-origin BFF/Front Door in Portal #178 | Separate Azure, Entra, Key Vault, managed identity, DNS/TLS and trusted-ingress acceptance before activation |
| Session-aware public header in www #150 | Enable per origin only after its BFF session, expiry, CSRF and logout behaviour is independently verified |

The existing MSAL compatibility flow continues to use `sessionStorage`. No localStorage bearer-token sharing, parent-domain session cookie or identity-mode switch is introduced. Preserve host-only HttpOnly BFF cookies, PKCE, callback browser binding and server-side revocation controls.

## Remaining live acceptance

1. A permitted first-time learner signs in, explicitly consents, saves a genuine profile/assessment to the authorised backend and reloads to the same persisted record. Verify a first-time personal Microsoft account separately: permitted profile operations work and organisation learning access remains denied unless explicitly provisioned.
2. An authorised work account retains its actual Student/Instructor/Staff permissions. Test two cached accounts and the same home account represented in different tenant profiles; neither identity may inherit the other's draft, preference, response or workspace choice.
3. Cancelled sign-in, denied consent/tenant/role, blocked storage, expired return hints, failed backend and logout recover safely. Test retries without displaying another user's account.
4. Start from `/courses/?q=cloud#requirements`, complete Microsoft authentication, and verify both destination choices. Reject unsafe destinations, OAuth query/hash payloads and duplicate `returnTo`.
5. At 360px/390px and desktop widths, verify keyboard focus, screen-reader announcements, light/dark themes and Connections filtering/saving/planning. The local navigation fallback must remain usable if canonical scripts fail or arrive late.
6. Complete current CI, security review and deployment rollback checks. Record actual test-account/tenant acceptance without committing tokens or private profile contents.

For the separate BFF rollout, additionally verify exact-origin `/auth/*` and `/session`, trusted Front Door ingress, callback binding, CSRF, TLS/cache controls, direct-origin rejection and coordinated logout. Successful frontend tests are not evidence that these infrastructure gates have passed.

## Scope limits

This change does not grant new tenant access, alter SCIM provisioning, expand Graph permissions, create production accounts, activate Dataverse/Shopify integrations or enable global SSO. Existing backend access policies and production rollout flags remain authoritative.
