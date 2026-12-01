/** Returns the current time. Repositories accept one so tests can fix the clock. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

export function timestamp(clock: Clock = systemClock): string {
  return clock().toISOString();
}
