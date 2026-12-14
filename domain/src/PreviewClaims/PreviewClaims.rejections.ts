import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";

export const SporePreviewBranchId = Schema.String.pipe(Schema.brand("SporePreviewBranchId"));
export type SporePreviewBranchId = typeof SporePreviewBranchId.Type;

export class BranchAlreadyInitialized extends Domain.Rejection("BranchAlreadyInitialized") {}

export class BranchNotInitialized extends Domain.Rejection("BranchNotInitialized") {}

export class UnsafePromotionRejected extends Domain.Rejection("UnsafePromotionRejected", {
  reason: Schema.String,
}) {}

export class LazySdkBoundsRejected extends Domain.Rejection("LazySdkBoundsRejected", {
  reason: Schema.String,
}) {}
