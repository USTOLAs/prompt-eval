import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const runId = Number(id);
  if (!Number.isInteger(runId)) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const run = await prisma.run.findUnique({
    where: { id: runId },
    include: { cases: { orderBy: { caseId: "asc" } } },
  });
  if (!run) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({
    ...run,
    cases: run.cases.map((c) => ({ ...c, scores: JSON.parse(c.scores) })),
  });
}
