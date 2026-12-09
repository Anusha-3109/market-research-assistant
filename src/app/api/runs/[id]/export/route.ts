import { z } from "zod";
import { reportMarkdown } from "@/backend/export/markdown";
import { exportFileName } from "@/backend/export/outline";
import { reportPdf } from "@/backend/export/pdf";
import { reportSlides } from "@/backend/export/slides";
import { ReportStore } from "@/backend/report/store";
import { translator } from "@/backend/i18n/translate";
import { getApp } from "@/backend/server/app";
import { requireOwnedRun, requireUser } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

const formatSchema = z.enum(["md", "pdf", "pptx"], { message: "Choose md, pdf or pptx." });

const TYPES = {
  md: "text/markdown; charset=utf-8",
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
} as const;

/** Downloads a saved report as Markdown, PDF or slides. Only your own, and only once it is saved. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUser(request);
    const format = formatSchema.parse(new URL(request.url).searchParams.get("format"));
    const db = await getApp().db();
    await requireOwnedRun(db, id, user.id);
    const store = new ReportStore(db);
    const report = await store.loadReport(id);
    if (!report) return Response.json({ error: "This report is not saved yet. Save it first, then download it." }, { status: 409 });

    // Headings and labels in the language the report was written in.
    const t = translator((await store.getRun(id))?.language ?? "en");
    const body = format === "md" ? reportMarkdown(report, t) : format === "pdf" ? await reportPdf(report, t) : await reportSlides(report, t);
    const name = exportFileName(report, format);
    return new Response(typeof body === "string" ? body : new Uint8Array(body), {
      headers: {
        "Content-Type": TYPES[format],
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
