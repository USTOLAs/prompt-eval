/**
 * Signed session cookies. A token is "<payload>.<signature>", where the payload is base64url JSON
 * {uid, exp} and the signature is HMAC-SHA256 with AUTH_SECRET. Uses only Web Crypto, so the same
 * code runs in Next.js middleware (Edge runtime) and in server code.
 */
export const SESSION_COOKIE = "pe_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

export function isStrongSecret(secret: string | undefined): secret is string {
  return typeof secret === "string" && secret.length >= 32;
}

export async function signSession(
  userId: number,
  secret: string,
  now: number = Date.now(),
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<string> {
  const payload = toBase64Url(encoder.encode(JSON.stringify({ uid: userId, exp: Math.floor(now / 1000) + ttlSeconds })));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(signature))}`;
}

/** Returns the user id if the token is genuine and not expired, otherwise null. */
export async function verifySession(
  token: string | undefined,
  secret: string,
  now: number = Date.now(),
): Promise<{ userId: number } | null> {
  if (!token || !isStrongSecret(secret)) return null;

  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;

  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      fromBase64Url(signature),
      encoder.encode(payload),
    );
    if (!valid) return null;

    const data = JSON.parse(decoder.decode(fromBase64Url(payload)));
    if (typeof data.uid !== "number" || typeof data.exp !== "number") return null;
    if (data.exp * 1000 <= now) return null;
    return { userId: data.uid };
  } catch {
    return null;
  }
}
