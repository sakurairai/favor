import type { GetFocusModeResponse } from "../shared/messages";

const RECOMMENDED_SELECTOR =
  'aside[aria-label="こちらもおすすめ"].p-article__extraRecommendedSection';

export async function getFocusModeFromBackground(): Promise<GetFocusModeResponse> {
  try {
    const response = (await chrome.runtime.sendMessage({
      type: "GET_FOCUS_MODE",
    })) as GetFocusModeResponse | undefined;
    return response ?? { enabled: false };
  } catch {
    return { enabled: false };
  }
}

export function hideRecommendedAsideWhenAppears(): () => void {
  const hide = () => {
    document.querySelector(RECOMMENDED_SELECTOR)?.remove();
  };

  hide();

  const observer = new MutationObserver(hide);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  return () => observer.disconnect();
}
