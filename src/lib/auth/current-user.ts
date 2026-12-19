import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { SESSION_COOKIE, isStrongSecret, signSession, verifySession, SESSION_TTL_SECONDS } from "./session";

export function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!isStrongSecret(secret)) {
    throw new Error("AUTH_SECRET must be set in .env to at least 32 random characters.");
  }
  return secret;
}

export interface CurrentUser {
  id: number;
  email: string;
  name: string;
}

/** The signed-in user, or null. Checks the cookie signature and then loads the user from the database. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = await verifySession(token, process.env.AUTH_SECRET ?? "");
  if (!session) return null;
  return prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, name: true },
  });
}

export async function startSession(userId: number): Promise<void> {
  const token = await signSession(userId, authSecret());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
