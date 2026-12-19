import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { uploadAction } from "./actions";
import { SiteHeader } from "@/components/site-header";

export const dynamic = "force-dynamic";

const TEMPLATE = `name: refund-policy
prompt_text: |
  Summarize the document below in at most 50 words.
  Use only facts stated in the document.

  Document:
  {{document}}

cases:
  - id: refund-window
    vars:
      document: "Returns are accepted within 30 days of purchase."
    expect:
      - {type: contains_all, values: ["30 days"]}
      - {type: forbidden, values: ["60 days"]}
      - {type: max_words, limit: 50}
      - {type: judge, rubric: "States only facts from the document.", min_score: 4}`;

export default async function UploadPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { error } = await searchParams;

  return (
    <>
      <SiteHeader name={user.name} email={user.email} />
      <main className="page-narrow">
        <h1>Upload a test suite</h1>
        <p className="muted">
          Choose a YAML file. It runs automatically on the server, and the results appear on your home page.
          Write the prompt inside the file under <code>prompt_text</code>, using <code>{"{{name}}"}</code> placeholders
          that match each case&apos;s <code>vars</code>.
        </p>

        {error && <p className="alert" role="alert">{error}</p>}

        <form action={uploadAction} acceptCharset=".yaml, .yml,text/yaml" className="upload-form">
          <input type="file" name="suite" accept=".yaml,.yml,text/yaml" required />
          <button type="submit" className="btn btn-primary">Upload and run</button>
        </form>

        <h2>Example file</h2>
        <pre className="code-block">{TEMPLATE}</pre>
      </main>
    </>
  );
}
