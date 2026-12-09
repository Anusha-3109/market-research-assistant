import { describe, expect, it } from "vitest";
import { compareRounds, comparisonMarkdown, hasHardRegression, type SavedRound, type SavedRun } from "@/backend/eval/regression";

function marketRun(over: Partial<{ found: string[]; missed: string[]; wrong: string[]; quotesFound: number; status: string; problems: string[] }> = {}): SavedRun {
  const o = { found: ["tl;dv", "Sally"], missed: ["Memoro"], wrong: [], quotesFound: 10, status: "done", problems: [], ...over };
  return {
    caseId: "meeting",
    keyStatus: "checked",
    status: o.status,
    scores: {
      integrity: { quotes: { checked: 10, found: o.quotesFound, notFound: [] } },
      market: { found: o.found, missed: o.missed, wrong: o.wrong.map((name) => ({ name, reason: "x" })), notInKey: [], recall: 0, prices: { expected: 2, correct: 1, wrong: [], companyMissing: 0 } },
      deepDive: null,
      ask: { asked: 5, right: 5 - o.problems.length, problems: o.problems, gaps: [] },
    },
  } as unknown as SavedRun;
}

function deepRun(over: Partial<{ guessed: string[]; revenueCorrect: number; oneOff: boolean; missing: string[] }> = {}): SavedRun {
  const o = { guessed: [], revenueCorrect: 4, oneOff: true, missing: ["NVIDIA"], ...over };
  return {
    caseId: "cerence",
    keyStatus: "checked",
    status: "done",
    scores: {
      integrity: null,
      market: null,
      deepDive: {
        revenue: { expected: 4, correct: o.revenueCorrect, wrong: [], missing: [], periodsNotInKey: [] },
        oneOffSeparated: o.oneOff,
        relationships: { expected: 6, found: 5, labelCorrect: 5, wrongLabel: [], missing: o.missing, notInKey: [] },
        guessedNames: o.guessed,
      },
      ask: null,
    },
  } as unknown as SavedRun;
}

const round = (stamp: string, runs: SavedRun[]): SavedRound => ({ stamp, model: "m", runs });

describe("compareRounds", () => {
  it("passes when nothing changes", () => {
    const c = compareRounds(round("a", [marketRun(), deepRun()]), round("b", [marketRun(), deepRun()]));
    expect(c.regressions).toEqual([]);
    expect(hasHardRegression(c)).toBe(false);
    expect(c.stillPassing).toBeGreaterThan(0);
  });

  it("fails on a broken evidence rule: a wrong company, a guessed name, a lost quote, one-off not apart", () => {
    const c = compareRounds(
      round("a", [marketRun(), deepRun()]),
      round("b", [marketRun({ wrong: ["Otter.ai"], quotesFound: 9 }), deepRun({ guessed: ["Toyota"], oneOff: false, revenueCorrect: 3 })]),
    );
    const hard = c.regressions.filter((r) => r.level === "hard").map((r) => `${r.caseId}: ${r.id}`);
    expect(hard).toEqual(
      expect.arrayContaining([
        "meeting: no wrong company included",
        "meeting: every quote found again in the text read",
        "cerence: no guessed customer name",
        "cerence: one-off revenue kept apart",
        "cerence: every revenue figure right",
      ]),
    );
    expect(hasHardRegression(c)).toBe(true);
  });

  it("fails when a run that finished before fails now", () => {
    const c = compareRounds(round("a", [marketRun()]), round("b", [marketRun({ status: "failed" })]));
    expect(c.regressions).toContainEqual({ caseId: "meeting", id: "run finishes", level: "hard" });
    expect(hasHardRegression(c)).toBe(true);
  });

  it("fails when a case was not run", () => {
    const c = compareRounds(round("a", [marketRun(), deepRun()]), round("b", [marketRun()]));
    expect(c.missingCases).toEqual(["cerence"]);
    expect(hasHardRegression(c)).toBe(true);
  });

  it("lists a lost company, relationship or Ask question as soft, without failing", () => {
    const c = compareRounds(
      round("a", [marketRun(), deepRun()]),
      round("b", [marketRun({ found: ["tl;dv"], missed: ["Sally", "Memoro"], problems: ['"What does Sally cost?": wrong price'] }), deepRun({ missing: ["NVIDIA", "Audi"] })]),
    );
    const soft = c.regressions.filter((r) => r.level === "soft").map((r) => `${r.caseId}: ${r.id}`);
    expect(soft).toEqual(expect.arrayContaining(["meeting: finds Sally", "meeting: Ask: What does Sally cost?", "cerence: finds relationship Audi"]));
    expect(hasHardRegression(c)).toBe(false);
  });

  it("lists what was fixed", () => {
    const c = compareRounds(round("a", [marketRun({ found: ["tl;dv"], missed: ["Sally", "Memoro"] })]), round("b", [marketRun()]));
    expect(c.fixed).toContainEqual({ caseId: "meeting", id: "finds Sally", level: "soft" });
  });

  it("ignores cases whose key is a draft", () => {
    const draft = { ...marketRun(), keyStatus: "draft" } as SavedRun;
    const c = compareRounds(round("a", [draft]), round("b", []));
    expect(c.missingCases).toEqual([]);
  });

  it("writes a verdict in Markdown", () => {
    const pass = comparisonMarkdown(compareRounds(round("a", [marketRun()]), round("b", [marketRun()])));
    expect(pass).toContain("PASS");
    const fail = comparisonMarkdown(compareRounds(round("a", [marketRun()]), round("b", [marketRun({ wrong: ["X"] })])));
    expect(fail).toContain("FAIL");
    expect(fail).toContain("meeting: no wrong company included");
  });
});
