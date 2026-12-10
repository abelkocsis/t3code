import { createContext, useContext } from "react";
import { msg } from "gt-react";

export const BitSafeSettingsViewContext = createContext(false);
export const useBitSafeSettingsView = () => useContext(BitSafeSettingsViewContext);

/** Where each fork setting also lives, so the BitSafe page and search can point there. */
export const BITSAFE_SETTING_LOCATIONS: Readonly<
  Record<
    string,
    {
      to: "/settings/general" | "/settings/diffs" | "/settings/worktrees";
      label: string;
      hash: string;
    }
  >
> = {
  "usage-pace-weekends": {
    to: "/settings/general",
    label: msg("General"),
    hash: "usage-pace-weekends",
  },
  "composer-usage-limits-button": {
    to: "/settings/general",
    label: msg("General"),
    hash: "composer-usage-limits-button",
  },
  "sidebar-footer-items": {
    to: "/settings/general",
    label: msg("General"),
    hash: "sidebar-footer-items",
  },
  "usage-bars-fill-used": {
    to: "/settings/general",
    label: msg("General"),
    hash: "usage-bars-fill-used",
  },
  "compact-thread-rows": {
    to: "/settings/general",
    label: msg("General"),
    hash: "compact-thread-rows",
  },
  "thread-details-card": {
    to: "/settings/general",
    label: msg("General"),
    hash: "thread-details-card",
  },
  "focused-pull-request-view": {
    to: "/settings/diffs",
    label: msg("Diffs & pull requests"),
    hash: "focused-pull-request-view",
  },
  "automatic-pr-comment-assessment": {
    to: "/settings/diffs",
    label: msg("Diffs & pull requests"),
    hash: "automatic-pr-comment-assessment",
  },
  "pull-request-auto-merge": {
    to: "/settings/diffs",
    label: msg("Diffs & pull requests"),
    hash: "pull-request-auto-merge",
  },
  "daily-summary-instructions": {
    to: "/settings/general",
    label: msg("General"),
    hash: "daily-summary-instructions",
  },
  "daily-summary-learnings": {
    to: "/settings/general",
    label: msg("General"),
    hash: "daily-summary-learnings",
  },
  "factory-prompt-template": {
    to: "/settings/general",
    label: msg("General"),
    hash: "factory-prompt-template",
  },
  "review-prompt-template": {
    to: "/settings/general",
    label: msg("General"),
    hash: "review-prompt-template",
  },
  "deep-review-prompt-template": {
    to: "/settings/general",
    label: msg("General"),
    hash: "deep-review-prompt-template",
  },
  "quick-review-prompt-template": {
    to: "/settings/general",
    label: msg("General"),
    hash: "quick-review-prompt-template",
  },
  "review-auto-post": {
    to: "/settings/general",
    label: msg("General"),
    hash: "review-auto-post",
  },
  "factory-token-saving": {
    to: "/settings/general",
    label: msg("General"),
    hash: "factory-token-saving",
  },
  "factory-pull-request-opens-in-browser": {
    to: "/settings/general",
    label: msg("General"),
    hash: "factory-pull-request-opens-in-browser",
  },
  "overlay-mode": { to: "/settings/general", label: msg("General"), hash: "overlay-mode" },
  "overlay-idle-pill": {
    to: "/settings/general",
    label: msg("General"),
    hash: "overlay-idle-pill",
  },
  "quick-replies": { to: "/settings/general", label: msg("General"), hash: "quick-replies" },
  "upstream-release": { to: "/settings/general", label: msg("General"), hash: "upstream-release" },
  "factory-auto-clean-target": {
    to: "/settings/general",
    label: msg("General"),
    hash: "factory-auto-clean-target",
  },
  "factory-ignore-ci-enabled": {
    to: "/settings/general",
    label: msg("General"),
    hash: "factory-ignore-ci-enabled",
  },
  "storage-worktree-ignore-patterns": {
    to: "/settings/worktrees",
    label: msg("Worktrees"),
    hash: "storage-worktrees",
  },
};
