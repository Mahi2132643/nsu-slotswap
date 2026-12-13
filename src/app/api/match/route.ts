import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { getActiveTerm, getSystemSettings } from "@/lib/domain/context";
import { findCycles, materializeCycle } from "@/lib/domain/matching";

// Manual trigger for the matching engine (also callable after request creation).
export const POST = handle(async () => {
  await requireUser();
  const term = await getActiveTerm();
  if (!term) return NextResponse.json({ matched: 0 });
  const settings = await getSystemSettings();

  const maxChain = settings.allowMultiWaySwapsGlobally ? settings.maxChainLength : 2;
  const cycles = await findCycles(term.id, maxChain);

  let matched = 0;
  for (const cy of cycles) {
    // Skip if any request no longer OPEN (they may have been matched earlier in this loop)
    if (cy.requests.some((r) => r.status !== "OPEN")) continue;
    try {
      await materializeCycle(cy, settings.confirmationTimeLimitHours);
      matched++;
    } catch {
      // ignore races
    }
  }

  return NextResponse.json({ matched });
});
