"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Maximize2, Minimize2, Send, Sparkles, Trash2, X } from "lucide-react";

interface StructuredData {
  type: string;
  payload: Record<string, unknown>;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  actionsTaken?: string[];
  structuredData?: StructuredData | null;
}

const QUICK_PROMPTS = [
  "Show my routine",
  "Available CSE courses with no clash",
  "Show my requests and swaps",
];

function getThinkingPhrases(prompt: string): string[] {
  const q = prompt.toLowerCase();

  if (/\b(profile|name|phone|batch|department|dept|preference|preferred|notify|visibility)\b/.test(q)) {
    return [
      "Loading your profile",
      "Validating profile details",
      "Updating your preferences",
    ];
  }

  if (/\b(swap|request|match|confirm|accept|cancel|decline|suggestion)\b/.test(q)) {
    return [
      "Checking your swap requests",
      "Validating schedule clashes",
      "Scanning swap cycles",
      "Finalizing swap action",
    ];
  }

  if (/\b(routine|add|drop|remove|course|section|available|clash|schedule)\b/.test(q)) {
    return [
      "Checking your routine",
      "Scanning course sections",
      "Checking for schedule clashes",
      "Preparing section details",
    ];
  }

  return [
    "Reading your request",
    "Checking your SlotSwap data",
    "Preparing your response",
  ];
}

