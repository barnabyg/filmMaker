import type { ServerResponse } from "node:http";
import type { CheckTarget } from "../shared/storyboard.ts";
export class InputError extends Error {
  readonly target?: CheckTarget;
  constructor(message: string, target?: CheckTarget) {
    super(message);
    this.target = target;
  }
}
export function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(data));
}
