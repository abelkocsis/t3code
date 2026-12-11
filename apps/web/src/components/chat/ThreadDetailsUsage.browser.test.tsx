import "../../index.css";

import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const settings = vi.hoisted(() => ({
  timestampFormat: "24h",
  usagePaceIncludesWeekends: true,
  usageBarsFillUsed: false,
}));

vi.mock("../../state/session", () => ({
  useEnvironmentScope: () => true,
  readEnvironmentScope: () => true,
}));
vi.mock("../../state/server", () => ({ serverEnvironment: { consumeResetCredit: null } }));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => vi.fn() }));
vi.mock("../../hooks/useSettings", () => ({
  usePrimarySettings: (select: (settings: Record<string, unknown>) => unknown) => select(settings),
}));

import { ThreadDetailsUsage } from "./ThreadDetailsUsage";

const codex = ProviderInstanceId.make("codex");

const provider: ServerProvider = {
  instanceId: codex,
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated", label: "Pro" },
  checkedAt: "2026-09-03T11:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
  usageLimits: {
    checkedAt: "2026-09-03T11:00:00.000Z",
    windows: [
      { id: "five_hour", kind: "session", label: "Session", usedPercent: 40 },
      { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 10 },
    ],
  },
} as ServerProvider;

it("a new thread shows the selected provider's limits before it has any context", async () => {
  settings.usageBarsFillUsed = false;
  await using screen = await render(
    <ThreadDetailsUsage
      environmentId={EnvironmentId.make("env-test")}
      providerInstanceId={codex}
      model={null}
      providers={[provider]}
      sources={[]}
    />,
  );
  await expect.element(screen.getByRole("link", { name: "Session: 60% left" })).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "Weekly: 90% left" })).toBeVisible();
  expect(page.getByText("Context", { exact: true }).query()).toBeNull();
});

it("rows fill with what is used when the usage bars do", async () => {
  settings.usageBarsFillUsed = true;
  await using screen = await render(
    <ThreadDetailsUsage
      environmentId={EnvironmentId.make("env-test")}
      providerInstanceId={codex}
      model={null}
      providers={[provider]}
      sources={[]}
    />,
  );
  await expect.element(screen.getByRole("link", { name: "Session: 40% used" })).toBeVisible();
  await expect.element(screen.getByText("40%", { exact: true })).toBeVisible();
});
