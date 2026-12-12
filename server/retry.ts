import { setTimeout as sleep } from "node:timers/promises";

export class TemporaryFailure extends Error {}
export class NeedsReview extends Error {}

export function httpFailure(status: number, message: string) {
  return status >= 500 || [408, 429].includes(status)
    ? new TemporaryFailure(message)
    : Error(message);
}

export function temporary(error: unknown) {
  return (
    error instanceof TemporaryFailure ||
    error instanceof TypeError ||
    (error instanceof Error &&
      ["TimeoutError", "AbortError"].includes(error.name))
  );
}

export async function retryTransfer<T>(
  operation: () => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!temporary(error) || attempt >= 3) throw error;
      await sleep(1000 * 2 ** attempt);
    }
  }
}
