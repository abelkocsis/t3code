import { create } from "zustand";

/** Pull requests picked on the Pull requests page, waiting to go to the Reviewing page. */
export const useReviewPicks = create<{
  readonly urls: ReadonlyArray<string>;
  toggle: (url: string) => void;
  clear: () => void;
}>((set) => ({
  urls: [],
  toggle: (url) =>
    set((state) => ({
      urls: state.urls.includes(url)
        ? state.urls.filter((candidate) => candidate !== url)
        : [...state.urls, url],
    })),
  clear: () => set({ urls: [] }),
}));

/** The Reviewing page starts a review per GitHub pull request link. */
export function isReviewableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "github.com" && /^\/[^/]+\/[^/]+\/pull\/\d+/.test(parsed.pathname);
  } catch {
    return false;
  }
}
