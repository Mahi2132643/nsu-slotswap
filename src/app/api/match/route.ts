import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { getActiveTerm } from "@/lib/domain/context";
import { expireStaleSwaps, runMatchingForTerm } from "@/lib/domain/matching";

// Manual trigger for the matching engine (also runs automatically on request creation/decline).
export const POST = handle(async () => {
  await requireUser();
  const term = await getActiveTerm();
  if (!term) return NextResponse.json({ matched: 0 });

  await expireStaleSwaps(term.id);
  const matched = await runMatchingForTerm(term.id);

  return NextResponse.json({ matched });
});
