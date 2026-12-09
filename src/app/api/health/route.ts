import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { getConfig, MissingSettingError } from "@/backend/config";
import { getDatabase } from "@/backend/db";
import { requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";
import { createChatModel } from "@/backend/llm";
import { getModelPrice, usageFromMessage } from "@/backend/usage/cost";
import { describeError, UsageRecorder } from "@/backend/usage/recorder";

/**
 * Checks the whole chain with one short model call: settings, OpenRouter,
 * the database and the usage record. Returns the reply and its usage row.
 */
export async function GET(request: Request) {
  // It spends a little money, so only a signed-in account may call it.
  try {
    await requireUser(request);
  } catch (error) {
    return errorResponse(error);
  }
  // Always run at request time: never prerender a model call (or a
  // "key missing" answer) into the build.
  await connection();
  let config;
  try {
    config = getConfig();
    const model = createChatModel({ maxTokens: 10 }, config);
    const recorder = new UsageRecorder(await getDatabase());
    const runId = `health-${randomUUID()}`;

    const { result, event } = await recorder.track(
      {
        runId,
        step: "health_check",
        kind: "model",
        provider: "openrouter",
        model: config.OPENROUTER_MODEL,
      },
      () => model.invoke("Reply with the single word OK."),
      async (message) =>
        usageFromMessage(
          message,
          await getModelPrice(config!.OPENROUTER_MODEL, config!.OPENROUTER_BASE_URL),
        ),
    );

    return Response.json({
      ok: true,
      model: config.OPENROUTER_MODEL,
      reply: typeof result.content === "string" ? result.content : result.text,
      usage: event,
    });
  } catch (error) {
    const missing = error instanceof MissingSettingError;
    return Response.json(
      { ok: false, error: missing ? error.message : describeError(error) },
      { status: missing ? 503 : 502 },
    );
  }
}
