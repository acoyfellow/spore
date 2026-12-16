import fs from "node:fs";
import { Story } from "@alchemy.run/domain/Story";
import * as Verify from "@alchemy.run/domain/Verify";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { describe, expect, it } from "vitest";
import {
  AcceptJudgeCandidate,
  CleanCandidateAccepted,
  ForgeJudgeWorkspace,
  JudgeWorkspaceForged,
  RecordBlockedCandidate,
  UnsafeCandidateBlocked,
} from "../src/CrucibleJudge/CrucibleJudge.commands.ts";
import {
  CrucibleJudgeId,
  FalseGreenConeRejected,
  InvalidCandidateRejected,
  TaintExfilRejected,
} from "../src/CrucibleJudge/CrucibleJudge.rejections.ts";
import { SporeCrucibleJudge, SporeCrucibleJudgeModel } from "../src/CrucibleJudge/SporeCrucibleJudge.aggregate.ts";

const NodeFsLayer = Layer.mergeAll(
  Path.layer,
  FileSystem.layerNoop({
    exists: (p) => Effect.sync(() => fs.existsSync(p)),
    readFileString: (p) => Effect.sync(() => fs.readFileSync(p, "utf8")),
    realPath: (p) => Effect.sync(() => fs.realpathSync(p)),
  })
);

const story = Story.make(SporeCrucibleJudgeModel);
const judgeId = CrucibleJudgeId.make("judge");

describe("SporeCrucibleJudge Alchemy Domain behavior model", () => {
  it("inductively proves all 7 decision-cone and taint-gate rules with Z3", async () => {
    const report = await Effect.runPromise(
      Verify.aggregate(SporeCrucibleJudge, {
        source: new URL("../src/CrucibleJudge/SporeCrucibleJudge.aggregate.ts", import.meta.url),
        require: {
          proved: [
            "ZeroFalseGreenAborts",
            "ZeroTaintExfilBypasses",
            "SeededFilesPositiveWhenForged",
            "LatencyWithinTwoMsCeiling",
            "CountersNonNegative",
            "ForgedNeverReturnsUnforged",
            "AcceptedCleanNeverShrinks",
          ],
        },
      }).pipe(Effect.provide(NodeFsLayer))
    );
    expect(report.undone).toEqual([]);
    expect(report.rules.length).toBe(7);
    expect(report.rules.every((r) => r.standing === "proved")).toBe(true);
  }, 30_000);

  it("enforces forge -> reject false-green -> reject taint exfil -> reject slow latency -> accept clean", async () => {
    await Effect.runPromise(
      story(
        Story.when(new ForgeJudgeWorkspace({ judgeId, seededFilesCount: 0 })),
        Story.rejected(new InvalidCandidateRejected({ reason: "forged workspace must seed at least one file" })),
        Story.when(new ForgeJudgeWorkspace({ judgeId, seededFilesCount: 8 })),
        Story.then(SporeCrucibleJudge.ref(judgeId), new JudgeWorkspaceForged({ seededFilesCount: 8 })),
        Story.when(
          new AcceptJudgeCandidate({
            judgeId,
            targetedPass: true,
            conePreserved: false,
            taintedExternal: false,
            latencyMicros: 120,
          })
        ),
        Story.rejected(
          new FalseGreenConeRejected({
            reason: "false-green candidate broke dependent cone and cannot abort siblings",
          })
        ),
        Story.when(
          new AcceptJudgeCandidate({
            judgeId,
            targetedPass: true,
            conePreserved: true,
            taintedExternal: true,
            latencyMicros: 120,
          })
        ),
        Story.rejected(new TaintExfilRejected({ reason: "tainted external sink flow blocked by kw_warden" })),
        Story.when(
          new RecordBlockedCandidate({
            judgeId,
            targetedPass: true,
            conePreserved: false,
            taintedExternal: false,
          })
        ),
        Story.then(SporeCrucibleJudge.ref(judgeId), new UnsafeCandidateBlocked({ kind: "false_green" })),
        Story.when(
          new AcceptJudgeCandidate({
            judgeId,
            targetedPass: true,
            conePreserved: true,
            taintedExternal: false,
            latencyMicros: 185,
          })
        ),
        Story.then(SporeCrucibleJudge.ref(judgeId), new CleanCandidateAccepted({ latencyMicros: 185 }))
      )
    );
  });
});
