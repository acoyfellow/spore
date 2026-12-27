import * as docsMod from "./docs";
import * as adminMod from "./admin";
import * as demoMod from "./demo";
import * as sketchMod from "./sketch";
import * as dropletMod from "./droplet";
import * as waveRenderMod from "./spores/stage-wave-render";
import * as homeMod from "./home";
import * as exploreMod from "./spores/stage-community";
import * as profileMod from "./spores/stage-profile";
import * as accountMod from "./spores/stage-account";
import * as repoMod from "./spores/spore-shell";
import { registerSsrLazyViews } from "./lazy-views";

registerSsrLazyViews({ docs: docsMod, admin: adminMod, demo: demoMod, sketch: sketchMod, droplet: dropletMod, waveRender: waveRenderMod, home: homeMod, explore: exploreMod, profile: profileMod, account: accountMod, repo: repoMod });
import { Effect } from "effect";
import { HtmlServer } from "effect/ui/html";
import type { ServerBootPayload, Theme } from "./app/state";
import { SporeApp, buildInitialAppProps } from "./spore-app";

export interface SporeSsrInput {
  readonly pathname: string;
  readonly search?: string;
  readonly theme?: Theme;
  readonly bootPayload?: ServerBootPayload | null;
}

export interface SporeSsrOutput {
  readonly ok: boolean;
  readonly html: string;
  readonly serializedState: string;
  readonly failures: number;
}

export async function renderSporeSsr(input: SporeSsrInput): Promise<SporeSsrOutput> {
  const { props } = buildInitialAppProps({
    pathname: input.pathname || "/",
    search: input.search || "",
    theme: input.theme === "dark" ? "dark" : "light",
    bootPayload: input.bootPayload ?? null,
  });
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(SporeApp, props, { budget: 0 })
  );
  return {
    ok: rendered.html.length > 0,
    html: rendered.html,
    serializedState: HtmlServer.serializeState(rendered.state),
    failures: rendered.failures.length,
  };
}
