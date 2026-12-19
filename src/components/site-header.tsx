import Link from "next/link";
import { logoutAction } from "@/app/actions/auth";

export function SiteHeader({ name, email }: { name: string; email: string }) {
  return (
    <header className="site-header">
      <Link href="/" className="brand">
        <span className="brand-mark" />
        prompt-eval
      </Link>
      <nav className="site-nav">
        <Link href="/upload" className="btn btn-primary">Upload a suite</Link>
        <span className="who" title={email}>{name}</span>
        <form action={logoutAction}>
          <button type="submit" className="btn">Sign out</button>
        </form>
      </nav>
    </header>
  );
}
