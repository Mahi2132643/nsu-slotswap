"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ToastProvider } from "@/components/app/Toast";
import {
  StudentSidebar,
  StudentTopBar,
  MobileBottomTabs,
} from "@/components/app/NavigationShell";
import { StudentAssistantWidget } from "@/components/app/StudentAssistantWidget";

export default function StudentAppShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [studentUserId, setStudentUserId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/users/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.role === "STUDENT") {
          setStudentUserId(data.id);
          if (!data.studentId || !data.department || !data.batch) {
            router.replace("/complete-profile");
          }
        }
      })
      .catch(() => {});
  }, [router]);

  return (
    <ToastProvider>
      <div className="min-h-screen flex bg-[#F4F6F3] text-[#16231F] font-body">
        {/* Desktop Sidebar (>= lg) */}
        <StudentSidebar />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 pb-16 lg:pb-0">
          <StudentTopBar />
          <main className="p-4 sm:p-6 lg:p-8 flex-1 max-w-[1200px] w-full mx-auto">
            {children}
          </main>
        </div>

        {/* Mobile Bottom Tabs (< lg) */}
        <MobileBottomTabs />

        {/* Student-only OpenRouter AI Assistant */}
        <StudentAssistantWidget enabled={Boolean(studentUserId)} userId={studentUserId} />
      </div>
    </ToastProvider>
  );
}
