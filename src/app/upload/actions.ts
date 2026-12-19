"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { loadConfig } from "@/lib/eval/config";
import { preflight } from "@/lib/eval/preflight";
import { SuiteValidationError } from "@/lib/eval/suite-yaml";
import { submitUpload } from "@/lib/jobs";
import { QuotaExceededError } from "@/lib/jobs/core";

const toUpload = (message: string) => `/upload?error=${encodeURIComponent(message)}`;

export async function uploadAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const file = formData.get("suite");
  if (!(file instanceof File) || file.size === 0) redirect(toUpload("Choose a YAML file to upload."));
  if (!/\.ya?ml$/i.test(file.name)) redirect(toUpload("The file must end in .yaml or .yml."));

  // Check that the server can reach the models before accepting work.
  const setup = preflight(loadConfig()).filter((p) => p.level === "error");
  if (setup.length > 0) {
    redirect(toUpload(`The server is not set up to run suites yet: ${setup.map((p) => p.message).join(" ")}`));
  }

  let uploadId: number;
  try {
    const upload = await submitUpload(user.id, file.name.slice(0, 200), await file.text());
    uploadId = upload.id;
  } catch (err) {
    if (err instanceof SuiteValidationError) {
      redirect(toUpload(`Fix these problems in the file: ${err.problems.join(" · ")}`));
    }
    if (err instanceof QuotaExceededError) redirect(toUpload(err.message));
    console.error("[upload] failed:", err);
    redirect(toUpload("Something went wrong while saving the file. Try again."));
  }

  redirect(`/?submitted=${uploadId}`);
}
