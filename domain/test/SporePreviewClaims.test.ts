import fs from "node:fs";
import { Story } from "@alchemy.run/domain/Story";
import * as Verify from "@alchemy.run/domain/Verify";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { describe, expect, it } from "vitest";
import {
  BranchKilledByRamFreeze,
  BranchPromotedReady,
  KillBranchOnRamFreeze,
  LazySdkSymbolPaged,
  OpenPreviewBranch,
  PageLazySdkSymbol,
  PreviewAnimationsSettled,
  PreviewBranchOpened,
  PreviewClaimsVerified,
  PromoteBranchToReady,
  SettlePreviewAnimations,
  VerifyPreviewClaims,
} from "../src/PreviewClaims/PreviewClaims.commands.ts";
import {
  LazySdkBoundsRejected,
  SporePreviewBranchId,
  UnsafePromotionRejected,
} from "../src/PreviewClaims/PreviewClaims.rejections.ts";
import { SporePreviewClaims, SporePreviewClaimsModel } from "../src/PreviewClaims/SporePreviewClaims.aggregate.ts";

const NodeFsLayer = Layer.mergeAll(
  Path.layer,
  FileSystem.layerNoop({
    exists: (p) => Effect.sync(() => fs.existsSync(p)),
    readFileString: (p) => Effect.sync(() => fs.readFileSync(p, "utf8")),
    realPath: (p) => Effect.sync(() => fs.realpathSync(p)),
  })
);

const story = Story.make(SporePreviewClaimsModel);
const branchId = SporePreviewBranchId.make("peach-claims-demo");

describe("SporePreviewClaims Alchemy Domain behavior model", () => {
  it("inductively proves all 7 preview claims gate and 4KB lazy SDK rules with Z3", async () => {
    const report = await Effect.runPromise(
      Verify.aggregate(SporePreviewClaims, {
        source: new URL("../src/PreviewClaims/SporePreviewClaims.aggregate.ts", import.meta.url),
        require: {
          proved: [
            "ZeroUnsafePromotions",
            "ReadyRequiresSettledClaimsAndCleanRam",
            "FrozenRamNeverReady",
            "LazySdkNeverEagerOnMount",
            "FetchedPagesBoundedByTotal",
            "OpenNeverReturnsClosed",
            "FetchedPagesNeverShrink",
          ],
        },
      }).pipe(Effect.provide(NodeFsLayer))
    );
    expect(report.undone).toEqual([]);
    expect(report.rules.length).toBe(7);
    expect(report.rules.every((r) => r.standing === "proved")).toBe(true);
  }, 30_000);

  it("enforces lazy mount -> demand page -> reject unsettled promote -> settle -> verify -> promote -> ram freeze kill", async () => {
    await Effect.runPromise(
      story(
        Story.when(
          new OpenPreviewBranch({
            branchId,
            sdkTotalPages: 4096,
            eagerDownload: true,
          })
        ),
        Story.rejected(
          new LazySdkBoundsRejected({ reason: "lazy sdk must mount without eager full download" })
        ),
        Story.when(
          new OpenPreviewBranch({
            branchId,
            sdkTotalPages: 4096,
            eagerDownload: false,
          })
        ),
        Story.then(SporePreviewClaims.ref(branchId), new PreviewBranchOpened({ sdkTotalPages: 4096 })),
        Story.when(new PageLazySdkSymbol({ branchId, pagesRequested: 8 })),
        Story.then(SporePreviewClaims.ref(branchId), new LazySdkSymbolPaged({ pagesAdded: 8 })),
        Story.when(new PromoteBranchToReady({ branchId })),
        Story.rejected(
          new UnsafePromotionRejected({
            reason: "branch promotion requires settled animations, verified claims, and clean ram",
          })
        ),
        Story.when(new SettlePreviewAnimations({ branchId })),
        Story.then(SporePreviewClaims.ref(branchId), new PreviewAnimationsSettled({})),
        Story.when(new VerifyPreviewClaims({ branchId, passedCount: 7, totalCount: 7 })),
        Story.then(SporePreviewClaims.ref(branchId), new PreviewClaimsVerified({ passedCount: 7 })),
        Story.when(new PromoteBranchToReady({ branchId })),
        Story.then(SporePreviewClaims.ref(branchId), new BranchPromotedReady({})),
        Story.when(new KillBranchOnRamFreeze({ branchId, reason: "ram_bitproof_block" })),
        Story.then(
          SporePreviewClaims.ref(branchId),
          new BranchKilledByRamFreeze({ reason: "ram_bitproof_block" })
        ),
        Story.state(SporePreviewClaims.ref(branchId), {
          _tag: "Open",
          branchState: "killed",
          animationsSettled: true,
          claimsPassed: false,
          ramClean: false,
          ramFrozen: true,
          sdkTotalPages: 4096,
          sdkPagesFetched: 8,
          eagerFullDownloads: 0,
          unsafePromotions: 0,
        })
      )
    );
  });
});
