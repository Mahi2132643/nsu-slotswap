import { NextRequest, NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { getSystemSettings } from "@/lib/domain/context";
import { runMatchingForTerm } from "@/lib/domain/matching";
import { AppError } from "@/lib/errors";

export const POST = handle(async (req: NextRequest, ctx) => {
  const { user } = await requireUser();
  const { id } = await ctx!.params;

  const chain = await prisma.swapChain.findUnique({
    where: { id },
    include: { participants: true, course: true },
  });
  if (!chain) throw new AppError("NOT_FOUND", 404, "Swap not found.");

  const me = chain.participants.find((p) => p.userId === user.id);
  if (!me) throw new AppError("FORBIDDEN", 403, "You are not part of this swap.");
  if (chain.status !== "AWAITING_CONFIRMATION" && chain.status !== "CONFIRMED") {
    throw new AppError("CONFLICT", 409, "This swap can no longer be declined.");
  }

  const settings = await getSystemSettings();
  const pointsLost = me.status === "CONFIRMED"
    ? settings.pointsLostOnCancelAfterConfirm
    : settings.pointsLostOnDecline;

  await prisma.$transaction(async (tx) => {
    await tx.swapParticipant.update({
      where: { id: me.id },
      data: { status: "DECLINED", respondedAt: new Date() },
    });
    await tx.swapChain.update({
      where: { id },
      data: { status: "DECLINED", declinedByUserId: user.id, cancelReason: "Participant declined" },
    });

    // Reliability penalty for decliner
    const profile = await tx.profile.findUnique({ where: { userId: user.id } });
    if (profile) {
      await tx.profile.update({
        where: { userId: user.id },
        data: {
          reliabilityScore: Math.max(0, profile.reliabilityScore - pointsLost),
          totalSwapsCancelled: { increment: 1 },
        },
      });
    }

    // Re-open other participants' requests and notify
    for (const p of chain.participants) {
      if (p.userId === user.id) continue;
      if (p.requestId) {
        await tx.swapRequest.update({
          where: { id: p.requestId },
          data: { status: "OPEN", matchedSwapId: null },
        });
        await tx.swapRequestEvent.create({
          data: { requestId: p.requestId, event: "Swap chain cancelled: a participant declined. Request reopened." },
        });
      }
      await tx.notification.create({
        data: {
          userId: p.userId,
          type: "CHAIN_CANCELLED",
          title: `${chain.course.code} swap cancelled`,
          description: "A participant declined. Your request was reopened automatically.",
          link: `/requests`,
        },
      });
      await tx.swapParticipant.updateMany({
        where: { swapChainId: id, userId: p.userId },
        data: { status: "DECLINED" },
      });
    }
  });

  await runMatchingForTerm(chain.termId);

  return NextResponse.json({ ok: true });
});
