import { recoverUploads } from "./lib/jobs";

/** Node.js only: resumes uploads that were waiting when the server last stopped. */
export async function registerNode() {
  try {
    const result = await recoverUploads();
    if (result.requeued || result.interrupted) {
      console.log(`[uploads] resumed ${result.requeued}, marked ${result.interrupted} interrupted`);
    }
  } catch (err) {
    console.error("[uploads] could not check unfinished uploads on startup:", err);
  }
}
