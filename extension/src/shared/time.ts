export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomSleepMs(baseMs: number, jitterMs: number): number {
  const min = Math.max(0, baseMs - jitterMs);
  const max = baseMs + jitterMs;
  return Math.floor(min + Math.random() * (max - min + 1));
}

export function maxOptionalTimestamp(
  a: number | undefined,
  b: number | undefined
): number | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Math.max(a, b);
}

export function formatDate(input: string | number | undefined): string {
  if (!input) return "";
  const d = typeof input === "string" ? new Date(input) : new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}/${mm}/${dd}`;
}
