import type { CheckTarget } from "../shared/storyboard.ts";
export class ApiError extends Error {
  readonly status: number;

  readonly target?: CheckTarget;
  constructor(status: number, message: string, target?: CheckTarget) {
    super(message);
    this.status = status;
    this.target = target;
  }
}

export async function api<T>(url: string, data?: unknown): Promise<T> {
  const response = await fetch(
    url,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  const result = await response.json();
  if (!response.ok)
    throw new ApiError(
      response.status,
      result.error ?? response.statusText,
      result.target,
    );
  return result;
}
