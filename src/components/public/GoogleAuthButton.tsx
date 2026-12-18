import React from "react";

export function GoogleAuthButton({
  label = "Continue with Google",
  nextPath,
}: {
  label?: string;
  nextPath?: string | null;
}) {
  const href = nextPath
    ? `/api/auth/google?next=${encodeURIComponent(nextPath)}`
    : "/api/auth/google";

  return (
    <a
      href={href}
      className="w-full h-11 rounded-[8px] border border-[#16231F]/20 bg-white hover:bg-[#F4F6F3] text-[#16231F] font-semibold text-sm transition flex items-center justify-center gap-2.5"
    >
      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.09.73-2.49 1.16-4.225 1.16-3.24 0-5.99-2.19-6.97-5.14H1.02v3.14C3.04 21.17 7.19 24 12 24Z"
        />
        <path
          fill="#FBBC05"
          d="M5.03 14.01c-.25-.73-.39-1.51-.39-2.31 0-.8.14-1.58.39-2.31V6.25H1.02C.37 7.55 0 9.02 0 11.7c0 2.68.37 4.15 1.02 5.45l4.01-3.14Z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.79 0 3.4.62 4.67 1.83l3.5-3.5C18.07 1.19 15.3 0 12 0 7.19 0 3.04 2.83 1.02 6.85l4.01 3.14c.98-2.95 3.73-5.24 6.97-5.24Z"
        />
      </svg>
      <span>{label}</span>
    </a>
  );
}
