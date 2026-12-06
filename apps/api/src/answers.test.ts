import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isAcceptedRiddleAnswer } from "./answers.js";

describe("strict riddle matching", () => {
  it("accepts case variants, surrounding whitespace, and trailing punctuation", () => {
    for (const input of ["SECRET", "secret", "  Secret  ", "SECRET!!!"]) {
      expect(isAcceptedRiddleAnswer(input, ["SECRET"])).toBe(true);
    }
  });
  it("rejects extra words and does not normalize punctuation inside an answer", () => {
    expect(isAcceptedRiddleAnswer("A SECRET", ["SECRET"])).toBe(false);
    expect(isAcceptedRiddleAnswer("LIGHT SOURCE", ["LIGHT"])).toBe(false);
    expect(isAcceptedRiddleAnswer("1940", ["194"])).toBe(false);
  });
  it("contains the exact 15 distinct group/version records expected by the schema", () => {
    const bank = JSON.parse(readFileSync(new URL("../prisma/riddle-bank.json", import.meta.url), "utf8")) as Array<{group:number;version:string;answer:string;prompt:string;puzzleId:string;stage:number}>;
    expect(bank).toHaveLength(15);
    expect(new Set(bank.map((r) => r.puzzleId)).size).toBe(15);
    expect(new Set(bank.map((r) => r.prompt)).size).toBe(15);
    for (const r of bank) {
      expect(r.prompt).not.toContain("TEAM ALLOTMENT RULES");
      expect(r.prompt.split("\n").at(-1)).toMatch(/(What am I\?|Who am I\?|Can you identify me\?|What number is it\?)/);
      expect(r.answer).toBe(["SECRET", "SHADOW", "194", "CLOCK", "LIGHT"][r.group - 1]);
      expect(r.stage).toBe("ABC".indexOf(r.version) + 1);
    }
  });
});
