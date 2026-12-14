import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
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
} from "./PreviewClaims.commands.ts";
import {
  BranchAlreadyInitialized,
  BranchNotInitialized,
  LazySdkBoundsRejected,
  SporePreviewBranchId,
  UnsafePromotionRejected,
} from "./PreviewClaims.rejections.ts";

export const SporePreviewClaimsState = Schema.Union([
  Schema.TaggedStruct("Closed", {}),
  Schema.TaggedStruct("Open", {
    branchState: Schema.Literals(["building", "ready_for_human", "killed"]),
    animationsSettled: Schema.Boolean,
    claimsPassed: Schema.Boolean,
    ramClean: Schema.Boolean,
    ramFrozen: Schema.Boolean,
    sdkTotalPages: Schema.Int,
    sdkPagesFetched: Schema.Int,
    eagerFullDownloads: Schema.Int,
    unsafePromotions: Schema.Int,
  }),
]);
export type SporePreviewClaimsState = typeof SporePreviewClaimsState.Type;

export class SporePreviewClaims extends Domain.Aggregate("SporePreviewClaims", {
  id: SporePreviewBranchId,
  state: SporePreviewClaimsState,
  initial: { _tag: "Closed" },
  invariants: {
    ZeroUnsafePromotions: (state) => state._tag === "Closed" || state.unsafePromotions === 0,
    ReadyRequiresSettledClaimsAndCleanRam: (state) =>
      state._tag === "Closed" ||
      state.branchState !== "ready_for_human" ||
      (state.animationsSettled && state.claimsPassed && state.ramClean && !state.ramFrozen),
    FrozenRamNeverReady: (state) =>
      state._tag === "Closed" || !state.ramFrozen || state.branchState !== "ready_for_human",
    LazySdkNeverEagerOnMount: (state) => state._tag === "Closed" || state.eagerFullDownloads === 0,
    FetchedPagesBoundedByTotal: (state) =>
      state._tag === "Closed" ||
      (state.sdkPagesFetched >= 0 && state.sdkPagesFetched <= state.sdkTotalPages && state.sdkTotalPages > 0),
  },
  transitions: {
    OpenNeverReturnsClosed: ({ before, after }) => before._tag !== "Open" || after._tag === "Open",
    FetchedPagesNeverShrink: ({ before, after }) =>
      before._tag !== "Open" || after._tag !== "Open" || after.sdkPagesFetched >= before.sdkPagesFetched,
  },
  commands: [
    OpenPreviewBranch,
    PageLazySdkSymbol,
    SettlePreviewAnimations,
    VerifyPreviewClaims,
    PromoteBranchToReady,
    KillBranchOnRamFreeze,
  ],
  keyOf: (command) => command.branchId,
  decide: {
    OpenPreviewBranch: (state, command) => {
      if (state._tag !== "Closed") {
        return new BranchAlreadyInitialized();
      }
      if (command.eagerDownload || command.sdkTotalPages <= 0) {
        return new LazySdkBoundsRejected({ reason: "lazy sdk must mount without eager full download" });
      }
      return [new PreviewBranchOpened({ sdkTotalPages: command.sdkTotalPages })];
    },
    PageLazySdkSymbol: (state, command) => {
      if (state._tag !== "Open") {
        return new BranchNotInitialized();
      }
      if (
        command.pagesRequested <= 0 ||
        state.sdkPagesFetched + command.pagesRequested > state.sdkTotalPages
      ) {
        return new LazySdkBoundsRejected({ reason: "requested pages exceed lazy sdk manifest bounds" });
      }
      return [new LazySdkSymbolPaged({ pagesAdded: command.pagesRequested })];
    },
    SettlePreviewAnimations: (state) => {
      if (state._tag !== "Open") {
        return new BranchNotInitialized();
      }
      if (state.branchState === "killed") {
        return new UnsafePromotionRejected({ reason: "cannot settle killed branch" });
      }
      return [new PreviewAnimationsSettled({})];
    },
    VerifyPreviewClaims: (state, command) => {
      if (state._tag !== "Open") {
        return new BranchNotInitialized();
      }
      if (
        state.branchState !== "building" ||
        !state.animationsSettled ||
        !state.ramClean ||
        state.ramFrozen ||
        command.totalCount <= 0 ||
        command.passedCount !== command.totalCount
      ) {
        return new UnsafePromotionRejected({
          reason: "claims verification requires building state, settled animations, clean ram, and 100% pass",
        });
      }
      return [new PreviewClaimsVerified({ passedCount: command.passedCount })];
    },
    PromoteBranchToReady: (state) => {
      if (state._tag !== "Open") {
        return new BranchNotInitialized();
      }
      if (
        state.branchState !== "building" ||
        !state.animationsSettled ||
        !state.claimsPassed ||
        !state.ramClean ||
        state.ramFrozen
      ) {
        return new UnsafePromotionRejected({
          reason: "branch promotion requires settled animations, verified claims, and clean ram",
        });
      }
      return [new BranchPromotedReady({})];
    },
    KillBranchOnRamFreeze: (state, command) => {
      if (state._tag !== "Open") {
        return new BranchNotInitialized();
      }
      return [new BranchKilledByRamFreeze({ reason: command.reason })];
    },
  },
  evolve: {
    PreviewBranchOpened: (_, event) => ({
      _tag: "Open" as const,
      branchState: "building" as const,
      animationsSettled: false,
      claimsPassed: false,
      ramClean: true,
      ramFrozen: false,
      sdkTotalPages: event.sdkTotalPages,
      sdkPagesFetched: 0,
      eagerFullDownloads: 0,
      unsafePromotions: 0,
    }),
    LazySdkSymbolPaged: (state, event) =>
      state._tag === "Open"
        ? {
            ...state,
            sdkPagesFetched: state.sdkPagesFetched + event.pagesAdded,
          }
        : state,
    PreviewAnimationsSettled: (state) =>
      state._tag === "Open"
        ? {
            ...state,
            animationsSettled: true,
          }
        : state,
    PreviewClaimsVerified: (state) =>
      state._tag === "Open"
        ? {
            ...state,
            claimsPassed: true,
          }
        : state,
    BranchPromotedReady: (state) =>
      state._tag === "Open"
        ? {
            ...state,
            branchState: "ready_for_human" as const,
          }
        : state,
    BranchKilledByRamFreeze: (state) =>
      state._tag === "Open"
        ? {
            ...state,
            branchState: "killed" as const,
            ramClean: false,
            ramFrozen: true,
            claimsPassed: false,
          }
        : state,
  },
}) {}

export const SporePreviewClaimsModel = Domain.Model("SporePreviewClaimsModel", {
  aggregates: [SporePreviewClaims],
});
