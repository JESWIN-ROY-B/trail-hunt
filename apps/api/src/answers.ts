export function normalizeRiddleAnswer(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[\p{P}\p{S}]+$/gu, "");
}

export function isAcceptedRiddleAnswer(submission: string, acceptedAnswers: string[]): boolean {
  const normalized = normalizeRiddleAnswer(submission);
  return normalized.length > 0 && acceptedAnswers.some((answer) => normalizeRiddleAnswer(answer) === normalized);
}
