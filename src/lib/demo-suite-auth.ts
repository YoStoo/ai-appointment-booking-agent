import { timingSafeEqual } from "node:crypto";
import { getDashboardToken } from "./config";

export function demoSuiteAuthorized(request: Request): boolean {
  const provided = readSuiteToken(request);
  if (!provided) return false;
  return matches(provided, process.env.DEMO_SUITE_TOKEN?.trim() ?? "") || matches(provided, getDashboardToken());
}

function readSuiteToken(request: Request): string {
  const header = request.headers.get("x-demo-suite-token")?.trim() ?? "";
  if (header) return header;
  const authorization = request.headers.get("authorization") ?? "";
  if (authorization.toLowerCase().startsWith("bearer ")) return authorization.slice(7).trim();
  return "";
}

function matches(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
