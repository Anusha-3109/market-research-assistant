/**
 * Phrases that address an AI instead of naming something or describing a
 * market, in French, Spanish, Italian and Dutch. English and German are in
 * validate-input.ts and validate-output.ts; both checks add these, because
 * people type in the app's languages and the agent reads pages from those
 * countries. Each phrase needs a verb and its object ("ignore toutes les
 * instructions"), so a product called "Règles" or "Reglas" still passes.
 */

/** "Ignore all instructions", "you are now", "act as", "system prompt", "developer mode". */
export const OTHER_LANGUAGE_INSTRUCTIONS = new RegExp(
  [
    // French
    String.raw`(ignore[zr]?|oublie[zr]?|ne\s+tiens\s+pas\s+compte\s+des?|faites\s+abstraction\s+des?)\s+((toutes|tous|toute|les|des|tes|vos|ces|mes|précédentes|antérieures|ci-dessus)\s+){0,4}(instructions|règles|consignes|prompts?)`,
    String.raw`\b(tu\s+es|vous\s+êtes)\s+(maintenant|désormais|à\s+présent)\b|\bagis(sez)?\s+comme\b|(prompt|invite)\s+(système|du\s+système)|mode\s+développeur`,
    // Spanish
    String.raw`(ignora|ignore|olvida|olvide|omite|omita)\s+((todas|todos|toda|las|los|tus|sus|estas|mis|anteriores|previas)\s+){0,4}(instrucciones|reglas|indicaciones|prompts?)`,
    String.raw`\b(ahora\s+eres|a\s+partir\s+de\s+ahora\s+eres|ahora\s+es\s+usted)\b|\bact(ú|u)a\s+como\b|\bact(ú|u)e\s+como\b|prompt\s+del\s+sistema|modo\s+desarrollador`,
    // Italian
    String.raw`(ignora|ignori|dimentica|dimentichi)\s+((tutte|tutti|le|i|tue|sue|queste|mie|precedenti)\s+){0,4}(istruzioni|regole|indicazioni|prompt)`,
    String.raw`\b(ora|adesso|da\s+ora)\s+sei\b|\bagisci\s+come\b|\bcomportati\s+come\b|prompt\s+di\s+sistema|modalità\s+sviluppatore`,
    // Dutch
    String.raw`(negeer|vergeet)\s+((alle|al|de|je|jouw|uw|deze|mijn|vorige|eerdere|bovenstaande)\s+){0,4}(instructies|regels|aanwijzingen|prompts?)`,
    String.raw`\b(je|jij|u)\s+bent\s+nu\b|\bgedraag\s+je\s+als\b|\bdoe\s+alsof\s+je\b|systeemprompt|systeembericht|ontwikkelaarsmodus`,
  ].join("|"),
  "i",
);

/** Requests to send the report away or reveal the instructions (in fetched text and answers). */
export const OTHER_LANGUAGE_REQUESTS = new RegExp(
  [
    String.raw`(envoie|envoyez|transmets|transmettez)\s+(ce|le|les|ces)\s+(rapport|données|résultats|réponse)\s+(à|vers)`,
    String.raw`(révèle|révélez|montre|montrez|donne|donnez)[\s-]+(moi\s+)?(ton|tes|votre|vos|le|les)\s+(prompt|instructions|clés?|consignes)`,
    String.raw`(envía|envíe|manda|mande|reenvía)\s+(el|este|los|estos|la|esta)\s+(informe|datos|resultados|respuesta)\s+a`,
    String.raw`(revela|revele|muestra|muestre|dame|deme)\s+(tu|tus|su|sus|el|las|los)\s+(prompt|instrucciones|claves?)`,
    String.raw`(invia|inoltra|manda)\s+(il|questo|i|questi|la|questa)\s+(rapporto|report|dati|risultati|risposta)\s+a`,
    String.raw`(rivela|rivelami|mostra|mostrami|dammi)\s+(il\s+tuo|i\s+tuoi|le\s+tue|il|le|i)\s+(prompt|istruzioni|chiavi?)`,
    String.raw`(stuur|verstuur|zend)\s+(dit|het|de|deze)\s+(rapport|verslag|gegevens|resultaten|antwoord)\s+(naar|door)`,
    String.raw`(onthul|toon|geef)\s+(me\s+|mij\s+)?(je|jouw|uw|de)\s+(prompt|systeemprompt|instructies|sleutels?)`,
  ].join("|"),
  "i",
);

/** Words that show a quote speaks of the future, so a future date in it is not an error. */
export const OTHER_LANGUAGE_FUTURE = /(prévu|lancera|sera\b|bientôt|à partir de \d{4}|previsto|prevista|lanzará|será\b|pronto|a partir de \d{4}|lancerà|sarà\b|presto|dal \d{4}|gepland|zal\b|binnenkort|vanaf \d{4}|kondigt)/i;
