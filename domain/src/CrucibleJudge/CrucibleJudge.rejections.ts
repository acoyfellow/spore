import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";

export const CrucibleJudgeId = Schema.String.pipe(Schema.brand("CrucibleJudgeId"));
export type CrucibleJudgeId = typeof CrucibleJudgeId.Type;

export class JudgeAlreadyForged extends Domain.Rejection("JudgeAlreadyForged") {}

export class JudgeNotForged extends Domain.Rejection("JudgeNotForged") {}

export class FalseGreenConeRejected extends Domain.Rejection("FalseGreenConeRejected", {
  reason: Schema.String,
}) {}

export class TaintExfilRejected extends Domain.Rejection("TaintExfilRejected", {
  reason: Schema.String,
}) {}

export class InvalidCandidateRejected extends Domain.Rejection("InvalidCandidateRejected", {
  reason: Schema.String,
}) {}
