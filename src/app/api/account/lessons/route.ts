import { forgetLessons } from "@/backend/learning";
import { getApp } from "@/backend/server/app";
import { requireUserForChange } from "@/backend/server/auth";
import { errorResponse } from "@/backend/server/http";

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
