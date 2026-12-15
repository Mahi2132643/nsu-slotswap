import { prisma } from "@/lib/prisma";
import { getSystemSettings } from "./context";
import { sectionToDomain } from "./serialize";
import type { SwapSuggestion } from "@/types/domain";

export type Slot = { day: string; slot: string };

// Pure clash check between two sets of slots.
export function slotsClash(a: Slot[], b: Slot[]): boolean {
  return a.some((x) => b.some((y) => x.day === y.day && x.slot === y.slot));
}

/**
 * Check whether swapping into `gettingSectionId` clashes with the student's
 * other enrollments in the term. The held (giving) section is excluded since
 * it is being swapped away.
 */
export async function checkClashForSwap({
  userId,
  termId,
  givingSectionId,
  gettingSectionId,
}: {
  userId: string;
  termId: string;
  givingSectionId: string;
  gettingSectionId: string;
}): Promise<{ hasClash: boolean; explanation?: string }> {
  const getting = await prisma.section.findUnique({
    where: { id: gettingSectionId },
    include: { slots: true, course: true },
  });
  if (!getting) return { hasClash: false };

  const enrollments = await prisma.enrollment.findMany({
    where: {
      userId,
      termId,
      sectionId: { not: givingSectionId },
    },
    include: { section: { include: { slots: true, course: true } } },
  });

  for (const enr of enrollments) {
    if (enr.section.courseId === getting.courseId) continue;
    const clash = slotsClash(
      getting.slots,
      enr.section.slots
    );
    if (clash) {
      return {
        hasClash: true,
        explanation: `Clashes with ${enr.section.course.code} Sec ${enr.section.sectionNumber}`,
      };
    }
  }
  return { hasClash: false };
}

/**
 * Check whether a proposed target section for a new request clashes with the
 * student's other enrollments (excluding the held section's course).
 */
export async function checkTargetClash({
  userId,
  termId,
  heldSectionId,
  targetSectionId,
}: {
  userId: string;
  termId: string;
  heldSectionId: string;
  targetSectionId: string;
}): Promise<{ hasClash: boolean; explanation?: string }> {
  return checkClashForSwap({
    userId,
    termId,
    givingSectionId: heldSectionId,
    gettingSectionId: targetSectionId,
  });
}

/**
 * Find 2-way and 3-way cycles among OPEN requests in a term.
 * Returns candidate chains as arrays of request ids forming a closed cycle.
 */
