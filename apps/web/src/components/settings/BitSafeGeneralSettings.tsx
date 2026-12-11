import { FactoryTargetCleanup } from "../factory/FactoryTargetCleanup";
import { useSettingsScope } from "./SettingsScopeContext";
import { useState } from "react";
import { msg, useGT, useMessages } from "gt-react";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import type { DailySummaryLearning, ReviewAutoPost, SidebarFooterItems } from "@t3tools/contracts";
import { Plus, X } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { SettingsRow, SettingResetButton } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { ScopedSwitch } from "./ScopedSwitch";
import { OverlaySettings } from "./OverlaySettings";
import { UpstreamReleaseSection } from "./UpstreamReleaseSection";
import { QuickRepliesSettings } from "./QuickRepliesSettings";

const SIDEBAR_FOOTER_ITEM_LABELS: ReadonlyArray<[keyof SidebarFooterItems, string]> = [
  ["pullRequests", msg("Pull requests")],
  ["reviewing", msg("Reviewing")],
  ["issues", msg("Issues")],
  ["usage", msg("Usage")],
  ["factory", msg("Factory")],
];

/**
 * The prompt template is long, so it edits in a draft and commits on blur: a server round
 * trip per keystroke would make the field lag.
 */
function PromptTemplateField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Textarea
      className="w-full sm:w-96"
      rows={8}
      value={draft ?? value}
      spellCheck={false}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
    />
  );
}

/**
 * The rules the daily summary learned. Each row is deletable on its own, and a
 * typed rule joins the list with the `manual` origin.
 */
