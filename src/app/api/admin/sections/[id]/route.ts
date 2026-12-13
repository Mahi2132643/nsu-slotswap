import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { requireRole } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/domain/audit";
import { AppError } from "@/lib/errors";

const patchSchema = z.object({
  facultyCode: z.string().trim().min(2).max(8).optional(),
  facultyName: z.string().trim().nullable().optional(),
  room: z.string().trim().min(1).max(20).optional(),
  totalSeats: z.number().int().min(1).max(200).optional(),
  seatsLeft: z.number().int().min(0).optional(),
});

export const PATCH = handle(async (req: NextRequest, ctx) => {
  const { user } = await requireRole("ADMIN");
  const { id } = await ctx!.params;
  const before = await prisma.section.findUnique({ where: { id }, include: { course: true } });
  if (!before) throw new AppError("NOT_FOUND", 404, "Section not found.");
  const parsed = patchSchema.parse(await req.json());

  await prisma.section.update({ where: { id }, data: parsed });
  await writeAudit({
    actorId: user.id,
    action: "SECTION_UPDATED",
    targetType: "SECTION",
    targetId: id,
    targetLabel: `${before.course.code} Sec ${before.sectionNumber}`,
    details: Object.entries(parsed).map(([field, newValue]) => ({ field, oldValue: (before as Record<string, unknown>)[field], newValue })),
  });
  return NextResponse.json({ ok: true });
});

export const DELETE = handle(async (req: NextRequest, ctx) => {
  const { user } = await requireRole("ADMIN");
  const { id } = await ctx!.params;
  const section = await prisma.section.findUnique({ where: { id }, include: { course: true } });
  if (!section) throw new AppError("NOT_FOUND", 404, "Section not found.");

  await prisma.section.delete({ where: { id } });
  await writeAudit({
    actorId: user.id,
    action: "SECTION_DELETED",
    targetType: "SECTION",
    targetId: id,
    targetLabel: `${section.course.code} Sec ${section.sectionNumber}`,
  });
  return NextResponse.json({ ok: true });
});
