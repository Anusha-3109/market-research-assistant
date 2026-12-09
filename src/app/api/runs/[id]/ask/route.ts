import { answerStyle } from "@/backend/agent/answer-style";
import { asLanguage } from "@/backend/i18n/languages";
import { askReport, checkQuestion, listAnswers, MAX_QUESTIONS_PER_REPORT, QuestionError, saveAnswer } from "@/backend/agent/ask";
import { checkDailyLimits } from "@/backend/auth/accounts";
import { learnedLessons } from "@/backend/learning";
import { getApp } from "@/backend/server/app";
import { accounts, requireOwnedRun, requireUser, requireUserForChange } from "@/backend/server/auth";
import { askSchema, errorResponse, readJson } from "@/backend/server/http";

/** The questions asked about this run's report so far. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUser(request);
    const db = await getApp().db();
    await requireOwnedRun(db, id, user.id);
    return Response.json({ answers: await listAnswers(db, id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Asks a question about this run's report; answered only from its facts. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let userId: string | undefined;
  try {
    const { id } = await params;
    const user = await requireUserForChange(request);
    userId = user.id;
    await requireOwnedRun(await getApp().db(), id, user.id);
    const question = checkQuestion(askSchema.parse(await readJson(request)).question);
    const app = getApp();
    const { dailyRuns, dailyCostUsd } = app.settings();
    await checkDailyLimits(await accounts(), user.id, { runs: dailyRuns, costUsd: dailyCostUsd }, { runs: false });
    const view = await app.runner.view(id);
    if (!view.report) throw new QuestionError("This run has no report yet. Questions can be asked once the report is ready.");
    const db = await app.db();
    if ((await listAnswers(db, id)).length >= MAX_QUESTIONS_PER_REPORT) {
      throw new QuestionError(`This report has reached its limit of ${MAX_QUESTIONS_PER_REPORT} questions.`);
    }
    // Worded in the tone and length chosen in Settings, with what was learned from this account's ratings;
    // the rules and checks are the same for every style.
    const saved = await (await accounts()).settings(user.id);
    const style = answerStyle(saved);
    const lessons = await learnedLessons(db, user.id, style.length);
    const answer = await askReport(view.report, question, await app.askModel(id), undefined, style, lessons, asLanguage(saved.language));
    await saveAnswer(db, id, answer);
    return Response.json(answer);
  } catch (error) {
    return errorResponse(error, { userId, route: "ask" });
  }
}
