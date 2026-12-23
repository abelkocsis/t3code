import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import {
  StandupDay,
  StandupError,
  type StandupGenerateInput,
  type StandupInstructInput,
  type StandupInstructResult,
  type StandupItem,
  type StandupLearnInput,
  type StandupLearnResult,
  type StandupSaveInput,
  type StandupState,
  type StandupStateInput,
  type StandupSummary,
  type StandupUpdateItemsInput,
} from "@t3tools/contracts";

import * as ServerConfig from "../config.ts";
import { ProjectStoreV2 } from "../orchestration-v2/ProjectStore.ts";
import { resolveClaudeHomePath } from "../provider/Drivers/ClaudeHome.ts";
import { PullRequestService } from "../pullRequest/PullRequestService.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { TextGeneration } from "../textGeneration/TextGeneration.ts";
import { TodoStore } from "../todos/TodoStore.ts";
import { listTranscriptFiles } from "../usage/usageTranscriptReader.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";

import {
  groupPromptsByWorkspace,
  isReportableWorkspace,
  parseCliPromptLine,
  type CliPrompt,
} from "./standupCliTranscripts.ts";
import {
  isStandupDay,
  parseIsoUtc,
  standupDayWindow,
  toIsoUtc,
  toStandupDay,
} from "./standupDays.ts";
import {
  buildCommitLogArgs,
  FACT_LIMITS,
  findUnsupportedClaims,
  hasStandupWork,
  renderStandupFacts,
  type StandupCommitFact,
  type StandupFacts,
  type StandupPullRequestFact,
  type StandupTodoFact,
} from "./standupFacts.ts";
import { collectStandupEdits, reconcileInstructedItems } from "./standupEdits.ts";
import { StandupStore } from "./StandupStore.ts";
import { readLatestWorkInstantMs, readThreadFacts } from "./StandupWorkQuery.ts";

/** A worktree read that has not answered by now is a repository we skip. */
const GIT_TIMEOUT_MS = 10_000;

/** Rows per host. The window filter then keeps only the day's own. */
const PULL_REQUEST_FETCH_LIMIT = 100;

export class StandupService extends Context.Service<
  StandupService,
  {
    readonly getState: (input: StandupStateInput) => Effect.Effect<StandupState, StandupError>;
    readonly generate: (input: StandupGenerateInput) => Effect.Effect<StandupSummary, StandupError>;
    readonly updateItems: (
      input: StandupUpdateItemsInput,
    ) => Effect.Effect<StandupSummary, StandupError>;
    readonly save: (input: StandupSaveInput) => Effect.Effect<StandupSummary, StandupError>;
    /** A question or an instruction about the day's items. An instruction replaces the list. */
    readonly instruct: (
      input: StandupInstructInput,
    ) => Effect.Effect<StandupInstructResult, StandupError>;
    /** The lasting rules the day's edits show. Stores nothing. */
    readonly learn: (input: StandupLearnInput) => Effect.Effect<StandupLearnResult, StandupError>;
  }
