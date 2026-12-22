import { describe, expect, it } from "vite-plus/test";

import {
  classifyFactoryInput,
  factoryInputRepository,
  mergeReviewFindings,
  parseFactoryPhaseMarker,
  parseReviewPullRequests,
  parseReviewLevelAdvice,
  parseReviewReport,
  renderFactoryPrompt,
  renderReviewPrompt,
  reviewPhaseAfterFindings,
  reviewSlackOrigin,
} from "./factory.ts";

describe("parseReviewReport", () => {
  it("reads the last report block and its findings", () => {
    const text = [
      "Here is what I found.",
      "```review-report",
      JSON.stringify({ verdict: "approve", findings: [] }),
      "```",
      "Correction:",
      "```review-report",
      JSON.stringify({
        verdict: "hold",
        score: 73,
        headline: "Solid.",
        categories: [
          { name: "Specs", score: 7, max: 10, evidence: "ok" },
          { name: "Efficiency", score: null, max: 10, evidence: "Unknown." },
        ],
        findings: [{ text: "lock held across await", severity: "block", location: "src/a.rs:12" }],
      }),
      "```",
      "FACTORY PHASE: human-gate",
    ].join("\n");
    const report = parseReviewReport(text);
    expect(report?.verdict).toBe("hold");
    expect(report?.score).toBe(73);
    expect(report?.categories).toEqual([
      { name: "Specs", score: 7, max: 10, evidence: "ok" },
      { name: "Efficiency", score: null, max: 10, evidence: "Unknown." },
    ]);
    expect(report?.findings).toEqual([
      { text: "lock held across await", severity: "block", location: "src/a.rs:12" },
    ]);
  });

  it("returns null when the message has no block that parses", () => {
    expect(parseReviewReport("Approved the pull request.")).toBeNull();
    expect(parseReviewReport("```review-report\nnot json\n```")).toBeNull();
    expect(parseReviewReport('```review-report\n{"verdict":"maybe"}\n```')).toBeNull();
  });
});

describe("renderReviewPrompt", () => {
  const input = { kind: "pull-request", value: "X" } as const;
  it("renders the input and the auto-post rule only when on", () => {
    expect(renderReviewPrompt("Review {{input}}", input, "off")).toBe("Review X");
    expect(renderReviewPrompt("Review {{input}}", input, "should")).toContain(
      'severity "block" or "should"',
    );
  });
  it("asks for a level recommendation without a level, and fixes a chosen one", () => {
    const auto = renderReviewPrompt("Review {{input}}", input, "off", { level: "auto" });
    expect(auto).toContain("review-level");
    const fixed = renderReviewPrompt("Review {{input}}", input, "off", { level: "full" });
    expect(fixed).toContain("at the full level");
    expect(fixed).not.toContain("review-level");
  });
});

describe("parseReviewLevelAdvice", () => {
  it("reads the last level block and ignores other text", () => {
    const text =
      'Summary.\n```review-level\n{"level":"medium","reason":"Several areas.","summary":"Does X."}\n```\nFACTORY PHASE: human-gate';
    expect(parseReviewLevelAdvice(text)).toEqual({
      level: "medium",
      reason: "Several areas.",
      summary: "Does X.",
    });
    expect(parseReviewLevelAdvice("no block")).toBeNull();
    expect(parseReviewLevelAdvice('```review-level\n{"level":"huge"}\n```')).toBeNull();
  });
});

describe("reviewPhaseAfterFindings", () => {
  it("waits on the author only while a posted finding is unaddressed", () => {
    expect(reviewPhaseAfterFindings([{ text: "a", posted: true }])).toBe("under-review");
    expect(reviewPhaseAfterFindings([{ text: "a", posted: true, resolved: true }])).toBe(
      "human-gate",
    );
    expect(reviewPhaseAfterFindings([{ text: "a" }, { text: "b", dismissed: true }])).toBe(
      "human-gate",
    );
  });

  it("comes back to the human on an accepted or disputed pushback", () => {
    expect(reviewPhaseAfterFindings([{ text: "a", posted: true, accepted: true }])).toBe(
      "human-gate",
    );
    expect(reviewPhaseAfterFindings([{ text: "a", posted: true, disputed: true }])).toBe(
      "human-gate",
    );
  });
});

describe("mergeReviewFindings", () => {
  it("takes a posted mark from the report block", () => {
    expect(mergeReviewFindings([], [{ text: "a", posted: true }, { text: "b" }])).toEqual([
      { text: "a", posted: true },
      { text: "b" },
    ]);
  });

  it("keeps the posted and dismissed marks of a finding whose text did not change", () => {
    expect(
      mergeReviewFindings(
        [{ text: "a", posted: true }, { text: "b", dismissed: true }, { text: "x" }],
        [{ text: "b", severity: "nit" }, { text: "a" }, { text: "c" }],
      ),
    ).toEqual([
      { text: "b", severity: "nit", dismissed: true },
      { text: "a", posted: true },
      { text: "c" },
    ]);
  });
});

