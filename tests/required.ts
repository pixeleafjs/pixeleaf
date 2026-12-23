/** Fail at the missing fixture or measurement before using it in a calculation. */
export function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Missing required test value");
  return value;
}
