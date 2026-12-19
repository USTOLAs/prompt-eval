import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { signupAction } from "@/app/actions/auth";
import { AuthLayout } from "@/components/auth-layout";

export const dynamic = "force-dynamic";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const { error } = await searchParams;
  const inviteRequired = Boolean(process.env.SIGNUP_INVITE_CODE?.trim());

  return (
    <AuthLayout title="Create an account" subtitle="Upload a YAML suite, run it, and keep your results.">
      {error && <p className="alert" role="alert">{error}</p>}
      <form action={signupAction} className="stack">
        <label className="field">
          Name
          <input name="name" autoComplete="name" required maxLength={80} />
        </label>
        <label className="field">
          Email
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label className="field">
          Password
          <input name="password" type="password" autoComplete="new-password" minLength={8} required />
          <span className="hint">At least 8 characters.</span>
        </label>
        {inviteRequired && (
          <label className="field">
            Invite code
            <input name="invite" autoComplete="off" required />
          </label>
        )}
        <button type="submit" className="btn btn-primary btn-block">Create account</button>
      </form>
      <p className="muted small">Already have an account? <Link href="/login">Sign in</Link></p>
    </AuthLayout>
  );
}
