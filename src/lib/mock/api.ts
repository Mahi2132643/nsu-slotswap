"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import {
  DayOfWeek,
  Enrollment,
  Section,
  StudentNotification,
  StudentProfile,
  SwapChain,
  SwapRequest,
  UserSession,
} from "@/types/domain";

// ---------------------------------------------------------------------------
// Real API-backed hooks. These preserve the original hook contracts from the
// mock layer so page components consume live database data unchanged.
// ---------------------------------------------------------------------------

// Shape returned by /api/users/me
type MeResponse = {
  id: string;
  email: string;
  emailVerifiedAt: string | null;
  role: string;
  name: string | null;
  studentId: string | null;
  department: { id: string; code: string; name: string } | null;
  batch: string | null;
  phone: string | null;
  contactVisibility: "HIDDEN" | "AFTER_CONFIRMATION";
  preferredDays: string[];
  preferredTimeRange: string;
  allowMultiWaySwaps: boolean;
  notifyByEmail: boolean;
  notifyInApp: boolean;
  reliabilityScore: number;
  totalSwapsCompleted: number;
  totalSwapsCancelled: number;
};

type Dept = { id: string; code: string; name: string };

function meToStudent(me: MeResponse): StudentProfile {
  return {
    name: me.name ?? "",
    email: me.email,
    isEmailVerified: !!me.emailVerifiedAt,
    studentId: me.studentId ?? "",
    department: me.department?.code ?? "",
    batch: me.batch ?? "",
    phone: me.phone ?? "",
    contactVisibility: me.contactVisibility,
    reliability: me.reliabilityScore,
    swapsCompleted: me.totalSwapsCompleted,
    swapsCancelled: me.totalSwapsCancelled,
    preferredDays: me.preferredDays as DayOfWeek[],
    preferredTimeRange: me.preferredTimeRange as StudentProfile["preferredTimeRange"],
    allowMultiWaySwaps: me.allowMultiWaySwaps,
    notifyByEmail: me.notifyByEmail,
    notifyInApp: me.notifyInApp,
  };
}

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fn();
      setData(result);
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

// MOCK-compatible: useRoutine
export function useRoutine() {
  const enrollmentsQ = useAsync(() => api.get<Enrollment[]>("/api/routine"), []);
  const catalogQ = useAsync(() => api.get<Section[]>("/api/sections"), []);

  const addEnrollment = async (section: Section) => {
    await api.post("/api/routine", { sectionId: section.id });
    await enrollmentsQ.refetch();
  };

  const removeEnrollment = async (enrollmentId: string) => {
    await api.del(`/api/routine?enrollmentId=${encodeURIComponent(enrollmentId)}`);
    await enrollmentsQ.refetch();
  };

  return {
    enrollments: enrollmentsQ.data ?? [],
    catalog: catalogQ.data ?? [],
    loading: enrollmentsQ.loading || catalogQ.loading,
    error: enrollmentsQ.error,
    addEnrollment,
    removeEnrollment,
    refetch: enrollmentsQ.refetch,
  };
}

// MOCK-compatible: useRequests
export function useRequests() {
  const q = useAsync(() => api.get<SwapRequest[]>("/api/requests"), []);

  const postRequest = async (req: {
    heldSection: Section;
    wantedSections: Section[];
    preferredDays?: DayOfWeek[];
    preferredTimeRange?: string;
    allowMultiWaySwaps?: boolean;
  }) => {
    await api.post("/api/requests", {
      heldSectionId: req.heldSection.id,
      wantedSectionIds: req.wantedSections.map((s) => s.id),
      preferredDays: req.preferredDays ?? [],
      preferredTimeRange: req.preferredTimeRange ?? "ANY",
      allowMultiWaySwaps: req.allowMultiWaySwaps ?? true,
    });
    // Try to auto-match after posting
    try {
      await api.post("/api/match");
    } catch {
      /* ignore */
    }
    await q.refetch();
  };

  const cancelRequest = async (id: string) => {
    await api.del(`/api/requests/${id}`);
    await q.refetch();
  };

  const acceptSuggestion = async (id: string) => {
    const reqItem = q.data?.find((r) => r.id === id);
    await api.post(`/api/requests/${id}/accept-suggestion`, {
      sectionId: reqItem?.suggestion?.section.id,
    });
    await q.refetch();
  };

  return {
    requests: q.data ?? [],
    loading: q.loading,
    error: q.error,
    postRequest,
    cancelRequest,
    acceptSuggestion,
    refetch: q.refetch,
  };
}

