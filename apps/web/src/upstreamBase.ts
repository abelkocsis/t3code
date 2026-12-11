/**
 * The upstream release this fork's branch sits on. `scripts/fork-update.sh` reads and rewrites
 * this line, so the base lives in one place; package.json does not track upstream's tags.
 */
export const UPSTREAM_BASE_TAG = "v0.1.13";

/** The repository the base tag comes from. */
export const UPSTREAM_REPOSITORY = "pingdotgg/t3code";