function ThinkingIndicator({ prompt }: { prompt: string }) {
  const phrases = getThinkingPhrases(prompt);
  const [stepIndex, setStepIndex] = useState(0);
  const [dotCount, setDotCount] = useState(1);

  useEffect(() => {
    setStepIndex(0);
    const phraseTimer = setInterval(() => {
      setStepIndex((prev) => (prev + 1) % phrases.length);
    }, 1600);

    const dotTimer = setInterval(() => {
      setDotCount((prev) => (prev % 3) + 1);
    }, 400);

    return () => {
      clearInterval(phraseTimer);
      clearInterval(dotTimer);
    };
  }, [prompt, phrases.length]);

  const showSpinner = stepIndex % 2 === 0;

  return (
    <div className="inline-flex items-center gap-2 rounded-[10px] bg-white border border-[#16231F]/15 px-3 py-2 text-[11px] text-[#16231F]/75 shadow-xs">
      {showSpinner ? (
        <Loader2 className="w-3.5 h-3.5 text-[#1D5B4A] animate-spin shrink-0" />
      ) : (
        <span className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
          <span className="w-1.5 h-1.5 rounded-full bg-[#1D5B4A] animate-bounce [animation-delay:-0.3s]" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#1D5B4A] animate-bounce [animation-delay:-0.15s]" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#1D5B4A] animate-bounce" />
        </span>
      )}
      <span>
        {phrases[stepIndex]}
        <span className="inline-block w-4 text-left">{".".repeat(dotCount)}</span>
      </span>
    </div>
  );
}

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[#16231F]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded bg-[#F4F6F3] border border-[#16231F]/10 font-mono text-[10px] text-[#1D5B4A]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function FormattedMarkdown({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Markdown table block
    if (line.trim().startsWith("|") && i + 1 < lines.length && lines[i + 1].includes("---")) {
      const parseRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseRow(line);
      i += 2; // skip header and separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseRow(lines[i]));
        i++;
      }

      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-2 overflow-x-auto rounded-[8px] border border-[#16231F]/15 bg-white"
        >
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-[#F4F6F3] border-b border-[#16231F]/10">
                {headers.map((h, idx) => (
                  <th
                    key={idx}
                    className="px-2 py-1.5 text-left font-semibold text-[#16231F]/80 whitespace-nowrap"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="border-b border-[#16231F]/5 last:border-b-0">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2 py-1.5 text-[#16231F]/85 align-top">
                      {renderInline(r[cIdx] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Bullet list block
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-1.5 pl-4 list-disc space-y-0.5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Heading
    if (/^#{1,3}\s+/.test(line)) {
      const text = line.replace(/^#{1,3}\s+/, "");
      blocks.push(
        <p key={`h-${i}`} className="font-heading font-bold text-xs text-[#16231F] mt-1.5">
          {renderInline(text)}
        </p>
      );
      i++;
      continue;
    }

    if (line.trim() === "") {
      blocks.push(<div key={`sp-${i}`} className="h-1.5" />);
      i++;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="leading-relaxed">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return <div className="space-y-0.5">{blocks}</div>;
}

function StructuredCards({
  data,
  disabled,
  onAction,
}: {
  data: StructuredData;
  disabled: boolean;
  onAction: (prompt: string) => void;
}) {
  if (data.type === "list_available_sections") {
    const sections = (data.payload.sections as Array<{
      sectionId: string;
      courseCode: string;
      courseTitle: string;
      sectionNumber: number;
      faculty: string;
      room: string;
      seatsLeft: number;
      totalSeats: number;
      slots: string[];
      alreadyEnrolledInSection: boolean;
      alreadyEnrolledInCourse: boolean;
      hasClash: boolean;
      clashWith: string | null;
    }>) ?? [];
    if (sections.length === 0) return null;

    return (
      <div className="mt-2 space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#16231F]/60">
          Interactive Section Cards ({sections.length})
        </p>
        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
          {sections.map((s) => (
            <div
              key={s.sectionId}
              className="p-2.5 rounded-[8px] bg-white border border-[#16231F]/15 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-heading font-bold text-xs text-[#16231F]">
                    {s.courseCode} · Sec {s.sectionNumber}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      s.seatsLeft > 0
                        ? "bg-[#C2E4CE] text-[#1D5B4A]"
                        : "bg-[#F4F6F3] text-[#16231F]/60"
                    }`}
                  >
                    {s.seatsLeft > 0 ? `${s.seatsLeft}/${s.totalSeats} seats` : "FULL"}
                  </span>
                  {s.hasClash ? (
                    <span className="px-1.5 py-0.5 rounded bg-[#F2C4C4]/60 text-[#D9381E] text-[10px] font-semibold">
                      Clash: {s.clashWith}
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded bg-[#C2E4CE]/40 text-[#1D5B4A] text-[10px] font-medium">
                      Clash-free
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#16231F]/70 truncate mt-0.5">
                  {s.faculty} · {s.room} · {s.slots.join(", ")}
                </p>
              </div>
              {!s.alreadyEnrolledInCourse && !s.hasClash && s.seatsLeft > 0 && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    onAction(`Add ${s.courseCode} Section ${s.sectionNumber} to my routine`)
                  }
                  className="shrink-0 px-2.5 py-1 rounded-[6px] bg-[#1D5B4A] hover:bg-[#164639] text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  + Add
                </button>
              )}
              {s.alreadyEnrolledInSection && (
                <span className="shrink-0 text-[10px] font-semibold text-[#1D5B4A]">
                  Enrolled
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (data.type === "get_my_routine") {
    const enrollments = (data.payload.enrollments as Array<{
      enrollmentId: string;
      courseCode: string;
      courseTitle: string;
      sectionNumber: number;
      faculty: string;
      room: string;
      slots: string[];
    }>) ?? [];
    if (enrollments.length === 0) return null;

    return (
      <div className="mt-2 space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#16231F]/60">
          Your Routine ({enrollments.length})
        </p>
        {enrollments.map((e) => (
          <div
            key={e.enrollmentId}
            className="p-2.5 rounded-[8px] bg-white border border-[#16231F]/15 flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className="font-heading font-bold text-xs text-[#16231F]">
                {e.courseCode} · Sec {e.sectionNumber}
              </p>
              <p className="text-[11px] text-[#16231F]/70 truncate">
                {e.faculty} · {e.room} · {e.slots.join(", ")}
              </p>
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onAction(`Drop ${e.courseCode} from my routine`)
              }
              className="shrink-0 px-2 py-1 rounded-[6px] border border-[#16231F]/20 hover:bg-[#F2C4C4]/30 text-[10px] font-semibold text-[#16231F] cursor-pointer disabled:opacity-50"
            >
              Drop
            </button>
          </div>
        ))}
      </div>
    );
  }

  if (data.type === "list_my_swap_requests") {
    const requests = (data.payload.requests as Array<{
      requestId: string;
      status: string;
      held: string;
      wanted: string[];
      suggestion?: {
        sectionNumber: number;
        reason: string;
        matchesInstantlyWithCount: number;
      } | null;
    }>) ?? [];
    if (requests.length === 0) return null;

    return (
      <div className="mt-2 space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#16231F]/60">
          Swap Requests ({requests.length})
        </p>
        {requests.map((r) => (
          <div
            key={r.requestId}
            className="p-2.5 rounded-[8px] bg-white border border-[#16231F]/15 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-heading font-bold text-xs text-[#16231F]">
                {r.held} → {r.wanted.join(", ")}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#F4F6F3] text-[10px] font-semibold text-[#16231F]/80">
                {r.status}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {r.suggestion && r.status === "OPEN" && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    onAction(`Accept the match suggestion for request ${r.requestId}`)
                  }
                  className="px-2 py-1 rounded-[6px] bg-[#1D5B4A] text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Accept Sec {r.suggestion.sectionNumber}
                </button>
              )}
              {(r.status === "OPEN" || r.status === "AWAITING_CONFIRMATION") && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onAction(`Cancel swap request ${r.requestId}`)}
                  className="px-2 py-1 rounded-[6px] border border-[#D9381E]/30 text-[#D9381E] text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (data.type === "list_my_swaps") {
    const swaps = (data.payload.swaps as Array<{
      swapId: string;
      courseCode: string;
      type: string;
      status: string;
      myStatus?: string;
      giving?: string;
      getting?: string;
    }>) ?? [];
    if (swaps.length === 0) return null;

    return (
      <div className="mt-2 space-y-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#16231F]/60">
          Matched Swaps ({swaps.length})
        </p>
        {swaps.map((s) => (
          <div
            key={s.swapId}
            className="p-2.5 rounded-[8px] bg-white border border-[#16231F]/15 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-heading font-bold text-xs text-[#16231F]">
                {s.courseCode} ({s.type === "THREE_WAY" ? "3-way" : "2-way"})
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#C2E4CE]/60 text-[#1D5B4A] text-[10px] font-semibold">
                {s.status}
              </span>
            </div>
            <p className="text-[11px] text-[#16231F]/75">
              {s.giving} → {s.getting}
            </p>
            {(s.status === "AWAITING_CONFIRMATION" || s.status === "CONFIRMED") &&
              s.myStatus === "WAITING" && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onAction(`Confirm swap ${s.swapId}`)}
                    className="px-2.5 py-1 rounded-[6px] bg-[#1D5B4A] text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onAction(`Decline swap ${s.swapId}`)}
                    className="px-2.5 py-1 rounded-[6px] border border-[#D9381E]/30 text-[#D9381E] text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Decline
                  </button>
                </div>
              )}
          </div>
        ))}
      </div>
    );
  }

  return null;
}

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    role: "assistant",
    content:
      "Hi! I can help you view available courses, update your routine or profile, send a swap request, or confirm/cancel requests.",
  },
];

const MAX_STORED_MESSAGES = 40;

export function StudentAssistantWidget({
  enabled,
  userId,
}: {
  enabled: boolean;
  userId?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const storageKey = userId ? `slotswap_ai_history_${userId}` : null;

  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed.slice(-MAX_STORED_MESSAGES));
        } else {
          setMessages(INITIAL_MESSAGES);
        }
      } else {
        setMessages(INITIAL_MESSAGES);
      }
    } catch {
      setMessages(INITIAL_MESSAGES);
    }
    setHydratedKey(storageKey);
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey || hydratedKey !== storageKey) return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify(messages.slice(-MAX_STORED_MESSAGES))
      );
    } catch {
      // ignore storage quota errors
    }
  }, [messages, storageKey, hydratedKey]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open]);

  if (!enabled) return null;

  const clearHistory = () => {
    setMessages(INITIAL_MESSAGES);
    if (storageKey) {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
    }
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setMessages(nextMessages);
    setInput("");
    setSending(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages
            .slice(-20)
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error?.message || "Assistant request failed.");
      }

      const actions: string[] = Array.isArray(data.actionsTaken)
        ? data.actionsTaken
        : [];
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || "Done.",
          actionsTaken: actions,
          structuredData: data.structuredData ?? null,
        },
      ]);

      if (
        actions.some((a) =>
          [
            "update_my_profile",
            "add_section_to_routine",
            "remove_section_from_routine",
            "create_swap_request",
            "accept_match_suggestion",
            "cancel_swap_request",
            "confirm_swap",
            "decline_swap",
          ].includes(a)
        )
      ) {
        router.refresh();
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content:
            err instanceof Error
              ? err.message
              : "Something went wrong talking to the assistant.",
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-40">
      {open ? (
        <div
          className={`w-[calc(100vw-2rem)] ${
            expanded ? "sm:w-[620px] h-[620px]" : "sm:w-[440px] h-[540px]"
          } max-h-[82vh] bg-white border border-[#16231F]/20 rounded-[14px] shadow-xl flex flex-col overflow-hidden transition-all`}
        >
          <div className="px-4 py-3 bg-[#1D5B4A] text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              <div>
                <p className="text-xs font-heading font-bold">SlotSwap AI Assistant</p>
                <p className="text-[10px] text-white/80">Student helper</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={clearHistory}
                title="Clear chat history"
                aria-label="Clear chat history"
                className="p-1 rounded-[6px] hover:bg-white/15 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? "Shrink AI assistant" : "Expand AI assistant"}
                className="hidden sm:inline-flex p-1 rounded-[6px] hover:bg-white/15 transition cursor-pointer"
              >
                {expanded ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close AI assistant"
                className="p-1 rounded-[6px] hover:bg-white/15 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-[#F4F6F3]/60 text-left">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${
                  m.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[92%] rounded-[10px] px-3 py-2 text-xs ${
                    m.role === "user"
                      ? "bg-[#1D5B4A] text-white whitespace-pre-wrap leading-relaxed"
                      : "bg-white border border-[#16231F]/15 text-[#16231F]"
                  }`}
                >
                  {m.role === "user" ? (
                    m.content
                  ) : (
                    <FormattedMarkdown content={m.content} />
                  )}
                </div>

                {m.role === "assistant" && m.structuredData && (
                  <div className="w-full max-w-[96%]">
                    <StructuredCards
                      data={m.structuredData}
                      disabled={sending}
                      onAction={sendMessage}
                    />
                  </div>
                )}

                {m.actionsTaken && m.actionsTaken.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {Array.from(new Set(m.actionsTaken)).map((act) => (
                      <span
                        key={act}
                        className="px-1.5 py-0.5 rounded bg-[#C2E4CE]/60 text-[#1D5B4A] text-[10px] font-medium"
                      >
                        {act}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {sending && (
              <ThinkingIndicator
                prompt={
                  [...messages].reverse().find((m) => m.role === "user")?.content ?? ""
                }
              />
            )}
            <div ref={endRef} />
          </div>

          <div className="px-3 py-2 border-t border-[#16231F]/10 bg-white flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => sendMessage(q)}
                className="px-2 py-1 rounded-full bg-[#F4F6F3] hover:bg-[#C2E4CE]/40 border border-[#16231F]/10 text-[10px] font-medium text-[#16231F] transition cursor-pointer disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="p-2.5 border-t border-[#16231F]/10 bg-white flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask to view courses, swap, update routine..."
              className="flex-1 h-9 rounded-[8px] border border-[#16231F]/20 px-3 text-xs text-[#16231F] focus:outline-none focus:ring-2 focus:ring-[#1D5B4A]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="h-9 px-3 rounded-[8px] bg-[#1D5B4A] hover:bg-[#164639] text-white text-xs font-semibold disabled:opacity-50 transition cursor-pointer flex items-center justify-center"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="h-11 px-4 rounded-full bg-[#1D5B4A] hover:bg-[#164639] text-white shadow-lg flex items-center gap-2 text-xs font-semibold transition cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          <span>AI Assistant</span>
        </button>
      )}
    </div>
  );
}
