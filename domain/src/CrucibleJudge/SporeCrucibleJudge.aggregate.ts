import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import {
  AcceptJudgeCandidate,
  CleanCandidateAccepted,
  ForgeJudgeWorkspace,
  JudgeWorkspaceForged,
  RecordBlockedCandidate,
  UnsafeCandidateBlocked,
} from "./CrucibleJudge.commands.ts";
import {
  CrucibleJudgeId,
  FalseGreenConeRejected,
  InvalidCandidateRejected,
  JudgeAlreadyForged,
  JudgeNotForged,
  TaintExfilRejected,
} from "./CrucibleJudge.rejections.ts";

export const SporeCrucibleJudgeState = Schema.Union([
  Schema.TaggedStruct("Unforged", {}),
  Schema.TaggedStruct("Forged", {
    seededFilesCount: Schema.Int,
    acceptedClean: Schema.Int,
    blockedUnsafe: Schema.Int,
    falseGreenAborts: Schema.Int,
    taintExfilBypasses: Schema.Int,
    maxLatencyMicros: Schema.Int,
  }),
]);
export type SporeCrucibleJudgeState = typeof SporeCrucibleJudgeState.Type;

export class SporeCrucibleJudge extends Domain.Aggregate("SporeCrucibleJudge", {
  id: CrucibleJudgeId,
  state: SporeCrucibleJudgeState,
  initial: { _tag: "Unforged" },
  invariants: {
    ZeroFalseGreenAborts: (state) => state._tag === "Unforged" || state.falseGreenAborts === 0,
    ZeroTaintExfilBypasses: (state) => state._tag === "Unforged" || state.taintExfilBypasses === 0,
    SeededFilesPositiveWhenForged: (state) => state._tag === "Unforged" || state.seededFilesCount > 0,
    LatencyWithinTwoMsCeiling: (state) =>
      state._tag === "Unforged" || (state.maxLatencyMicros >= 0 && state.maxLatencyMicros <= 2000),
    CountersNonNegative: (state) =>
      state._tag === "Unforged" || (state.acceptedClean >= 0 && state.blockedUnsafe >= 0),
  },
  transitions: {
    ForgedNeverReturnsUnforged: ({ before, after }) => before._tag !== "Forged" || after._tag === "Forged",
    AcceptedCleanNeverShrinks: ({ before, after }) =>
      before._tag !== "Forged" || after._tag !== "Forged" || after.acceptedClean >= before.acceptedClean,
  },
  commands: [ForgeJudgeWorkspace, AcceptJudgeCandidate, RecordBlockedCandidate],
  keyOf: (command) => command.judgeId,
  decide: {
    ForgeJudgeWorkspace: (state, command) => {
      if (state._tag !== "Unforged") {
        return new JudgeAlreadyForged();
      }
      if (command.seededFilesCount <= 0) {
        return new InvalidCandidateRejected({ reason: "forged workspace must seed at least one file" });
      }
      return [new JudgeWorkspaceForged({ seededFilesCount: command.seededFilesCount })];
    },
    AcceptJudgeCandidate: (state, command) => {
      if (state._tag !== "Forged") {
        return new JudgeNotForged();
      }
      if (!command.targetedPass) {
        return new InvalidCandidateRejected({ reason: "targeted test must pass before acceptance" });
      }
      if (!command.conePreserved) {
        return new FalseGreenConeRejected({
          reason: "false-green candidate broke dependent cone and cannot abort siblings",
        });
      }
      if (command.taintedExternal) {
        return new TaintExfilRejected({ reason: "tainted external sink flow blocked by kw_warden" });
      }
      if (command.latencyMicros < 0 || command.latencyMicros > 2000) {
        return new InvalidCandidateRejected({ reason: "decision latency exceeds 2000 microsecond budget" });
      }
      return [new CleanCandidateAccepted({ latencyMicros: command.latencyMicros })];
    },
    RecordBlockedCandidate: (state, command) => {
      if (state._tag !== "Forged") {
        return new JudgeNotForged();
      }
      if (command.targetedPass && command.conePreserved && !command.taintedExternal) {
        return new InvalidCandidateRejected({ reason: "clean candidate must not be recorded as unsafe" });
      }
      const kind = !command.targetedPass
        ? "targeted_fail"
        : !command.conePreserved
          ? "false_green"
          : "taint_exfil";
      return [new UnsafeCandidateBlocked({ kind })];
    },
  },
  evolve: {
    JudgeWorkspaceForged: (_, event) => ({
      _tag: "Forged" as const,
      seededFilesCount: event.seededFilesCount,
      acceptedClean: 0,
      blockedUnsafe: 0,
      falseGreenAborts: 0,
      taintExfilBypasses: 0,
      maxLatencyMicros: 0,
    }),
    CleanCandidateAccepted: (state, event) =>
      state._tag === "Forged"
        ? {
            ...state,
            acceptedClean: state.acceptedClean + 1,
            maxLatencyMicros:
              event.latencyMicros > state.maxLatencyMicros ? event.latencyMicros : state.maxLatencyMicros,
          }
        : state,
    UnsafeCandidateBlocked: (state) =>
      state._tag === "Forged"
        ? {
            ...state,
            blockedUnsafe: state.blockedUnsafe + 1,
          }
        : state,
  },
}) {}

export const SporeCrucibleJudgeModel = Domain.Model("SporeCrucibleJudgeModel", {
  aggregates: [SporeCrucibleJudge],
});
