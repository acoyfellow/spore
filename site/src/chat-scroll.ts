import { Effect, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

const NEAR_BOTTOM_PX = 80;

export function attachStickyScroll(el: HTMLElement, thresholdPx = NEAR_BOTTOM_PX): () => void {
  let pinned = true;

  const isNearBottom = () => el.scrollHeight - el.scrollTop - el.clientHeight <= thresholdPx;

  const jumpToBottom = () => {
    el.scrollTop = el.scrollHeight;
  };

  const releasePin = () => {
    pinned = false;
  };

  const onScroll = () => {
    pinned = isNearBottom();
  };

  const onWheel = (ev: WheelEvent) => {
    if (ev.deltaY < 0) {releasePin();}
  };

  const onTouchStart = () => {
    releasePin();
  };

  const onTouchEnd = () => {
    if (!isNearBottom()) {return;}
    pinned = true;
    jumpToBottom();
  };

  const observer = new MutationObserver(() => {
    if (pinned) {jumpToBottom();}
  });

  el.setAttribute("role", "log");
  el.setAttribute("aria-live", "polite");
  el.addEventListener("scroll", onScroll, { passive: true });
  el.addEventListener("wheel", onWheel, { passive: true });
  el.addEventListener("touchstart", onTouchStart, { passive: true });
  el.addEventListener("touchend", onTouchEnd, { passive: true });
  observer.observe(el, { childList: true, subtree: true, characterData: true });
  jumpToBottom();

  return () => {
    el.removeEventListener("scroll", onScroll);
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("touchstart", onTouchStart);
    el.removeEventListener("touchend", onTouchEnd);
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
