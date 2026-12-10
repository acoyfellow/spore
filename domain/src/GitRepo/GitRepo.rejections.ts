import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";

export const SporeGitRepoId = Schema.String.pipe(Schema.brand("SporeGitRepoId"));
export type SporeGitRepoId = typeof SporeGitRepoId.Type;

export class RepoAlreadyActive extends Domain.Rejection("RepoAlreadyActive") {}

export class RepoNotActive extends Domain.Rejection("RepoNotActive") {}

export class CorruptPackRejected extends Domain.Rejection("CorruptPackRejected", {
  reason: Schema.String,
}) {}

export class StaleRefRejected extends Domain.Rejection("StaleRefRejected", {
  expectedOid: Schema.String,
  actualOid: Schema.String,
}) {}

export class PersistentRepoCannotBeDeleted extends Domain.Rejection("PersistentRepoCannotBeDeleted", {
  reason: Schema.String,
}) {}
