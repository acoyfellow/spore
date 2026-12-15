import fs from "node:fs";
import { Story } from "@alchemy.run/domain/Story";
import * as Verify from "@alchemy.run/domain/Verify";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { describe, expect, it } from "vitest";
import {
  ArmRamGuard,
  CleanRamScanned,
  FreezeOnRamAnomaly,
  ImmunePatchPromoted,
  PromoteImmunePatch,
  RamGuardArmed,
  RecordCleanRamScan,
  ResolveShadowForkBenign,
  RewindFrozenVm,
  ShadowForkCleared,
  ShadowForkStarted,
  StartShadowFork,
  VmFrozenWithReceipt,
  VmRewoundClean,
} from "../src/RamXray/RamXray.commands.ts";
import {
  InvalidModelBudget,
  SporeRamGuardId,
  UnverifiedImmunePatchRejected,
} from "../src/RamXray/RamXray.rejections.ts";
import { SporeRamXray, SporeRamXrayModel } from "../src/RamXray/SporeRamXray.aggregate.ts";

const NodeFsLayer = Layer.mergeAll(
  Path.layer,
  FileSystem.layerNoop({
    exists: (p) => Effect.sync(() => fs.existsSync(p)),
    readFileString: (p) => Effect.sync(() => fs.readFileSync(p, "utf8")),
    realPath: (p) => Effect.sync(() => fs.realpathSync(p)),
  })
);

const story = Story.make(SporeRamXrayModel);
const guardId = SporeRamGuardId.make("ram-xray-arena");

describe("SporeRamXray Alchemy Domain behavior model", () => {
  it("inductively proves all 9 RAM X-Ray, Bitproof, Freeze, and Immune Patch rules with Z3", async () => {
    const report = await Effect.runPromise(
      Verify.aggregate(SporeRamXray, {
        source: new URL("../src/RamXray/SporeRamXray.aggregate.ts", import.meta.url),
        require: {
          proved: [
            "ZeroTaintedEgressLeaks",
            "BitproofWithin8KbCap",
            "Int8Within43KbCap",
            "FrozenRequiresForensicAndReceipt",
            "ImmuneZeroFalsePositives",
            "CleanGenerationBoundedByCurrent",
            "ArmedNeverReturnsUnarmed",
            "ReceiptCountNeverShrinks",
            "ImmuneVersionNeverShrinks",
          ],
        },
      }).pipe(Effect.provide(NodeFsLayer))
    );
    expect(report.undone).toEqual([]);
    expect(report.rules.length).toBe(9);
    expect(report.rules.every((r) => r.standing === "proved")).toBe(true);
  }, 30_000);

  it("enforces arm -> clean scan -> shadow fork -> freeze -> rewind -> verified immune hot-patch story", async () => {
    await Effect.runPromise(
      story(
        Story.when(
          new ArmRamGuard({
            guardId,
            bitproofModelBytes: 9000,
            int8ModelBytes: 464,
            certificateVerified: true,
          })
        ),
        Story.rejected(
          new InvalidModelBudget({ reason: "model size or bitproof certificate out of bounds" })
        ),
        Story.when(
          new ArmRamGuard({
            guardId,
            bitproofModelBytes: 740,
            int8ModelBytes: 464,
            certificateVerified: true,
          })
        ),
        Story.then(
          SporeRamXray.ref(guardId),
          new RamGuardArmed({
            bitproofModelBytes: 740,
            int8ModelBytes: 464,
          })
        ),
        Story.when(new RecordCleanRamScan({ guardId })),
        Story.then(SporeRamXray.ref(guardId), new CleanRamScanned({ generation: 1 })),
        Story.when(new StartShadowFork({ guardId, anomalyMilli: 720 })),
        Story.then(SporeRamXray.ref(guardId), new ShadowForkStarted({ anomalyMilli: 720 })),
        Story.when(new ResolveShadowForkBenign({ guardId })),
        Story.then(SporeRamXray.ref(guardId), new ShadowForkCleared({})),
        Story.when(
          new FreezeOnRamAnomaly({
            guardId,
            forensicHash: "abc123forensic",
            reason: "hidden_rootkit",
            receiptSigned: true,
          })
        ),
        Story.then(
          SporeRamXray.ref(guardId),
          new VmFrozenWithReceipt({
            forensicHash: "abc123forensic",
            reason: "hidden_rootkit",
          })
        ),
        Story.when(new RewindFrozenVm({ guardId })),
        Story.then(SporeRamXray.ref(guardId), new VmRewoundClean({ targetGeneration: 1 })),
        Story.when(
          new PromoteImmunePatch({
            guardId,
            patchModelBytes: 773,
            catchRatePercent: 100,
            falsePositives: 1,
            certificateVerified: true,
          })
        ),
        Story.rejected(
          new UnverifiedImmunePatchRejected({
            reason: "immune patch requires <=8KB cert, 100% catch, 0 FP",
          })
        ),
        Story.when(
          new PromoteImmunePatch({
            guardId,
            patchModelBytes: 773,
            catchRatePercent: 100,
            falsePositives: 0,
            certificateVerified: true,
          })
        ),
        Story.then(SporeRamXray.ref(guardId), new ImmunePatchPromoted({ patchModelBytes: 773 })),
        Story.state(SporeRamXray.ref(guardId), {
          _tag: "Armed",
          vmState: "running",
          cleanGeneration: 1,
          currentGeneration: 1,
          bitproofModelBytes: 773,
          int8ModelBytes: 464,
          forensicCaptured: false,
          receiptSigned: false,
          receiptCount: 1,
          taintedEgressLeaks: 0,
          immunePatchVersion: 1,
          immuneFalsePositives: 0,
        })
      )
    );
  });
});
