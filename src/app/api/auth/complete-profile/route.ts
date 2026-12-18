import { NextRequest, NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireUser } from "@/lib/auth/guards";
import { completeProfileSchema } from "@/lib/validators/auth";
import { formatMeUser } from "@/lib/auth/user-format";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";

export const POST = handle(async (req: NextRequest) => {
  const { user } = await requireUser();
  const body = await req.json();
  const parsed = completeProfileSchema.parse(body);

  const dept = await prisma.department.findUnique({
    where: { id: parsed.departmentId },
  });
  if (!dept) {
    throw new AppError("VALIDATION_ERROR", 400, "Selected department does not exist.", {
      departmentId: "Select a valid department",
    });
  }

  const existingStudent = await prisma.profile.findUnique({
    where: { studentId: parsed.studentId },
  });
  if (existingStudent && existingStudent.userId !== user.id) {
    throw new AppError("CONFLICT", 409, "An account with this student ID already exists.");
  }

  const phoneValue = parsed.phone?.trim() ? parsed.phone.trim() : null;

  const profile = await prisma.profile.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      name: parsed.name,
      studentId: parsed.studentId,
      departmentId: parsed.departmentId,
      batch: parsed.batch,
      phone: phoneValue,
      contactVisibility: "HIDDEN",
    },
    update: {
      name: parsed.name,
      studentId: parsed.studentId,
      departmentId: parsed.departmentId,
      batch: parsed.batch,
      ...(phoneValue !== null ? { phone: phoneValue } : {}),
    },
    include: {
      department: true,
    },
  });

  return NextResponse.json({
    user: formatMeUser({
      ...user,
      profile,
    }),
  });
});
