import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { getActiveTerm, getSystemSettings } from "@/lib/domain/context";
import { expireStaleSwaps, findUnlockSuggestion, runMatchingForTerm } from "@/lib/domain/matching";
import { requestToDomain } from "@/lib/domain/serialize";
import { AppError } from "@/lib/errors";

export const GET = handle(async (req: NextRequest) => {
  const { user } = await requireUser();
  await expireStaleSwaps();
  const status = req.nextUrl.searchParams.get("status")?.trim();

  const requests = await prisma.swapRequest.findMany({
    where: {
      userId: user.id,
      ...(status && status !== "ALL" ? { status: status as "OPEN" | "MATCHED" | "AWAITING_CONFIRMATION" | "COMPLETED" | "CANCELLED" } : {}),
    },
    include: {
      heldSection: { include: { course: true, slots: true } },
      wantedTargets: { include: { section: { include: { course: true, slots: true } } } },
      events: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  const settings = await getSystemSettings();
  const items = await Promise.all(
    requests.map(async (r) => {
      const domain = requestToDomain(r);
      if (r.status === "OPEN") {
        domain.suggestion = await findUnlockSuggestion(r.id, settings.allowMultiWaySwapsGlobally);
      }
      return domain;
    })
  );

  return NextResponse.json(items);
});

const createSchema = z.object({
  heldSectionId: z.string().min(1),
  wantedSectionIds: z.array(z.string().min(1)).min(1, "Select at least one section to swap into"),
  preferredDays: z.array(z.enum(["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"])).optional().default([]),
  preferredTimeRange: z.enum(["MORNING", "AFTERNOON", "EVENING", "ANY"]).optional().default("ANY"),
  allowMultiWaySwaps: z.boolean().optional().default(true),
});

export const POST = handle(async (req: NextRequest) => {
  const { user } = await requireUser();
  const term = await getActiveTerm();
  if (!term) throw new AppError("NOT_FOUND", 404, "No active term.");
  if (!term.swapWindowOpen) throw new AppError("FORBIDDEN", 403, "The swap window is closed.");

  const settings = await getSystemSettings();
  const body = await req.json();
  const parsed = createSchema.parse(body);

  const heldSection = await prisma.section.findUnique({
    where: { id: parsed.heldSectionId },
    include: { course: true, slots: true },
  });
  if (!heldSection || heldSection.termId !== term.id) {
    throw new AppError("NOT_FOUND", 404, "Held section not found.");
  }

  // Student must actually hold this section
  const enrollment = await prisma.enrollment.findFirst({
    where: { userId: user.id, sectionId: parsed.heldSectionId, termId: term.id },
  });
  if (!enrollment) {
    throw new AppError("FORBIDDEN", 403, "You are not enrolled in that section.");
  }

  // Cap on open requests
  const openCount = await prisma.swapRequest.count({
    where: { userId: user.id, termId: term.id, status: { in: ["OPEN", "MATCHED", "AWAITING_CONFIRMATION"] } },
  });
  if (openCount >= settings.maxOpenRequestsPerStudent) {
    throw new AppError(
      "CONFLICT",
      409,
      `You already have ${openCount} active requests (limit ${settings.maxOpenRequestsPerStudent}).`
    );
  }

  // Validate wanted sections belong to same course
  const wanted = await prisma.section.findMany({
    where: { id: { in: parsed.wantedSectionIds } },
    include: { course: true },
  });
  if (wanted.length !== parsed.wantedSectionIds.length) {
    throw new AppError("VALIDATION_ERROR", 400, "One or more wanted sections are invalid.");
  }
  if (wanted.some((s) => s.courseId !== heldSection.courseId)) {
    throw new AppError("VALIDATION_ERROR", 400, "All wanted sections must be from the same course.");
  }

  const created = await prisma.swapRequest.create({
    data: {
      userId: user.id,
      termId: term.id,
      heldSectionId: parsed.heldSectionId,
      status: "OPEN",
      preferredDays: parsed.preferredDays,
      preferredTimeRange: parsed.preferredTimeRange,
      allowMultiWaySwaps: parsed.allowMultiWaySwaps,
      wantedTargets: { create: parsed.wantedSectionIds.map((id) => ({ sectionId: id })) },
      events: {
        create: [
          { event: `Request created for ${heldSection.course.code} Sec ${heldSection.sectionNumber}` },
          { event: "Searching for 2-way and 3-way cycles" },
        ],
      },
    },
    include: {
      heldSection: { include: { course: true, slots: true } },
      wantedTargets: { include: { section: { include: { course: true, slots: true } } } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });

  await runMatchingForTerm(term.id);

  const refreshed = await prisma.swapRequest.findUnique({
    where: { id: created.id },
    include: {
      heldSection: { include: { course: true, slots: true } },
      wantedTargets: { include: { section: { include: { course: true, slots: true } } } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });

  return NextResponse.json(requestToDomain(refreshed ?? created), { status: 201 });
});
