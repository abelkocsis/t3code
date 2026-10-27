import { describe, expect, it } from "vite-plus/test";

import { buildDailySummaryPrompt, buildThreadTitlePrompt } from "./textGenerationPrompts.ts";
import { normalizeCliError } from "./textGenerationUtils.ts";

describe("normalizeCliError", () => {
  it("does not expose CLI failure details in the public error message", () => {
    const result = normalizeCliError(
      "codex",
      "generateCommitMessage",
      new Error("request failed with access_token=secret-token"),
      "Failed to generate a commit message",
    );

    expect(result.detail).toBe("Failed to generate a commit message");
    expect(result.message).not.toContain("secret-token");
  });
});

describe("buildThreadTitlePrompt", () => {
  it("names the project to leave out and puts the user's instructions above the limits", () => {
    for (const previousTitle of [undefined, "Hyperdrive Config Crash"]) {
      const { prompt } = buildThreadTitlePrompt({
        message: "hyperdrive init crashes without a config",
        previousTitle,
        projectTitle: "Hyperdrive",
        instructions: "Prefix every title with the team name.",
      });
      expect(prompt).toContain('Never include the project name ("Hyperdrive")');
      expect(prompt).not.toContain("fewer than 40 characters");
      expect(prompt).toContain("Title instructions from the user:\nPrefix every title");
    }
    expect(buildThreadTitlePrompt({ message: "Fix login", instructions: " " }).prompt).toContain(
      "3-8 words, fewer than 40 characters.",
    );
  });
});

describe("buildDailySummaryPrompt", () => {
  it("follows the user's instructions and keeps the output format the parser needs", () => {
    const result = buildDailySummaryPrompt({
      day: "2026-10-26",
      facts: "commit abc fix cursor",
      keptItems: [],
      excludedItems: [],
      instructions: "Write in Hungarian. Three items at most.",
    });

    expect(result.prompt.startsWith("Write in Hungarian. Three items at most.")).toBe(true);
    expect(result.prompt).not.toContain("Twenty words maximum");
    expect(result.prompt).toContain("Return a JSON object with key: items.");
    expect(result.prompt).toContain("The day is 2026-10-26.");
    expect(result.prompt).toContain("commit abc fix cursor");
  });
});
