import { Effect, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

export function attachStickyScroll(el: HTMLElement, thresholdPx = 48): () => void {
  let pinned = true;
  let rafId = 0;

  const isNearBottom = () => el.scrollHeight - el.scrollTop - el.clientHeight <= thresholdPx;

  const scrollToBottom = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (pinned) el.scrollTop = el.scrollHeight;
    });
  };

  const onScroll = () => {
    pinned = isNearBottom();
  };

  const observer = new MutationObserver(() => {
    if (pinned) scrollToBottom();
  });

  el.addEventListener("scroll", onScroll, { passive: true });
  observer.observe(el, { childList: true, subtree: true, characterData: true });
  el.scrollTop = el.scrollHeight;

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    el.removeEventListener("scroll", onScroll);
    observer.disconnect();
  };
}

export const StickyScrollMount = Mount.makeStream(
  "StickyScrollMount",
  {
    args: {
      id: Schema.String,
    },
  },
  (node: HTMLElement) =>
    Stream.callback<never>(() =>
      Effect.acquireRelease(
        Effect.sync(() => attachStickyScroll(node)),
        (stop) => Effect.sync(stop)
      ).pipe(Effect.andThen(Effect.never))
    )
);
