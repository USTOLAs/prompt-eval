/** Pages and API routes that do not require a signed-in user. */
const PUBLIC_PATHS = new Set(["/login", "/signup", "/api/health"]);

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname);
}
