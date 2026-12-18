import { z } from "zod";
import type { ChatFunctionToolFunction } from "@openrouter/sdk/models";
import type { DayOfWeek } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getActiveTerm, getSystemSettings } from "@/lib/domain/context";
import {
  checkClashForSwap,
  findUnlockSuggestion,
  runMatchingForTerm,
  slotsClash,
} from "@/lib/domain/matching";
import { formatMeUser } from "@/lib/auth/user-format";
import { updateProfileSchema } from "@/lib/validators/user";

export const STUDENT_AI_TOOLS: ChatFunctionToolFunction[] = [
  {
    type: "function",
    function: {
      name: "get_my_profile",
      description: "Get the signed-in student's profile, preferences, and reliability score.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "update_my_profile",
      description:
        "Update the student's profile or swap preferences (name, departmentCode, batch, phone, contactVisibility, preferredDays, preferredTimeRange, allowMultiWaySwaps, notifyByEmail, notifyInApp).",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          departmentCode: { type: "string", description: "Department code such as CSE, EEE, BBA, ENG, MAT, PHY" },
          batch: { type: "string" },
          phone: { type: ["string", "null"] },
          contactVisibility: { type: "string", enum: ["HIDDEN", "AFTER_CONFIRMATION"] },
          preferredDays: {
            type: "array",
            items: { type: "string", enum: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] },
          },
          preferredTimeRange: { type: "string", enum: ["MORNING", "AFTERNOON", "EVENING", "ANY"] },
          allowMultiWaySwaps: { type: "boolean" },
          notifyByEmail: { type: "boolean" },
          notifyInApp: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_my_routine",
      description: "Get the student's currently enrolled sections in the active term.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "list_available_sections",
      description:
        "List available courses and sections in the active term to add to routine or swap into, including clash status against the student's current routine.",
      parameters: {
        type: "object",
        properties: {
          courseCode: { type: "string", description: "Filter by course code, e.g. CSE327" },
          departmentCode: { type: "string", description: "Filter by department code, e.g. CSE" },
          query: { type: "string", description: "Search keyword in course code, title, or faculty" },
          onlyClashFree: {
            type: "boolean",
            description: "If true, only return sections that do not clash with the student's current routine",
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_section_to_routine",
      description:
        "Add a course section to the student's active term routine (checks for same-course duplicates and schedule clashes).",
      parameters: {
        type: "object",
        properties: {
          sectionId: { type: "string" },
          courseCode: { type: "string", description: "Course code e.g. CSE327 (used with sectionNumber if sectionId is omitted)" },
          sectionNumber: { type: "number", description: "Section number e.g. 2" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "remove_section_from_routine",
      description: "Drop/remove an enrolled section from the student's routine.",
      parameters: {
        type: "object",
        properties: {
          enrollmentId: { type: "string" },
          courseCode: { type: "string", description: "Course code to drop if enrollmentId is omitted" },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_my_swap_requests",
      description: "List the student's swap requests, statuses, wanted sections, and any match-unlock suggestions.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "create_swap_request",
      description:
        "Create a swap request offering the student's enrolled section in exchange for one or more desired sections of the same course, and immediately run cycle matching.",
      parameters: {
        type: "object",
        properties: {
          courseCode: { type: "string", description: "Course code e.g. CSE327" },
          heldSectionNumber: { type: "number", description: "Section number currently held by the student" },
          wantedSectionNumbers: {
            type: "array",
            items: { type: "number" },
            description: "List of desired section numbers for the same course",
          },
          allowMultiWaySwaps: { type: "boolean" },
        },
        required: ["courseCode", "wantedSectionNumbers"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "accept_match_suggestion",
      description: "Accept the match-unlock suggestion on an OPEN swap request to immediately add the suggested backup section and trigger matching.",
      parameters: {
        type: "object",
        properties: {
          requestId: { type: "string" },
        },
        required: ["requestId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cancel_swap_request",
      description: "Cancel one of the student's active swap requests.",
      parameters: {
        type: "object",
        properties: {
          requestId: { type: "string" },
        },
        required: ["requestId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_my_swaps",
      description: "List matched swap chains (2-way or 3-way) involving the student.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "confirm_swap",
      description: "Accept/confirm a matched swap chain on behalf of the student.",
      parameters: {
        type: "object",
        properties: {
          swapId: { type: "string" },
        },
        required: ["swapId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "decline_swap",
      description: "Decline/cancel a matched swap chain on behalf of the student.",
      parameters: {
        type: "object",
        properties: {
          swapId: { type: "string" },
        },
        required: ["swapId"],
        additionalProperties: false,
      },
    },
  },
];

async function resolveSection(
  termId: string,
  args: { sectionId?: string; courseCode?: string; sectionNumber?: number }
) {
  if (args.sectionId) {
    return prisma.section.findUnique({
      where: { id: args.sectionId },
      include: { course: true, slots: true },
    });
  }
  if (args.courseCode && args.sectionNumber !== undefined) {
    return prisma.section.findFirst({
      where: {
        termId,
        sectionNumber: args.sectionNumber,
        course: { code: args.courseCode.trim().toUpperCase() },
      },
      include: { course: true, slots: true },
    });
  }
  return null;
}

export async function executeStudentTool(
  userId: string,
  name: string,
  rawArgs: string
): Promise<unknown> {
  const args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};

  switch (name) {
    case "get_my_profile": {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { profile: { include: { department: true } } },
      });
      if (!user) return { error: "User not found." };
      return formatMeUser(user);
    }

    case "update_my_profile": {
      const { departmentCode, ...rest } = args as {
        departmentCode?: string;
        [k: string]: unknown;
      };
      let departmentId: string | undefined;
      if (departmentCode) {
        const dept = await prisma.department.findUnique({
          where: { code: String(departmentCode).trim().toUpperCase() },
        });
        if (!dept) return { error: `Department '${departmentCode}' not found.` };
        departmentId = dept.id;
      }

      const parsed = updateProfileSchema.parse({
        ...rest,
        ...(departmentId ? { departmentId } : {}),
      });

      const updated = await prisma.profile.update({
        where: { userId },
        data: {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.departmentId !== undefined ? { departmentId: parsed.departmentId } : {}),
          ...(parsed.batch !== undefined ? { batch: parsed.batch } : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
          ...(parsed.contactVisibility !== undefined
            ? { contactVisibility: parsed.contactVisibility }
            : {}),
          ...(parsed.preferredDays !== undefined ? { preferredDays: parsed.preferredDays } : {}),
          ...(parsed.preferredTimeRange !== undefined
            ? { preferredTimeRange: parsed.preferredTimeRange }
            : {}),
          ...(parsed.allowMultiWaySwaps !== undefined
            ? { allowMultiWaySwaps: parsed.allowMultiWaySwaps }
            : {}),
          ...(parsed.notifyByEmail !== undefined ? { notifyByEmail: parsed.notifyByEmail } : {}),
          ...(parsed.notifyInApp !== undefined ? { notifyInApp: parsed.notifyInApp } : {}),
        },
        include: { department: true, user: true },
      });
      return { ok: true, profile: formatMeUser({ ...updated.user, profile: updated }) };
    }

    case "get_my_routine": {
      const term = await getActiveTerm();
      if (!term) return { error: "No active term." };
      const enrollments = await prisma.enrollment.findMany({
        where: { userId, termId: term.id },
        include: { section: { include: { course: true, slots: true } } },
        orderBy: { enrolledAt: "asc" },
      });
      return {
        term: term.name,
        enrollments: enrollments.map((e) => ({
          enrollmentId: e.id,
          sectionId: e.section.id,
          courseCode: e.section.course.code,
          courseTitle: e.section.course.title,
          sectionNumber: e.section.sectionNumber,
          faculty: e.section.facultyName ?? e.section.facultyCode,
          room: e.section.room,
          slots: e.section.slots.map((s) => `${s.day} ${s.slot}`),
        })),
      };
    }

    case "list_available_sections": {
      const term = await getActiveTerm();
      if (!term) return { error: "No active term." };

      const courseCode = typeof args.courseCode === "string" ? args.courseCode.trim().toUpperCase() : undefined;
      const departmentCode = typeof args.departmentCode === "string" ? args.departmentCode.trim().toUpperCase() : undefined;
      const query = typeof args.query === "string" ? args.query.trim() : undefined;
      const onlyClashFree = Boolean(args.onlyClashFree);

      const [sections, enrollments] = await Promise.all([
        prisma.section.findMany({
          where: {
            termId: term.id,
            ...(courseCode ? { course: { code: courseCode } } : {}),
            ...(departmentCode ? { course: { department: { code: departmentCode } } } : {}),
            ...(query
              ? {
                  OR: [
                    { course: { code: { contains: query, mode: "insensitive" } } },
                    { course: { title: { contains: query, mode: "insensitive" } } },
                    { facultyCode: { contains: query, mode: "insensitive" } },
                  ],
                }
              : {}),
          },
          include: { course: true, slots: true },
          orderBy: [{ course: { code: "asc" } }, { sectionNumber: "asc" }],
          take: 40,
        }),
        prisma.enrollment.findMany({
          where: { userId, termId: term.id },
          include: { section: { include: { course: true, slots: true } } },
        }),
      ]);

      const enrolledCourseIds = new Set(enrollments.map((e) => e.section.courseId));
      const enrolledSectionIds = new Set(enrollments.map((e) => e.sectionId));

      const items = sections.map((s) => {
        const clashingEnrollment = enrollments.find(
          (e) => e.section.courseId !== s.courseId && slotsClash(s.slots, e.section.slots)
        );
        return {
          sectionId: s.id,
          courseCode: s.course.code,
          courseTitle: s.course.title,
          sectionNumber: s.sectionNumber,
          faculty: s.facultyName ?? s.facultyCode,
          room: s.room,
          seatsLeft: s.seatsLeft,
          totalSeats: s.totalSeats,
          slots: s.slots.map((sl) => `${sl.day} ${sl.slot}`),
          alreadyEnrolledInSection: enrolledSectionIds.has(s.id),
          alreadyEnrolledInCourse: enrolledCourseIds.has(s.courseId),
          hasClash: Boolean(clashingEnrollment),
          clashWith: clashingEnrollment
            ? `${clashingEnrollment.section.course.code} Sec ${clashingEnrollment.section.sectionNumber}`
            : null,
        };
      });

      return {
        term: term.name,
        sections: onlyClashFree ? items.filter((i) => !i.hasClash) : items,
      };
    }

    case "add_section_to_routine": {
      const term = await getActiveTerm();
      if (!term) return { error: "No active term." };

      const section = await resolveSection(term.id, {
        sectionId: typeof args.sectionId === "string" ? args.sectionId : undefined,
        courseCode: typeof args.courseCode === "string" ? args.courseCode : undefined,
        sectionNumber: typeof args.sectionNumber === "number" ? args.sectionNumber : undefined,
      });
      if (!section || section.termId !== term.id) {
        return { error: "Section not found in the active term." };
      }

      const existingSameCourse = await prisma.enrollment.findFirst({
        where: { userId, termId: term.id, section: { courseId: section.courseId } },
        include: { section: true },
      });
      if (existingSameCourse) {
        return {
          error: `Already enrolled in ${section.course.code} Sec ${existingSameCourse.section.sectionNumber}. Drop it or swap instead.`,
        };
      }

      const current = await prisma.enrollment.findMany({
        where: { userId, termId: term.id },
        include: { section: { include: { course: true, slots: true } } },
      });
      for (const enr of current) {
        if (slotsClash(section.slots, enr.section.slots)) {
          return {
            error: `Clashes with ${enr.section.course.code} Sec ${enr.section.sectionNumber}.`,
          };
        }
      }

      const enrollment = await prisma.enrollment.create({
        data: { userId, sectionId: section.id, termId: term.id },
      });
      return {
        ok: true,
        enrollmentId: enrollment.id,
        added: `${section.course.code} Sec ${section.sectionNumber}`,
      };
    }

    case "remove_section_from_routine": {
      const term = await getActiveTerm();
      if (!term) return { error: "No active term." };

      let enrollment = null;
      if (typeof args.enrollmentId === "string") {
        enrollment = await prisma.enrollment.findUnique({
          where: { id: args.enrollmentId },
          include: { section: { include: { course: true } } },
        });
      } else if (typeof args.courseCode === "string") {
        enrollment = await prisma.enrollment.findFirst({
          where: {
            userId,
            termId: term.id,
            section: { course: { code: args.courseCode.trim().toUpperCase() } },
          },
          include: { section: { include: { course: true } } },
        });
      }

      if (!enrollment || enrollment.userId !== userId) {
        return { error: "Enrollment not found in your routine." };
      }

      await prisma.enrollment.delete({ where: { id: enrollment.id } });
      return {
        ok: true,
        removed: `${enrollment.section.course.code} Sec ${enrollment.section.sectionNumber}`,
      };
    }

    case "list_my_swap_requests": {
      const settings = await getSystemSettings();
      const requests = await prisma.swapRequest.findMany({
        where: { userId },
        include: {
          heldSection: { include: { course: true } },
          wantedTargets: { include: { section: { include: { course: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      });

      const items = await Promise.all(
        requests.map(async (r) => {
          const suggestion =
            r.status === "OPEN"
              ? await findUnlockSuggestion(r.id, settings.allowMultiWaySwapsGlobally)
              : undefined;
          return {
            requestId: r.id,
            status: r.status,
            held: `${r.heldSection.course.code} Sec ${r.heldSection.sectionNumber}`,
            wanted: r.wantedTargets.map(
              (t) => `${t.section.course.code} Sec ${t.section.sectionNumber}`
            ),
            matchedSwapId: r.matchedSwapId,
            suggestion: suggestion
              ? {
                  sectionNumber: suggestion.section.sectionNumber,
                  reason: suggestion.reason,
                  matchesInstantlyWithCount: suggestion.matchesInstantlyWithCount,
                }
              : null,
          };
        })
      );

      return { requests: items };
    }

    case "create_swap_request": {
      const term = await getActiveTerm();
      if (!term) return { error: "No active term." };
      if (!term.swapWindowOpen) return { error: "The swap window is currently closed." };

      const schema = z.object({
        courseCode: z.string().min(1),
        heldSectionNumber: z.number().optional(),
        wantedSectionNumbers: z.array(z.number()).min(1),
        allowMultiWaySwaps: z.boolean().optional().default(true),
      });
      const parsed = schema.parse(args);
      const code = parsed.courseCode.trim().toUpperCase();

      const enrollment = await prisma.enrollment.findFirst({
        where: {
          userId,
          termId: term.id,
          section: {
            course: { code },
            ...(parsed.heldSectionNumber !== undefined
              ? { sectionNumber: parsed.heldSectionNumber }
              : {}),
          },
        },
        include: { section: { include: { course: true } } },
      });
      if (!enrollment) {
        return { error: `You are not enrolled in ${code}.` };
      }

      const settings = await getSystemSettings();
      const openCount = await prisma.swapRequest.count({
        where: {
          userId,
          termId: term.id,
          status: { in: ["OPEN", "MATCHED", "AWAITING_CONFIRMATION"] },
        },
      });
      if (openCount >= settings.maxOpenRequestsPerStudent) {
        return {
          error: `You already have ${openCount} active requests (limit ${settings.maxOpenRequestsPerStudent}).`,
        };
      }

      const wantedSections = await prisma.section.findMany({
        where: {
          termId: term.id,
          courseId: enrollment.section.courseId,
          sectionNumber: { in: parsed.wantedSectionNumbers },
          id: { not: enrollment.sectionId },
        },
      });
      if (wantedSections.length === 0) {
        return { error: "No valid target sections found for that course." };
      }

      const userProfile = await prisma.profile.findUnique({ where: { userId } });

      const created = await prisma.swapRequest.create({
        data: {
          userId,
          termId: term.id,
          heldSectionId: enrollment.sectionId,
          status: "OPEN",
          preferredDays: (userProfile?.preferredDays ?? []) as DayOfWeek[],
          preferredTimeRange: userProfile?.preferredTimeRange ?? "ANY",
          allowMultiWaySwaps: parsed.allowMultiWaySwaps,
          wantedTargets: {
            create: wantedSections.map((s) => ({ sectionId: s.id })),
          },
          events: {
            create: [
              {
                event: `Request created via AI assistant for ${code} Sec ${enrollment.section.sectionNumber}`,
              },
            ],
          },
        },
      });

      await runMatchingForTerm(term.id);
      const updated = await prisma.swapRequest.findUnique({ where: { id: created.id } });

      return {
        ok: true,
        requestId: created.id,
        status: updated?.status ?? created.status,
        matchedSwapId: updated?.matchedSwapId ?? null,
      };
    }

    case "accept_match_suggestion": {
      const requestId = String(args.requestId || "");
      const reqRecord = await prisma.swapRequest.findUnique({
        where: { id: requestId },
        include: { heldSection: { include: { course: true } }, wantedTargets: true },
      });
      if (!reqRecord || reqRecord.userId !== userId) {
        return { error: "Swap request not found." };
      }
      if (reqRecord.status !== "OPEN") {
        return { error: "Only OPEN requests can accept a suggestion." };
      }

      const settings = await getSystemSettings();
      const suggestion = await findUnlockSuggestion(requestId, settings.allowMultiWaySwapsGlobally);
      if (!suggestion) {
        return { error: "No match-unlock suggestion is currently available for this request." };
      }

      await prisma.$transaction(async (tx) => {
        if (!reqRecord.wantedTargets.some((t) => t.sectionId === suggestion.section.id)) {
          await tx.swapRequestTarget.create({
            data: { requestId, sectionId: suggestion.section.id },
          });
        }
        await tx.swapRequestEvent.create({
          data: {
            requestId,
            event: `Accepted match-unlock suggestion via AI: added ${reqRecord.heldSection.course.code} Sec ${suggestion.section.sectionNumber}`,
          },
        });
      });

      await runMatchingForTerm(reqRecord.termId);
      const updated = await prisma.swapRequest.findUnique({ where: { id: requestId } });
      return {
        ok: true,
        requestId,
        addedSection: suggestion.section.sectionNumber,
        status: updated?.status,
        matchedSwapId: updated?.matchedSwapId,
      };
    }

    case "cancel_swap_request": {
      const requestId = String(args.requestId || "");
      const existing = await prisma.swapRequest.findUnique({ where: { id: requestId } });
      if (!existing || existing.userId !== userId) {
        return { error: "Swap request not found." };
      }
      if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
        return { error: `Request is already ${existing.status}.` };
      }
      await prisma.$transaction([
        prisma.swapRequest.update({ where: { id: requestId }, data: { status: "CANCELLED" } }),
        prisma.swapRequestEvent.create({
          data: { requestId, event: "Request cancelled by student via AI assistant" },
        }),
      ]);
      return { ok: true, requestId, status: "CANCELLED" };
    }

    case "list_my_swaps": {
      const chains = await prisma.swapChain.findMany({
        where: { participants: { some: { userId } } },
        include: {
          course: true,
          participants: { include: { user: { include: { profile: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      });

      return {
        swaps: chains.map((c) => {
          const me = c.participants.find((p) => p.userId === userId);
          return {
            swapId: c.id,
            courseCode: c.course.code,
            type: c.type,
            status: c.status,
            expiresAt: c.expiresAt.toISOString(),
            myStatus: me?.status,
            giving: me?.givingLabel,
            getting: me?.gettingLabel,
            participants: c.participants.map((p) => ({
              name: p.user.profile?.name ?? "Student",
              status: p.status,
              giving: p.givingLabel,
              getting: p.gettingLabel,
            })),
          };
        }),
      };
    }

    case "confirm_swap": {
      const swapId = String(args.swapId || "");
      const chain = await prisma.swapChain.findUnique({
        where: { id: swapId },
        include: { participants: true, course: true },
      });
      if (!chain) return { error: "Swap not found." };
      const me = chain.participants.find((p) => p.userId === userId);
      if (!me) return { error: "You are not part of this swap." };
      if (chain.status !== "AWAITING_CONFIRMATION" && chain.status !== "CONFIRMED") {
        return { error: `Swap is ${chain.status} and cannot be confirmed.` };
      }
      if (new Date() > chain.expiresAt) {
        return { error: "This swap has expired." };
      }
      if (me.status === "CONFIRMED") {
        return { ok: true, status: chain.status, message: "Already confirmed." };
      }
      if (me.givingSectionId && me.gettingSectionId) {
        const clash = await checkClashForSwap({
          userId,
          termId: chain.termId,
          givingSectionId: me.givingSectionId,
          gettingSectionId: me.gettingSectionId,
        });
        if (clash.hasClash) return { error: `Cannot confirm: ${clash.explanation}` };
      }

      const result = await prisma.$transaction(async (tx) => {
        await tx.swapParticipant.update({
          where: { id: me.id },
          data: { status: "CONFIRMED", respondedAt: new Date() },
        });
        const participants = await tx.swapParticipant.findMany({ where: { swapChainId: swapId } });
        const allConfirmed = participants.every((p) => p.status === "CONFIRMED");

        if (!allConfirmed) {
          await tx.swapChain.update({ where: { id: swapId }, data: { status: "CONFIRMED" } });
          return { status: "CONFIRMED" };
        }

        for (const p of participants) {
          if (!p.givingSectionId || !p.gettingSectionId) continue;
          await tx.enrollment.updateMany({
            where: { userId: p.userId, sectionId: p.givingSectionId, termId: chain.termId },
            data: { sectionId: p.gettingSectionId },
          });
          await tx.section.update({
            where: { id: p.givingSectionId },
            data: { seatsLeft: { increment: 1 } },
          });
          await tx.section.update({
            where: { id: p.gettingSectionId },
            data: { seatsLeft: { decrement: 1 } },
          });
          await tx.profile.updateMany({
            where: { userId: p.userId },
            data: { totalSwapsCompleted: { increment: 1 } },
          });
          if (p.requestId) {
            await tx.swapRequest.update({
              where: { id: p.requestId },
              data: { status: "COMPLETED" },
            });
          }
          await tx.notification.create({
            data: {
              userId: p.userId,
              type: "SWAP_COMPLETED",
              title: `${chain.course.code} swap completed`,
              description: "Your routine was updated successfully.",
              link: `/swaps/${swapId}`,
            },
          });
        }
        await tx.swapChain.update({ where: { id: swapId }, data: { status: "COMPLETED" } });
        return { status: "COMPLETED" };
      });

      return { ok: true, swapId, status: result.status };
    }

    case "decline_swap": {
      const swapId = String(args.swapId || "");
      const chain = await prisma.swapChain.findUnique({
        where: { id: swapId },
        include: { participants: true, course: true },
      });
      if (!chain) return { error: "Swap not found." };
      const me = chain.participants.find((p) => p.userId === userId);
      if (!me) return { error: "You are not part of this swap." };
      if (chain.status !== "AWAITING_CONFIRMATION" && chain.status !== "CONFIRMED") {
        return { error: `Swap is ${chain.status} and cannot be declined.` };
      }

      const settings = await getSystemSettings();
      const pointsLost =
        me.status === "CONFIRMED"
          ? settings.pointsLostOnCancelAfterConfirm
          : settings.pointsLostOnDecline;

      await prisma.$transaction(async (tx) => {
        await tx.swapParticipant.update({
          where: { id: me.id },
          data: { status: "DECLINED", respondedAt: new Date() },
        });
        await tx.swapChain.update({
          where: { id: swapId },
          data: { status: "DECLINED", declinedByUserId: userId, cancelReason: "Participant declined via AI" },
        });
        await tx.profile.updateMany({
          where: { userId },
          data: {
            reliabilityScore: { decrement: pointsLost },
            totalSwapsCancelled: { increment: 1 },
          },
        });
        for (const p of chain.participants) {
          if (p.userId === userId) continue;
          if (p.requestId) {
            await tx.swapRequest.update({
              where: { id: p.requestId },
              data: { status: "OPEN", matchedSwapId: null },
            });
          }
          await tx.notification.create({
            data: {
              userId: p.userId,
              type: "CHAIN_CANCELLED",
              title: `${chain.course.code} swap cancelled`,
              description: "A participant declined. Your request was reopened automatically.",
              link: "/requests",
            },
          });
        }
      });

      await runMatchingForTerm(chain.termId);
      return { ok: true, swapId, status: "DECLINED" };
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}