describe("parseFactoryPhaseMarker", () => {
  it("reads the phase word and the sentence", () => {
    expect(parseFactoryPhaseMarker("FACTORY PHASE: review Three reviewers read the diff.")).toEqual(
      { phase: "review", summary: "Three reviewers read the diff." },
    );
  });

  it("returns null summary when only the word is given", () => {
    expect(parseFactoryPhaseMarker("FACTORY PHASE: done")).toEqual({
      phase: "done",
      summary: null,
    });
  });

  it("takes the last marker in a multi-line message", () => {
    const text = [
      "Some prose first.",
      "FACTORY PHASE: implementation Writing the code.",
      "More prose.",
      "**FACTORY PHASE: review** Reviewers start now.",
    ].join("\n");
    expect(parseFactoryPhaseMarker(text)).toEqual({
      phase: "review",
      summary: "Reviewers start now.",
    });
  });

  it("ignores lines with unknown phase words", () => {
    expect(parseFactoryPhaseMarker("FACTORY PHASE: shipping it")).toBeNull();
    expect(parseFactoryPhaseMarker("no marker here")).toBeNull();
  });

  it("ignores case on the prefix and the word", () => {
    expect(parseFactoryPhaseMarker("factory phase: Human-Gate Need a decision.")).toEqual({
      phase: "human-gate",
      summary: "Need a decision.",
    });
  });
});

describe("classifyFactoryInput", () => {
  it("recognises a GitHub issue URL", () => {
    const input = classifyFactoryInput(" https://github.com/DLC-link/omnibus/issues/54 ");
    expect(input).toEqual({
      kind: "github-issue",
      value: "https://github.com/DLC-link/omnibus/issues/54",
    });
    expect(factoryInputRepository(input!)).toBe("dlc-link/omnibus");
  });

  it("recognises a Notion page URL", () => {
    expect(classifyFactoryInput("https://www.notion.so/bitsafe/Some-page-abc123")?.kind).toBe(
      "notion-page",
    );
  });

  it("treats a pull request URL as a pull request and plain text as free text", () => {
    expect(classifyFactoryInput("https://github.com/DLC-link/omnibus/pull/65")?.kind).toBe(
      "pull-request",
    );
    expect(
      factoryInputRepository({
        kind: "pull-request",
        value: "https://github.com/DLC-link/omnibus/pull/65",
      }),
    ).toBe("dlc-link/omnibus");
    expect(classifyFactoryInput("Add a range cap to the holders route")).toEqual({
      kind: "free-text",
      value: "Add a range cap to the holders route",
    });
    expect(factoryInputRepository({ kind: "free-text", value: "x" })).toBeNull();
    expect(
      factoryInputRepository({
        kind: "free-text",
        value: "https://github.com/abelkocsis/code-factory-mock/blob/main/tasks/01-add-file-a.md",
      }),
    ).toBe("abelkocsis/code-factory-mock");
  });

  it("rejects empty text", () => {
    expect(classifyFactoryInput("   ")).toBeNull();
  });
});

describe("renderFactoryPrompt", () => {
  it("fills every input placeholder", () => {
    expect(
      renderFactoryPrompt("Task: {{input}} again {{ input }}", { kind: "free-text", value: "X" }),
    ).toBe("Task: X again X");
  });
});

describe("parseReviewPullRequests", () => {
  it("reads every pull request URL from the last marker line", () => {
    expect(
      parseReviewPullRequests(
        [
          "Found two.",
          "REVIEW PULL REQUESTS: <https://github.com/acme/web/pull/7>, https://github.com/acme/web/pull/8.",
          "FACTORY PHASE: review",
        ].join("\n"),
      ),
    ).toEqual(["https://github.com/acme/web/pull/7", "https://github.com/acme/web/pull/8"]);
  });

  it("is null without the line", () => {
    expect(parseReviewPullRequests("FACTORY PHASE: review")).toBeNull();
  });
});

describe("reviewSlackOrigin", () => {
  const base = {
    phase: "review",
    summary: null,
    startedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as const;
  it("is the Slack input or the stored origin", () => {
    const slack = "https://acme.slack.com/archives/C1/p1700000000000100";
    expect(reviewSlackOrigin({ ...base, input: { kind: "free-text", value: slack } })).toBe(slack);
    expect(
      reviewSlackOrigin({
        ...base,
        input: { kind: "pull-request", value: "https://github.com/acme/web/pull/8" },
        slackOrigin: slack,
      }),
    ).toBe(slack);
    expect(
      reviewSlackOrigin({
        ...base,
        input: { kind: "pull-request", value: "https://github.com/acme/web/pull/8" },
      }),
    ).toBeNull();
  });
});
