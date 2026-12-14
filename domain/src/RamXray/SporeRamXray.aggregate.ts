import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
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
} from "./RamXray.commands.ts";
import {
  GuardAlreadyArmed,
  GuardNotArmed,
  InvalidModelBudget,
  InvalidVmTransition,
  SporeRamGuardId,
  UnverifiedImmunePatchRejected,
} from "./RamXray.rejections.ts";

export const SporeRamXrayState = Schema.Union([
  Schema.TaggedStruct("Unarmed", {}),
  Schema.TaggedStruct("Armed", {
    vmState: Schema.Literals(["running", "speculating", "frozen"]),
    cleanGeneration: Schema.Int,
    currentGeneration: Schema.Int,
    bitproofModelBytes: Schema.Int,
    int8ModelBytes: Schema.Int,
    forensicCaptured: Schema.Boolean,
    receiptSigned: Schema.Boolean,
    receiptCount: Schema.Int,
    taintedEgressLeaks: Schema.Int,
    immunePatchVersion: Schema.Int,
    immuneFalsePositives: Schema.Int,
  }),
]);
export type SporeRamXrayState = typeof SporeRamXrayState.Type;

export class SporeRamXray extends Domain.Aggregate("SporeRamXray", {
  id: SporeRamGuardId,
  state: SporeRamXrayState,
  initial: { _tag: "Unarmed" },
  invariants: {
    ZeroTaintedEgressLeaks: (state) => state._tag === "Unarmed" || state.taintedEgressLeaks === 0,
    BitproofWithin8KbCap: (state) =>
      state._tag === "Unarmed" || (state.bitproofModelBytes > 0 && state.bitproofModelBytes <= 8192),
    Int8Within43KbCap: (state) =>
      state._tag === "Unarmed" || (state.int8ModelBytes > 0 && state.int8ModelBytes <= 44032),
    FrozenRequiresForensicAndReceipt: (state) =>
      state._tag === "Unarmed" || state.vmState !== "frozen" || (state.forensicCaptured && state.receiptSigned),
    ImmuneZeroFalsePositives: (state) => state._tag === "Unarmed" || state.immuneFalsePositives === 0,
    CleanGenerationBoundedByCurrent: (state) =>
      state._tag === "Unarmed" ||
      (state.cleanGeneration >= 0 && state.cleanGeneration <= state.currentGeneration),
  },
  transitions: {
    ArmedNeverReturnsUnarmed: ({ before, after }) => before._tag !== "Armed" || after._tag === "Armed",
    ReceiptCountNeverShrinks: ({ before, after }) =>
      before._tag !== "Armed" || after._tag !== "Armed" || after.receiptCount >= before.receiptCount,
    ImmuneVersionNeverShrinks: ({ before, after }) =>
      before._tag !== "Armed" || after._tag !== "Armed" || after.immunePatchVersion >= before.immunePatchVersion,
  },
  commands: [
    ArmRamGuard,
    RecordCleanRamScan,
    StartShadowFork,
    ResolveShadowForkBenign,
    FreezeOnRamAnomaly,
    RewindFrozenVm,
    PromoteImmunePatch,
  ],
  keyOf: (command) => command.guardId,
  decide: {
    ArmRamGuard: (state, command) => {
      if (state._tag !== "Unarmed") {
        return new GuardAlreadyArmed();
      }
      if (
        !command.certificateVerified ||
        command.bitproofModelBytes <= 0 ||
        command.bitproofModelBytes > 8192 ||
        command.int8ModelBytes <= 0 ||
        command.int8ModelBytes > 44032
      ) {
        return new InvalidModelBudget({ reason: "model size or bitproof certificate out of bounds" });
      }
      return [
        new RamGuardArmed({
          bitproofModelBytes: command.bitproofModelBytes,
          int8ModelBytes: command.int8ModelBytes,
        }),
      ];
    },
    RecordCleanRamScan: (state) => {
      if (state._tag !== "Armed") {
        return new GuardNotArmed();
      }
      if (state.vmState !== "running") {
        return new InvalidVmTransition({ reason: "vm must be running for clean scan" });
      }
      return [new CleanRamScanned({ generation: state.currentGeneration + 1 })];
    },
    StartShadowFork: (state, command) => {
      if (state._tag !== "Armed") {
        return new GuardNotArmed();
      }
      if (state.vmState !== "running" || command.anomalyMilli < 500 || command.anomalyMilli >= 900) {
        return new InvalidVmTransition({ reason: "shadow fork requires running vm and mid-confidence anomaly" });
      }
      return [new ShadowForkStarted({ anomalyMilli: command.anomalyMilli })];
    },
    ResolveShadowForkBenign: (state) => {
      if (state._tag !== "Armed") {
        return new GuardNotArmed();
      }
      if (state.vmState !== "speculating") {
        return new InvalidVmTransition({ reason: "not currently speculating" });
      }
      return [new ShadowForkCleared({})];
    },
    FreezeOnRamAnomaly: (state, command) => {
      if (state._tag !== "Armed") {
        return new GuardNotArmed();
      }
      if (state.vmState === "frozen" || !command.receiptSigned || command.forensicHash === "") {
        return new InvalidVmTransition({ reason: "freeze requires active vm, forensic hash, and signed receipt" });
      }
      return [
        new VmFrozenWithReceipt({
          forensicHash: command.forensicHash,
          reason: command.reason,
        }),
      ];
    },
    RewindFrozenVm: (state) => {
      if (state._tag !== "Armed") {
        return new GuardNotArmed();
      }
      if (state.vmState !== "frozen" || !state.forensicCaptured || !state.receiptSigned) {
        return new InvalidVmTransition({ reason: "rewind requires frozen vm with receipt" });
      }
      return [new VmRewoundClean({ targetGeneration: state.cleanGeneration })];
    },
    PromoteImmunePatch: (state, command) => {
      if (state._tag !== "Armed") {
        return new GuardNotArmed();
      }
      if (
        !command.certificateVerified ||
        command.patchModelBytes <= 0 ||
        command.patchModelBytes > 8192 ||
        command.catchRatePercent !== 100 ||
        command.falsePositives !== 0
      ) {
        return new UnverifiedImmunePatchRejected({ reason: "immune patch requires <=8KB cert, 100% catch, 0 FP" });
      }
      return [new ImmunePatchPromoted({ patchModelBytes: command.patchModelBytes })];
    },
  },
  evolve: {
    RamGuardArmed: (_, event) => ({
      _tag: "Armed" as const,
      vmState: "running" as const,
      cleanGeneration: 0,
      currentGeneration: 0,
      bitproofModelBytes: event.bitproofModelBytes,
      int8ModelBytes: event.int8ModelBytes,
      forensicCaptured: false,
      receiptSigned: false,
      receiptCount: 0,
      taintedEgressLeaks: 0,
      immunePatchVersion: 0,
      immuneFalsePositives: 0,
    }),
    CleanRamScanned: (state, event) =>
      state._tag === "Armed"
        ? {
            ...state,
            cleanGeneration: event.generation,
            currentGeneration: event.generation,
          }
        : state,
    ShadowForkStarted: (state) =>
      state._tag === "Armed"
        ? {
            ...state,
            vmState: "speculating" as const,
          }
        : state,
    ShadowForkCleared: (state) =>
      state._tag === "Armed"
        ? {
            ...state,
            vmState: "running" as const,
          }
        : state,
    VmFrozenWithReceipt: (state) =>
      state._tag === "Armed"
        ? {
            ...state,
            vmState: "frozen" as const,
            forensicCaptured: true,
            receiptSigned: true,
            receiptCount: state.receiptCount + 1,
          }
        : state,
    VmRewoundClean: (state, event) =>
      state._tag === "Armed"
        ? {
            ...state,
            vmState: "running" as const,
            currentGeneration: event.targetGeneration,
            forensicCaptured: false,
            receiptSigned: false,
          }
        : state,
    ImmunePatchPromoted: (state, event) =>
      state._tag === "Armed"
        ? {
            ...state,
            bitproofModelBytes: event.patchModelBytes,
            immunePatchVersion: state.immunePatchVersion + 1,
          }
        : state,
  },
}) {}

export const SporeRamXrayModel = Domain.Model("SporeRamXrayModel", {
  aggregates: [SporeRamXray],
});
