import { de } from "@/backend/i18n/de";
import { en, type MessageKey } from "@/backend/i18n/en";
import { es } from "@/backend/i18n/es";
import { fr } from "@/backend/i18n/fr";
import { it } from "@/backend/i18n/it";
import { nl } from "@/backend/i18n/nl";
import type { Language } from "@/backend/i18n/languages";

export type { MessageKey };
export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

const DICTIONARIES: Record<Language, Record<MessageKey, string>> = { en, de, fr, es, it, nl };

/** The text for a key in a language, with {name} placeholders filled in. A missing text falls back to English. */
export function translate(language: Language, key: MessageKey, vars?: Vars): string {
  const text = DICTIONARIES[language][key] ?? en[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`)) : text;
}

export function translator(language: Language): Translate {
  return (key, vars) => translate(language, key, vars);
}
