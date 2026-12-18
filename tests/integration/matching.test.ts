import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  checkClashForSwap,
  expireStaleSwaps,
  findCycles,
  findUnlockSuggestion,
  runMatchingForTerm,
} from "@/lib/domain/matching";

const RUN_ID = `int-${Date.now()}`;
const DEPT_ID = `dept-${RUN_ID}`;
const TERM_ID = `term-${RUN_ID}`;
const COURSE_ID = `course-${RUN_ID}`;
const CLASH_COURSE_ID = `clash-${RUN_ID}`;

const USER_IDS = [`u1-${RUN_ID}`, `u2-${RUN_ID}`, `u3-${RUN_ID}`];
const SEC_IDS = [`s1-${RUN_ID}`, `s2-${RUN_ID}`, `s3-${RUN_ID}`];
const CLASH_SEC_ID = `sc-${RUN_ID}`;

describe("matching & expiry integration (Postgres)", () => {
  beforeAll(async () => {
    await prisma.systemSettings.upsert({
      where: { id: "default" },
      update: {},
      create: { id: "default" },
    });

    await prisma.department.create({
      data: { id: DEPT_ID, code: `D${RUN_ID.slice(-6)}`, name: "Integration Dept" },
    });

    const now = new Date();
    await prisma.term.create({
      data: {
        id: TERM_ID,
        name: `Integration Term ${RUN_ID}`,
        status: "ENDED",
        startDate: now,
        endDate: new Date(now.getTime() + 90 * 86_400_000),
        swapWindowOpen: true,
        swapWindowOpensAt: now,
        swapWindowClosesAt: new Date(now.getTime() + 14 * 86_400_000),
      },
    });

    await prisma.course.createMany({
      data: [
        {
          id: COURSE_ID,
          code: `TST${RUN_ID.slice(-4)}`,
          title: "Test Swap Course",
          departmentId: DEPT_ID,
          credits: 3,
          color: "marker-blue",
        },
        {
          id: CLASH_COURSE_ID,
          code: `CLH${RUN_ID.slice(-4)}`,
          title: "Test Clash Course",
          departmentId: DEPT_ID,
          credits: 3,
          color: "marker-yellow",
        },
      ],
    });

    await prisma.section.create({
      data: {
        id: SEC_IDS[0],
        courseId: COURSE_ID,
        termId: TERM_ID,
        sectionNumber: 1,
        facultyCode: "F1",
        room: "R1",
        totalSeats: 30,
        seatsLeft: 0,
        slots: { create: [{ day: "SUN", slot: "08:30-10:00" }] },
      },
    });
    await prisma.section.create({
      data: {
        id: SEC_IDS[1],
        courseId: COURSE_ID,
        termId: TERM_ID,
        sectionNumber: 2,
        facultyCode: "F2",
        room: "R2",
        totalSeats: 30,
        seatsLeft: 0,
        slots: { create: [{ day: "MON", slot: "10:00-11:30" }] },
      },
    });
    await prisma.section.create({
      data: {
        id: SEC_IDS[2],
        courseId: COURSE_ID,
        termId: TERM_ID,
        sectionNumber: 3,
        facultyCode: "F3",
        room: "R3",
        totalSeats: 30,
        seatsLeft: 0,
        slots: { create: [{ day: "TUE", slot: "11:30-13:00" }] },
      },
    });
    await prisma.section.create({
      data: {
        id: CLASH_SEC_ID,
        courseId: CLASH_COURSE_ID,
        termId: TERM_ID,
        sectionNumber: 1,
        facultyCode: "F4",
        room: "R4",
        totalSeats: 30,
        seatsLeft: 0,
        slots: { create: [{ day: "TUE", slot: "11:30-13:00" }] },
      },
    });

    for (let i = 0; i < USER_IDS.length; i++) {
      const uid = USER_IDS[i];
      await prisma.user.create({
        data: {
          id: uid,
          email: `${uid}@northsouth.edu`,
          emailVerifiedAt: new Date(),
          passwordHash: "oauth:test",
          role: "STUDENT",
          status: "ACTIVE",
          profile: {
            create: {
              name: `Student ${i + 1}`,
              studentId: `SID-${uid}`,
              departmentId: DEPT_ID,
              batch: "Fall 2026",
            },
          },
        },
      });
      await prisma.enrollment.create({
        data: { userId: uid, sectionId: SEC_IDS[i], termId: TERM_ID },
      });
    }

    // Enroll u1 in CLASH_SEC_ID (TUE 11:30-13:00, which clashes with SEC_IDS[2])
    await prisma.enrollment.create({
      data: { userId: USER_IDS[0], sectionId: CLASH_SEC_ID, termId: TERM_ID },
    });
  });

  afterAll(async () => {
    await prisma.swapParticipant.deleteMany({
      where: { userId: { in: USER_IDS } },
    });
    await prisma.swapChain.deleteMany({ where: { termId: TERM_ID } });
    await prisma.swapRequest.deleteMany({ where: { termId: TERM_ID } });
    await prisma.notification.deleteMany({ where: { userId: { in: USER_IDS } } });
    await prisma.user.deleteMany({ where: { id: { in: USER_IDS } } });
    await prisma.term.deleteMany({ where: { id: TERM_ID } });
    await prisma.course.deleteMany({ where: { id: { in: [COURSE_ID, CLASH_COURSE_ID] } } });
    await prisma.department.deleteMany({ where: { id: DEPT_ID } });
    await prisma.$disconnect();
  });

  it("detects schedule clash when target overlaps another enrolled section", async () => {
    const res = await checkClashForSwap({
      userId: USER_IDS[0],
      termId: TERM_ID,
      givingSectionId: SEC_IDS[0],
      gettingSectionId: SEC_IDS[2],
    });
    expect(res.hasClash).toBe(true);
    expect(res.explanation).toContain("Sec 1");
  });

  it("suggests a backup section via Match-Unlock Suggestion Engine", async () => {
    // u1 holds S1 and wants S3 (clashes/incomplete); u2 holds S2 and wants S1
    const r1 = await prisma.swapRequest.create({
      data: {
        userId: USER_IDS[0],
        termId: TERM_ID,
        heldSectionId: SEC_IDS[0],
        status: "OPEN",
        wantedTargets: { create: [{ sectionId: SEC_IDS[2] }] },
      },
    });
    const r2 = await prisma.swapRequest.create({
      data: {
        userId: USER_IDS[1],
        termId: TERM_ID,
        heldSectionId: SEC_IDS[1],
        status: "OPEN",
        wantedTargets: { create: [{ sectionId: SEC_IDS[0] }] },
      },
    });

    const sug = await findUnlockSuggestion(r1.id);
    expect(sug).toBeDefined();
    expect(sug?.section.id).toBe(SEC_IDS[1]);
    expect(sug?.matchesInstantlyWithCount).toBe(1);

    await prisma.swapRequest.deleteMany({ where: { id: { in: [r1.id, r2.id] } } });
  });

  it("finds and materializes a 3-way cycle and expires stale chains", async () => {
    const r1 = await prisma.swapRequest.create({
      data: {
        userId: USER_IDS[0],
        termId: TERM_ID,
        heldSectionId: SEC_IDS[0],
        status: "OPEN",
        wantedTargets: { create: [{ sectionId: SEC_IDS[1] }] },
      },
    });
    const r2 = await prisma.swapRequest.create({
      data: {
        userId: USER_IDS[1],
        termId: TERM_ID,
        heldSectionId: SEC_IDS[1],
        status: "OPEN",
        wantedTargets: { create: [{ sectionId: SEC_IDS[2] }] },
      },
    });
    const r3 = await prisma.swapRequest.create({
      data: {
        userId: USER_IDS[2],
        termId: TERM_ID,
        heldSectionId: SEC_IDS[2],
        status: "OPEN",
        wantedTargets: { create: [{ sectionId: SEC_IDS[0] }] },
      },
    });

    const cycles = await findCycles(TERM_ID, 3);
    expect(cycles.some((c) => c.type === "THREE_WAY")).toBe(true);

    const matchedCount = await runMatchingForTerm(TERM_ID);
    expect(matchedCount).toBe(1);

    const updatedR1 = await prisma.swapRequest.findUnique({ where: { id: r1.id } });
    expect(updatedR1?.status).toBe("AWAITING_CONFIRMATION");
    expect(updatedR1?.matchedSwapId).toBeTruthy();

    // Simulate expiry on the created chain
    await prisma.swapChain.update({
      where: { id: updatedR1!.matchedSwapId! },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    // Break r3 so re-match doesn't immediately re-form the exact same cycle after expiry
    await prisma.swapRequestTarget.deleteMany({ where: { requestId: r3.id } });

    const expiredCount = await expireStaleSwaps(TERM_ID);
    expect(expiredCount).toBe(1);

    const chainAfter = await prisma.swapChain.findUnique({
      where: { id: updatedR1!.matchedSwapId! },
    });
    expect(chainAfter?.status).toBe("EXPIRED");

    const reopenedR1 = await prisma.swapRequest.findUnique({ where: { id: r1.id } });
    expect(reopenedR1?.status).toBe("OPEN");
    expect(reopenedR1?.matchedSwapId).toBeNull();

    await prisma.swapParticipant.deleteMany({ where: { swapChainId: updatedR1!.matchedSwapId! } });
    await prisma.swapChain.deleteMany({ where: { id: updatedR1!.matchedSwapId! } });
    await prisma.swapRequest.deleteMany({ where: { id: { in: [r1.id, r2.id, r3.id] } } });
  });
});
