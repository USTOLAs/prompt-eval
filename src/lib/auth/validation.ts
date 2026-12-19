export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

export interface SignupInput {
  email: string;
  password: string;
  name: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateSignup(input: SignupInput): Validated<SignupInput> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const password = input.password;

  if (!EMAIL.test(email) || email.length > 200) return { ok: false, error: "Enter a valid email address." };
  if (name.length < 1 || name.length > 80) return { ok: false, error: "Enter your name (up to 80 characters)." };
  if (password.length < 8) return { ok: false, error: "Password must be at least 8 characters." };
  if (password.length > 128) return { ok: false, error: "Password must be at most 128 characters." };
  return { ok: true, value: { email, name, password } };
}

export function validateLogin(input: { email: string; password: string }): Validated<{ email: string; password: string }> {
  const email = input.email.trim().toLowerCase();
  if (!email || !input.password) return { ok: false, error: "Enter your email and password." };
  return { ok: true, value: { email, password: input.password } };
}
