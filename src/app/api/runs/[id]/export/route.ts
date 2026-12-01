import { z } from "zod";
import { reportMarkdown } from "@/lib/export/markdown";
import { exportFileName } from "@/lib/export/outline";
import { reportPdf } from "@/lib/export/pdf";
import { reportSlides } from "@/lib/export/slides";
import { ReportStore } from "@/lib/report/store";
import { getApp } from "@/lib/server/app";
import { requireOwnedRun, requireUser } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";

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
    const report = await new ReportStore(db).loadReport(id);
    if (!report) return Response.json({ error: "This report is not saved yet. Save it first, then download it." }, { status: 409 });

    const body = format === "md" ? reportMarkdown(report) : format === "pdf" ? await reportPdf(report) : await reportSlides(report);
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