// MOCK-compatible: useRequest(id)
export function useRequest(id: string) {
  const q = useAsync(() => api.get<SwapRequest>(`/api/requests/${id}`), [id]);

  return {
    request: q.data,
    loading: q.loading,
    error: q.error,
    cancelRequest: async () => {
      await api.del(`/api/requests/${id}`);
      await q.refetch();
    },
    acceptSuggestion: async () => {
      await api.post(`/api/requests/${id}/accept-suggestion`, {
        sectionId: q.data?.suggestion?.section.id,
      });
      await q.refetch();
    },
    refetch: q.refetch,
  };
}

// MOCK-compatible: useSwaps
export function useSwaps() {
  const q = useAsync(() => api.get<SwapChain[]>("/api/swaps"), []);

  const confirmSwap = async (id: string) => {
    await api.post(`/api/swaps/${id}/confirm`);
    await q.refetch();
  };

  const declineSwap = async (id: string) => {
    await api.post(`/api/swaps/${id}/decline`);
    await q.refetch();
  };

  return {
    swaps: q.data ?? [],
    loading: q.loading,
    error: q.error,
    confirmSwap,
    declineSwap,
    refetch: q.refetch,
  };
}

// MOCK-compatible: useSwap(id)
export function useSwap(id: string) {
  const q = useAsync(() => api.get<SwapChain>(`/api/swaps/${id}`), [id]);

  return {
    swap: q.data,
    loading: q.loading,
    error: q.error,
    confirmSwap: async () => {
      await api.post(`/api/swaps/${id}/confirm`);
      await q.refetch();
    },
    declineSwap: async () => {
      await api.post(`/api/swaps/${id}/decline`);
      await q.refetch();
    },
    refetch: q.refetch,
  };
}

// MOCK-compatible: useNotifications
export function useNotifications() {
  const q = useAsync(() => api.get<StudentNotification[]>("/api/notifications"), []);

  const markRead = async (id: string) => {
    await api.patch(`/api/notifications/${id}`, { isRead: true });
    await q.refetch();
  };

  const markAllRead = async () => {
    await api.post("/api/notifications/read-all");
    await q.refetch();
  };

  const unreadCount = (q.data ?? []).filter((n) => !n.isRead).length;

  return {
    notifications: q.data ?? [],
    unreadCount,
    loading: q.loading,
    error: q.error,
    markRead,
    markAllRead,
    refetch: q.refetch,
  };
}

// MOCK-compatible: useProfile (profile + sessions + departments)
export function useProfile() {
  const meQ = useAsync(() => api.get<MeResponse>("/api/users/me"), []);
  const sessionsQ = useAsync(() => api.get<UserSession[]>("/api/auth/sessions"), []);
  const deptsQ = useAsync(() => api.get<Dept[]>("/api/departments"), []);

  const updateProfile = async (data: Partial<StudentProfile>) => {
    const payload: Record<string, unknown> = { ...data };
    // Translate department code -> id for the API
    if (data.department !== undefined) {
      const dept = (deptsQ.data ?? []).find((d) => d.code === data.department);
      if (dept) payload.departmentId = dept.id;
      delete payload.department;
    }
    await api.patch("/api/users/me", payload);
    await meQ.refetch();
  };

  const revokeSession = async (id: string) => {
    await api.del(`/api/auth/sessions/${id}`);
    await sessionsQ.refetch();
  };

  const revokeAllOtherSessions = async () => {
    await api.post("/api/auth/logout-all?keepCurrent=true");
    await sessionsQ.refetch();
  };

  const resetStore = () => {
    /* no-op in dynamic mode */
  };

  return {
    student: meQ.data ? meToStudent(meQ.data) : ({
      name: "",
      email: "",
      isEmailVerified: false,
      studentId: "",
      department: "",
      batch: "",
      phone: "",
      contactVisibility: "HIDDEN",
      reliability: 100,
      swapsCompleted: 0,
      swapsCancelled: 0,
      preferredDays: [],
      preferredTimeRange: "ANY",
      allowMultiWaySwaps: true,
      notifyByEmail: true,
      notifyInApp: true,
    } as StudentProfile),
    departments: deptsQ.data ?? [],
    sessions: sessionsQ.data ?? [],
    loading: meQ.loading,
    updateProfile,
    revokeSession,
    revokeAllOtherSessions,
    resetStore,
  };
}
