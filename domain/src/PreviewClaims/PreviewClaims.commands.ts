import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import {
  BranchAlreadyInitialized,
  BranchNotInitialized,
  LazySdkBoundsRejected,
  SporePreviewBranchId,
  UnsafePromotionRejected,
} from "./PreviewClaims.rejections.ts";

export class PreviewBranchOpened extends Domain.Event("PreviewBranchOpened", {
  sdkTotalPages: Schema.Int,
}) {}

export class LazySdkSymbolPaged extends Domain.Event("LazySdkSymbolPaged", {
  pagesAdded: Schema.Int,
}) {}

export class PreviewAnimationsSettled extends Domain.Event("PreviewAnimationsSettled", {}) {}

export class PreviewClaimsVerified extends Domain.Event("PreviewClaimsVerified", {
  passedCount: Schema.Int,
}) {}

export class BranchPromotedReady extends Domain.Event("BranchPromotedReady", {}) {}

export class BranchKilledByRamFreeze extends Domain.Event("BranchKilledByRamFreeze", {
  reason: Schema.String,
}) {}

export class OpenPreviewBranch extends Domain.Command("OpenPreviewBranch", {
  input: {
    branchId: SporePreviewBranchId,
    sdkTotalPages: Schema.Int,
    eagerDownload: Schema.Boolean,
  },
  events: [PreviewBranchOpened],
  rejects: [BranchAlreadyInitialized, LazySdkBoundsRejected],
}) {}

export class PageLazySdkSymbol extends Domain.Command("PageLazySdkSymbol", {
  input: {
    branchId: SporePreviewBranchId,
    pagesRequested: Schema.Int,
  },
  events: [LazySdkSymbolPaged],
  rejects: [BranchNotInitialized, LazySdkBoundsRejected],
}) {}

export class SettlePreviewAnimations extends Domain.Command("SettlePreviewAnimations", {
  input: {
    branchId: SporePreviewBranchId,
  },
  events: [PreviewAnimationsSettled],
  rejects: [BranchNotInitialized, UnsafePromotionRejected],
}) {}

export class VerifyPreviewClaims extends Domain.Command("VerifyPreviewClaims", {
  input: {
    branchId: SporePreviewBranchId,
    passedCount: Schema.Int,
    totalCount: Schema.Int,
  },
  events: [PreviewClaimsVerified],
  rejects: [BranchNotInitialized, UnsafePromotionRejected],
}) {}

export class PromoteBranchToReady extends Domain.Command("PromoteBranchToReady", {
  input: {
    branchId: SporePreviewBranchId,
  },
  events: [BranchPromotedReady],
  rejects: [BranchNotInitialized, UnsafePromotionRejected],
}) {}

export class KillBranchOnRamFreeze extends Domain.Command("KillBranchOnRamFreeze", {
  input: {
    branchId: SporePreviewBranchId,
    reason: Schema.String,
  },
  events: [BranchKilledByRamFreeze],
  rejects: [BranchNotInitialized],
}) {}
