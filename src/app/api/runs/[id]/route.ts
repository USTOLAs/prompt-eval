import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { id } = await params;
  const runId = Number(id);
  if (!Number.isInteger(runId)) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const run = await prisma.run.findFirst({
    where: { id: runId, userId: user.id },
    include: { cases: { orderBy: { caseId: "asc" } } },
  });
  if (!run) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({
    ...run,
    cases: run.cases.map((c) => ({ ...c, scores: JSON.parse(c.scores) })),
  });
}
