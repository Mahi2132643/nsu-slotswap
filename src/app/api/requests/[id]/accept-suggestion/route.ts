import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { getSystemSettings } from "@/lib/domain/context";
import {
  checkClashForSwap,
  findCycles,
  findUnlockSuggestion,
  materializeCycle,
} from "@/lib/domain/matching";
import { requestToDomain } from "@/lib/domain/serialize";
import { AppError } from "@/lib/errors";

const bodySchema = z
  .object({
    sectionId: z.string().min(1).optional(),
  })
  .optional();

export const POST = handle(async (req: NextRequest, ctx) => {
  const { user } = await requireUser();
  const { id } = await ctx!.params;

  const existing = await prisma.swapRequest.findUnique({
    where: { id },
    include: {
      heldSection: { include: { course: true } },
      wantedTargets: true,
    },
  });
  if (!existing || existing.userId !== user.id) {
    throw new AppError("NOT_FOUND", 404, "Request not found.");
  }
  if (existing.status !== "OPEN") {
    throw new AppError("CONFLICT", 409, "Only open requests can accept suggestions.");
  }

  const settings = await getSystemSettings();
  let parsed: { sectionId?: string } | undefined;
  try {
    parsed = bodySchema.parse(await req.json());
  } catch {
    parsed = undefined;
  }

  let targetSectionId = parsed?.sectionId;
  if (!targetSectionId) {
    const sug = await findUnlockSuggestion(id, settings.allowMultiWaySwapsGlobally);
    if (!sug) {
      throw new AppError("NOT_FOUND", 404, "No match-unlock suggestion is currently available.");
    }
    targetSectionId = sug.section.id;
  }

  const targetSection = await prisma.section.findUnique({
    where: { id: targetSectionId },
    include: { course: true },
  });
  if (
    !targetSection ||
    targetSection.termId !== existing.termId ||
    targetSection.courseId !== existing.heldSection.courseId ||
    targetSection.id === existing.heldSectionId
  ) {
    throw new AppError("VALIDATION_ERROR", 400, "Invalid suggested section for this request.");
  }

  const clash = await checkClashForSwap({
    userId: user.id,
    termId: existing.termId,
    givingSectionId: existing.heldSectionId,
    gettingSectionId: targetSection.id,
  });
  if (clash.hasClash) {
    throw new AppError("CONFLICT", 409, `Cannot add section: ${clash.explanation}.`);
  }

  const alreadyTargeted = existing.wantedTargets.some((t) => t.sectionId === targetSection.id);

  await prisma.$transaction(async (tx) => {
    if (!alreadyTargeted) {
      await tx.swapRequestTarget.create({
        data: { requestId: id, sectionId: targetSection.id },
      });
    }
    await tx.swapRequestEvent.create({
      data: {
        requestId: id,
        event: `Accepted match-unlock suggestion: added ${targetSection.course.code} Sec ${targetSection.sectionNumber}`,
      },
    });
  });

  // Immediately run cycle matching involving this request
  const maxChain = settings.allowMultiWaySwapsGlobally ? settings.maxChainLength : 2;
  const cycles = await findCycles(existing.termId, maxChain);
  const matchingCycle = cycles.find(
    (cy) =>
      cy.requestIds.includes(id) &&
      cy.requests.every((r) => r.status === "OPEN")
  );
  if (matchingCycle) {
    await materializeCycle(matchingCycle, settings.confirmationTimeLimitHours);
  }

  const updated = await prisma.swapRequest.findUnique({
    where: { id },
    include: {
      heldSection: { include: { course: true, slots: true } },
      wantedTargets: { include: { section: { include: { course: true, slots: true } } } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });

  return NextResponse.json(requestToDomain(updated!));
});
