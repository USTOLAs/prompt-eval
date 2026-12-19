import { prisma } from "@/lib/db";
import type { JobStore, UploadRecord, UploadStatus } from "./core";

type UploadRow = Awaited<ReturnType<typeof prisma.upload.findFirstOrThrow>>;

const toRecord = (row: UploadRow): UploadRecord => ({ ...row, status: row.status as UploadStatus });

export const prismaJobStore: JobStore = {
  async createUpload(data) {
    const row = await prisma.upload.create({ data: { ...data, status: "queued" } });
    return toRecord(row);
  },
  async updateUpload(id, data) {
    await prisma.upload.update({ where: { id }, data });
  },
  async findUpload(id) {
    const row = await prisma.upload.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
  },
  async listUploadsWithStatus(statuses) {
    const rows = await prisma.upload.findMany({ where: { status: { in: statuses } } });
    return rows.map(toRecord);
  },
  async countUploadsSince(userId, since) {
    return prisma.upload.count({ where: { userId, createdAt: { gte: since } } });
  },
};

export async function listUploadsForUser(userId: number, take = 25): Promise<UploadRecord[]> {
  const rows = await prisma.upload.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
  });
  return rows.map(toRecord);
}
