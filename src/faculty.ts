import { isTutorId, type TutorId } from "./faculty-ids";

export const faculty = {
  skunky: {
    name: "Skunky", portrait: undefined, subject: "Learning companion",
    greeting: "Hi, I’m Skunky. Ask me to explain a concept, quiz you, or help you work through a learning problem.",
    prompts: ["Explain this page", "Quiz me", "Give me a hint"],
    voice: { slot: 0, pitch: 1.08, rate: 1 }
  },
  astrix: {
    name: "Astrix", portrait: "/assets/faculty/astrix.webp", subject: "Voice and networking",
    greeting: "I’m Astrix. Let’s follow a call from dial tone to conversation. What would you check if the phones ring but only one person hears audio?",
    prompts: ["Trace a call", "Explain SIP and RTP", "Diagnose one-way audio"],
    voice: { slot: 1, pitch: 0.97, rate: 1.04 }
  },
  zero: {
    name: "Zero", portrait: "/assets/faculty/zero.webp", subject: "Cybersecurity",
    greeting: "I’m Zero. Let’s practise defending a system. A new sign-in alert just arrived. What evidence would you check first?",
    prompts: ["Triage the alert", "Explain least privilege", "Quiz me on Zero Trust"],
    voice: { slot: 2, pitch: 0.87, rate: 0.93 }
  },
  xefinia: {
    name: "Xefinia", portrait: "/assets/faculty/xefinia.webp", subject: "Languages",
    greeting: "Sawubona! I’m Xefinia. That’s how you greet one person in isiZulu. Which language and situation would you like to practise?",
    prompts: ["Greet a group in isiZulu", "Practise Afrikaans", "Rehearse an introduction"],
    voice: { slot: 3, pitch: 1.13, rate: 0.9 }
  }
} satisfies Record<TutorId, {
  name: string; portrait: string | undefined; subject: string; greeting: string; prompts: string[];
  voice: { slot: number; pitch: number; rate: number };
}>;

export function requestedTutor(): TutorId | undefined {
  if (typeof window === "undefined") return;
  const query = new URLSearchParams(window.location.search);
  const ids = query.getAll("tutor");
  if (query.has("workspace") || ids.length !== 1) return;
  const id = ids[0] === "asterisk" ? "astrix" : ids[0];
  if (isTutorId(id)) return id;
}
