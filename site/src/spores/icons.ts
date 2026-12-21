import type * as Html from "effect/ui/html/Html";

function svgBase<M>(h: Html.H<M>, cls: string, fill = "none") {
  return h.svg.attrs({
    viewBox: "0 0 24 24",
    fill,
    stroke: "currentColor",
    "stroke-width": "1.9",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    class: cls,
    "aria-hidden": "true",
  });
}

export function repoIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M10 2v7.751a.25.25 0 0 0 .407.195l2.28-1.834a.5.5 0 0 1 .627 0l2.28 1.834A.25.25 0 0 0 16 9.751V2" }),
    h.path.attrs({ "d": "M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" })
  );
}

export function starIcon<M>(h: Html.H<M>, filled: boolean, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls, filled ? "currentColor" : "none").children(
    h.path.attrs({ "d": "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z" })
  );
}

export function forkIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.circle.attrs({ "cx": "12", "cy": "18", "r": "3" }),
    h.circle.attrs({ "cx": "6", "cy": "6", "r": "3" }),
    h.circle.attrs({ "cx": "18", "cy": "6", "r": "3" }),
    h.path.attrs({ "d": "M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9" }),
    h.path.attrs({ "d": "M12 12v3" })
  );
}

export function codeIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "m18 16 4-4-4-4" }),
    h.path.attrs({ "d": "m6 8-4 4 4 4" }),
    h.path.attrs({ "d": "m14.5 4-5 16" })
  );
}

export function terminalIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "m7 11 2-2-2-2" }),
    h.path.attrs({ "d": "M11 13h4" }),
    h.rect.attrs({ "width": "18", "height": "18", "x": "3", "y": "3", "rx": "2", "ry": "2" })
  );
}

export function copyIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ "width": "14", "height": "14", "x": "8", "y": "8", "rx": "2", "ry": "2" }),
    h.path.attrs({ "d": "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" })
  );
}

export function checkIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M20 6 9 17l-5-5" })
  );
}

export function externalIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M15 3h6v6" }),
    h.path.attrs({ "d": "M10 14 21 3" }),
    h.path.attrs({ "d": "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" })
  );
}

export function fileIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" }),
    h.path.attrs({ "d": "M14 2v5a1 1 0 0 0 1 1h5" }),
    h.path.attrs({ "d": "M10 9H8" }),
    h.path.attrs({ "d": "M16 13H8" }),
    h.path.attrs({ "d": "M16 17H8" })
  );
}

export function historyIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" }),
    h.path.attrs({ "d": "M3 3v5h5" }),
    h.path.attrs({ "d": "M12 7v5l4 2" })
  );
}

export function shieldCheckIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" }),
    h.path.attrs({ "d": "m9 12 2 2 4-4" })
  );
}

export function refreshIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }),
    h.path.attrs({ "d": "M21 3v5h-5" }),
    h.path.attrs({ "d": "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }),
    h.path.attrs({ "d": "M8 16H3v5" })
  );
}

export function editIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" }),
    h.path.attrs({ "d": "m15 5 4 4" })
  );
}

export function arrowLeftIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "m12 19-7-7 7-7" }),
    h.path.attrs({ "d": "M19 12H5" })
  );
}

export function arrowRightIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M5 12h14" }),
    h.path.attrs({ "d": "m12 5 7 7-7 7" })
  );
}

export function linkIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13" }),
    h.path.attrs({ "d": "m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11" }),
    h.path.attrs({ "d": "m9 15 6-6" })
  );
}

export function chipIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M12 20v2" }),
    h.path.attrs({ "d": "M12 2v2" }),
    h.path.attrs({ "d": "M17 20v2" }),
    h.path.attrs({ "d": "M17 2v2" }),
    h.path.attrs({ "d": "M2 12h2" }),
    h.path.attrs({ "d": "M2 17h2" }),
    h.path.attrs({ "d": "M2 7h2" }),
    h.path.attrs({ "d": "M20 12h2" }),
    h.path.attrs({ "d": "M20 17h2" }),
    h.path.attrs({ "d": "M20 7h2" }),
    h.path.attrs({ "d": "M7 20v2" }),
    h.path.attrs({ "d": "M7 2v2" }),
    h.rect.attrs({ "x": "4", "y": "4", "width": "16", "height": "16", "rx": "2" }),
    h.rect.attrs({ "x": "8", "y": "8", "width": "8", "height": "8", "rx": "1" })
  );
}

