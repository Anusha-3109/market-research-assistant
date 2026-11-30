import { getApp } from "@/lib/server/app";
import { errorResponse, readJson, startSchema } from "@/lib/server/http";

/** Your runs, newest first. */
export async function GET() {
  try {
    return Response.json({ runs: await getApp().runner.list() });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Starts a research run in the background. 202 with the run ID; 400 with plain problems for invalid input. */
export async function POST(request: Request) {
  try {
    const body = startSchema.parse(await readJson(request));
    const { runId, warnings } = await getApp().runner.startInBackground(body.mode, body.input);
    return Response.json({ runId, warnings }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}
