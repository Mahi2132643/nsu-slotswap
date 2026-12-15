import { NextRequest, NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { checkClashForSwap, expireStaleSwaps } from "@/lib/domain/matching";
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
    throw new AppError("CONFLICT", 409, "This swap is no longer awaiting confirmation.");
  }
  if (new Date() > chain.expiresAt) {
    await expireStaleSwaps(chain.termId);
    throw new AppError("CONFLICT", 409, "This swap has expired.");
  }
  if (me.status === "CONFIRMED") {
    return NextResponse.json({ ok: true, status: chain.status });
  }

  // Clash check before confirming
  if (me.givingSectionId && me.gettingSectionId) {
    const clash = await checkClashForSwap({
      userId: user.id,
      termId: chain.termId,
      givingSectionId: me.givingSectionId,
      gettingSectionId: me.gettingSectionId,
    });
    if (clash.hasClash) {
      throw new AppError("CONFLICT", 409, `Cannot confirm: ${clash.explanation}.`);
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.swapParticipant.update({
      where: { id: me.id },
      data: { status: "CONFIRMED", respondedAt: new Date() },
    });

    const participants = await tx.swapParticipant.findMany({ where: { swapChainId: id } });
    const allConfirmed = participants.every((p) => p.status === "CONFIRMED");

    if (!allConfirmed) {
      await tx.swapChain.update({ where: { id }, data: { status: "CONFIRMED" } });
      // Notify others
      for (const p of participants) {
        if (p.userId !== user.id && p.status !== "CONFIRMED") {
          await tx.notification.create({
            data: {
              userId: p.userId,
              type: "PARTNER_CONFIRMED",
              title: `A partner confirmed the ${chain.course.code} swap`,
              description: "Waiting on remaining participants to confirm.",
              link: `/swaps/${id}`,
            },
          });
        }
      }
      return { status: "CONFIRMED" as const };
    }

    // All confirmed → complete swap atomically
    for (const p of participants) {
      if (!p.givingSectionId || !p.gettingSectionId) continue;
      // Update enrollment from giving → getting
      await tx.enrollment.updateMany({
        where: { userId: p.userId, sectionId: p.givingSectionId, termId: chain.termId },
        data: { sectionId: p.gettingSectionId },
      });
      // Move seats
      await tx.section.update({ where: { id: p.givingSectionId }, data: { seatsLeft: { increment: 1 } } });
      await tx.section.update({ where: { id: p.gettingSectionId }, data: { seatsLeft: { decrement: 1 } } });

      await tx.profile.updateMany({
        where: { userId: p.userId },
        data: { totalSwapsCompleted: { increment: 1 } },
      });
      if (p.requestId) {
        await tx.swapRequest.update({ where: { id: p.requestId }, data: { status: "COMPLETED" } });
        await tx.swapRequestEvent.create({
          data: { requestId: p.requestId, event: "Swap confirmed by all participants. Routine updated." },
        });
      }
      await tx.notification.create({
        data: {
          userId: p.userId,
          type: "SWAP_COMPLETED",
          title: `${chain.course.code} swap completed`,
          description: "Your routine was updated successfully.",
          link: `/swaps/${id}`,
        },
      });
    }

    await tx.swapChain.update({ where: { id }, data: { status: "COMPLETED" } });
    return { status: "COMPLETED" as const };
  });

  return NextResponse.json({ ok: true, status: result.status });
});
