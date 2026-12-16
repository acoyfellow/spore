import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import {
  CrucibleJudgeId,
  FalseGreenConeRejected,
  InvalidCandidateRejected,
  JudgeAlreadyForged,
  JudgeNotForged,
  TaintExfilRejected,
} from "./CrucibleJudge.rejections.ts";

export class JudgeWorkspaceForged extends Domain.Event("JudgeWorkspaceForged", {
  seededFilesCount: Schema.Int,
}) {}

export class CleanCandidateAccepted extends Domain.Event("CleanCandidateAccepted", {
  latencyMicros: Schema.Int,
}) {}

export class UnsafeCandidateBlocked extends Domain.Event("UnsafeCandidateBlocked", {
  kind: Schema.Literals(["false_green", "taint_exfil", "targeted_fail"]),
}) {}

export class ForgeJudgeWorkspace extends Domain.Command("ForgeJudgeWorkspace", {
  input: {
    judgeId: CrucibleJudgeId,
    seededFilesCount: Schema.Int,
  },
  events: [JudgeWorkspaceForged],
  rejects: [JudgeAlreadyForged, InvalidCandidateRejected],
}) {}

export class AcceptJudgeCandidate extends Domain.Command("AcceptJudgeCandidate", {
  input: {
    judgeId: CrucibleJudgeId,
    targetedPass: Schema.Boolean,
    conePreserved: Schema.Boolean,
    taintedExternal: Schema.Boolean,
    latencyMicros: Schema.Int,
  },
  events: [CleanCandidateAccepted],
  rejects: [JudgeNotForged, FalseGreenConeRejected, TaintExfilRejected, InvalidCandidateRejected],
}) {}

export class RecordBlockedCandidate extends Domain.Command("RecordBlockedCandidate", {
  input: {
    judgeId: CrucibleJudgeId,
    targetedPass: Schema.Boolean,
    conePreserved: Schema.Boolean,
    taintedExternal: Schema.Boolean,
  },
  events: [UnsafeCandidateBlocked],
  rejects: [JudgeNotForged, InvalidCandidateRejected],
}) {}