export async function findCycles(termId: string, maxChainLength = 3) {
  const requests = await prisma.swapRequest.findMany({
    where: { termId, status: "OPEN" },
    include: {
      wantedTargets: { include: { section: true } },
      heldSection: true,
    },
  });

  const byId = new Map(requests.map((r) => [r.id, r]));
  const cycles: { type: "TWO_WAY" | "THREE_WAY"; requestIds: string[] }[] = [];

  // Map: wantedSectionId -> requests that hold that section (i.e. can satisfy)
  const holdersOf = new Map<string, typeof requests>();
  for (const r of requests) {
    const list = holdersOf.get(r.heldSectionId) ?? [];
    list.push(r);
    holdersOf.set(r.heldSectionId, list);
  }

  const seen = new Set<string>();
  const key = (ids: string[]) => [...ids].sort().join("|");

  const isLegClashFree = async (
    legs: Array<{ userId: string; givingSectionId: string; gettingSectionId: string }>
  ) => {
    const checks = await Promise.all(
      legs.map((leg) =>
        checkClashForSwap({
          userId: leg.userId,
          termId,
          givingSectionId: leg.givingSectionId,
          gettingSectionId: leg.gettingSectionId,
        })
      )
    );
    return checks.every((c) => !c.hasClash);
  };

  for (const a of requests) {
    // 2-way: A wants a section held by B, and B wants a section held by A
    for (const tA of a.wantedTargets) {
      const bCandidates = holdersOf.get(tA.sectionId) ?? [];
      for (const b of bCandidates) {
        if (b.id === a.id || b.userId === a.userId) continue;
        const bWantsA = b.wantedTargets.some((t) => t.sectionId === a.heldSectionId);
        if (bWantsA) {
          const k = key([a.id, b.id]);
          if (!seen.has(k)) {
            seen.add(k);
            // Verify clash-free for both legs before proposing
            const clashFree = await isLegClashFree([
              { userId: a.userId, givingSectionId: a.heldSectionId, gettingSectionId: b.heldSectionId },
              { userId: b.userId, givingSectionId: b.heldSectionId, gettingSectionId: a.heldSectionId },
            ]);
            if (clashFree) {
              cycles.push({ type: "TWO_WAY", requestIds: [a.id, b.id] });
            }
          }
        }
      }
    }

    if (maxChainLength < 3 || !a.allowMultiWaySwaps) continue;

    // 3-way: A wants B's section, B wants C's section, C wants A's section
    for (const tA of a.wantedTargets) {
      const bCandidates = holdersOf.get(tA.sectionId) ?? [];
      for (const b of bCandidates) {
        if (b.id === a.id || b.userId === a.userId || !b.allowMultiWaySwaps) continue;
        for (const tB of b.wantedTargets) {
          if (tB.sectionId === a.heldSectionId) continue; // that's a 2-way
          const cCandidates = holdersOf.get(tB.sectionId) ?? [];
          for (const c of cCandidates) {
            if (
              c.id === a.id ||
              c.id === b.id ||
              c.userId === a.userId ||
              c.userId === b.userId ||
              !c.allowMultiWaySwaps
            ) {
              continue;
            }
            const cWantsA = c.wantedTargets.some((t) => t.sectionId === a.heldSectionId);
            if (cWantsA) {
              const k = key([a.id, b.id, c.id]);
              if (!seen.has(k)) {
                seen.add(k);
                const clashFree = await isLegClashFree([
                  { userId: a.userId, givingSectionId: a.heldSectionId, gettingSectionId: b.heldSectionId },
                  { userId: b.userId, givingSectionId: b.heldSectionId, gettingSectionId: c.heldSectionId },
                  { userId: c.userId, givingSectionId: c.heldSectionId, gettingSectionId: a.heldSectionId },
                ]);
                if (clashFree) {
                  cycles.push({ type: "THREE_WAY", requestIds: [a.id, b.id, c.id] });
                }
              }
            }
          }
        }
      }
    }
  }

  return cycles.map((cy) => ({ ...cy, requests: cy.requestIds.map((id) => byId.get(id)!) }));
}

/**
 * Create a SwapChain + participants from a detected cycle, and mark the
 * requests AWAITING_CONFIRMATION. Runs in a transaction.
 */
export async function materializeCycle(
  cycle: { type: "TWO_WAY" | "THREE_WAY"; requests: Array<any> }, // eslint-disable-line @typescript-eslint/no-explicit-any
  confirmationHours: number
) {
  const requests = cycle.requests;
  const courseId = requests[0].heldSection.courseId;
  const termId = requests[0].termId;
  const expiresAt = new Date(Date.now() + confirmationHours * 3600 * 1000);

  return prisma.$transaction(async (tx) => {
    const chain = await tx.swapChain.create({
      data: {
        termId,
        courseId,
        type: cycle.type,
        status: "AWAITING_CONFIRMATION",
        expiresAt,
      },
    });

    for (const r of requests) {
      // The section this request wants that belongs to the next holder in cycle
      const targeted = r.wantedTargets.find((t: { sectionId: string }) =>
        requests.some((other) => other.heldSectionId === t.sectionId)
      );
      const getting = targeted?.section ?? r.wantedTargets[0]?.section;

      await tx.swapParticipant.create({
        data: {
          swapChainId: chain.id,
          userId: r.userId,
          requestId: r.id,
          givingSectionId: r.heldSectionId,
          gettingSectionId: getting?.id ?? null,
          givingLabel: `${r.heldSection.course?.code ?? ""} Sec ${r.heldSection.sectionNumber}`,
          gettingLabel: getting ? `${getting.course?.code ?? ""} Sec ${getting.sectionNumber}` : "",
          status: "WAITING",
        },
      });

      await tx.swapRequest.update({
        where: { id: r.id },
        data: { status: "AWAITING_CONFIRMATION", matchedSwapId: chain.id },
      });
      await tx.swapRequestEvent.create({
        data: {
          requestId: r.id,
          event: `${cycle.type === "THREE_WAY" ? "3-Way" : "2-Way"} cycle matched. Confirmation window opened.`,
        },
      });
      await tx.notification.create({
        data: {
          userId: r.userId,
          type: "CONFIRMATION_NEEDED",
          title: `Confirm your ${r.heldSection.course?.code ?? ""} swap`,
          description: `A clash-free ${cycle.type === "THREE_WAY" ? "3-way" : "2-way"} cycle was found. Confirm before it expires.`,
          link: `/swaps/${chain.id}`,
        },
      });
    }
    return chain;
  });
}

