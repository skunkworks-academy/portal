# Skunkie AI Learning Companion

Skunkie is the authenticated AI learning companion embedded in the Skunkworks Academy portal shell.

## User experience

- Floating animated launcher is mounted beside the portal application after Microsoft/Entra sign-in.
- The companion can explain the current page, quiz a learner, or provide a hint.
- The panel is responsive and keyboard accessible.
- `prefers-reduced-motion` disables floating, open, and thinking animations.
- Conversation history is limited client-side and server-side to reduce token usage and accidental oversharing.

## Canonical mascot asset

The launcher expects the approved Skunkie artwork at:

`/assets/skunkie/skunkie-learning-companion.webp`

Use the approved black-and-white robotic skunk supplied by Skunkworks Academy (cropped and optimized from `Skunkie in futuristic poses and expressions.png`, without altering the character design). Do not substitute an independently generated mascot. If the asset is unavailable, the UI falls back to a neutral `S` avatar rather than loading a third-party image.

## API

`POST /api/skunkie/chat`

The route requires an authenticated portal bearer token and uses the existing `requireUser` authorization boundary.

Request shape:

```json
{
  "message": "Explain this concept in simpler terms",
  "history": [{ "role": "user", "content": "..." }],
  "context": {
    "title": "Current page title",
    "heading": "Current H1",
    "path": "/course/path",
    "courseId": "selected enrolled LMS course ID"
  }
}
```

The client lists real published LMS courses and intersects them with the signed-in learner's real active/completed enrolments. Selecting a course does not send a chat request. On chat, the backend checks the existing per-course entitlement resolver, verifies its learner object and tenant against the authenticated principal, and then calls the shared Cosmos-backed LMS lesson-list function. Both checks complete before AI allowance reservation.

Response shape:

```json
{
  "reply": "...",
  "sources": [
    { "kind": "course", "courseId": "...", "id": "...", "title": "..." },
    { "kind": "lesson", "courseId": "...", "id": "...", "title": "...", "mediaType": "pdf" }
  ]
}
```

Course grounding is limited to the published course description and authorised lesson IDs, titles and media types. The current LMS learner route does not retrieve private PDF/video bodies. Skunkie must identify this limit when a question needs lesson details, and source references point only to the metadata used in the prompt. No client-supplied course, tenant or learner identity is trusted.

## Required Azure settings

Configure these as Azure Function App settings / Key Vault references, never client-side variables:

- `AZURE_OPENAI_ENDPOINT`
- `AZURE_OPENAI_API_KEY`
- `AZURE_OPENAI_DEPLOYMENT`
- `AZURE_OPENAI_API_VERSION` (optional; defaults to `2024-10-21`)

The API key must never be exposed through Vite, browser JavaScript, HTML, or repository secrets committed to source.

## Security and learning guardrails

- Entra-authenticated users only.
- 4,000-character request cap.
- Eight-message history cap.
- Azure OpenAI calls happen server-side only.
- System guidance prohibits revealing prompts, credentials, tokens, configuration, or private learner data.
- Skunkie does not claim exam completion, certification, or pass status unless the platform explicitly supplies that result.
- The assistant is prompted to coach and give hints during learning activities rather than simply returning assessment answers.

## Next integration phases

1. Preserve the approved mascot asset at `public/assets/skunkie/skunkie-learning-companion.webp`.
2. Feed structured course/module/lesson context from the LMS rather than DOM page metadata.
3. Add learner progress and competency context through narrowly scoped API contracts.
4. Add streaming responses and optional speech input/output.
5. Add telemetry for latency, failure rate, helpfulness, course-context coverage, and token cost without logging raw private learner conversations by default.
6. Reuse the component contract across self-paced course surfaces and other Academy properties through the shared platform shell.

## Faculty tutors

The Academy faculty links use a single tutor query parameter with the values skunky, astrix, zero or xefinia. Each link opens the selected tutor after Microsoft sign-in and onboarding. No link starts the microphone, reads an introduction or requests inference. Jobs keeps its own guide. Student eligibility and monthly allowance apply across all tutor choices.

The authenticated status endpoint advertises supported tutor IDs in tutors. An older or unconfigured API cannot enable a specialist. Chat accepts an optional context.tutor, defaults to Skunky and returns the selected ID when specified. The API chooses its own teaching instructions. Specialists receive the question and their own recent conversation without portal headings or paths. Drafts and transcripts live in memory for the current account and tenant. A page reload clears them.

Speech is optional and device-dependent. The browser selects from matching voices with a preference for local synthesis. Pitch and speed vary by tutor. Xefinia’s speech language controls recognition and playback, independently of the language requested in chat. It does not translate text or assess pronunciation. All tutor introductions use English, regardless of the language selected for replies.

Astrix teaches voice and networking, including Asterisk PBX. Earlier links with tutor=asterisk open Astrix. The portal sends the canonical ID astrix. When the chat opens, the orange robot waves for one cycle unless motion is reduced. The still portrait is used after the wave, on a hidden tab or if the animation cannot load.

For release, verify the protected API and portal build before enabling the public links. Check each link signed out, then as a Student, confirm the tutor, switch twice and inspect draft isolation. Confirm the Jobs guide remains separate. With audio enabled, check introduction playback and stop on switch on the target device. If a rollback is needed, remove the public links first.
