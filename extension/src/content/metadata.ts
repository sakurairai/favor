export function findArticleCardRoot(anchor: HTMLElement): HTMLElement {
  let el: HTMLElement | null = anchor;

  for (let i = 0; i < 8 && el; i++) {
    const hasUsefulMeta =
      el.querySelector("time[datetime]") ||
      el.querySelector('img[src*="assets.st-note.com"]') ||
      el.querySelector(
        'svg[aria-label="スキ"], svg[aria-label="スキを取り消す"]'
      ) ||
      el.querySelector(
        'button[aria-label="スキ"], button[aria-label="スキを取り消す"]'
      ) ||
      el.querySelector("h1, h2, h3");

    if (hasUsefulMeta) return el;

    el = el.parentElement;
  }

  return anchor.closest("article, li, section, div") ?? anchor;
}

export function extractTitle(
  anchor: HTMLElement,
  root: ParentNode
): string | undefined {
  const heading = root.querySelector<HTMLElement>("h1, h2, h3");
  const text = heading?.textContent?.trim() || anchor.textContent?.trim();
  return text || undefined;
}

export function extractCoverImageUrl(root: ParentNode): string | undefined {
  const img = root.querySelector<HTMLImageElement>(
    'img[src*="assets.st-note.com"]'
  );
  return img?.src || undefined;
}

export function extractCreatedAt(root: ParentNode): string | undefined {
  return (
    root.querySelector("time[datetime]")?.getAttribute("datetime") || undefined
  );
}

export function extractLikedState(
  root: ParentNode = document
): boolean | undefined {
  if (root.querySelector('button[aria-label="スキを取り消す"]')) return true;
  if (root.querySelector('svg[aria-label="スキを取り消す"]')) return true;
  if (root.querySelector('button[aria-label="スキ"]')) return false;
  if (root.querySelector('svg[aria-label="スキ"]')) return false;
  return undefined;
}

export function canConfirmLikeState(root: ParentNode): boolean {
  return extractLikedState(root) !== undefined;
}

export function getArticleActionRoot(): HTMLElement | null {
  return document.querySelector(".p-article__action");
}
