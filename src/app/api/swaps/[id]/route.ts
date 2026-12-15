import { NextRequest, NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { expireStaleSwaps } from "@/lib/domain/matching";
import { swapChainToDomain } from "@/lib/domain/serialize";
import { AppError } from "@/lib/errors";

export const GET = handle(async (req: NextRequest, ctx) => {
  const { user } = await requireUser();
  await expireStaleSwaps();
  const { id } = await ctx!.params;

  const chain = await prisma.swapChain.findUnique({
    where: { id },
    include: {
      course: true,
      declinedByUser: { include: { profile: true } },
      participants: {
        include: {
          user: { include: { profile: { include: { department: true } } } },
          givingSection: { include: { course: true, slots: true } },
          gettingSection: { include: { course: true, slots: true } },
        },
      },
    },
  });

  if (!chain || !chain.participants.some((p) => p.userId === user.id)) {
    throw new AppError("NOT_FOUND", 404, "Swap not found.");
  }

  return NextResponse.json(swapChainToDomain(chain, user.id));
});
