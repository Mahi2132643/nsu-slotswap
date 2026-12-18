import { NextRequest, NextResponse } from "next/server";
import { OpenRouter } from "@openrouter/sdk";
import type { ChatMessages } from "@openrouter/sdk/models";
import { z } from "zod";
import { handle } from "@/lib/api";
import { requireRole } from "@/lib/auth/guards";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { checkRateLimit } from "@/lib/rate-limit";
import { executeStudentTool, STUDENT_AI_TOOLS } from "@/lib/ai/student-tools";

const chatBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(4000),
      })
    )
    .min(1)
    .max(20),
});

const SYSTEM_PROMPT = `You are the SlotSwap Student Assistant. You ONLY serve students—never admin tasks.
You can help the signed-in student:
1. View or update their profile and swap preferences.
2. View their current routine, browse available courses/sections (with clash checks), and add or drop sections in their routine.
3. View swap requests, create a new swap request, accept match-unlock suggestions, or cancel an active request.
4. View matched 2-way or 3-way swaps and confirm or decline a swap.

Always call the provided tools to read real data or perform actions—never fabricate course codes, section numbers, or statuses. Keep answers concise and clearly report the outcome of any action taken.`;

export const POST = handle(async (req: NextRequest) => {
  // Strictly student-only: ADMIN accounts receive 403 FORBIDDEN
  const { user } = await requireRole("STUDENT");
  checkRateLimit(`ai:${user.id}`, 30, 60);

  if (!env.OPENROUTER_API_KEY) {
    throw new AppError(
      "INTERNAL",
      503,
      "OpenRouter API key is not configured. Set OPENROUTER_API_KEY in .env."
    );
  }

  const body = await req.json();
  const parsed = chatBodySchema.parse(body);

  const client = new OpenRouter({
    apiKey: env.OPENROUTER_API_KEY,
  });

  const conversation: ChatMessages[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...parsed.messages.map((m) =>
      m.role === "user"
        ? ({ role: "user", content: m.content } as const)
        : ({ role: "assistant", content: m.content } as const)
    ),
  ];

  const actionsTaken: string[] = [];
  let structuredData: { type: string; payload: unknown } | null = null;

  for (let step = 0; step < 6; step++) {
    const result = await client.chat.send({
      httpReferer: env.APP_URL,
      appTitle: "SlotSwap Student Assistant",
      chatRequest: {
        model: env.OPENROUTER_MODEL,
        messages: conversation,
        tools: STUDENT_AI_TOOLS,
        stream: false,
      },
    });

    const assistantMsg = result.choices[0]?.message;
    if (!assistantMsg) {
      throw new AppError("INTERNAL", 502, "No response returned from OpenRouter.");
    }

    const toolCalls = assistantMsg.toolCalls ?? [];
    if (toolCalls.length === 0) {
      const reply =
        typeof assistantMsg.content === "string"
          ? assistantMsg.content
          : "Done.";
      return NextResponse.json({ reply, actionsTaken, structuredData });
    }

    conversation.push({
      role: "assistant",
      content: assistantMsg.content ?? null,
      toolCalls,
    });

    for (const tc of toolCalls) {
      actionsTaken.push(tc.function.name);
      let output: unknown;
      try {
        output = await executeStudentTool(
          user.id,
          tc.function.name,
          tc.function.arguments
        );
        if (
          output &&
          typeof output === "object" &&
          !("error" in output) &&
          [
            "list_available_sections",
            "get_my_routine",
            "list_my_swap_requests",
            "list_my_swaps",
            "get_my_profile",
          ].includes(tc.function.name)
        ) {
          structuredData = { type: tc.function.name, payload: output };
        }
      } catch (err) {
        output = {
          error: err instanceof Error ? err.message : "Tool execution failed.",
        };
      }

      conversation.push({
        role: "tool",
        toolCallId: tc.id,
        content: JSON.stringify(output),
      });
    }
  }

  return NextResponse.json({
    reply: "Completed the requested steps. Please check your updated routine, requests, or profile.",
    actionsTaken,
    structuredData,
  });
});
