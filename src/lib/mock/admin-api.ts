"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import {
  AdminCourse,
  AdminUser,
  AnalyticsSummary,
  AuditEntry,
  Department,
  SystemSettingsState,
  Term,
} from "@/types/admin";
import { Section, SwapChain, SwapRequest } from "@/types/domain";

// ---------------------------------------------------------------------------
// Real API-backed admin hooks, preserving the original hook contracts.
// ---------------------------------------------------------------------------

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fn());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps, react-hooks/use-memo

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { data, loading, error, refetch };
}

// useAdminUsers
export function useAdminUsers(opts?: { q?: string; role?: string; status?: string; departmentId?: string; page?: number; pageSize?: number; sort?: string }) {
  const qParam = opts?.q ?? "";
  const role = opts?.role ?? "ALL";
  const status = opts?.status ?? "ALL";
  const departmentId = opts?.departmentId ?? "";
  const page = opts?.page ?? 1;
  const pageSize = opts?.pageSize ?? 10;
  const sort = opts?.sort ?? "name";
  const params = new URLSearchParams();
  if (qParam) params.set("q", qParam);
  if (role && role !== "ALL") params.set("role", role);
  if (status && status !== "ALL") params.set("status", status);
  if (departmentId) params.set("departmentId", departmentId);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  params.set("sort", sort);
  const key = params.toString();
  const q = useAsync(() => api.get<{ items: AdminUser[]; total: number }>(`/api/admin/users?${key}`), [key]);
  const me = useAsync(() => api.get<AdminUser | null>("/api/auth/me"), []);

  return {
    users: q.data?.items ?? [],
    total: q.data?.total ?? 0,
    currentAdmin: me.data ?? null,
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    changeRole: async (userId: string, newRole: "ADMIN" | "STUDENT") => {
      await api.patch(`/api/admin/users/${userId}/role`, { role: newRole });
      await q.refetch();
    },
    suspendUser: async (userId: string, reason: string) => {
      await api.patch(`/api/admin/users/${userId}/status`, { status: "SUSPENDED", reason });
      await q.refetch();
    },
    reactivateUser: async (userId: string) => {
      await api.patch(`/api/admin/users/${userId}/status`, { status: "ACTIVE" });
      await q.refetch();
    },
    deleteUser: async (userId: string) => {
      await api.del(`/api/admin/users/${userId}`);
      await q.refetch();
    },
    revokeSessions: async (userId: string) => {
      await api.del(`/api/admin/users/${userId}/sessions`);
    },
    updateStudentId: async (userId: string, studentId: string) => {
      await api.patch(`/api/admin/users/${userId}`, { studentId });
      await q.refetch();
    },
  };
}

