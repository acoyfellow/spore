import type * as Html from "effect/ui/html/Html";

function svgBase<M>(h: Html.H<M>, cls: string) {
  return h.svg.attrs({
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.5",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    class: cls,
    "aria-hidden": "true",
  });
}

export function repoIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M3 2.75A1.75 1.75 0 0 1 4.75 1h8.25v12.25H4.75A1.75 1.75 0 0 0 3 15V2.75Z" }),
    h.path.attrs({ d: "M3 12.25h10" })
  );
}

export function starIcon<M>(h: Html.H<M>, filled: boolean, cls = "w-3.5 h-3.5 shrink-0") {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: filled ? "currentColor" : "none",
      stroke: "currentColor",
      "stroke-width": "1.4",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: cls,
      "aria-hidden": "true",
    })
    .children(
      h.path.attrs({
        d: "M8 1.6l1.95 3.95 4.36.63-3.15 3.08.74 4.34L8 11.55 4.1 13.6l.74-4.34-3.15-3.08 4.36-.63L8 1.6Z",
      })
    );
}

export function forkIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.circle.attrs({ cx: "4.5", cy: "3.5", r: "1.5" }),
    h.circle.attrs({ cx: "11.5", cy: "3.5", r: "1.5" }),
    h.circle.attrs({ cx: "8", cy: "12.5", r: "1.5" }),
    h.path.attrs({ d: "M4.5 5v1.25A2.25 2.25 0 0 0 6.75 8.5h2.5a2.25 2.25 0 0 0 2.25-2.25V5M8 8.5V11" })
  );
}

export function codeIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M5.25 4.5 2 8l3.25 3.5" }),
    h.path.attrs({ d: "M10.75 4.5 14 8l-3.25 3.5" }),
    h.path.attrs({ d: "M9.25 3.25 6.75 12.75" })
  );
}

export function terminalIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "1.75", y: "2.5", width: "12.5", height: "11", rx: "2" }),
    h.path.attrs({ d: "M4.75 6.25 7 8.25 4.75 10.25" }),
    h.path.attrs({ d: "M8.5 10.25h2.75" })
  );
}

export function copyIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "5.25", y: "5.25", width: "8.5", height: "8.5", rx: "1.5" }),
    h.path.attrs({ d: "M3.5 10.75h-.75a1.5 1.5 0 0 1-1.5-1.5v-6.5a1.5 1.5 0 0 1 1.5-1.5h6.5a1.5 1.5 0 0 1 1.5 1.5v.75" })
  );
}

export function checkIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(h.path.attrs({ d: "M3.25 8.5 6.5 11.75 12.75 4.5" }));
}

export function externalIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M6.5 3.25H3.75A1.5 1.5 0 0 0 2.25 4.75v7.5a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5V9.5" }),
    h.path.attrs({ d: "M9.25 2.25h4.5v4.5" }),
    h.path.attrs({ d: "M7.5 8.5 13.75 2.25" })
  );
}

export function fileIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M4 2.25h5.25L12.5 5.5v8.25a.75.75 0 0 1-.75.75H4a.75.75 0 0 1-.75-.75V3A.75.75 0 0 1 4 2.25Z" }),
    h.path.attrs({ d: "M9 2.25V5.75h3.5" })
  );
}

export function historyIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M2.75 8a5.25 5.25 0 1 0 1.55-3.73L2.5 6" }),
    h.path.attrs({ d: "M2.5 2.75V6h3.25" }),
    h.path.attrs({ d: "M8 5.25V8l2 1.25" })
  );
}

export function shieldCheckIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M8 1.75 13 3.75v3.75c0 3.25-2.1 5.6-5 6.75-2.9-1.15-5-3.5-5-6.75V3.75L8 1.75Z" }),
    h.path.attrs({ d: "M5.75 8.1 7.3 9.65 10.5 6.25" })
  );
}

export function refreshIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M13.25 8a5.25 5.25 0 0 1-9 3.7" }),
    h.path.attrs({ d: "M2.75 8a5.25 5.25 0 0 1 9-3.7" }),
    h.path.attrs({ d: "M11.75 1.75v2.75H9" }),
    h.path.attrs({ d: "M4.25 14.25V11.5H7" })
  );
}

export function editIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M11.2 2.55a1.5 1.5 0 0 1 2.12 2.12L6 12l-3 .75.75-3 7.45-7.2Z" })
  );
}

