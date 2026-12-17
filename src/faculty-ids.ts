export const tutorIds = ["skunky", "asterisk", "zero", "xefinia"] as const;
export type TutorId = typeof tutorIds[number];

export function isTutorId(value: unknown): value is TutorId {
  return tutorIds.some(id => id === value);
}
