import { de } from "@/lib/i18n/de";
import { en, type MessageKey } from "@/lib/i18n/en";
import type { Language } from "@/lib/i18n/languages";

export type { MessageKey };
export type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

const DICTIONARIES: Record<Language, Record<MessageKey, string>> = { en, de };

/** The text for a key in a language, with {name} placeholders filled in. A missing German text falls back to English. */
export function translate(language: Language, key: MessageKey, vars?: Vars): string {
  const text = DICTIONARIES[language][key] ?? en[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`)) : text;
}

export function translator(language: Language): Translate {
  return (key, vars) => translate(language, key, vars);
}
