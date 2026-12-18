import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {},
}));

import { slotsClash } from "@/lib/domain/matching";
import { buildGhostBlocks, findClashes } from "@/lib/mock/clash";
import type { Enrollment, Section } from "@/types/domain";

function makeSection(
  id: string,
  courseCode: string,
  sectionNumber: number,
  schedule: Section["schedule"]
): Section {
  return {
    id,
    courseCode,
    courseTitle: `${courseCode} Course`,
    sectionNumber,
    faculty: "FAC",
    room: "SAC401",
    credits: 3,
    totalSeats: 35,
    seatsLeft: 0,
    schedule,
  };
}

describe("slotsClash", () => {
  it("returns true when two slot lists share day and slot", () => {
    expect(
      slotsClash(
        [{ day: "SUN", slot: "08:30-10:00" }],
        [
          { day: "MON", slot: "10:00-11:30" },
          { day: "SUN", slot: "08:30-10:00" },
        ]
      )
    ).toBe(true);
  });

  it("returns false when days or time slots do not overlap", () => {
    expect(
      slotsClash(
        [{ day: "SUN", slot: "08:30-10:00" }],
        [
          { day: "SUN", slot: "10:00-11:30" },
          { day: "MON", slot: "08:30-10:00" },
        ]
      )
    ).toBe(false);
  });
});

describe("findClashes", () => {
  const enrollments: Enrollment[] = [
    {
      id: "enr-1",
      enrolledAt: "2026-01-01T00:00:00.000Z",
      section: makeSection("sec-1", "CSE327", 5, [
        { day: "SUN", slot: "10:00-11:30" },
        { day: "TUE", slot: "10:00-11:30" },
      ]),
    },
    {
      id: "enr-2",
      enrolledAt: "2026-01-01T00:00:00.000Z",
      section: makeSection("sec-2", "CSE311", 1, [
        { day: "SUN", slot: "08:30-10:00" },
        { day: "TUE", slot: "08:30-10:00" },
      ]),
    },
  ];

  it("detects a clash against another enrolled course", () => {
    const candidate = makeSection("sec-3", "CSE327", 1, [
      { day: "SUN", slot: "08:30-10:00" },
      { day: "TUE", slot: "08:30-10:00" },
    ]);

    const res = findClashes(candidate, enrollments, "CSE327");
    expect(res.hasClash).toBe(true);
    expect(res.explanation).toContain("CSE311 (Sec 1)");
  });

  it("ignores the currently held course when excludingCourseCode is provided", () => {
    const candidate = makeSection("sec-4", "CSE327", 2, [
      { day: "SUN", slot: "10:00-11:30" },
    ]);

    const res = findClashes(candidate, enrollments, "CSE327");
    expect(res.hasClash).toBe(false);
  });

  it("builds ghost blocks for every slot in a section", () => {
    const sec = makeSection("sec-5", "MAT216", 2, [
      { day: "MON", slot: "08:30-10:00" },
      { day: "WED", slot: "08:30-10:00" },
    ]);
    expect(buildGhostBlocks(sec)).toEqual([
      {
        day: "MON",
        slot: "08:30-10:00",
        courseCode: "MAT216",
        sectionNumber: 2,
        room: "SAC401",
      },
      {
        day: "WED",
        slot: "08:30-10:00",
        courseCode: "MAT216",
        sectionNumber: 2,
        room: "SAC401",
      },
    ]);
  });
});
