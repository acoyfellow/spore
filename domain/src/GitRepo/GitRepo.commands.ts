import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import {
  CorruptPackRejected,
  RepoAlreadyActive,
  RepoNotActive,
  SporeGitRepoId,
  StaleRefRejected,
} from "./GitRepo.rejections.ts";

export const RepackTier = Schema.Literals(["flat", "paged", "tier3"]);
export type RepackTier = typeof RepackTier.Type;

export class GitRepoProvisioned extends Domain.Event("GitRepoProvisioned", {
  headOid: Schema.String,
  objectCount: Schema.Int,
  packBytes: Schema.Int,
  sourceKind: Schema.Literals(["push", "eject"]),
}) {}

export class GitPackPushed extends Domain.Event("GitPackPushed", {
  previousHeadOid: Schema.String,
  headOid: Schema.String,
  addedObjects: Schema.Int,
  newPackBytes: Schema.Int,
}) {}

export class GitRepoRepacked extends Domain.Event("GitRepoRepacked", {
  beforeBytes: Schema.Int,
  afterBytes: Schema.Int,
  objectCount: Schema.Int,
  tier: RepackTier,
}) {}

export class ExpiryAlarmRefused extends Domain.Event("ExpiryAlarmRefused", {
  reason: Schema.String,
}) {}

export class ProvisionGitRepo extends Domain.Command("ProvisionGitRepo", {
  input: {
    repoId: SporeGitRepoId,
    headOid: Schema.String,
    objectCount: Schema.Int,
    packBytes: Schema.Int,
    strictHashVerified: Schema.Boolean,
    sourceKind: Schema.Literals(["push", "eject"]),
  },
  events: [GitRepoProvisioned],
  rejects: [RepoAlreadyActive, CorruptPackRejected],
}) {}

export class PushGitPack extends Domain.Command("PushGitPack", {
  input: {
    repoId: SporeGitRepoId,
    expectedOldOid: Schema.String,
    newHeadOid: Schema.String,
    addedObjects: Schema.Int,
    newPackBytes: Schema.Int,
    strictHashVerified: Schema.Boolean,
  },
  events: [GitPackPushed],
  rejects: [RepoNotActive, CorruptPackRejected, StaleRefRejected],
}) {}

export class RepackGitRepo extends Domain.Command("RepackGitRepo", {
  input: {
    repoId: SporeGitRepoId,
    outputObjects: Schema.Int,
    outputPackBytes: Schema.Int,
    strictFsckPassed: Schema.Boolean,
    tier: RepackTier,
  },
  events: [GitRepoRepacked],
  rejects: [RepoNotActive, CorruptPackRejected],
}) {}

export class HandleExpiryAlarm extends Domain.Command("HandleExpiryAlarm", {
  input: {
    repoId: SporeGitRepoId,
    reason: Schema.String,
  },
  events: [ExpiryAlarmRefused],
  rejects: [RepoNotActive],
}) {}
