import { NextRequest, NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { expireStaleSwaps } from "@/lib/domain/matching";
import { swapChainToDomain } from "@/lib/domain/serialize";

const chainInclude = {
  course: true,
  declinedByUser: { include: { profile: true } },
  participants: {
    include: {
      user: { include: { profile: { include: { department: true } } } },
      givingSection: { include: { course: true, slots: true } },
      gettingSection: { include: { course: true, slots: true } },
    },
  },
} as const;

export const GET = handle(async (req: NextRequest) => {
  const { user } = await requireUser();
  await expireStaleSwaps();
  const status = req.nextUrl.searchParams.get("status")?.trim();

  const chains = await prisma.swapChain.findMany({
    where: {
      participants: { some: { userId: user.id } },
      ...(status && status !== "ALL" ? { status: status as "AWAITING_CONFIRMATION" | "CONFIRMED" | "COMPLETED" | "DECLINED" | "CANCELLED" | "EXPIRED" } : {}),
    },
    include: chainInclude,
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(chains.map((c) => swapChainToDomain(c, user.id)));
});