export function arrowLeftIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M12.75 8h-9.5" }),
    h.path.attrs({ d: "M7 4.25 3.25 8 7 11.75" })
  );
}

export function arrowRightIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M3.25 8h9.5" }),
    h.path.attrs({ d: "M9 4.25 12.75 8 9 11.75" })
  );
}

export function linkIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M6.5 9.5l3-3" }),
    h.path.attrs({ d: "M8.8 5.2l1.1-1.1a2.2 2.2 0 1 1 3.1 3.1l-1.1 1.1" }),
    h.path.attrs({ d: "M7.2 10.8l-1.1 1.1a2.2 2.2 0 1 1-3.1-3.1l1.1-1.1" })
  );
}

export function chipIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "4", y: "4", width: "8", height: "8", rx: "1.5" }),
    h.path.attrs({ d: "M6.5 2v2M9.5 2v2M6.5 12v2M9.5 12v2M2 6.5h2M2 9.5h2M12 6.5h2M12 9.5h2" })
  );
}

export function lockIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "3.25", y: "7", width: "9.5", height: "6.75", rx: "1.5" }),
    h.path.attrs({ d: "M5.25 7V5.25a2.75 2.75 0 0 1 5.5 0V7" })
  );
}

export function globeIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.circle.attrs({ cx: "8", cy: "8", r: "6" }),
    h.path.attrs({ d: "M2.5 8h11M8 2c1.8 1.8 2.4 3.8 2.4 6S9.8 12.2 8 14C6.2 12.2 5.6 10.2 5.6 8S6.2 3.8 8 2Z" })
  );
}

export function plusIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(h.path.attrs({ d: "M8 3.25v9.5M3.25 8h9.5" }));
}

export function cloudIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({
      d: "M4.75 12.75h7a2.75 2.75 0 0 0 .45-5.46A4 4 0 0 0 4.5 6.4a2.75 2.75 0 0 0 .25 6.35Z",
    })
  );
}

export function panelRightIcon<M>(h: Html.H<M>, cls = "w-4 h-4 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "2", y: "2.5", width: "12", height: "11", rx: "2" }),
    h.path.attrs({ d: "M10.25 2.5v11" })
  );
}

export function eyeIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M1.75 8s2.25-4 6.25-4 6.25 4 6.25 4-2.25 4-6.25 4-6.25-4-6.25-4Z" }),
    h.circle.attrs({ cx: "8", cy: "8", r: "1.75" })
  );
}

export function mapPinIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M12.5 6.75c0 3.5-4.5 7.25-4.5 7.25s-4.5-3.75-4.5-7.25a4.5 4.5 0 1 1 9 0Z" }),
    h.circle.attrs({ cx: "8", cy: "6.75", r: "1.5" })
  );
}

export function buildingIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "3", y: "2", width: "10", height: "12", rx: "1" }),
    h.path.attrs({ d: "M6 5h1M9 5h1M6 8h1M9 8h1M6.5 14v-2.5h3V14" })
  );
}

export function calendarIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "2.25", y: "3.25", width: "11.5", height: "10.5", rx: "1.5" }),
    h.path.attrs({ d: "M5.25 2v2.5M10.75 2v2.5M2.25 6.75h11.5" })
  );
}

export function pinIcon<M>(h: Html.H<M>, filled = false, cls = "w-3.5 h-3.5 shrink-0") {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: filled ? "currentColor" : "none",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      class: cls,
      "aria-hidden": "true",
    })
    .children(
      h.path.attrs({ d: "M9.8 2.2 13.8 6.2 12.2 7.8 11 7.2 8.2 10 8.8 11.8 7.5 13 5 10.5 2.2 13.8 5.5 11 3 8.5 4.2 7.2 6 7.8 8.8 5 8.2 3.8 9.8 2.2Z" })
    );
}

export function atSignIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.circle.attrs({ cx: "8", cy: "8", r: "2.5" }),
    h.path.attrs({ d: "M10.5 8v.75a1.75 1.75 0 0 0 3.5 0V8a6 6 0 1 0-2.4 4.8" })
  );
}

