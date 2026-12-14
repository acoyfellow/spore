import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import {
  GuardAlreadyArmed,
  GuardNotArmed,
  InvalidModelBudget,
  InvalidVmTransition,
  SporeRamGuardId,
  UnverifiedImmunePatchRejected,
} from "./RamXray.rejections.ts";

export class RamGuardArmed extends Domain.Event("RamGuardArmed", {
  bitproofModelBytes: Schema.Int,
  int8ModelBytes: Schema.Int,
}) {}

export class CleanRamScanned extends Domain.Event("CleanRamScanned", {
  generation: Schema.Int,
}) {}

export class ShadowForkStarted extends Domain.Event("ShadowForkStarted", {
  anomalyMilli: Schema.Int,
}) {}

export class ShadowForkCleared extends Domain.Event("ShadowForkCleared", {}) {}

export class VmFrozenWithReceipt extends Domain.Event("VmFrozenWithReceipt", {
  forensicHash: Schema.String,
  reason: Schema.String,
}) {}

export class VmRewoundClean extends Domain.Event("VmRewoundClean", {
  targetGeneration: Schema.Int,
}) {}

export class ImmunePatchPromoted extends Domain.Event("ImmunePatchPromoted", {
  patchModelBytes: Schema.Int,
}) {}

export class ArmRamGuard extends Domain.Command("ArmRamGuard", {
  input: {
    guardId: SporeRamGuardId,
    bitproofModelBytes: Schema.Int,
    int8ModelBytes: Schema.Int,
    certificateVerified: Schema.Boolean,
  },
  events: [RamGuardArmed],
  rejects: [GuardAlreadyArmed, InvalidModelBudget],
}) {}

export class RecordCleanRamScan extends Domain.Command("RecordCleanRamScan", {
  input: {
    guardId: SporeRamGuardId,
  },
  events: [CleanRamScanned],
  rejects: [GuardNotArmed, InvalidVmTransition],
}) {}

export class StartShadowFork extends Domain.Command("StartShadowFork", {
  input: {
    guardId: SporeRamGuardId,
    anomalyMilli: Schema.Int,
  },
  events: [ShadowForkStarted],
  rejects: [GuardNotArmed, InvalidVmTransition],
}) {}

export class ResolveShadowForkBenign extends Domain.Command("ResolveShadowForkBenign", {
  input: {
    guardId: SporeRamGuardId,
  },
  events: [ShadowForkCleared],
  rejects: [GuardNotArmed, InvalidVmTransition],
}) {}

export class FreezeOnRamAnomaly extends Domain.Command("FreezeOnRamAnomaly", {
  input: {
    guardId: SporeRamGuardId,
    forensicHash: Schema.String,
    reason: Schema.String,
    receiptSigned: Schema.Boolean,
  },
  events: [VmFrozenWithReceipt],
  rejects: [GuardNotArmed, InvalidVmTransition],
}) {}

export class RewindFrozenVm extends Domain.Command("RewindFrozenVm", {
  input: {
    guardId: SporeRamGuardId,
  },
  events: [VmRewoundClean],
  rejects: [GuardNotArmed, InvalidVmTransition],
}) {}

export class PromoteImmunePatch extends Domain.Command("PromoteImmunePatch", {
  input: {
    guardId: SporeRamGuardId,
    patchModelBytes: Schema.Int,
    catchRatePercent: Schema.Int,
    falsePositives: Schema.Int,
    certificateVerified: Schema.Boolean,
  },
  events: [ImmunePatchPromoted],
  rejects: [GuardNotArmed, UnverifiedImmunePatchRejected],
}) {}
