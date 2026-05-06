export function observeUrlChange(onChange: () => void): () => void {
  let lastHref = location.href;

  const check = () => {
    if (location.href === lastHref) return;
    lastHref = location.href;
    onChange();
  };

  const rawPushState = history.pushState;
  history.pushState = function (...args: Parameters<typeof history.pushState>) {
    rawPushState.apply(this, args);
    queueMicrotask(check);
  };

  const rawReplaceState = history.replaceState;
  history.replaceState = function (
    ...args: Parameters<typeof history.replaceState>
  ) {
    rawReplaceState.apply(this, args);
    queueMicrotask(check);
  };

  window.addEventListener("popstate", check);

  let timer: number | undefined;
  const observer = new MutationObserver(() => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(check, 100);
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  return () => {
    history.pushState = rawPushState;
    history.replaceState = rawReplaceState;
    window.removeEventListener("popstate", check);
    observer.disconnect();
    if (timer) window.clearTimeout(timer);
  };
}