/**
 * Match-Unlock Suggestion Engine:
 * For an OPEN request with no active swap cycle, simulate adding one extra
 * clash-free section of the same course and return the smallest change
 * (2-way preferred over 3-way) that unlocks a valid clash-free cycle.
 */
export async function findUnlockSuggestion(
  requestId: string,
  allowMultiWayGlobally = true
): Promise<SwapSuggestion | undefined> {
  const req = await prisma.swapRequest.findUnique({
    where: { id: requestId },
    include: {
      heldSection: { include: { course: true, slots: true } },
      wantedTargets: true,
    },
  });
  if (!req || req.status !== "OPEN") return undefined;

  const alreadyWanted = new Set<string>([
    req.heldSectionId,
    ...req.wantedTargets.map((t) => t.sectionId),
  ]);

  const [courseSections, openRequests] = await Promise.all([
    prisma.section.findMany({
      where: { courseId: req.heldSection.courseId, termId: req.termId },
      include: { course: true, slots: true },
      orderBy: { sectionNumber: "asc" },
    }),
    prisma.swapRequest.findMany({
      where: {
        termId: req.termId,
        status: "OPEN",
        id: { not: req.id },
        userId: { not: req.userId },
        heldSection: { courseId: req.heldSection.courseId },
      },
      include: {
        heldSection: { include: { course: true, slots: true } },
        wantedTargets: true,
      },
    }),
  ]);

  const holdersOf = new Map<string, typeof openRequests>();
  for (const r of openRequests) {
    const list = holdersOf.get(r.heldSectionId) ?? [];
    list.push(r);
    holdersOf.set(r.heldSectionId, list);
  }

  const canMultiWay = req.allowMultiWaySwaps && allowMultiWayGlobally;
  let threeWayFallback: SwapSuggestion | undefined;

  for (const candidate of courseSections) {
    if (alreadyWanted.has(candidate.id)) continue;

    // Candidate must be held by at least one other OPEN request
    const bCandidates = holdersOf.get(candidate.id) ?? [];
    if (bCandidates.length === 0) continue;

    // Candidate must not clash with the student's own routine
    const myClash = await checkClashForSwap({
      userId: req.userId,
      termId: req.termId,
      givingSectionId: req.heldSectionId,
      gettingSectionId: candidate.id,
    });
    if (myClash.hasClash) continue;

    // 1. Check if adding `candidate` unlocks a 2-way cycle: req -> B -> req
    for (const b of bCandidates) {
      const bWantsMe = b.wantedTargets.some((t) => t.sectionId === req.heldSectionId);
      if (!bWantsMe) continue;

      const bClash = await checkClashForSwap({
        userId: b.userId,
        termId: req.termId,
        givingSectionId: b.heldSectionId,
        gettingSectionId: req.heldSectionId,
      });
      if (!bClash.hasClash) {
        return {
          id: `sug-${req.id}-${candidate.id}`,
          section: sectionToDomain(candidate),
          reason: `Accept Sec ${candidate.sectionNumber} as a backup`,
          matchesInstantlyWithCount: 1,
        };
      }
    }

    // 2. Otherwise check if it unlocks a 3-way cycle: req -> B -> C -> req
    if (!canMultiWay || threeWayFallback) continue;

    for (const b of bCandidates) {
      for (const tB of b.wantedTargets) {
        if (tB.sectionId === req.heldSectionId) continue;
        const cCandidates = holdersOf.get(tB.sectionId) ?? [];
        for (const c of cCandidates) {
          if (c.id === b.id || c.userId === b.userId) continue;
          const cWantsMe = c.wantedTargets.some((t) => t.sectionId === req.heldSectionId);
          if (!cWantsMe) continue;

          const [bClash, cClash] = await Promise.all([
            checkClashForSwap({
              userId: b.userId,
              termId: req.termId,
              givingSectionId: b.heldSectionId,
              gettingSectionId: c.heldSectionId,
            }),
            checkClashForSwap({
              userId: c.userId,
              termId: req.termId,
              givingSectionId: c.heldSectionId,
              gettingSectionId: req.heldSectionId,
            }),
          ]);

          if (!bClash.hasClash && !cClash.hasClash) {
            threeWayFallback = {
              id: `sug-${req.id}-${candidate.id}`,
              section: sectionToDomain(candidate),
              reason: `Accept Sec ${candidate.sectionNumber} as a backup`,
              matchesInstantlyWithCount: 2,
            };
            break;
          }
        }
        if (threeWayFallback) break;
      }
      if (threeWayFallback) break;
    }
  }

  return threeWayFallback;
}

