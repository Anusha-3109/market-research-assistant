import { askReport, checkQuestion, listAnswers, MAX_QUESTIONS_PER_REPORT, QuestionError, saveAnswer } from "@/lib/agent/ask";
import { getApp } from "@/lib/server/app";
import { askSchema, errorResponse, readJson } from "@/lib/server/http";

/** The questions asked about this run's report so far. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return Response.json({ answers: await listAnswers(await getApp().db(), id) });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Asks a question about this run's report; answered only from its facts. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const question = checkQuestion(askSchema.parse(await readJson(request)).question);
    const app = getApp();
    const view = await app.runner.view(id);
    if (!view.report) throw new QuestionError("This run has no report yet. Questions can be asked once the report is ready.");
    const db = await app.db();
    if ((await listAnswers(db, id)).length >= MAX_QUESTIONS_PER_REPORT) {
      throw new QuestionError(`This report has reached its limit of ${MAX_QUESTIONS_PER_REPORT} questions.`);
    }
    const answer = await askReport(view.report, question, await app.askModel(id));
    await saveAnswer(db, id, answer);
    return Response.json(answer);
  } catch (error) {
    return errorResponse(error);
  }
}
