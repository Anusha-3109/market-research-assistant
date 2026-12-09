import { RESET_MINUTES } from "@/backend/auth/accounts";
import { resetEmail } from "@/backend/auth/email";
import { getApp } from "@/backend/server/app";
import { asLanguage, LANGUAGE_COOKIE } from "@/backend/i18n/languages";
import { translator } from "@/backend/i18n/translate";
import { accounts, checkSameOrigin, clientIp, readCookie } from "@/backend/server/auth";
import { errorResponse, forgotPasswordSchema, readJson } from "@/backend/server/http";
import { describeError } from "@/backend/usage/recorder";

const SENT_MESSAGE = "If an account exists for this email, we've sent a link to reset the password. It works for 30 minutes.";

/**
 * "Forgot password". The answer is the same whether or not the account
 * exists, and the email is sent after answering, so neither the words nor the
 * time tell which emails have accounts.
 */
export async function POST(request: Request) {
  try {
    checkSameOrigin(request);
    const { email } = forgotPasswordSchema.parse(await readJson(request));
    const reset = await (await accounts()).requestPasswordReset(email, clientIp(request));
    if (reset) {
      const app = getApp();
      // The link uses APP_URL from the settings, never the request's Host header, so a forged request cannot point it elsewhere.
      const link = new URL(`/reset-password?token=${encodeURIComponent(reset.token)}`, app.settings().appUrl).toString();
      void app
        .mailer()
        // In the language the person asking uses (their browser's language cookie).
        .send(resetEmail(reset.email, link, RESET_MINUTES, translator(asLanguage(readCookie(request, LANGUAGE_COOKIE)))))
        .catch((error) => console.error("Password reset email failed:", describeError(error)));
    }
    return Response.json({ message: SENT_MESSAGE });
  } catch (error) {
    return errorResponse(error);
  }
}
