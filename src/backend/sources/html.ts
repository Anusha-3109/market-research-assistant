import * as cheerio from "cheerio";

const BLOCK = "p,div,section,article,li,tr,h1,h2,h3,h4,h5,h6,dt,dd,blockquote,pre,table,ul,ol";

/**
 * Turns HTML into readable plain text. Scripts, styles, forms, hidden parts
 * and comments are removed, so nothing executable or invisible reaches the
 * model. Line breaks are kept between blocks so prices and tables stay legible.
 */
export function htmlToText(html: string): { title: string; text: string } {
  const $ = cheerio.load(html);
  const title = ($("title").first().text() || $("h1").first().text()).replace(/\s+/g, " ").trim();
  $("script,style,noscript,template,svg,canvas,iframe,object,embed,form,input,button,select,textarea,link,meta").remove();
  $("[hidden],[aria-hidden=true],[style*='display:none'],[style*='display: none'],[style*='visibility:hidden']").remove();
  $("br").replaceWith("\n");
  $(BLOCK).each((_, el) => {
    $(el).append("\n");
  });
  const raw = $("main").length ? $("main").text() : $("body").length ? $("body").text() : $.root().text();
  const text = raw
    .replace(/[ \t\f\v ]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter((line, i, lines) => line !== "" || (i > 0 && lines[i - 1] !== ""))
    .join("\n")
    .trim();
  return { title, text };
}
