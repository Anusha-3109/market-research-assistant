import { listAnswers } from "@/lib/agent/ask";
import { answerStyle } from "@/lib/agent/answer-style";
import { modelOfRun } from "@/lib/agent/models";
import { feedbackHint, listRatings, RatingError, saveRating } from "@/lib/feedback";
import { ReportStore } from "@/lib/report/store";
import { getApp } from "@/lib/server/app";
import { accounts, requireOwnedRun, requireUser, requireUserForChange } from "@/lib/server/auth";
import { errorResponse, ratingSchema, readJson } from "@/lib/server/http";

async function hintFor(userId: string) {
  const store = await accounts();
  return feedbackHint(await getApp().db(), userId, answerStyle(await store.settings(userId)).length);
}

/** Your ratings for this run, and the Length setting your recent ratings suggest (or null). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUser(request);
    const db = await getApp().db();
    await requireOwnedRun(db, id, user.id);
    return Response.json({ ratings: await listRatings(db, user.id, id), hint: await hintFor(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Rates the saved report (target "report") or one Ask answer (its ID): "up", "down" with optional
 * reasons and comment, or null to take the rating back. 400 for a target that does not exist
 * or a reason that does not fit it; 404 for another account's run.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUserForChange(request);
    const db = await getApp().db();
    await requireOwnedRun(db, id, user.id);
    const body = ratingSchema.parse(await readJson(request));
    const reports = new ReportStore(db);
    if (body.target === "report") {
      if (!(await reports.loadReport(id))) throw new RatingError("Only a saved report can be rated.");
    } else if (!(await listAnswers(db, id)).some((a) => a.id === body.target)) {
      throw new RatingError("This answer does not exist.");
    }
    const run = await reports.getRun(id);
    const style = answerStyle(await (await accounts()).settings(user.id));
    await saveRating(db, {
      userId: user.id,
      runId: id,
      target: body.target,
      rating: body.rating,
      reasons: body.reasons,
      comment: body.comment,
      context: {
        model: modelOfRun(run?.model), // runs from before models were saved used the default
        tone: body.target === "report" ? null : style.tone,
        length: body.target === "report" ? null : style.length,
        temperature: run?.generation.temperature ?? null,
        maxTokens: run?.generation.maxTokens ?? null,
      },
    });
    return Response.json({ ratings: await listRatings(db, user.id, id), hint: await hintFor(user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
