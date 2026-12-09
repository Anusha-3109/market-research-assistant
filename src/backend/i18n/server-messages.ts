import { asLanguage, LANGUAGE_COOKIE, type Language } from "@/backend/i18n/languages";
import { translate, type MessageKey } from "@/backend/i18n/translate";

/**
 * The server answers in English (its messages are also its log and API text).
 * The app's API client turns the messages people see into the chosen language
 * here, in one place. A message not listed stays as it is.
 */

const EXACT: Record<string, MessageKey> = {
  "Please sign in.": "srv.signIn",
  "Please check your input.": "srv.checkInput",
  "Please check the form.": "srv.checkForm",
  "Please check the new password.": "srv.checkNewPassword",
  "Something went wrong. Please try again.": "srv.wrong",
  "This run does not exist.": "srv.noRun",
  "Only the owner can turn tools on and off.": "srv.toolsOwner",
  "Only the owner can turn learning from ratings on and off.": "srv.learningOwner",
  "Keep at least one of Firecrawl, Serper, Tavily or the free backups on, or no research can search.": "srv.lastSearchTool",
  "SEC EDGAR is turned off in Settings, so the incumbent deep-dive cannot start. Ask the owner to turn it on.": "srv.deepDiveOff",
  "The request was not understood.": "srv.notUnderstood",
  "The request is too large.": "srv.tooLarge",
  "The request is not valid JSON.": "srv.notJson",
  "This request came from another website.": "srv.otherSite",
  "An account with this email already exists. Sign in instead.": "srv.exists",
  "Enter a valid email address.": "srv.validEmail",
  "The email or password is not right.": "srv.wrongLogin",
  "Your current password is not right.": "srv.wrongCurrent",
  "Use a password of at least 12 characters.": "srv.pwShort",
  "Use a password of at most 200 characters.": "srv.pwLong",
  "The password should not contain your email name.": "srv.pwEmail",
  "The password should not repeat one character.": "srv.pwRepeat",
  "This reset link is not valid any more. Ask for a new one.": "srv.resetInvalid",
  "Too many reset requests. Please wait an hour, then try again.": "srv.resetTooMany",
  "The invite code is not right.": "srv.inviteWrong",
  "New accounts are closed. Ask the owner for an invite code.": "srv.closed",
  "The question limit for this report has been reached.": "srv.questionLimit",
  "This run has no report yet. Questions can be asked once the report is ready.": "srv.noReportYet",
  "Type a question first.": "srv.typeQuestion",
  "Only a saved report can be rated.": "srv.rateSaved",
  "This answer does not exist.": "srv.noAnswer",
  "This report is not saved yet. Save it first, then download it.": "srv.notSaved",
  "If an account exists for this email, we've sent a link to reset the password. It works for 30 minutes.": "srv.resetSent",
  "Add the company's stock ticker, for example \"Cerence (CRNC)\". Only listed companies can be researched in this mode.": "srv.ticker",
};

const FIELD: Record<string, MessageKey> = { Product: "start.product", Country: "start.country", Company: "start.company", Market: "start.marketField" };

const PATTERNS: [RegExp, MessageKey, (m: RegExpMatchArray, language: Language) => Record<string, string>][] = [
  [/^(Product|Country|Company|Market) is missing or too short\.$/, "srv.fieldShort", (m, l) => ({ field: translate(l, FIELD[m[1]]) })],
  [/^(Product|Country|Company|Market) is too long \(at most (\d+) characters\)\.$/, "srv.fieldLong", (m, l) => ({ field: translate(l, FIELD[m[1]]), max: m[2] })],
  [/^(Product|Country|Company|Market) looks like instructions rather than a name\./, "srv.fieldInstructions", (m, l) => ({ field: translate(l, FIELD[m[1]]) })],
  [/^(Product|Country|Company|Market) should be a name, not a web address\.$/, "srv.fieldAddress", (m, l) => ({ field: translate(l, FIELD[m[1]]) })],
  [/^Too many wrong tries\. Try again in (\d+) seconds\.$/, "srv.tooManyTries", (m) => ({ seconds: m[1] })],
  [/^Keep the question under (\d+) characters\.$/, "srv.questionLong", (m) => ({ max: m[1] })],
  [/^"(.+)" is not in the list of countries the checks know/, "srv.unknownCountry", (m) => ({ country: m[1] })],
  [/^Choose one of the offered models: (.+)\.$/, "srv.chooseModel", (m) => ({ list: m[1] })],
  [/^You've used today's (\d+) research runs\./, "srv.limitRuns", (m) => ({ runs: m[1] })],
  [/^You've used today's \$([\d.]+) of research\./, "srv.limitCost", (m) => ({ cost: m[1] })],
];

export function translateServerMessage(message: string, language: Language): string {
  if (language === "en" || !message) return message;
  const exact = EXACT[message];
  if (exact) return translate(language, exact);
  for (const [pattern, key, vars] of PATTERNS) {
    const m = message.match(pattern);
    if (m) return translate(language, key, vars(m, language));
  }
  return message;
}

/** The language the browser is using now (from its cookie); English on the server. */
export function browserLanguage(): Language {
  if (typeof document === "undefined") return "en";
  const value = document.cookie.split(/;\s*/).find((c) => c.startsWith(`${LANGUAGE_COOKIE}=`));
  return asLanguage(value?.slice(LANGUAGE_COOKIE.length + 1));
}
