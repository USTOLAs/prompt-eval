"use server";

import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth/current-user";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { isStrongSecret } from "@/lib/auth/session";
import { validateLogin, validateSignup } from "@/lib/auth/validation";
import { prisma } from "@/lib/db";

const field = (formData: FormData, name: string): string => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

const back = (path: "/login" | "/signup", message: string) => `${path}?error=${encodeURIComponent(message)}`;

export async function signupAction(formData: FormData) {
  if (!isStrongSecret(process.env.AUTH_SECRET)) {
    redirect(back("/signup", "The server is not configured yet: AUTH_SECRET is missing in .env."));
  }

  const checked = validateSignup({
    email: field(formData, "email"),
    password: field(formData, "password"),
    name: field(formData, "name"),
  });
  if (!checked.ok) redirect(back("/signup", checked.error));

  const requiredCode = process.env.SIGNUP_INVITE_CODE?.trim();
  if (requiredCode && field(formData, "invite").trim() !== requiredCode) {
    redirect(back("/signup", "That invite code is not valid."));
  }

  const { email, name, password } = checked.value;
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) redirect(back("/signup", "An account with this email already exists. Sign in instead."));

  const user = await prisma.user.create({
    data: { email, name, passwordHash: await hashPassword(password) },
  });
  await startSession(user.id);
  redirect("/");
}

export async function loginAction(formData: FormData) {
  if (!isStrongSecret(process.env.AUTH_SECRET)) {
    redirect(back("/login", "The server is not configured yet: AUTH_SECRET is missing in .env."));
  }

  const checked = validateLogin({ email: field(formData, "email"), password: field(formData, "password") });
  if (!checked.ok) redirect(back("/login", checked.error));

  const user = await prisma.user.findUnique({ where: { email: checked.value.email } });
  const ok = user ? await verifyPassword(checked.value.password, user.passwordHash) : false;
  // The same message for both cases, so the form does not reveal which emails have accounts.
  if (!user || !ok) redirect(back("/login", "Email or password is incorrect."));

  await startSession(user.id);
  redirect("/");
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}
