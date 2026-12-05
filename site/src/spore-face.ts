import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import { mountSporeFace } from "../public/brand/spore-face.js";

const SporeFaceMount = Mount.make(
  "SporeFaceMount",
  {
    args: {
      reach: Schema.Number,
      alwaysAwake: Schema.Boolean,
    },
  },
  (node: HTMLElement, args) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const svg = node.querySelector<SVGSVGElement>("svg");
        if (!svg) {return () => {};}
        return mountSporeFace(svg, { reach: args.reach, alwaysAwake: args.alwaysAwake });
      }),
      (stop) => Effect.sync(stop)
    ).pipe(Effect.as(Component.noop))
);

export const sporeFace = <M>(
  h: Html.H<M>,
  opts: {
    readonly id: string;
    readonly size: number;
    readonly reach?: number;
    readonly alwaysAwake?: boolean;
    readonly className?: string;
  }
) => {
  const maskId = `sf-mask-${opts.id}`;
  return h.span
    .attr("aria-hidden", "true")
    .attr("data-spore-face", opts.id)
    .class(
      `inline-block relative shrink-0 select-none cursor-pointer text-[#15803d] dark:text-[#22c55e] ${opts.className ?? ""}`
    )
    .style({ width: `${opts.size}px`, height: `${opts.size}px` })
    .onMount(
      SporeFaceMount({
        reach: opts.reach ?? 440,
        alwaysAwake: opts.alwaysAwake ?? false,
      })
    )
    .children(
      h
        .el("svg")
        .attrs({
          viewBox: "0 0 64 64",
          width: String(opts.size),
          height: String(opts.size),
          fill: "none",
          class: "block w-full h-full overflow-visible",
        })
        .children(
          h.el("defs").children(
            h
              .el("mask")
              .attrs({ id: maskId })
              .children(
                h.el("rect").attrs({ x: "0", y: "0", width: "64", height: "64", fill: "white" }),
                h.el("circle").attrs({
                  "data-facemask": "1",
                  cx: "41.5",
                  cy: "23.5",
                  r: "19.5",
                  fill: "black",
                })
              )
          ),
          h
            .el("g")
            .attrs({ "data-face-body": "1" })
            .children(
              h.el("circle").attrs({
                cx: "32",
                cy: "32",
                r: "25",
                fill: "currentColor",
                mask: `url(#${maskId})`,
              }),
              h
                .el("g")
                .attrs({ "data-face-eyes": "1" })
                .children(
                  h.el("ellipse").attrs({
                    "data-e1": "1",
                    cx: "38.2",
                    cy: "23.8",
                    rx: "3.1",
                    ry: "3.1",
                    class: "fill-[#15803d] dark:fill-[#84ff4e]",
                  }),
                  h.el("ellipse").attrs({
                    "data-e2": "1",
                    cx: "47.4",
                    cy: "28.4",
                    rx: "2.5",
                    ry: "2.5",
                    class: "fill-[#15803d] dark:fill-[#4ade80]",
                  }),
                  h.el("ellipse").attrs({
                    "data-e3": "1",
                    cx: "45.2",
                    cy: "16.4",
                    rx: "1.5",
                    ry: "1.5",
                    class: "fill-[#0f766e] dark:fill-[#2dd4bf]",
                  })
                )
            )
        )
    );
};