/**
 * Run cycle detection and materialize any non-overlapping cycles in a term.
 */
export async function runMatchingForTerm(termId: string): Promise<number> {
  const settings = await getSystemSettings();
  const maxChain = settings.allowMultiWaySwapsGlobally ? settings.maxChainLength : 2;
  const cycles = await findCycles(termId, maxChain);

  const usedRequestIds = new Set<string>();
  let matched = 0;
  for (const cy of cycles) {
    if (cy.requestIds.some((id) => usedRequestIds.has(id))) continue;
    try {
      await materializeCycle(cy, settings.confirmationTimeLimitHours);
      cy.requestIds.forEach((id) => usedRequestIds.add(id));
      matched++;
    } catch {
      // ignore races
    }
  }
  return matched;
}

/**
 * Mark past-due swap chains EXPIRED, reopen their participants' requests,
 * notify participants, and trigger re-matching for affected terms.
 */
export async function expireStaleSwaps(termId?: string): Promise<number> {
  const now = new Date();
  const staleChains = await prisma.swapChain.findMany({
    where: {
      ...(termId ? { termId } : {}),
      status: { in: ["AWAITING_CONFIRMATION", "CONFIRMED"] },
      expiresAt: { lt: now },
    },
    include: {
      course: true,
      participants: true,
    },
  });

  if (staleChains.length === 0) return 0;

  const affectedTerms = new Set<string>();

  for (const chain of staleChains) {
    affectedTerms.add(chain.termId);
    await prisma.$transaction(async (tx) => {
      const updated = await tx.swapChain.updateMany({
        where: {
          id: chain.id,
          status: { in: ["AWAITING_CONFIRMATION", "CONFIRMED"] },
        },
        data: {
          status: "EXPIRED",
          cancelReason: "Confirmation window expired",
        },
      });
      if (updated.count === 0) return;

      for (const p of chain.participants) {
        if (p.requestId) {
          await tx.swapRequest.updateMany({
            where: { id: p.requestId, matchedSwapId: chain.id },
            data: { status: "OPEN", matchedSwapId: null },
          });
          await tx.swapRequestEvent.create({
            data: {
              requestId: p.requestId,
              event: "Swap chain expired: confirmation window timed out. Request reopened.",
            },
          });
        }
        await tx.notification.create({
          data: {
            userId: p.userId,
            type: "CHAIN_CANCELLED",
            title: `${chain.course.code} swap expired`,
            description: "The confirmation window expired. Your request was reopened automatically.",
            link: "/requests",
          },
        });
      }
    });
  }

  for (const tId of affectedTerms) {
    await runMatchingForTerm(tId);
  }

  return staleChains.length;
}
