"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Container } from "@/components/public/Container";

interface Department {
  id: string;
  code: string;
  name: string;
}

function CompleteProfileContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");
  const initialName = searchParams.get("name") || "";

  const [departments, setDepartments] = useState<Department[]>([]);
  const [userEmail, setUserEmail] = useState("");
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [formData, setFormData] = useState({
    name: initialName,
    studentId: "",
    departmentId: "",
    batch: "Spring 2026",
    phone: "",
  });
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    fetch("/api/users/me")
      .then((res) => {
        if (!res.ok) {
          router.replace("/login");
          return null;
        }
        return res.json();
      })
      .then((data) => {
        if (!data) return;
        if (data.studentId && data.department && data.batch) {
          router.replace(nextParam || (data.role === "ADMIN" ? "/admin" : "/dashboard"));
          return;
        }
        setUserEmail(data.email || "");
        if (data.name) {
          setFormData((prev) => ({ ...prev, name: prev.name || data.name }));
        }
        setCheckingAuth(false);
      })
      .catch(() => {
        router.replace("/login");
      });
  }, [router, nextParam]);

  useEffect(() => {
    fetch("/api/departments")
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load departments (${res.status})`);
        return res.json();
      })
      .then((data) => {
        if (Array.isArray(data)) {
          setDepartments(data);
          if (data.length > 0) {
            setFormData((prev) => ({
              ...prev,
              departmentId: prev.departmentId || data[0].id,
            }));
          }
        }
      })
      .catch((err) => console.error("Failed to load departments:", err));
  }, []);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setStatus("loading");

    try {
      const res = await fetch("/api/auth/complete-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Could not save profile.");
      }

      const fallback = data.user?.role === "ADMIN" ? "/admin" : "/dashboard";
      router.replace(nextParam || fallback);
    } catch (err) {
      setStatus("error");
      setErrorMessage(
        (err instanceof Error ? err.message : undefined) ||
          "An unexpected error occurred."
      );
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center bg-[#F4F6F3] text-xs text-[#16231F]/60">
        Loading your account...
      </div>
    );
  }

  return (
    <div className="min-h-[85vh] flex flex-col justify-center py-12 md:py-20 bg-[#F4F6F3] text-[#16231F]">
      <Container>
        <div className="max-w-md mx-auto text-left">
          <div className="bg-white border border-[#16231F]/15 rounded-[12px] p-6 sm:p-8 shadow-sm">
            <div className="mb-6">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#1D5B4A]">
                One Last Step
              </span>
              <h1 className="text-2xl sm:text-3xl font-heading font-extrabold text-[#16231F] mt-1">
                Complete your profile
              </h1>
              <p className="text-xs sm:text-sm text-[#16231F]/75 mt-1.5 leading-relaxed">
                Signed in as <strong>{userEmail}</strong>. Enter your university details to start swapping sections.
              </p>
            </div>

            {status === "error" && (
              <div
                role="alert"
                className="mb-5 p-3 rounded-[6px] border border-[#D9381E]/40 bg-[#F2C4C4]/40 text-xs text-[#D9381E] font-medium"
              >
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="name"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#16231F]/75 mb-1"
                >
                  Full Name
                </label>
                <input
                  id="name"
                  name="name"
                  type="text"
                  required
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="e.g. Tanvir Rahman"
                  className="w-full h-10 rounded-[8px] border border-[#16231F]/20 bg-white px-3 text-sm text-[#16231F] focus:outline-none focus:ring-2 focus:ring-[#1D5B4A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="studentId"
                    className="block text-xs font-semibold uppercase tracking-wider text-[#16231F]/75 mb-1"
                  >
                    Student ID
                  </label>
                  <input
                    id="studentId"
                    name="studentId"
                    type="text"
                    required
                    value={formData.studentId}
                    onChange={handleChange}
                    placeholder="2024-1-60-123"
                    className="w-full h-10 rounded-[8px] border border-[#16231F]/20 bg-white px-3 text-sm text-[#16231F] focus:outline-none focus:ring-2 focus:ring-[#1D5B4A]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="batch"
                    className="block text-xs font-semibold uppercase tracking-wider text-[#16231F]/75 mb-1"
                  >
                    Batch
                  </label>
                  <input
                    id="batch"
                    name="batch"
                    type="text"
                    required
                    value={formData.batch}
                    onChange={handleChange}
                    placeholder="Spring 2026"
                    className="w-full h-10 rounded-[8px] border border-[#16231F]/20 bg-white px-3 text-sm text-[#16231F] focus:outline-none focus:ring-2 focus:ring-[#1D5B4A]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="departmentId"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#16231F]/75 mb-1"
                >
                  Department
                </label>
                <select
                  id="departmentId"
                  name="departmentId"
                  required
                  value={formData.departmentId}
                  onChange={handleChange}
                  className="w-full h-10 rounded-[8px] border border-[#16231F]/20 bg-white px-2.5 text-sm text-[#16231F] focus:outline-none focus:ring-2 focus:ring-[#1D5B4A]"
                >
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.code} - {dept.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="phone"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#16231F]/75 mb-1"
                >
                  Phone Number <span className="font-normal lowercase text-[#16231F]/50">(optional)</span>
                </label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="+8801712345678"
                  className="w-full h-10 rounded-[8px] border border-[#16231F]/20 bg-white px-3 text-sm text-[#16231F] focus:outline-none focus:ring-2 focus:ring-[#1D5B4A]"
                />
              </div>

              <button
                type="submit"
                disabled={status === "loading"}
                className="w-full h-11 rounded-[8px] bg-[#1D5B4A] hover:bg-[#164639] text-[#F4F6F3] font-semibold text-sm transition disabled:opacity-50 cursor-pointer mt-2"
              >
                {status === "loading" ? "Saving..." : "Continue to Dashboard"}
              </button>
            </form>
          </div>
        </div>
      </Container>
    </div>
  );
}

export default function CompleteProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[75vh] flex items-center justify-center bg-[#F4F6F3] text-xs text-[#16231F]/60">
          Loading...
        </div>
      }
    >
      <CompleteProfileContent />
    </Suspense>
  );
}
