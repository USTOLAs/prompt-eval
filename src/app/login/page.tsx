import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loginAction } from "@/app/actions/auth";
import { AuthLayout } from "@/components/auth-layout";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const { error } = await searchParams;

  return (
    <AuthLayout title="Sign in" subtitle="Run your prompt suites and see the results.">
      {error && <p className="alert" role="alert">{error}</p>}
      <form action={loginAction} className="stack">
        <label className="field">
          Email
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label className="field">
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        <button type="submit" className="btn btn-primary btn-block">Sign in</button>
      </form>
      <p className="muted small">New here? <Link href="/signup">Create an account</Link></p>
    </AuthLayout>
  );
}
