import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { getSystemSettings } from "@/lib/domain/context";
import { findUnlockSuggestion } from "@/lib/domain/matching";
import { requestToDomain } from "@/lib/domain/serialize";
import { AppError } from "@/lib/errors";

async function loadRequest(id: string, userId: string) {
  const r = await prisma.swapRequest.findUnique({
    where: { id },
    include: {
      heldSection: { include: { course: true, slots: true } },
      wantedTargets: { include: { section: { include: { course: true, slots: true } } } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!r || r.userId !== userId) return null;
  return r;
}

export const GET = handle(async (req: NextRequest, ctx) => {
  const { user } = await requireUser();
  const { id } = await ctx!.params;
  const r = await loadRequest(id, user.id);
  if (!r) throw new AppError("NOT_FOUND", 404, "Request not found.");
  const domain = requestToDomain(r);
  if (r.status === "OPEN") {
    const settings = await getSystemSettings();
    domain.suggestion = await findUnlockSuggestion(r.id, settings.allowMultiWaySwapsGlobally);
  }
  return NextResponse.json(domain);
});

const patchSchema = z.object({
  wantedSectionIds: z.array(z.string().min(1)).min(1).optional(),
  preferredDays: z.array(z.enum(["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"])).optional(),
  preferredTimeRange: z.enum(["MORNING", "AFTERNOON", "EVENING", "ANY"]).optional(),
  allowMultiWaySwaps: z.boolean().optional(),
});

export const PATCH = handle(async (req: NextRequest, ctx) => {
  const { user } = await requireUser();
  const { id } = await ctx!.params;
  const existing = await prisma.swapRequest.findUnique({ where: { id } });
  if (!existing || existing.userId !== user.id) throw new AppError("NOT_FOUND", 404, "Request not found.");
  if (existing.status !== "OPEN" && existing.status !== "MATCHED") {
    throw new AppError("CONFLICT", 409, "Only open requests can be edited.");
  }

  const parsed = patchSchema.parse(await req.json());

  await prisma.$transaction(async (tx) => {
    if (parsed.wantedSectionIds) {
      await tx.swapRequestTarget.deleteMany({ where: { requestId: id } });
      await tx.swapRequestTarget.createMany({
        data: parsed.wantedSectionIds.map((sectionId) => ({ requestId: id, sectionId })),
      });
    }
    await tx.swapRequest.update({
      where: { id },
      data: {
        ...(parsed.preferredDays ? { preferredDays: parsed.preferredDays } : {}),
        ...(parsed.preferredTimeRange ? { preferredTimeRange: parsed.preferredTimeRange } : {}),
        ...(parsed.allowMultiWaySwaps !== undefined ? { allowMultiWaySwaps: parsed.allowMultiWaySwaps } : {}),
      },
    });
    await tx.swapRequestEvent.create({ data: { requestId: id, event: "Request updated" } });
  });

  const r = await loadRequest(id, user.id);
  return NextResponse.json(requestToDomain(r!));
});

export const DELETE = handle(async (req: NextRequest, ctx) => {
  const { user } = await requireUser();
  const { id } = await ctx!.params;
  const existing = await prisma.swapRequest.findUnique({ where: { id } });
  if (!existing || existing.userId !== user.id) throw new AppError("NOT_FOUND", 404, "Request not found.");
  if (existing.status === "COMPLETED") throw new AppError("CONFLICT", 409, "Completed requests cannot be cancelled.");

  await prisma.$transaction([
    prisma.swapRequest.update({ where: { id }, data: { status: "CANCELLED" } }),
    prisma.swapRequestEvent.create({ data: { requestId: id, event: "Request cancelled by student" } }),
  ]);

  return NextResponse.json({ ok: true });
});