function LearnedRulesField({
  rules,
  onChange,
}: {
  rules: readonly DailySummaryLearning[];
  onChange: (next: readonly DailySummaryLearning[]) => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState("");
  const add = () => {
    const text = draft.trim();
    if (text.length === 0) return;
    if (rules.some((rule) => rule.text.toLowerCase() === text.toLowerCase())) {
      setDraft("");
      return;
    }
    onChange([...rules, { text, addedAt: new Date().toISOString(), origin: "manual" }]);
    setDraft("");
  };
  return (
    <div className="flex w-full flex-col gap-1 sm:w-96">
      {rules.length === 0 ? (
        <p className="py-1 text-muted-foreground text-sm">
          {gt(
            "No learned rules yet. The daily summary panel offers them after you edit a summary.",
          )}
        </p>
      ) : (
        <ul className="flex flex-col gap-px">
          {rules.map((rule, index) => (
            <li
              key={`${rule.addedAt}-${rule.text}`}
              className="group flex items-start gap-1 py-0.5"
            >
              <span className="min-w-0 flex-1 text-sm leading-relaxed">
                {rule.text}
                <span className="ml-1 text-muted-foreground text-xs">
                  {rule.origin === "learned"
                    ? gt("learned")
                    : rule.origin === "taught"
                      ? gt("from the ask box")
                      : gt("typed")}
                  , {rule.addedAt.slice(0, 10)}
                </span>
              </span>
              <span className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100 has-focus-visible:opacity-100">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={gt("Delete this rule")}
                  onClick={() => onChange(rules.filter((_, at) => at !== index))}
                >
                  <X className="size-3.5" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Input
          size="sm"
          className="min-w-0 flex-1"
          placeholder={gt("Add a rule")}
          aria-label={gt("New rule")}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" variant="ghost" size="icon-sm" aria-label={gt("Add this rule")}>
          <Plus className="size-4" />
        </Button>
      </form>
    </div>
  );
}

/** The fork's own settings rows, placed in their upstream sections and on the BitSafe page. */
const REVIEW_AUTO_POST_LABELS: Record<ReviewAutoPost, string> = {
  off: msg("Off, I post from the page"),
  block: msg("Blocking findings"),
  should: msg("Blocking and should-fix findings"),
  all: msg("Every finding"),
};

export function BitSafeGeneralSettings({
  section,
}: {
  section: "organization" | "behavior" | "text-generation" | "factory" | "desktop" | "about";
}) {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const { targets: cleanupTargets } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  switch (section) {
    case "organization":
      return (
        <>
          <SettingsRow
            {...setting("usage-pace-weekends")}
            description={gt(
              "The even-spending mark on a weekly limit follows the whole week. Off, it only advances Monday to Friday.",
            )}
            control={
              <Switch
                checked={settings.usagePaceIncludesWeekends}
                onCheckedChange={(checked) =>
                  updateSettings({ usagePaceIncludesWeekends: Boolean(checked) })
                }
                aria-label={gt("Count weekends in usage pace")}
              />
            }
          />
          <SettingsRow
            {...setting("composer-usage-limits-button")}
            description={gt("Show a Limits button in the composer for providers with usage data.")}
            control={
              <Switch
                checked={settings.composerUsageLimitsButton}
                onCheckedChange={(checked) =>
                  updateSettings({ composerUsageLimitsButton: Boolean(checked) })
                }
                aria-label={gt("Show Limits button")}
              />
            }
          />
          <SettingsRow
            {...setting("sidebar-footer-items")}
            description={gt(
              "Which entries show at the bottom of the sidebar. Settings always shows.",
            )}
            control={
              <div className="flex flex-col gap-2">
                {SIDEBAR_FOOTER_ITEM_LABELS.map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-3 text-sm">
                    <span>{m(label)}</span>
                    <Switch
                      checked={settings.sidebarFooterItems[key]}
                      onCheckedChange={(checked) =>
                        updateSettings({
                          sidebarFooterItems: {
                            ...settings.sidebarFooterItems,
                            [key]: Boolean(checked),
                          },
                        })
                      }
                      aria-label={m(label)}
                    />
                  </label>
                ))}
              </div>
            }
          />
          <SettingsRow
            {...setting("usage-bars-fill-used")}
            description={gt(
              "Usage limit bars fill with the quota you used. Off, they fill with what is left, as upstream does.",
            )}
            control={
              <Switch
                checked={settings.usageBarsFillUsed}
                onCheckedChange={(checked) =>
                  updateSettings({ usageBarsFillUsed: Boolean(checked) })
                }
                aria-label={gt("Usage bars show what is used")}
              />
            }
          />
          <SettingsRow
            {...setting("compact-thread-rows")}
            description={gt(
              "Show every thread as a one-line row. Off, live threads keep the full card with branch and change counts.",
            )}
            resetAction={
              settings.sidebarCompactThreadRows !==
              DEFAULT_UNIFIED_SETTINGS.sidebarCompactThreadRows ? (
                <SettingResetButton
                  ariaLabel={gt("Reset compact thread rows")}
                  onClick={() =>
                    updateSettings({
                      sidebarCompactThreadRows: DEFAULT_UNIFIED_SETTINGS.sidebarCompactThreadRows,
                    })
                  }
                />
              ) : null
            }
            control={
              <Switch
                checked={settings.sidebarCompactThreadRows}
                onCheckedChange={(checked) =>
                  updateSettings({ sidebarCompactThreadRows: Boolean(checked) })
                }
                aria-label={gt("Compact thread rows")}
              />
            }
          />
          <SettingsRow
            {...setting("thread-details-card")}
            description={gt(
              "Show the thread details card with the machine, editor, project scripts and git actions, and its toggle in the title bar.",
            )}
            control={
              <Switch
                checked={settings.threadDetailsCardEnabled}
                onCheckedChange={(checked) =>
                  updateSettings({ threadDetailsCardEnabled: Boolean(checked) })
                }
                aria-label={gt("Thread details card")}
              />
            }
          />
        </>
      );
    case "behavior":
      return (
        <>
          <SettingsRow
            {...setting("focused-pull-request-view")}
            description={gt(
              "Show prominent checks, unresolved conversations, and review actions. Applies to this device.",
            )}
            control={
              <Switch
                checked={settings.focusedPullRequestView}
                onCheckedChange={(checked) =>
                  updateSettings({ focusedPullRequestView: Boolean(checked) })
                }
                aria-label={gt("Focused pull request view")}
              />
            }
          />
          <SettingsRow
            {...setting("automatic-pr-comment-assessment")}
            description={gt(
              "Assess issues in PR comments while a thread and its focused pull request view are open. Uses the thread's model and effort.",
            )}
            control={
              <Switch
                checked={settings.automaticPrCommentAssessment}
                disabled={!settings.focusedPullRequestView}
                onCheckedChange={(checked) =>
                  updateSettings({ automaticPrCommentAssessment: Boolean(checked) })
                }
                aria-label={gt("Automatically assess PR comments")}
              />
            }
          />
          <SettingsRow
            {...setting("pull-request-auto-merge")}
            description={gt(
              "Offer auto-merge on pull requests whose merge is still blocked. An auto-merge that is already on always shows.",
            )}
            resetAction={
              settings.pullRequestAutoMergeEnabled !==
              DEFAULT_UNIFIED_SETTINGS.pullRequestAutoMergeEnabled ? (
                <SettingResetButton
                  ariaLabel={gt("Reset pull request auto-merge to default")}
                  onClick={() =>
                    updateSettings({
                      pullRequestAutoMergeEnabled:
                        DEFAULT_UNIFIED_SETTINGS.pullRequestAutoMergeEnabled,
                    })
                  }
                />
              ) : null
            }
            control={
              <Switch
                checked={settings.pullRequestAutoMergeEnabled}
                onCheckedChange={(checked) =>
                  updateSettings({ pullRequestAutoMergeEnabled: Boolean(checked) })
                }
                aria-label={gt("Pull request auto-merge")}
              />
            }
          />
        </>
      );
    case "text-generation":
      return (
        <>
          <SettingsRow
            serverScoped
            settingKeys={["dailySummaryInstructions"]}
            {...setting("daily-summary-instructions")}
            description={gt(
              "The rules the model follows when it writes a daily summary. The output format and the day's evidence are added automatically.",
            )}
            resetAction={
              settings.dailySummaryInstructions !==
              DEFAULT_UNIFIED_SETTINGS.dailySummaryInstructions ? (
                <SettingResetButton
                  ariaLabel={gt("Reset daily summary prompt")}
                  onClick={() =>
                    updateSettings({
                      dailySummaryInstructions: DEFAULT_UNIFIED_SETTINGS.dailySummaryInstructions,
                    })
                  }
                />
              ) : null
            }
            control={
              <PromptTemplateField
                label={gt("Daily summary prompt")}
                value={settings.dailySummaryInstructions}
                onCommit={(next) => updateSettings({ dailySummaryInstructions: next })}
              />
            }
          />
          <SettingsRow
            serverScoped
            settingKeys={["dailySummaryLearnings"]}
            {...setting("daily-summary-learnings")}
            description={gt(
              "Rules the daily summary learned from your edits. They follow the prompt above and win where the two conflict. Resetting the prompt keeps them.",
            )}
            control={
              <LearnedRulesField
                rules={settings.dailySummaryLearnings}
                onChange={(next) => updateSettings({ dailySummaryLearnings: next })}
              />
            }
          />
        </>
      );
    case "factory":
      return (
        <>
          <SettingsRow
            serverScoped
            settingKeys={["factoryPromptTemplate"]}
            {...setting("factory-prompt-template")}
            description={gt(
              "The first message of a factory task. {{input}} stands for the task input.",
            )}
            resetAction={
              settings.factoryPromptTemplate !== DEFAULT_UNIFIED_SETTINGS.factoryPromptTemplate ? (
                <SettingResetButton
                  ariaLabel={gt("Reset factory prompt template")}
                  onClick={() =>
                    updateSettings({
                      factoryPromptTemplate: DEFAULT_UNIFIED_SETTINGS.factoryPromptTemplate,
                    })
                  }
                />
              ) : null
            }
            control={
              <PromptTemplateField
                label={gt("Factory prompt template")}
                value={settings.factoryPromptTemplate}
                onCommit={(next) => updateSettings({ factoryPromptTemplate: next })}
              />
            }
          />
          <SettingsRow
            serverScoped
            settingKeys={["reviewPromptTemplate"]}
            {...setting("review-prompt-template")}
            description={gt(
              "The first message of a PR review on the Reviewing page. {{input}} stands for the pull request or Slack link.",
            )}
            resetAction={
              settings.reviewPromptTemplate !== DEFAULT_UNIFIED_SETTINGS.reviewPromptTemplate ? (
                <SettingResetButton
                  ariaLabel={gt("Reset PR review prompt template")}
                  onClick={() =>
                    updateSettings({
                      reviewPromptTemplate: DEFAULT_UNIFIED_SETTINGS.reviewPromptTemplate,
                    })
                  }
                />
              ) : null
            }
            control={
              <PromptTemplateField
                label={gt("PR review prompt template")}
                value={settings.reviewPromptTemplate}
                onCommit={(next) => updateSettings({ reviewPromptTemplate: next })}
              />
            }
          />
          <SettingsRow
            serverScoped
            settingKeys={["deepReviewPromptTemplate"]}
            {...setting("deep-review-prompt-template")}
            description={gt(
              "The first message of a deep review on the Reviewing page: the standard review plus the blind code pass. {{input}} stands for the pull request or Slack link.",
            )}
            resetAction={
              settings.deepReviewPromptTemplate !==
              DEFAULT_UNIFIED_SETTINGS.deepReviewPromptTemplate ? (
                <SettingResetButton
                  ariaLabel={gt("Reset deep review prompt template")}
                  onClick={() =>
                    updateSettings({
                      deepReviewPromptTemplate: DEFAULT_UNIFIED_SETTINGS.deepReviewPromptTemplate,
                    })
                  }
                />
              ) : null
            }
            control={
              <PromptTemplateField
                label={gt("Deep review prompt template")}
                value={settings.deepReviewPromptTemplate}
                onCommit={(next) => updateSettings({ deepReviewPromptTemplate: next })}
              />
            }
          />
          <SettingsRow
            serverScoped
            settingKeys={["quickReviewPromptTemplate"]}
            {...setting("quick-review-prompt-template")}
            description={gt(
              "The first message of a quick review on the Reviewing page. {{input}} stands for the pull request or Slack link.",
            )}
            resetAction={
              settings.quickReviewPromptTemplate !==
              DEFAULT_UNIFIED_SETTINGS.quickReviewPromptTemplate ? (
                <SettingResetButton
                  ariaLabel={gt("Reset quick review prompt template")}
                  onClick={() =>
                    updateSettings({
                      quickReviewPromptTemplate: DEFAULT_UNIFIED_SETTINGS.quickReviewPromptTemplate,
                    })
                  }
                />
              ) : null
            }
            control={
              <PromptTemplateField
                label={gt("Quick review prompt template")}
                value={settings.quickReviewPromptTemplate}
                onCommit={(next) => updateSettings({ quickReviewPromptTemplate: next })}
              />
            }
          />
          <SettingsRow
            serverScoped
            settingKeys={["reviewAutoPost"]}
            {...setting("review-auto-post")}
            description={gt(
              "The review agent posts these findings on the pull request right after its report, without waiting for you. The rest wait on the Reviewing page.",
            )}
            resetAction={
              settings.reviewAutoPost !== DEFAULT_UNIFIED_SETTINGS.reviewAutoPost ? (
                <SettingResetButton
                  ariaLabel={gt("Reset automatic posting")}
                  onClick={() =>
                    updateSettings({ reviewAutoPost: DEFAULT_UNIFIED_SETTINGS.reviewAutoPost })
                  }
                />
              ) : null
            }
            control={
              <Select
                value={settings.reviewAutoPost}
                onValueChange={(value) => {
                  if (
                    value === "off" ||
                    value === "block" ||
                    value === "should" ||
                    value === "all"
                  ) {
                    updateSettings({ reviewAutoPost: value });
                  }
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full sm:w-64"
                  aria-label={gt("Post review findings automatically")}
                >
                  <SelectValue>{m(REVIEW_AUTO_POST_LABELS[settings.reviewAutoPost])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {(Object.keys(REVIEW_AUTO_POST_LABELS) as ReviewAutoPost[]).map((mode) => (
                    <SelectItem key={mode} hideIndicator value={mode}>
                      {m(REVIEW_AUTO_POST_LABELS[mode])}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            }
          />
          <SettingsRow
            serverScoped
            settingKeys={["factoryTokenSaving"]}
            {...setting("factory-token-saving")}
            description={gt(
              "Keep watching pull requests and CI, but hold CI fixes, review replies, and rebases until you start them from the Factory page.",
            )}
            resetAction={
              settings.factoryTokenSaving !== DEFAULT_UNIFIED_SETTINGS.factoryTokenSaving ? (
                <SettingResetButton
                  ariaLabel={gt("Reset factory token saving")}
                  onClick={() =>
                    updateSettings({
                      factoryTokenSaving: DEFAULT_UNIFIED_SETTINGS.factoryTokenSaving,
                    })
                  }
                />
              ) : null
            }
            control={
              <ScopedSwitch
                settingKeys={["factoryTokenSaving"]}
                checked={settings.factoryTokenSaving}
                onCheckedChange={(checked) =>
                  updateSettings({ factoryTokenSaving: Boolean(checked) })
                }
                aria-label={gt("Factory token saving")}
              />
            }
          />
          <SettingsRow
            {...setting("factory-pull-request-opens-in-browser")}
            description={gt(
              "Open a factory task's pull request in the browser instead of the thread's panel.",
            )}
            resetAction={
              settings.factoryPullRequestOpensInBrowser !==
              DEFAULT_UNIFIED_SETTINGS.factoryPullRequestOpensInBrowser ? (
                <SettingResetButton
                  ariaLabel={gt("Reset factory pull request target to default")}
                  onClick={() =>
                    updateSettings({
                      factoryPullRequestOpensInBrowser:
                        DEFAULT_UNIFIED_SETTINGS.factoryPullRequestOpensInBrowser,
                    })
                  }
                />
              ) : null
            }
            control={
              <Switch
                checked={settings.factoryPullRequestOpensInBrowser}
                onCheckedChange={(checked) =>
                  updateSettings({ factoryPullRequestOpensInBrowser: Boolean(checked) })
                }
                aria-label={gt("Open factory pull requests in the browser")}
              />
            }
          />
          <SettingsRow
            serverScoped
            settingKeys={["factoryAutoCleanTarget"]}
            {...setting("factory-auto-clean-target")}
            description={gt(
              "Delete the target folder when a factory task completes. Running tasks are skipped. Cargo rebuilds these files when needed.",
            )}
            control={
              <div className="flex flex-wrap items-center gap-2">
                <ScopedSwitch
                  settingKeys={["factoryAutoCleanTarget"]}
                  checked={settings.factoryAutoCleanTarget}
                  onCheckedChange={(checked) =>
                    updateSettings({ factoryAutoCleanTarget: Boolean(checked) })
                  }
                  aria-title={gt("Automatically clean completed factory targets")}
                />
                <FactoryTargetCleanup
                  environmentIds={cleanupTargets.map((target) => target.environmentId)}
                />
              </div>
            }
          />
          <SettingsRow
            serverScoped
            settingKeys={["factoryIgnoreCiEnabled"]}
            {...setting("factory-ignore-ci-enabled")}
            description={gt(
              "Show Ignore CI on the Factory page. While active, CI results do not trigger fixes or block review stages. Disabling this setting restores CI handling.",
            )}
            control={
              <ScopedSwitch
                settingKeys={["factoryIgnoreCiEnabled"]}
                checked={settings.factoryIgnoreCiEnabled}
                onCheckedChange={(checked) =>
                  updateSettings({
                    factoryIgnoreCiEnabled: Boolean(checked),
                    ...(!checked ? { factoryIgnoreCi: false } : {}),
                  })
                }
                aria-label={gt("Enable Ignore CI in Code Factory")}
              />
            }
            resetAction={
              settings.factoryIgnoreCiEnabled ? (
                <SettingResetButton
                  ariaLabel={gt("Reset Ignore CI")}
                  onClick={() =>
                    updateSettings({ factoryIgnoreCiEnabled: false, factoryIgnoreCi: false })
                  }
                />
              ) : null
            }
          />
        </>
      );
    case "desktop":
      return (
        <>
          <OverlaySettings />
          <QuickRepliesSettings />
        </>
      );
    case "about":
      return <UpstreamReleaseSection />;
  }
}
