import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import {
  ExpiryAlarmRefused,
  GitPackPushed,
  GitRepoProvisioned,
  GitRepoRepacked,
  HandleExpiryAlarm,
  ProvisionGitRepo,
  PushGitPack,
  RepackGitRepo,
} from "./GitRepo.commands.ts";
import {
  CorruptPackRejected,
  RepoAlreadyActive,
  RepoNotActive,
  SporeGitRepoId,
  StaleRefRejected,
} from "./GitRepo.rejections.ts";

export const SporeGitRepoState = Schema.Union([
  Schema.TaggedStruct("Empty", {}),
  Schema.TaggedStruct("Active", {
    persistent: Schema.Boolean,
    deleted: Schema.Boolean,
    upstreamSync: Schema.Literals(["none"]),
    headOid: Schema.String,
    objectCount: Schema.Int,
    packBytes: Schema.Int,
    repackCount: Schema.Int,
    refusedExpiryAlarms: Schema.Int,
    lastRepackBeforeBytes: Schema.Int,
    lastRepackAfterBytes: Schema.Int,
  }),
]);
export type SporeGitRepoState = typeof SporeGitRepoState.Type;

export class SporeGitRepo extends Domain.Aggregate("SporeGitRepo", {
  id: SporeGitRepoId,
  state: SporeGitRepoState,
  initial: { _tag: "Empty" },
  invariants: {
    NeverDeleted: (state) => state._tag === "Empty" || state.deleted === false,
    AlwaysPersistent: (state) => state._tag === "Empty" || state.persistent === true,
    NeverSyncsUpstreamGitHub: (state) => state._tag === "Empty" || state.upstreamSync === "none",
    PositiveObjectsAndBytesWhenActive: (state) =>
      state._tag === "Empty" || (state.objectCount > 0 && state.packBytes > 0),
    RepackCountNonNegative: (state) => state._tag === "Empty" || state.repackCount >= 0,
    RefusedExpiryCountNonNegative: (state) => state._tag === "Empty" || state.refusedExpiryAlarms >= 0,
  },
  transitions: {
    ActiveRepoNeverReturnsToEmpty: ({ before, after }) => before._tag !== "Active" || after._tag === "Active",
    ObjectCountNeverShrinks: ({ before, after }) =>
      before._tag !== "Active" || after._tag !== "Active" || after.objectCount >= before.objectCount,
    RepackPreservesExactObjectCount: ({ before, after, command }) =>
      command._tag !== "RepackGitRepo" ||
      (before._tag === "Active" && after._tag === "Active" && after.objectCount === before.objectCount),
    ExpiryAlarmPreservesRepoAndHead: ({ before, after, command }) =>
      command._tag !== "HandleExpiryAlarm" ||
      (before._tag === "Active" &&
        after._tag === "Active" &&
        after.deleted === false &&
        after.headOid === before.headOid &&
        after.objectCount === before.objectCount &&
        after.packBytes === before.packBytes),
  },
  commands: [ProvisionGitRepo, PushGitPack, RepackGitRepo, HandleExpiryAlarm],
  keyOf: (command) => command.repoId,
  decide: {
    ProvisionGitRepo: (state, command) => {
      if (state._tag !== "Empty") {
        return new RepoAlreadyActive();
      }
      if (!command.strictHashVerified || command.objectCount <= 0 || command.packBytes <= 0 || command.headOid === "") {
        return new CorruptPackRejected({ reason: "invalid initial pack or hash verification failed" });
      }
      return [
        new GitRepoProvisioned({
          headOid: command.headOid,
          objectCount: command.objectCount,
          packBytes: command.packBytes,
          sourceKind: command.sourceKind,
        }),
      ];
    },
    PushGitPack: (state, command) => {
      if (state._tag !== "Active") {
        return new RepoNotActive();
      }
      if (
        !command.strictHashVerified ||
        command.addedObjects <= 0 ||
        command.newPackBytes <= 0 ||
        command.newHeadOid === ""
      ) {
        return new CorruptPackRejected({ reason: "incremental push failed strict hash verification" });
      }
      if (command.expectedOldOid !== state.headOid) {
        return new StaleRefRejected({
          expectedOid: command.expectedOldOid,
          actualOid: state.headOid,
        });
      }
      return [
        new GitPackPushed({
          previousHeadOid: state.headOid,
          headOid: command.newHeadOid,
          addedObjects: command.addedObjects,
          newPackBytes: command.newPackBytes,
        }),
      ];
    },
    RepackGitRepo: (state, command) => {
      if (state._tag !== "Active") {
        return new RepoNotActive();
      }
      if (
        !command.strictFsckPassed ||
        command.outputObjects !== state.objectCount ||
        command.outputPackBytes <= 0
      ) {
        return new CorruptPackRejected({ reason: "repack failed strict fsck or object count mismatch" });
      }
      return [
        new GitRepoRepacked({
          beforeBytes: state.packBytes,
          afterBytes: command.outputPackBytes,
          objectCount: command.outputObjects,
          tier: command.tier,
        }),
      ];
    },
    HandleExpiryAlarm: (state, command) => {
      if (state._tag !== "Active") {
        return new RepoNotActive();
      }
      return [new ExpiryAlarmRefused({ reason: command.reason })];
    },
  },
  evolve: {
    GitRepoProvisioned: (_, event) => ({
      _tag: "Active" as const,
      persistent: true,
      deleted: false,
      upstreamSync: "none" as const,
      headOid: event.headOid,
      objectCount: event.objectCount,
      packBytes: event.packBytes,
      repackCount: 0,
      refusedExpiryAlarms: 0,
      lastRepackBeforeBytes: event.packBytes,
      lastRepackAfterBytes: event.packBytes,
    }),
    GitPackPushed: (state, event) =>
      state._tag === "Active"
        ? {
            ...state,
            headOid: event.headOid,
            objectCount: state.objectCount + event.addedObjects,
            packBytes: event.newPackBytes,
          }
        : state,
    GitRepoRepacked: (state, event) =>
      state._tag === "Active"
        ? {
            ...state,
            packBytes: event.afterBytes,
            repackCount: state.repackCount + 1,
            lastRepackBeforeBytes: event.beforeBytes,
            lastRepackAfterBytes: event.afterBytes,
          }
        : state,
    ExpiryAlarmRefused: (state) =>
      state._tag === "Active"
        ? {
            ...state,
            refusedExpiryAlarms: state.refusedExpiryAlarms + 1,
          }
        : state,
  },
}) {}

export const SporeGitModel = Domain.Model("SporeGitModel", {
  aggregates: [SporeGitRepo],
});