// useAdminUser(id)
export function useAdminUser(id: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic admin payload
  const q = useAsync(() => api.get<any>(`/api/admin/users/${id}`), [id]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic session payload
  const sessions = useAsync(() => api.get<any[]>(`/api/admin/users/${id}/sessions`), [id]);

  const user = q.data
    ? ({
        id: q.data.id,
        name: q.data.name ?? "",
        email: q.data.email,
        isEmailVerified: !!q.data.emailVerifiedAt,
        studentId: q.data.studentId ?? undefined,
        departmentCode: q.data.department?.code ?? "",
        batch: q.data.batch ?? "",
        role: q.data.role,
        status: q.data.status,
        suspendedReason: q.data.suspendedReason ?? undefined,
        phone: q.data.phone ?? "",
        contactVisibility: q.data.contactVisibility ?? "HIDDEN",
        reliability: q.data.reliabilityScore ?? 100,
        swapsCompleted: q.data.totalSwapsCompleted ?? 0,
        swapsCancelled: q.data.totalSwapsCancelled ?? 0,
        preferredDays: q.data.preferredDays ?? [],
        preferredTimeRange: q.data.preferredTimeRange ?? "ANY",
        allowMultiWaySwaps: q.data.allowMultiWaySwaps ?? true,
        notifyByEmail: q.data.notifyByEmail ?? true,
        notifyInApp: q.data.notifyInApp ?? true,
        createdAt: q.data.createdAt,
        lastLoginAt: q.data.lastLoginAt ?? "",
        sessions: sessions.data ?? [],
      } as AdminUser)
    : undefined;

  return {
    user,
    userRequests: [] as SwapRequest[],
    userSwaps: [] as SwapChain[],
    userAudits: [] as AuditEntry[],
    currentAdmin: null as AdminUser | null,
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    changeRole: async (newRole: "ADMIN" | "STUDENT") => {
      await api.patch(`/api/admin/users/${id}/role`, { role: newRole });
      await q.refetch();
    },
    suspendUser: async (reason: string) => {
      await api.patch(`/api/admin/users/${id}/status`, { status: "SUSPENDED", reason });
      await q.refetch();
    },
    reactivateUser: async () => {
      await api.patch(`/api/admin/users/${id}/status`, { status: "ACTIVE" });
      await q.refetch();
    },
    deleteUser: async () => {
      await api.del(`/api/admin/users/${id}`);
    },
    revokeSessions: async () => {
      await api.del(`/api/admin/users/${id}/sessions`);
      await sessions.refetch();
    },
    revokeSession: async (sessionId: string) => {
      await api.del(`/api/admin/users/${id}/sessions/${sessionId}`);
      await sessions.refetch();
    },
    updateStudentId: async (studentId: string) => {
      await api.patch(`/api/admin/users/${id}`, { studentId });
      await q.refetch();
    },
  };
}

// useAdminSwaps
export function useAdminSwaps() {
  const q = useAsync(() => api.get<SwapChain[]>("/api/admin/swaps"), []);
  return {
    swaps: q.data ?? [],
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    forceCancelSwap: async (swapId: string, reason: string) => {
      await api.post(`/api/admin/swaps/${swapId}/force-cancel`, { reason });
      await q.refetch();
    },
  };
}

// useAdminSwap(id)
export function useAdminSwap(id: string) {
  const q = useAsync(() => api.get<SwapChain>(`/api/admin/swaps/${id}`), [id]);
  return {
    swap: q.data,
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    forceCancelSwap: async (reason: string) => {
      await api.post(`/api/admin/swaps/${id}/force-cancel`, { reason });
      await q.refetch();
    },
  };
}

// useAdminRequests
export type AdminRequestRow = SwapRequest & {
  student?: AdminUser;
  matchedSwapStatus?: string | null;
};

export function useAdminRequests() {
  const q = useAsync(() => api.get<AdminRequestRow[]>("/api/admin/requests"), []);
  return {
    requests: q.data ?? [],
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
  };
}

// useAdminDepartments
export function useAdminDepartments() {
  const q = useAsync(() => api.get<Department[]>("/api/admin/departments"), []);
  return {
    departments: q.data ?? [],
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    addDepartment: async (code: string, name: string) => {
      await api.post("/api/admin/departments", { code, name });
      await q.refetch();
    },
    updateDepartment: async (id: string, name: string) => {
      await api.patch(`/api/admin/departments/${id}`, { name });
      await q.refetch();
    },
    deleteDepartment: async (id: string) => {
      await api.del(`/api/admin/departments/${id}`);
      await q.refetch();
    },
  };
}

// useAdminCourses
export function useAdminCourses() {
  const q = useAsync(() => api.get<AdminCourse[]>("/api/admin/courses"), []);
  const depts = useAsync(() => api.get<Department[]>("/api/admin/departments"), []);
  return {
    courses: q.data ?? [],
    sections: [] as Section[],
    departments: depts.data ?? [],
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    addCourse: async (course: {
      code: string;
      title: string;
      departmentCode: string;
      credits: number;
    }) => {
      const dept = (depts.data ?? []).find((d) => d.code === course.departmentCode);
      if (!dept) throw new Error("Department not found");
      await api.post("/api/admin/courses", {
        code: course.code,
        title: course.title,
        departmentId: dept.id,
        credits: course.credits,
      });
      await q.refetch();
    },
    updateCourse: async (id: string, title: string, credits: number) => {
      await api.patch(`/api/admin/courses/${id}`, { title, credits });
      await q.refetch();
    },
    deleteCourse: async (id: string) => {
      await api.del(`/api/admin/courses/${id}`);
      await q.refetch();
    },
  };
}

// useAdminCourse(id)
export function useAdminCourse(id: string) {
  const courseQ = useAsync(() => api.get<AdminCourse>(`/api/admin/courses/${id}`), [id]);
  const sectionsQ = useAsync(() => api.get<Section[]>(`/api/admin/sections?courseId=${id}`), [id]);
  const termsQ = useAsync(() => api.get<Term[]>("/api/admin/terms"), []);

  return {
    course: courseQ.data,
    sections: (sectionsQ.data ?? []).map((s) => ({ ...s, courseCode: courseQ.data?.code ?? s.courseCode })),
    terms: termsQ.data ?? [],
    loading: courseQ.loading || sectionsQ.loading,
    error: courseQ.error,
    refetch: () => {
      courseQ.refetch();
      sectionsQ.refetch();
    },
    updateCourse: async (title: string, credits: number) => {
      await api.patch(`/api/admin/courses/${id}`, { title, credits });
      await courseQ.refetch();
    },
    deleteCourse: async () => {
      await api.del(`/api/admin/courses/${id}`);
    },
    addSection: async (sec: { sectionNumber: number; faculty: string; room: string; totalSeats: number; schedule: Array<{day:string;slot:string}> }) => {
      const term = (termsQ.data ?? []).find((t) => t.status === "ACTIVE") ?? termsQ.data?.[0];
      await api.post("/api/admin/sections", {
        courseId: id,
        termId: term?.id,
        sectionNumber: sec.sectionNumber,
        facultyCode: sec.faculty,
        facultyName: sec.faculty,
        room: sec.room,
        totalSeats: sec.totalSeats,
        slots: sec.schedule,
      });
      await sectionsQ.refetch();
    },
    updateSection: async (sectionId: string, updates: { faculty?: string; room?: string; totalSeats?: number }) => {
      await api.patch(`/api/admin/sections/${sectionId}`, {
        ...(updates.faculty ? { facultyCode: updates.faculty } : {}),
        ...(updates.room ? { room: updates.room } : {}),
        ...(updates.totalSeats ? { totalSeats: updates.totalSeats } : {}),
      });
      await sectionsQ.refetch();
    },
    deleteSection: async (sectionId: string) => {
      await api.del(`/api/admin/sections/${sectionId}`);
      await sectionsQ.refetch();
    },
  };
}

// useAdminTerms
export function useAdminTerms() {
  const q = useAsync(() => api.get<Term[]>("/api/admin/terms"), []);
  return {
    terms: q.data ?? [],
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    toggleSwapWindow: async (termId: string, isOpen: boolean) => {
      await api.patch(`/api/admin/terms/${termId}`, { swapWindowOpen: isOpen });
      await q.refetch();
    },
    setActiveTerm: async (termId: string) => {
      await api.patch(`/api/admin/terms/${termId}`, { status: "ACTIVE" });
      await q.refetch();
    },
    createTerm: async (term: { name: string; startDate: string; endDate: string; swapWindowOpensAt?: string; swapWindowClosesAt?: string }) => {
      await api.post("/api/admin/terms", {
        name: term.name,
        startDate: term.startDate,
        endDate: term.endDate,
        swapWindowOpensAt: term.swapWindowOpensAt ?? `${term.startDate}T08:00:00.000Z`,
        swapWindowClosesAt: term.swapWindowClosesAt ?? `${term.endDate}T18:00:00.000Z`,
      });
      await q.refetch();
    },
    updateTerm: async (termId: string, data: Partial<Term>) => {
      await api.patch(`/api/admin/terms/${termId}`, data);
      await q.refetch();
    },
  };
}

// useAdminSettings
export function useAdminSettings() {
  const q = useAsync(() => api.get<SystemSettingsState>("/api/admin/settings"), []);
  const fallback: SystemSettingsState = {
    confirmationTimeLimitHours: 24,
    maxChainLength: 3,
    allowMultiWaySwapsGlobally: true,
    maxOpenRequestsPerStudent: 3,
    pointsLostOnCancelAfterConfirm: 15,
    pointsLostOnDecline: 5,
    minScoreForMatching: 50,
    allowedEmailDomains: ["northsouth.edu", "alumni.northsouth.edu"],
    requireVerifiedEmail: true,
    sessionLengthDays: 7,
    reminderHoursBeforeExpiry: 4,
  };
  return {
    settings: q.data ?? fallback,
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    updateSettings: async (updates: Partial<SystemSettingsState>) => {
      await api.patch("/api/admin/settings", updates);
      await q.refetch();
    },
    resetToDefaults: async () => {
      await api.patch("/api/admin/settings", {
        confirmationTimeLimitHours: 24,
        maxChainLength: 3,
        allowMultiWaySwapsGlobally: true,
        maxOpenRequestsPerStudent: 3,
        pointsLostOnCancelAfterConfirm: 15,
        pointsLostOnDecline: 5,
        minScoreForMatching: 50,
        allowedEmailDomains: ["northsouth.edu", "alumni.northsouth.edu"],
        requireVerifiedEmail: true,
        sessionLengthDays: 7,
        reminderHoursBeforeExpiry: 4,
      });
      await q.refetch();
    },
  };
}

// useAdminAuditLogs
export function useAdminAuditLogs() {
  const q = useAsync(() => api.get<{ items: AuditEntry[]; total: number }>("/api/admin/audit-logs?pageSize=200"), []);
  return {
    logs: q.data?.items ?? [],
    total: q.data?.total ?? 0,
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
  };
}

// useAdminAnalytics
export function useAdminAnalytics(rangeDays = 30): {
  analytics: AnalyticsSummary;
  loading: boolean;
} {
  const q = useAsync(() => api.get<AnalyticsSummary>(`/api/admin/analytics?days=${rangeDays}`), [rangeDays]);

  const empty: AnalyticsSummary = {
    swapsByDay: [],
    funnel: { requestsCreated: 0, matched: 0, confirmed: 0, completed: 0, cancelled: 0, expired: 0 },
    mostRequestedSections: [],
    unmetDemandCourses: [],
    swapTypeSplit: { twoWay: 0, threeWay: 0 },
    reliabilityDistribution: [],
  };

  return { analytics: q.data ?? empty, loading: q.loading };
}

type AdminOverview = {
  counts: {
    totalStudents: number;
    activeStudents: number;
    suspendedStudents: number;
    unverified: number;
    departments: number;
    openRequests: number;
    awaitingSwaps: number;
    completedSwaps: number;
  };
  activeTerm: { id: string; name: string; swapWindowOpen: boolean; swapWindowClosesAt: string } | null;
  recentAudits: Array<{ id: string; action: string; targetLabel?: string; timestamp: string }>;
};

// useAdminOverview (new)
export function useAdminOverview() {
  return useAsync(() => api.get<AdminOverview>("/api/admin/overview"), []);
}


export function useAdminContactMessages() {
  const q = useAsync(() => api.get<{ items: Array<{ id: number; name: string; email: string; subject: string; message: string; status: string; createdAt: string; resolvedAt?: string | null }>; total: number }>('/api/admin/contact?pageSize=100'), []);
  return {
    messages: q.data?.items ?? [],
    total: q.data?.total ?? 0,
    loading: q.loading,
    error: q.error,
    refetch: q.refetch,
    updateStatus: async (id: number | string, status: 'OPEN' | 'RESOLVED' | 'NEW') => {
      await api.patch(`/api/admin/contact/${id}`, { status });
      await q.refetch();
    },
  };
}