>()("t3/standup/StandupService") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const sql = yield* SqlClient.SqlClient;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const projects = yield* ProjectStoreV2;
  const pullRequests = yield* PullRequestService;
  const settingsService = yield* ServerSettingsService;
  const store = yield* StandupStore;
  const textGeneration = yield* TextGeneration;
  const todos = yield* TodoStore;

  const assertDay = (day: string) =>
    isStandupDay(day)
      ? Effect.void
      : Effect.fail(
          new StandupError({ reason: "invalidDay", detail: `Not a YYYY-MM-DD day: ${day}` }),
        );

  /** Every live project, so the collectors know which worktrees to read. Empty on failure. */
  const readProjectRoots = projects.list().pipe(
    Effect.map((rows) =>
      rows.map((row) => ({ title: row.title, workspaceRoot: row.workspaceRoot })),
    ),
    Effect.catchCause(() =>
      Effect.succeed([] as ReadonlyArray<{ title: string; workspaceRoot: string }>),
    ),
  );

  /** The git identity a worktree commits under. Empty when git has none configured. */
  const readGitIdentity = (cwd: string) =>
    Effect.forEach(["user.email", "user.name"], (key) =>
      git
        .execute({
          operation: "StandupService.readGitIdentity",
          cwd,
          args: ["config", "--get", key],
          timeoutMs: GIT_TIMEOUT_MS,
        })
        .pipe(
          Effect.map((result) => result.stdout.trim()),
          Effect.catchCause(() => Effect.succeed("")),
        ),
    ).pipe(Effect.map((values) => values.filter((value) => value.length > 0)));

  const collectCommits = Effect.fn("StandupService.collectCommits")(function* (window: {
    readonly startMs: number;
    readonly endMs: number;
  }) {
    const roots = yield* readProjectRoots;
    const perProject = yield* Effect.forEach(
      roots,
      (project) =>
        readGitIdentity(project.workspaceRoot).pipe(
          Effect.flatMap((identity) =>
            git.execute({
              operation: "StandupService.collectCommits",
              cwd: project.workspaceRoot,
              args: buildCommitLogArgs({
                identity,
                sinceIso: toIsoUtc(window.startMs),
                untilIso: toIsoUtc(window.endMs),
              }),
              timeoutMs: GIT_TIMEOUT_MS,
            }),
          ),
          Effect.map((result) =>
            result.stdout
              .split("\n")
              .map((line) => line.trim())
              .filter((line) => line.length > 0)
              .map((line): StandupCommitFact => {
                // An abbreviated sha holds no space, so the first one splits the line.
                const separator = line.indexOf(" ");
                return separator === -1
                  ? { projectTitle: project.title, sha: line, subject: "" }
                  : {
                      projectTitle: project.title,
                      sha: line.slice(0, separator),
                      subject: line.slice(separator + 1),
                    };
              }),
          ),
          // A project whose directory has moved must not fail the summary.
          Effect.catchCause(() => Effect.succeed([] as ReadonlyArray<StandupCommitFact>)),
        ),
      { concurrency: 4 },
    );
    const seen = new Set<string>();
    return perProject.flat().filter((commit) => {
      if (seen.has(commit.sha)) return false;
      seen.add(commit.sha);
      return true;
    });
  });

  /** Pull requests the user authored that moved during the window. */
  const collectPullRequests = Effect.fn("StandupService.collectPullRequests")(function* (window: {
    readonly startMs: number;
    readonly endMs: number;
  }) {
    const listed = yield* pullRequests
      .list({ state: "all", involvement: "authored", limit: PULL_REQUEST_FETCH_LIMIT })
      .pipe(Effect.catchCause(() => Effect.succeed(null)));
    if (listed === null) return [] as ReadonlyArray<StandupPullRequestFact>;
    return listed.entries
      .filter((entry) => {
        const updatedMs = parseIsoUtc(entry.updatedAt);
        return updatedMs !== null && updatedMs >= window.startMs && updatedMs < window.endMs;
      })
      .slice(0, FACT_LIMITS.pullRequests)
      .map((entry): StandupPullRequestFact => ({
        repository: entry.repository,
        number: entry.number,
        title: entry.title,
        state: entry.state,
        url: entry.url,
      }));
  });

  const collectCliSessions = Effect.fn("StandupService.collectCliSessions")(function* (window: {
    readonly startMs: number;
    readonly endMs: number;
  }) {
    const collected = yield* Effect.gen(function* () {
      const claudeHome = yield* resolveClaudeHomePath({ homePath: "" });
      const nested = path.join(claudeHome, ".claude", "projects");
      const nestedExists = yield* fileSystem
        .exists(nested)
        .pipe(Effect.catchCause(() => Effect.succeed(false)));
      const root = nestedExists ? nested : path.join(claudeHome, "projects");

      const { files } = yield* Effect.promise(() => listTranscriptFiles([root], window.startMs));
      const prompts = yield* Effect.forEach(
        files,
        (file) =>
          fileSystem.readFileString(file.path).pipe(
            Effect.map((contents) =>
              contents
                .split("\n")
                .map((line) => parseCliPromptLine(line))
                .filter((prompt): prompt is CliPrompt => prompt !== null)
                .filter(
                  (prompt) =>
                    prompt.timestampMs >= window.startMs &&
                    prompt.timestampMs < window.endMs &&
                    isReportableWorkspace({
                      cwd: prompt.cwd,
                      worktreesDir: config.worktreesDir,
                    }),
                ),
            ),
            Effect.catchCause(() => Effect.succeed([] as ReadonlyArray<CliPrompt>)),
          ),
        { concurrency: 8 },
      );
      return prompts.flat();
    }).pipe(
      Effect.provideService(Path.Path, path),
      Effect.catchCause(() => Effect.succeed([] as ReadonlyArray<CliPrompt>)),
    );

    return groupPromptsByWorkspace(collected, {
      workspaces: FACT_LIMITS.cliSessions,
      promptsPerWorkspace: FACT_LIMITS.promptsPerCliSession,
    });
  });

  const collectTodos = Effect.fn("StandupService.collectTodos")(function* (window: {
    readonly startMs: number;
    readonly endMs: number;
  }) {
    const completed = yield* todos.readCompleted.pipe(
      Effect.catchCause(() => Effect.succeed([] as ReadonlyArray<never>)),
    );
    return completed
      .flatMap((item): ReadonlyArray<StandupTodoFact> => {
        if (item.doneAt === undefined) return [];
        const doneMs = parseIsoUtc(item.doneAt);
        if (doneMs === null || doneMs < window.startMs || doneMs >= window.endMs) return [];
        return [{ text: item.text, doneAt: item.doneAt }];
      })
      .slice(0, FACT_LIMITS.todos);
  });

  const collectFacts = Effect.fn("StandupService.collectFacts")(function* (
    day: string,
    timeZone: string,
  ) {
    const window = standupDayWindow(day, timeZone);
    const [threads, commits, prs, cliSessions, todoFacts] = yield* Effect.all(
      [
        readThreadFacts(sql, window).pipe(Effect.catchCause(() => Effect.succeed([]))),
        collectCommits(window),
        collectPullRequests(window),
        collectCliSessions(window),
        collectTodos(window),
      ],
      { concurrency: 4 },
    );
    return {
      day,
      timeZone,
      threads,
      commits,
      pullRequests: prs,
      cliSessions,
      todos: todoFacts,
    } satisfies StandupFacts;
  });

  const resolveGenerationCwd = readProjectRoots.pipe(
    Effect.map((roots) => roots[0]?.workspaceRoot ?? config.stateDir),
  );

  const resolveDefaultDay = Effect.fn("StandupService.resolveDefaultDay")(
    function* (timeZone: string) {
      const nowMs = yield* Clock.currentTimeMillis;
      const startOfToday = standupDayWindow(toStandupDay(nowMs, timeZone), timeZone).startMs;
      const beforeToday = yield* readLatestWorkInstantMs(sql, startOfToday);
      if (beforeToday !== null) return toStandupDay(beforeToday, timeZone);
      const anyWork = yield* readLatestWorkInstantMs(sql, null);
      return anyWork === null ? null : toStandupDay(anyWork, timeZone);
    },
    Effect.catchCause(() => Effect.succeed(null)),
  );

  const getState: StandupService["Service"]["getState"] = Effect.fn("StandupService.getState")(
    function* (input) {
      if (input.day !== undefined) yield* assertDay(input.day);
      const defaultDay = yield* resolveDefaultDay(input.timeZone);
      const day = input.day ?? defaultDay;
      const stored = yield* store.readAll;

      if (day === null) {
        return {
          defaultDay: null,
          day: null,
          storedDays: stored.map((summary) => summary.day),
          summary: null,
          hasWork: false,
        };
      }

      const summary = stored.find((candidate) => candidate.day === day) ?? null;
      // A generated day always had work, so the collectors are only run when
      // the client is about to be offered a Generate button.
      const hasWork = summary !== null || hasStandupWork(yield* collectFacts(day, input.timeZone));

      return {
        defaultDay: defaultDay === null ? null : StandupDay.make(defaultDay),
        day: StandupDay.make(day),
        storedDays: stored.map((candidate) => candidate.day),
        summary,
        hasWork,
      };
    },
  );

  const readSettings = settingsService.getSettings.pipe(
    Effect.mapError(
      (cause) =>
        new StandupError({
          reason: "generateFailed",
          detail: "Server settings could not be read, so no model is selected.",
          cause,
        }),
    ),
  );

  const learningTexts = (settings: { dailySummaryLearnings: ReadonlyArray<{ text: string }> }) =>
    settings.dailySummaryLearnings.map((rule) => rule.text);

  const generate: StandupService["Service"]["generate"] = Effect.fn("StandupService.generate")(
    function* (input) {
      yield* assertDay(input.day);
      const facts = yield* collectFacts(input.day, input.timeZone);
      if (!hasStandupWork(facts)) {
        return yield* new StandupError({
          reason: "noWork",
          detail: `No thread, commit, session or to-do was recorded on ${input.day}.`,
        });
      }

      const previous = yield* store.read(input.day);
      const settings = yield* readSettings;

      const evidence = renderStandupFacts(facts);
      const cwd = yield* resolveGenerationCwd;
      const generated = yield* textGeneration
        .generateDailySummary({
          cwd,
          day: input.day,
          facts: evidence,
          keptItems: (previous?.items ?? [])
            .filter((item) => !item.excluded && item.source !== "manual")
            .map((item) => item.text),
          excludedItems: (previous?.items ?? [])
            .filter((item) => item.excluded)
            .map((item) => item.text),
          instructions: settings.dailySummaryInstructions,
          learnings: learningTexts(settings),
          modelSelection: settings.textGenerationModelSelection,
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new StandupError({
                reason: "generateFailed",
                detail: "The model could not write the summary.",
                cause,
              }),
          ),
        );

      // A bullet that names a repository or a pull request the evidence never
      // mentioned is invented, whatever the prompt told the model.
      const knownNames = (yield* readProjectRoots).map((project) => project.title);
      const supportedItems: Array<{ readonly text: string; readonly source: string }> = [];
      for (const item of generated.items) {
        const reasons = findUnsupportedClaims({ text: item.text, evidence, knownNames });
        if (reasons.length === 0) {
          supportedItems.push(item);
          continue;
        }
        yield* Effect.logWarning("dropped a standup item the evidence does not support", {
          day: input.day,
          text: item.text,
          reasons,
        });
      }

      // Items the user typed are theirs, so a regeneration keeps them verbatim.
      const manualItems = (previous?.items ?? []).filter((item) => item.source === "manual");
      const summary: StandupSummary = {
        day: StandupDay.make(input.day),
        timeZone: input.timeZone,
        items: [
          ...supportedItems.map((item, index): StandupItem => ({
            itemId: `${input.day}-${index}`,
            text: item.text,
            source: item.source as StandupItem["source"],
            excluded: false,
            generatedText: item.text,
          })),
          ...manualItems,
        ],
        generatedAt: toIsoUtc(yield* Clock.currentTimeMillis),
        ...(previous?.savedText !== undefined ? { savedText: previous.savedText } : {}),
        ...(previous?.savedAt !== undefined ? { savedAt: previous.savedAt } : {}),
      };
      yield* store.write(summary);
      return summary;
    },
  );

  const updateItems: StandupService["Service"]["updateItems"] = Effect.fn(
    "StandupService.updateItems",
  )(function* (input) {
    yield* assertDay(input.day);
    const previous = yield* store.read(input.day);
    const summary: StandupSummary = {
      day: StandupDay.make(input.day),
      timeZone: input.timeZone,
      items: input.items,
      generatedAt: previous?.generatedAt ?? toIsoUtc(yield* Clock.currentTimeMillis),
      ...(previous?.savedText !== undefined ? { savedText: previous.savedText } : {}),
      ...(previous?.savedAt !== undefined ? { savedAt: previous.savedAt } : {}),
    };
    yield* store.write(summary);
    return summary;
  });

  const save: StandupService["Service"]["save"] = Effect.fn("StandupService.save")(
    function* (input) {
      yield* assertDay(input.day);
      const previous = yield* store.read(input.day);
      const summary: StandupSummary = {
        day: StandupDay.make(input.day),
        timeZone: input.timeZone,
        items: previous?.items ?? [],
        generatedAt: previous?.generatedAt ?? toIsoUtc(yield* Clock.currentTimeMillis),
        savedText: input.text,
        savedAt: toIsoUtc(yield* Clock.currentTimeMillis),
      };
      yield* store.write(summary);
      return summary;
    },
  );

  const instruct: StandupService["Service"]["instruct"] = Effect.fn("StandupService.instruct")(
    function* (input) {
      yield* assertDay(input.day);
      const previous = yield* store.read(input.day);
      if (previous === null) {
        return yield* new StandupError({
          reason: "noSummary",
          detail: `No summary is stored for ${input.day}.`,
        });
      }
      const settings = yield* readSettings;
      const facts = yield* collectFacts(input.day, input.timeZone);
      const evidence = renderStandupFacts(facts);
      const cwd = yield* resolveGenerationCwd;
      const result = yield* textGeneration
        .instructDailySummary({
          cwd,
          day: input.day,
          facts: evidence,
          instructions: settings.dailySummaryInstructions,
          learnings: learningTexts(settings),
          items: previous.items,
          instruction: input.instruction,
          modelSelection: settings.textGenerationModelSelection,
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new StandupError({
                reason: "generateFailed",
                detail: "The model could not answer.",
                cause,
              }),
          ),
        );

      if (result.items === undefined) {
        return {
          reply: result.reply,
          changed: false,
          summary: previous,
          ...(result.suggestedRule !== undefined ? { suggestedRule: result.suggestedRule } : {}),
        };
      }

      // New wording gets the same guard as a generation. A row the user already
      // had is theirs and passes as it is.
      const knownNames = (yield* readProjectRoots).map((project) => project.title);
      const previousTexts = new Set(previous.items.map((item) => item.text));
      const supported: Array<(typeof result.items)[number]> = [];
      for (const row of result.items) {
        const reasons = previousTexts.has(row.text)
          ? []
          : findUnsupportedClaims({ text: row.text, evidence, knownNames });
        if (reasons.length === 0) {
          supported.push(row);
          continue;
        }
        yield* Effect.logWarning(
          "dropped an instructed standup item the evidence does not support",
          {
            day: input.day,
            text: row.text,
            reasons,
          },
        );
      }
      const stamp = yield* Clock.currentTimeMillis;
      const items = reconcileInstructedItems({
        previous: previous.items,
        instructed: supported,
        newId: (index) => `${input.day}-i${stamp}-${index}`,
      });
      const summary: StandupSummary = { ...previous, items };
      yield* store.write(summary);
      return {
        reply: result.reply,
        changed: true,
        summary,
        ...(result.suggestedRule !== undefined ? { suggestedRule: result.suggestedRule } : {}),
      };
    },
  );

  const learn: StandupService["Service"]["learn"] = Effect.fn("StandupService.learn")(
    function* (input) {
      yield* assertDay(input.day);
      const stored = yield* store.read(input.day);
      if (stored === null) {
        return yield* new StandupError({
          reason: "noSummary",
          detail: `No summary is stored for ${input.day}.`,
        });
      }
      const settings = yield* readSettings;
      const edits = collectStandupEdits(stored.items);
      const cwd = yield* resolveGenerationCwd;
      const result = yield* textGeneration
        .learnDailySummary({
          cwd,
          day: input.day,
          instructions: settings.dailySummaryInstructions,
          learnings: learningTexts(settings),
          ...edits,
          modelSelection: settings.textGenerationModelSelection,
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new StandupError({
                reason: "generateFailed",
                detail: "The model could not read the edits.",
                cause,
              }),
          ),
        );
      const known = new Set(settings.dailySummaryLearnings.map((rule) => rule.text.toLowerCase()));
      return { proposals: result.rules.filter((rule) => !known.has(rule.text.toLowerCase())) };
    },
  );

  return StandupService.of({ getState, generate, updateItems, save, instruct, learn });
});

export const layer = Layer.effect(StandupService, make);
