import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";

export const SporeRamGuardId = Schema.String.pipe(Schema.brand("SporeRamGuardId"));
export type SporeRamGuardId = typeof SporeRamGuardId.Type;

export class GuardAlreadyArmed extends Domain.Rejection("GuardAlreadyArmed") {}

export class GuardNotArmed extends Domain.Rejection("GuardNotArmed") {}

export class InvalidModelBudget extends Domain.Rejection("InvalidModelBudget", {
  reason: Schema.String,
}) {}

export class InvalidVmTransition extends Domain.Rejection("InvalidVmTransition", {
  reason: Schema.String,
}) {}

export class UnverifiedImmunePatchRejected extends Domain.Rejection("UnverifiedImmunePatchRejected", {
  reason: Schema.String,
}) {}