export function lockIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.rect.attrs({ "width": "18", "height": "11", "x": "3", "y": "11", "rx": "2", "ry": "2" }),
    h.path.attrs({ "d": "M7 11V7a5 5 0 0 1 10 0v4" })
  );
}

export function globeIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.circle.attrs({ "cx": "12", "cy": "12", "r": "10" }),
    h.path.attrs({ "d": "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" }),
    h.path.attrs({ "d": "M2 12h20" })
  );
}

export function plusIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M5 12h14" }),
    h.path.attrs({ "d": "M12 5v14" })
  );
}

export function cloudIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9" })
  );
}

export function panelRightIcon<M>(h: Html.H<M>, cls = "w-4 h-4 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ "width": "18", "height": "18", "x": "3", "y": "3", "rx": "2" }),
    h.path.attrs({ "d": "M15 3v18" })
  );
}

export function eyeIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" }),
    h.circle.attrs({ "cx": "12", "cy": "12", "r": "3" })
  );
}

export function mapPinIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" }),
    h.circle.attrs({ "cx": "12", "cy": "10", "r": "3" })
  );
}

export function buildingIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M10 12h4" }),
    h.path.attrs({ "d": "M10 8h4" }),
    h.path.attrs({ "d": "M14 21v-3a2 2 0 0 0-4 0v3" }),
    h.path.attrs({ "d": "M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2" }),
    h.path.attrs({ "d": "M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" })
  );
}

export function calendarIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M8 2v3" }),
    h.path.attrs({ "d": "M16 2v3" }),
    h.rect.attrs({ "x": "3", "y": "3", "width": "18", "height": "18", "rx": "2" }),
    h.path.attrs({ "d": "M3 9h18" })
  );
}

export function pinIcon<M>(h: Html.H<M>, filled = false, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls, filled ? "currentColor" : "none").children(
    h.path.attrs({ "d": "M12 17v5" }),
    h.path.attrs({ "d": "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" })
  );
}

export function atSignIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0 text-[var(--sp-text-muted)]") {
  return svgBase(h, cls).children(
    h.circle.attrs({ "cx": "12", "cy": "12", "r": "4" }),
    h.path.attrs({ "d": "M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" })
  );
}

export function settingsIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" }),
    h.circle.attrs({ "cx": "12", "cy": "12", "r": "3" })
  );
}

export function splitRightIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ "width": "18", "height": "18", "x": "3", "y": "3", "rx": "2" }),
    h.path.attrs({ "d": "M15 3v18" })
  );
}

export function splitBottomIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.rect.attrs({ "width": "18", "height": "18", "x": "3", "y": "3", "rx": "2" }),
    h.path.attrs({ "d": "M3 15h18" })
  );
}

export function closeIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M18 6 6 18" }),
    h.path.attrs({ "d": "m6 6 12 12" })
  );
}

export function moreHorizontalIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.circle.attrs({ "cx": "12", "cy": "12", "r": "1" }),
    h.circle.attrs({ "cx": "19", "cy": "12", "r": "1" }),
    h.circle.attrs({ "cx": "5", "cy": "12", "r": "1" })
  );
}

export function trashIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M10 11v6" }),
    h.path.attrs({ "d": "M14 11v6" }),
    h.path.attrs({ "d": "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" }),
    h.path.attrs({ "d": "M3 6h18" }),
    h.path.attrs({ "d": "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" })
  );
}

export function chevronRightIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "m9 18 6-6-6-6" })
  );
}

export function folderIcon<M>(h: Html.H<M>, cls = "w-4 h-4 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" })
  );
}

export function folderOpenIcon<M>(h: Html.H<M>, cls = "w-4 h-4 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" })
  );
}

export function collapseFoldersIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "m7 20 5-5 5 5" }),
    h.path.attrs({ "d": "m7 4 5 5 5-5" })
  );
}

export function expandFoldersIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "m7 15 5 5 5-5" }),
    h.path.attrs({ "d": "m7 9 5-5 5 5" })
  );
}

export function gitBranchIcon<M>(h: Html.H<M>, cls = "w-3.5 h-3.5 shrink-0") {
  return svgBase(h, cls).children(
    h.path.attrs({ "d": "M15 6a9 9 0 0 0-9 9V3" }),
    h.circle.attrs({ "cx": "18", "cy": "6", "r": "3" }),
    h.circle.attrs({ "cx": "6", "cy": "18", "r": "3" })
  );
}