export function settingsIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.circle.attrs({ cx: "8", cy: "8", r: "2.1" }),
    h.path.attrs({
      d: "M6.7 1.9h2.6l.45 1.55a4.8 4.8 0 0 1 1.15.48l1.42-.76 1.84 1.84-.76 1.42c.2.36.36.75.48 1.15l1.55.45v2.6l-1.55.45a4.8 4.8 0 0 1-.48 1.15l.76 1.42-1.84 1.84-1.42-.76a4.8 4.8 0 0 1-1.15.48l-.45 1.55H6.7l-.45-1.55a4.8 4.8 0 0 1-1.15-.48l-1.42.76-1.84-1.84.76-1.42a4.8 4.8 0 0 1-.48-1.15L.57 9.3V6.7l1.55-.45c.12-.4.28-.79.48-1.15l-.76-1.42 1.84-1.84 1.42.76c.36-.2.75-.36 1.15-.48L6.7 1.9z",
    })
  );
}

export function splitRightIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "8.5", y: "2.5", width: "5.75", height: "11", rx: "1", fill: "currentColor", "fill-opacity": "0.18", stroke: "none" }),
    h.rect.attrs({ x: "1.75", y: "2.5", width: "12.5", height: "11", rx: "2" }),
    h.path.attrs({ d: "M8.5 2.5v11" })
  );
}

export function splitBottomIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ x: "1.75", y: "8.25", width: "12.5", height: "5.25", rx: "1", fill: "currentColor", "fill-opacity": "0.18", stroke: "none" }),
    h.rect.attrs({ x: "1.75", y: "2.5", width: "12.5", height: "11", rx: "2" }),
    h.path.attrs({ d: "M1.75 8.25h12.5" })
  );
}

export function closeIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(h.path.attrs({ d: "M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" }));
}

export function moreHorizontalIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return h.svg
    .attrs({
      viewBox: "0 0 16 16",
      fill: "currentColor",
      class: cls,
      "aria-hidden": "true",
    })
    .children(
      h.circle.attrs({ cx: "3.5", cy: "8", r: "1.2" }),
      h.circle.attrs({ cx: "8", cy: "8", r: "1.2" }),
      h.circle.attrs({ cx: "12.5", cy: "8", r: "1.2" })
    );
}

export function trashIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M2.75 4.25h10.5M6 4.25V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.25M4.25 4.25l.55 8.5a1 1 0 0 0 1 .95h4.4a1 1 0 0 0 1-.95l.55-8.5" })
  );
}

export function chevronRightIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(h.path.attrs({ d: "M6 3.75 10.25 8 6 12.25" }));
}

export function folderIcon<M>(h: Html.H<M>, cls = "w-4 h-4 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({
      d: "M1.75 4.25A1.5 1.5 0 0 1 3.25 2.75h3.1c.42 0 .82.18 1.1.5l.85.95h4.45a1.5 1.5 0 0 1 1.5 1.5v6.55a1.5 1.5 0 0 1-1.5 1.5h-9.5a1.5 1.5 0 0 1-1.5-1.5v-8Z",
      fill: "currentColor",
      "fill-opacity": "0.14",
    })
  );
}

export function folderOpenIcon<M>(h: Html.H<M>, cls = "w-4 h-4 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({
      d: "M1.75 12.25V4.25A1.5 1.5 0 0 1 3.25 2.75h2.9c.42 0 .82.18 1.1.5l.8.9h4.2a1.5 1.5 0 0 1 1.5 1.5v1.1",
    }),
    h.path.attrs({
      d: "M1.75 12.25 3.1 7.6A1.25 1.25 0 0 1 4.3 6.75h9.65a1 1 0 0 1 .96 1.28l-1.26 4.42a1.5 1.5 0 0 1-1.44 1.05H3.15a1.4 1.4 0 0 1-1.4-1.25Z",
      fill: "currentColor",
      "fill-opacity": "0.18",
    })
  );
}

export function collapseFoldersIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M5 3.5 8 6.25 11 3.5" }),
    h.path.attrs({ d: "M5 12.5 8 9.75 11 12.5" })
  );
}

export function expandFoldersIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ d: "M5 6 8 3.25 11 6" }),
    h.path.attrs({ d: "M5 10 8 12.75 11 10" })
  );
}

export function gitBranchIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.circle.attrs({ cx: "4.5", cy: "3.75", r: "1.6" }),
    h.circle.attrs({ cx: "4.5", cy: "12.25", r: "1.6" }),
    h.circle.attrs({ cx: "11.5", cy: "6", r: "1.6" }),
    h.path.attrs({ d: "M4.5 5.35v5.3M11.5 7.6c0 2.2-1.8 3.15-4.3 3.15H4.5" })
  );
}
