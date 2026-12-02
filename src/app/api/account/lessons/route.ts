import { forgetLessons } from "@/lib/learning";
import { getApp } from "@/lib/server/app";
import { requireUserForChange } from "@/lib/server/auth";
import { errorResponse } from "@/lib/server/http";

/** "Forget what was learned": your earlier ratings stay saved but no longer change Ask's answers or the Length hint. */
export async function DELETE(request: Request) {
  try {
    const user = await requireUserForChange(request);
    await forgetLessons(await getApp().db(), user.id);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
