/**
 * Runs one query against incident.io through the incident.io connector of the Claude account
 * this instance is signed in with, the same way `ClaudeSlackReply` reaches Slack. T3 holds no
 * incident.io credentials. The run gets only the connector tools the caller names and must
 * answer in the caller's JSON shape; the caller decodes that answer.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { ClaudeSettings } from "@t3tools/contracts";
import { resolveSpawnCommand } from "@t3tools/shared/shell";

import { makeClaudeEnvironment } from "./ClaudeHome.ts";

const INCIDENT_IO_TIMEOUT_MS = 180_000;

export class ClaudeIncidentIoError extends Schema.TaggedError<ClaudeIncidentIoError>()(
  "ClaudeIncidentIoError",
  { detail: Schema.String },
) {
  override get message() {
    return this.detail;
  }
}

export interface ClaudeIncidentIoInput {
  readonly prompt: string;
  readonly allowedTools: ReadonlyArray<string>;
  readonly jsonSchema: string;
}

const ClaudeOutput = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ structured_output: Schema.Unknown }),
    Schema.Array(
      Schema.Struct({ type: Schema.String, structured_output: Schema.optionalKey(Schema.Unknown) }),
    ),
  ]),
);
const decodeClaudeOutput = Schema.decodeUnknownEffect(ClaudeOutput);

export const makeClaudeIncidentIo = Effect.fn("makeClaudeIncidentIo")(function* (
  claudeSettings: ClaudeSettings,
  environment?: NodeJS.ProcessEnv,
) {
  const commandSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const claudeEnvironment = yield* makeClaudeEnvironment(claudeSettings, environment);
  const fail = (detail: string) => new ClaudeIncidentIoError({ detail });
  const collect = <E>(stream: Stream.Stream<Uint8Array, E>) =>
    stream.pipe(
      Stream.decodeText(),
      Stream.runFold(
        () => "",
        (acc, chunk) => acc + chunk,
      ),
      Effect.mapError(() => fail("Could not read the Claude CLI output.")),
    );

  const run = Effect.fn("ClaudeIncidentIo.run")(
    function* (input: ClaudeIncidentIoInput) {
      const spawnCommand = yield* resolveSpawnCommand(
        claudeSettings.binaryPath || "claude",
        [
          "-p",
          "--output-format",
          "json",
          "--json-schema",
          input.jsonSchema,
          "--model",
          "haiku",
          "--settings",
          '{"disableAllHooks":true}',
          // No built-in tools; every MCP tool but the named ones is refused without a prompt.
          "--tools",
          "",
          "--allowedTools",
          input.allowedTools.join(","),
          "--disable-slash-commands",
          "--no-session-persistence",
          "--permission-mode",
          "dontAsk",
        ],
        { env: claudeEnvironment },
      );
      const child = yield* commandSpawner
        .spawn(
          ChildProcess.make(spawnCommand.command, spawnCommand.args, {
            env: claudeEnvironment,
            shell: spawnCommand.shell,
            stdin: { stream: Stream.encodeText(Stream.make(input.prompt)) },
          }),
        )
        .pipe(Effect.mapError(() => fail("Could not start the Claude CLI.")));
      const [stdout, stderr, exitCode] = yield* Effect.all(
        [
          collect(child.stdout),
          collect(child.stderr),
          child.exitCode.pipe(Effect.mapError(() => fail("The Claude CLI did not exit cleanly."))),
        ],
        { concurrency: "unbounded" },
      );
      if (exitCode !== 0) {
        const detail = stderr.trim() || stdout.trim();
        return yield* fail(detail ? `Claude CLI failed: ${detail}` : "Claude CLI failed.");
      }
      const output = yield* decodeClaudeOutput(stdout.trim()).pipe(
        Effect.mapError(() => fail("Claude returned an answer T3 could not read.")),
      );
      const structured =
        "structured_output" in output
          ? output.structured_output
          : output.findLast((message) => message.structured_output !== undefined)
              ?.structured_output;
      if (structured === undefined) {
        return yield* fail("Claude returned no structured answer.");
      }
      return structured;
    },
    Effect.scoped,
    Effect.timeoutOption(INCIDENT_IO_TIMEOUT_MS),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.fail(fail("The incident.io query timed out.")),
        onSome: Effect.succeed,
      }),
    ),
  );

  return run;
});
