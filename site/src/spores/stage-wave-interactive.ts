import {afterRename} from "../app/repo-path";
import { INITIAL_CELL_STATE } from './stage-wave-initial';
import type { CellLabState } from './stage-cell';
import { INITIAL_WORKFLOW_STATE } from './stage-wave-initial';
import type { WorkflowLabState } from './stage-workflows';
import { INITIAL_MEMFS_STATE } from './stage-wave-initial';
import type { MemFsLabState } from './stage-memfs';
import { INITIAL_QUEUES_STATE } from './stage-wave-initial';
import type { QueuesLabState } from './stage-queues';
import { INITIAL_ICEBERG_STATE } from './stage-wave-initial';
import type { IcebergLabState } from './stage-iceberg';
import { INITIAL_MAILFS_STATE } from './stage-wave-initial';
import type { MailFsLabState } from './stage-mailfs';
import { INITIAL_AIGW_STATE } from './stage-wave-initial';
import type { AiGwLabState } from './stage-aigw';
import { INITIAL_GROVE_STATE } from './stage-wave-initial';
import type { GroveLabState } from './stage-grove';
import { INITIAL_IFC_VERIFY_STATE } from './stage-wave-initial';
import type { IfcVerifyState } from './stage-ifc-verify';
import { INITIAL_OFFLINE_STATE } from './stage-wave-initial';
import type { OfflineLabState } from './stage-offline';
import { INITIAL_CFFS_STATE } from './stage-wave-initial';
import type { CfFsLabState } from './stage-cffs';
import { INITIAL_MARIOVM_STATE, MARIOVM_PRESETS } from './stage-wave-initial';
import type { MarioVmLabState } from './stage-mariovm';
import { INITIAL_TIER10_STATE } from './stage-wave-initial';
import type { Tier10LabState } from './stage-tier10';
import { INITIAL_THREE_LABS_STATE } from './stage-wave-initial';
import type { ThreeLabId, ThreeLabsState } from './stage-three-labs';
import {
  INITIAL_MARIONETTE_STATE,
  CIRCUIT_SCENARIOS,
  POLICY_ATTACK_PRESETS,
} from './stage-marionette';
import type { MarionetteLabId, MarionetteLabState, PolicyProbeState } from './stage-marionette';
import { INITIAL_COMMUNITY_STATE } from './stage-wave-initial';
import type { CommunityFeedState, CommunitySort, ExploreScope, FeedBoxItem } from './stage-community';
import type { LabCategoryId } from '../labs-catalog';
import { INITIAL_PROFILE_STATE } from './stage-wave-initial';
import type {
  ProfileBoxItem,
  ProfilePageState,
  PublicProfileData,
} from './stage-profile';
import { INITIAL_ACCOUNT_DELETE_STATE } from './stage-wave-initial';
import type { AccountDeleteCounts, AccountDeleteReceipt, AccountDeleteState } from './stage-account';
import { INITIAL_REPO_STATE } from './stage-repo';
import type { RepoBrowserState, RepoBrowserTab, RepoFileEntry, RepoHistoryStep, RepoImprintCitation } from './stage-repo';

export interface BoxDrawerTraceEntry {
  readonly ts?: string;
  readonly kind?: string;
  readonly detail?: string;
  readonly bitboardHex?: string;
  readonly ok?: boolean;
  readonly ms?: number;
}

export interface BoxRailRelease {
  readonly id: number;
  readonly commitOid?: string;
  readonly status?: string;
  readonly receiptHash?: string;
  readonly createdAt?: string;
  readonly probeStatus?: number;
}

export interface BoxRailState {
  readonly loading: boolean;
  readonly live: BoxRailRelease | null;
  readonly releases: ReadonlyArray<BoxRailRelease>;
  readonly notice: string | null;
  readonly error: string | null;
}

export interface BoxDoOsState {
  readonly busy: string | null;
  readonly vfsText: string | null;
  readonly aiText: string | null;
  readonly memText: string | null;
  readonly overlayText: string | null;
  readonly error: string | null;
}

export const INITIAL_BOX_RAIL_STATE: BoxRailState = {
  loading: false,
  live: null,
  releases: [],
  notice: null,
  error: null,
};

export const INITIAL_BOX_DOOS_STATE: BoxDoOsState = {
  busy: null,
  vfsText: null,
  aiText: null,
  memText: null,
  overlayText: null,
  error: null,
};

export interface WaveHubState {
  readonly cell: CellLabState;
  readonly workflows: WorkflowLabState;
  readonly memfs: MemFsLabState;
  readonly queues: QueuesLabState;
  readonly iceberg: IcebergLabState;
  readonly mailfs: MailFsLabState;
  readonly aigw: AiGwLabState;
  readonly grove: GroveLabState;
  readonly ifcverify: IfcVerifyState;
  readonly offline: OfflineLabState;
  readonly cffs: CfFsLabState;
  readonly mariovm: MarioVmLabState;
  readonly tier10: Tier10LabState;
  readonly three: ThreeLabsState;
  readonly marionette: MarionetteLabState;
  readonly community: CommunityFeedState;
  readonly profile: ProfilePageState;
  readonly accountDelete: AccountDeleteState;
  readonly boxTraces: ReadonlyArray<BoxDrawerTraceEntry>;
  readonly boxTracesLoading: boolean;
  readonly boxLoopFrozen: boolean;
  readonly boxLoopReason: string | null;
  readonly boxRail: BoxRailState;
  readonly boxDoOs: BoxDoOsState;
  readonly repo: RepoBrowserState;
}

export const INITIAL_WAVE_HUB_STATE: WaveHubState = {
  cell: INITIAL_CELL_STATE,
  workflows: INITIAL_WORKFLOW_STATE,
  memfs: INITIAL_MEMFS_STATE,
  queues: INITIAL_QUEUES_STATE,
  iceberg: INITIAL_ICEBERG_STATE,
  mailfs: INITIAL_MAILFS_STATE,
  aigw: INITIAL_AIGW_STATE,
  grove: INITIAL_GROVE_STATE,
  ifcverify: INITIAL_IFC_VERIFY_STATE,
  offline: INITIAL_OFFLINE_STATE,
  cffs: INITIAL_CFFS_STATE,
  mariovm: INITIAL_MARIOVM_STATE,
  tier10: INITIAL_TIER10_STATE,
  three: INITIAL_THREE_LABS_STATE,
  marionette: INITIAL_MARIONETTE_STATE,
  community: INITIAL_COMMUNITY_STATE,
  profile: INITIAL_PROFILE_STATE,
  accountDelete: INITIAL_ACCOUNT_DELETE_STATE,
  boxTraces: [],
  boxTracesLoading: false,
  boxLoopFrozen: false,
  boxLoopReason: null,
  boxRail: INITIAL_BOX_RAIL_STATE,
  boxDoOs: INITIAL_BOX_DOOS_STATE,
  repo: INITIAL_REPO_STATE,
};


export function applyWaveFieldChange(st: WaveHubState, field: string, value: string): WaveHubState {
  switch (field) {
    case "cell.workerName":
      return { ...st, cell: { ...st.cell, workerName: value } };
    case "cell.accountId":
      return { ...st, cell: { ...st.cell, accountId: value } };
    case "cell.cellUrl":
      return { ...st, cell: { ...st.cell, cellUrl: value } };
    case "cell.toggleBinding": {
      if (value === "durable_objects") {return st;}
      const has = st.cell.enabledBindings.includes(value);
      const next = has
        ? st.cell.enabledBindings.filter((x) => x !== value)
        : [...st.cell.enabledBindings, value];
      return { ...st, cell: { ...st.cell, enabledBindings: next } };
    }
    case "memfs.query":
      return { ...st, memfs: { ...st.memfs, query: value } };
    case "memfs.docTitle":
      return { ...st, memfs: { ...st.memfs, docTitle: value } };
    case "memfs.docBody":
      return { ...st, memfs: { ...st.memfs, docBody: value } };
    case "offline.cmd":
      return { ...st, offline: { ...st.offline, cmd: value } };
    case "cffs.query":
      return { ...st, cffs: { ...st.cffs, query: value } };
    case "mariovm.dsl":
      return { ...st, mariovm: { ...st.mariovm, dsl: value } };
    case "mariovm.gas": {
      const n = Number.parseInt(value, 10);
      return { ...st, mariovm: { ...st.mariovm, gasLimit: Number.isFinite(n) && n > 0 ? n : 64 } };
    }
    case "mariovm.preset": {
      const found = MARIOVM_PRESETS.find((x) => x.id === value);
      return found ? { ...st, mariovm: { ...st.mariovm, dsl: found.dsl, gasLimit: found.gas } } : st;
    }
    case "tier10.heistPayload":
      return { ...st, tier10: { ...st.tier10, heistPayload: value } };
    case "tier10.talktoMessage":
      return { ...st, tier10: { ...st.tier10, talktoMessage: value } };
    case "tier10.killAtStep":
      return { ...st, tier10: { ...st.tier10, killAtStep: value } };
    case "tier10.castBatch":
      return { ...st, tier10: { ...st.tier10, castBatch: value } };
    case "three.kernelCmd":
      return { ...st, three: { ...st.three, kernelCmd: value } };
    case "three.gravityB":
      return { ...st, three: { ...st.three, gravityB: value } };
    case "three.splatPreset":
      return { ...st, three: { ...st.three, splatPreset: value, splatCode: "" } };
    case "three.splatCode":
      return { ...st, three: { ...st.three, splatCode: value } };
    case "three.swarmSelectedBox":
      return { ...st, three: { ...st.three, swarmSelectedBox: value } };
    case "community.query":
      return { ...st, community: { ...st.community, query: value } };
    case "community.sort":
      return { ...st, community: { ...st.community, sort: value as CommunitySort } };
    case "community.scope":
      return { ...st, community: { ...st.community, scope: value as ExploreScope } };
    case "community.category":
      return { ...st, community: { ...st.community, category: value as LabCategoryId } };
    case "community.copiedBox":
      return { ...st, community: { ...st.community, copiedBox: value } };
    case "profile.tab":
      return {
        ...st,
        profile: {
          ...st.profile,
          tab: value === "repositories" ? "repositories" : value === "starred" ? "starred" : "overview",
        },
      };
    case "profile.visFilter":
      return {
        ...st,
        profile: {
          ...st.profile,
          visibilityFilter: value === "public" ? "public" : value === "private" ? "private" : "all",
        },
      };
    case "profile.sort":
      return {
        ...st,
        profile: {
          ...st.profile,
          sort: value === "name" ? "name" : value === "stars" ? "stars" : "updated",
        },
      };
    case "profile.previewPublic":
      return {
        ...st,
        profile: {
          ...st.profile,
          previewPublic: value === "1",
          editing: value === "1" ? false : st.profile.editing,
          copiedLink: false,
        },
      };
    case "profile.copiedLink":
      return { ...st, profile: { ...st.profile, copiedLink: value === "1" } };
    case "profile.editing": {
      const opening = value === "1";
      const cur = st.profile.profile;
      return {
        ...st,
        profile: {
          ...st.profile,
          editing: opening,
          error: null,
          savedNotice: null,
          editHandle: opening ? (cur?.handle ?? st.profile.editHandle) : st.profile.editHandle,
          editDisplayName: opening ? (cur?.displayName ?? st.profile.editDisplayName) : st.profile.editDisplayName,
          editBio: opening ? (cur?.bio ?? st.profile.editBio) : st.profile.editBio,
          editCompany: opening ? (cur?.company ?? st.profile.editCompany) : st.profile.editCompany,
          editLocation: opening ? (cur?.location ?? st.profile.editLocation) : st.profile.editLocation,
          editWebsite: opening ? (cur?.website ?? st.profile.editWebsite) : st.profile.editWebsite,
          editGithub: opening ? (cur?.github ?? st.profile.editGithub) : st.profile.editGithub,
          editXHandle: opening ? (cur?.xHandle ?? st.profile.editXHandle) : st.profile.editXHandle,
          editCellUrl: opening ? (cur?.cellUrl ?? st.profile.editCellUrl) : st.profile.editCellUrl,
        },
      };
    }
    case "profile.query":
      return { ...st, profile: { ...st.profile, query: value } };
    case "profile.handle":
      return { ...st, profile: { ...st.profile, editHandle: value } };
    case "profile.bio":
      return { ...st, profile: { ...st.profile, editBio: value } };
    case "profile.displayName":
      return { ...st, profile: { ...st.profile, editDisplayName: value } };
    case "profile.company":
      return { ...st, profile: { ...st.profile, editCompany: value } };
    case "profile.location":
      return { ...st, profile: { ...st.profile, editLocation: value } };
    case "profile.website":
      return { ...st, profile: { ...st.profile, editWebsite: value } };
    case "profile.github":
      return { ...st, profile: { ...st.profile, editGithub: value } };
    case "profile.xHandle":
      return { ...st, profile: { ...st.profile, editXHandle: value } };
    case "profile.cellUrl":
      return { ...st, profile: { ...st.profile, editCellUrl: value } };
    case "accountDelete.close":
      return {
        ...st,
        accountDelete: {
          ...INITIAL_ACCOUNT_DELETE_STATE,
          receipt: st.accountDelete.receipt,
        },
      };
    case "accountDelete.ack":
      return {
        ...st,
        accountDelete: {
          ...st.accountDelete,
          acknowledged: value === "1",
          error: null,
        },
      };
    case "accountDelete.phrase":
      return {
        ...st,
        accountDelete: {
          ...st.accountDelete,
          typedPhrase: value,
          error: null,
        },
      };
    case "repo.tab":
      return { ...st, repo: { ...st.repo, tab: value as RepoBrowserTab, notice: null, error: null } };
    case "repo.toggleEdit":
      return {
        ...st,
        repo: {
          ...st.repo,
          editing: !st.repo.editing,
          draftContent: !st.repo.editing ? st.repo.fileContent ?? "" : st.repo.draftContent,
          notice: null,
          error: null,
        },
      };
    case "repo.draft":
      return { ...st, repo: { ...st.repo, draftContent: value } };
    case "repo.newFilePath":
      return { ...st, repo: { ...st.repo, newFilePath: value } };
    case "repo.askQuestion":
      return { ...st, repo: { ...st.repo, askQuestion: value } };
    case "repo.copiedClone":
      return { ...st, repo: { ...st.repo, copiedClone: true } };
    case "marionette.circuitTicks":
      return { ...st, marionette: { ...st.marionette, circuitTicks: value } };
    case "marionette.circuitForkTick":
      return { ...st, marionette: { ...st.marionette, circuitForkTick: value } };
    case "marionette.circuitInjectFault":
      return { ...st, marionette: { ...st.marionette, circuitInjectFault: value === "1" } };
    case "marionette.divergenceMode":
      return {
        ...st,
        marionette: { ...st.marionette, divergenceMode: value === "kwtel" ? "kwtel" : "circuit" },
      };
    case "marionette.divergenceScenario":
      return {
        ...st,
        marionette: {
          ...st.marionette,
          divergenceScenario: value === "broken-fix" || value === "no-repro" ? value : "grounded-fix",
        },
      };
    default: {
      if (field.startsWith("marionette.probe.")) {
        const key = field.slice("marionette.probe.".length) as keyof PolicyProbeState;
        return {
          ...st,
          marionette: {
            ...st.marionette,
            policyProbe: { ...st.marionette.policyProbe, [key]: value === "1" ? 1 : 0 },
          },
        };
      }
      return st;
    }
  }
}

export function markWaveBusy(st: WaveHubState, action: string, arg: string): WaveHubState {
  switch (action) {
    case "cell.plan":
    case "cell.connect":
    case "cell.disconnect":
    case "cell.load":
      return { ...st, cell: { ...st.cell, busy: true, error: null, notice: null } };
    case "workflows.start":
    case "workflows.approve":
    case "workflows.reject":
      return { ...st, workflows: { ...st.workflows, running: true, error: null } };
    case "memfs.search":
    case "memfs.upsert":
      return { ...st, memfs: { ...st.memfs, running: true, error: null } };
    case "queues.demo":
    case "queues.replay":
      return { ...st, queues: { ...st.queues, running: true, error: null } };
    case "iceberg.run":
      return { ...st, iceberg: { ...st.iceberg, running: true, error: null } };
    case "mailfs.run":
      return { ...st, mailfs: { ...st.mailfs, running: true, error: null } };
    case "aigw.run":
      return { ...st, aigw: { ...st.aigw, running: true, error: null } };
    case "grove.run":
      return { ...st, grove: { ...st.grove, running: "grove", error: null } };
    case "grove.det":
      return { ...st, grove: { ...st.grove, running: "det", error: null } };
    case "grove.qjs":
      return { ...st, grove: { ...st.grove, running: "qjs", error: null } };
    case "ifc.dual":
    case "ifc.apk":
      return { ...st, ifcverify: { ...st.ifcverify, running: true, error: null } };
    case "offline.run":
      return { ...st, offline: { ...st.offline, syncMessage: null } };
    case "offline.sync":
      return { ...st, offline: { ...st.offline, syncing: true, syncMessage: null } };
    case "cffs.run":
      return { ...st, cffs: { ...st.cffs, running: true, error: null } };
    case "mariovm.run":
      return { ...st, mariovm: { ...st.mariovm, running: true, error: null } };
    case "tier10.run":
      return { ...st, tier10: { ...st.tier10, running: arg, error: null } };
    case "three.run": {
      const sep = arg.indexOf("::");
      const labId = (sep === -1 ? arg : arg.slice(0, sep)) as ThreeLabId;
      const payloadArg = sep === -1 ? "" : arg.slice(sep + 2);
      let nextThree = { ...st.three, running: labId, error: null };
      if (labId === "universes" && payloadArg) {
        nextThree = { ...nextThree, gravityB: payloadArg };
      }
      if (labId === "splat" && payloadArg.startsWith("preset:")) {
        const presetId = payloadArg.slice(7);
        nextThree = { ...nextThree, splatPreset: presetId, splatCode: "" };
      }
      return { ...st, three: nextThree };
    }
    case "marionette.run": {
      const sep = arg.indexOf("::");
      const lab = (sep === -1 ? arg : arg.slice(0, sep)) as MarionetteLabId;
      const extra = sep === -1 ? "" : arg.slice(sep + 2);
      let nextM = { ...st.marionette, running: lab, error: null };
      if (lab === "circuit" && extra.startsWith("scenario:")) {
        const scId = extra.slice("scenario:".length);
        const found = CIRCUIT_SCENARIOS.find((s) => s.id === scId);
        if (found) {
          nextM = {
            ...nextM,
            circuitScenario: found.id,
            circuitTicks: String(found.ticks),
            circuitForkTick: String(found.forkAtTick),
            circuitInjectFault: found.injectFault,
          };
        }
      } else if (lab === "policy-circuit" && extra.startsWith("preset:")) {
        const presetId = extra.slice("preset:".length);
        const found = POLICY_ATTACK_PRESETS.find((p) => p.id === presetId);
        if (found) {
          nextM = { ...nextM, policyPreset: found.id, policyProbe: found.probe };
        }
      } else if (lab === "divergence" && extra.includes(":")) {
        const [m, s] = extra.split(":");
        nextM = {
          ...nextM,
          divergenceMode: m === "circuit" ? "circuit" : "kwtel",
          divergenceScenario: s === "broken-fix" || s === "no-repro" ? s : "grounded-fix",
        };
      }
      return { ...st, marionette: nextM };
    }
    case "community.load":
      return { ...st, community: { ...st.community, loading: true, error: null } };
    case "community.fork": {
      const [source] = arg.split("\0");
      return { ...st, community: { ...st.community, forkingBox: source || arg, error: null } };
    }
    case "profile.load":
      return {
        ...st,
        profile: {
          ...INITIAL_PROFILE_STATE,
          tab:st.profile.tab, query:st.profile.query, sort:st.profile.sort, visibilityFilter:st.profile.visibilityFilter,
          loading: true,
          handle: arg || st.profile.handle,
          previewPublic: false,
          copiedLink: false,
          error: null,
          savedNotice: null,
        },
      };
    case "profile.save":
      return { ...st, profile: { ...st.profile, saving: true, error: null, savedNotice: null } };
    case "account.deletePreview":
      return {
        ...st,
        accountDelete: {
          ...INITIAL_ACCOUNT_DELETE_STATE,
          open: true,
          loadingPreview: true,
        },
      };
    case "account.deleteConfirm":
      return {
        ...st,
        accountDelete: {
          ...st.accountDelete,
          deleting: true,
          error: null,
        },
      };
    case "profile.togglePin":
    case "profile.toggleVisibility": {
      const boxName = arg.split(":")[0] || "";
      return { ...st, profile: { ...st.profile, busyBox: boxName, error: null, savedNotice: null } };
    }
    case "repo.load":
      return { ...st, repo: { ...st.repo, box: arg || st.repo.box, loading: true, error: null, notice: null, copiedClone: false } };
    case "repo.open":
      return { ...st, repo: { ...st.repo, selectedPath: arg, fileLoading: true, editing: false, fileContent:null, draftContent:"", draftStatus:null, draftConflict:false, tab: "files", error: null } };
    case "repo.save":
    case "repo.create":
    case "repo.rename":
    case "repo.duplicate":
    case "repo.delete":
      return { ...st, repo: { ...st.repo, saving: true, error: null, notice: null } };
    case "repo.rewind":
    case "repo.seal":
    case "repo.ask":
      return { ...st, repo: { ...st.repo, loading: true, error: null, notice: null } };
    case "traces.refresh":
    case "traces.unfreeze":
      return { ...st, boxTracesLoading: true };
    case "rail.load":
    case "rail.release":
    case "rail.rollback":
      return { ...st, boxRail: { ...st.boxRail, loading: true, error: null, notice: null } };
    case "doos.vfsSwap":
    case "doos.aiGuardrail":
    case "doos.aiTaint":
    case "doos.memAlloc":
    case "doos.memReclaim":
    case "doos.overlayMount":
      return { ...st, boxDoOs: { ...st.boxDoOs, busy: action, error: null } };
    default:
      return st;
  }
}

export function applyWaveActionResult(
  st: WaveHubState,
  action: string,
  arg: string,
  p: Record<string, unknown>
): WaveHubState {
  const errStr = p.ok === false ? String(p.error || "Request failed") : null;
  switch (action) {
    case "cell.load": {
      const uc = (p.userCell || null) as Record<string, unknown> | null;
      return {
        ...st,
        cell: {
          ...st.cell,
          busy: false,
          error: errStr,
          progressiveScopeUrl: String(p.oauthStartUrl || st.cell.progressiveScopeUrl),
          connectedCellUrl: uc?.cellUrl ? String(uc.cellUrl) : null,
          accountId: uc?.accountId ? String(uc.accountId) : st.cell.accountId,
          workerName: uc?.workerName ? String(uc.workerName) : st.cell.workerName,
          cellUrl: uc?.cellUrl ? String(uc.cellUrl) : st.cell.cellUrl,
        },
      };
    }
    case "cell.plan":
      return {
        ...st,
        cell: {
          ...st.cell,
          busy: false,
          error: errStr,
          wranglerPreview: p.wranglerConfig ? JSON.stringify(p.wranglerConfig, null, 2) : st.cell.wranglerPreview,
          cfConfigTs: p.cfConfigTs ? String(p.cfConfigTs) : st.cell.cfConfigTs,
          progressiveScopeUrl: String(p.oauthStartUrl || st.cell.progressiveScopeUrl),
          notice: errStr ? null : `Generated zero-container cell plan (${String(p.progressiveScopes || "")})`,
        },
      };
    case "cell.connect":
      return {
        ...st,
        cell: {
          ...st.cell,
          busy: false,
          error: errStr,
          connectedCellUrl: errStr ? st.cell.connectedCellUrl : String(p.cellUrl || st.cell.cellUrl || ""),
          notice: errStr ? null : "Connected your spore-cell Worker to thin control-plane routing.",
        },
      };
    case "cell.disconnect":
      return {
        ...st,
        cell: {
          ...st.cell,
          busy: false,
          error: errStr,
          connectedCellUrl: null,
          notice: errStr ? null : "Disconnected personal spore-cell.",
        },
      };
    case "workflows.start":
    case "workflows.approve":
    case "workflows.reject":
      return {
        ...st,
        workflows: {
          running: false,
          error: errStr,
          runId: p.runId ? String(p.runId) : st.workflows.runId,
          status: p.status ? String(p.status) : st.workflows.status,
          task: p.task ? String(p.task) : st.workflows.task,
          steps: Array.isArray(p.steps) ? (p.steps as WorkflowLabState["steps"]) : st.workflows.steps,
          candidates: Array.isArray(p.candidates) ? (p.candidates as WorkflowLabState["candidates"]) : st.workflows.candidates,
          winnerId: p.winnerId ? String(p.winnerId) : st.workflows.winnerId,
          candidateDiff: p.candidateDiff ? String(p.candidateDiff) : st.workflows.candidateDiff,
          committedPath: p.committedPath ? String(p.committedPath) : st.workflows.committedPath,
          wallMs: Number(p.wallMs || 0),
        },
      };
    case "memfs.search":
    case "memfs.upsert":
      return {
        ...st,
        memfs: {
          ...st.memfs,
          running: false,
          error: errStr,
          engine: p.engine ? String(p.engine) : st.memfs.engine,
          docCount: Number(p.docCount ?? st.memfs.docCount),
          matches: Array.isArray(p.matches) ? (p.matches as MemFsLabState["matches"]) : st.memfs.matches,
          unixPipeOut: p.unixPipeOut ? String(p.unixPipeOut) : st.memfs.unixPipeOut,
          wallMs: Number(p.wallMs || 0),
          docTitle: action === "memfs.upsert" && !errStr ? "" : st.memfs.docTitle,
          docBody: action === "memfs.upsert" && !errStr ? "" : st.memfs.docBody,
        },
      };
    case "queues.demo":
      return {
        ...st,
        queues: {
          running: false,
          error: errStr,
          result: errStr
            ? st.queues.result
            : {
                ...(p as unknown as NonNullable<QueuesLabState["result"]>),
                replayOutput: null,
              },
        },
      };
    case "queues.replay": {
      const prev = st.queues.result;
      return {
        ...st,
        queues: {
          running: false,
          error: errStr,
          result: prev
            ? {
                ...prev,
                dlq: prev.dlq.map((d) => ({ ...d, replayed: errStr ? d.replayed : true })),
                replayOutput: errStr ? prev.replayOutput : String(p.output || "Replayed cleanly"),
              }
            : prev,
        },
      };
    }
    case "iceberg.run":
      return {
        ...st,
        iceberg: {
          running: false,
          error: errStr,
          result: errStr ? st.iceberg.result : (p as unknown as IcebergLabState["result"]),
        },
      };
    case "mailfs.run":
      return {
        ...st,
        mailfs: {
          running: false,
          error: errStr,
          result: errStr ? st.mailfs.result : (p as unknown as MailFsLabState["result"]),
        },
      };
    case "aigw.run":
      return {
        ...st,
        aigw: {
          running: false,
          error: errStr,
          result: errStr ? st.aigw.result : (p as unknown as AiGwLabState["result"]),
        },
      };
    case "grove.run":
      return {
        ...st,
        grove: {
          ...st.grove,
          running: null,
          error: errStr,
          grove: errStr ? st.grove.grove : (p as unknown as GroveLabState["grove"]),
        },
      };
    case "grove.det":
      return {
        ...st,
        grove: {
          ...st.grove,
          running: null,
          error: errStr,
          det: errStr ? st.grove.det : (p as unknown as GroveLabState["det"]),
        },
      };
    case "grove.qjs":
      return {
        ...st,
        grove: {
          ...st.grove,
          running: null,
          error: errStr,
          qjs: errStr ? st.grove.qjs : (p as unknown as GroveLabState["qjs"]),
        },
      };
    case "ifc.dual":
      return {
        ...st,
        ifcverify: {
          ...st.ifcverify,
          running: false,
          error: errStr,
          dual: errStr ? st.ifcverify.dual : (p as unknown as IfcVerifyState["dual"]),
        },
      };
    case "ifc.apk":
      return {
        ...st,
        ifcverify: {
          ...st.ifcverify,
          running: false,
          error: errStr,
          apk: errStr ? st.ifcverify.apk : (p as unknown as IfcVerifyState["apk"]),
        },
      };
    case "offline.run": {
      const cmd = String(p.cmd || "");
      const out = String(p.output || "");
      const nextLog = [...st.offline.transcript, `$ ${cmd}`, ...(out ? [out] : [])].slice(-40);
      return {
        ...st,
        offline: {
          ...st.offline,
          caps: (p.caps as OfflineLabState["caps"]) || st.offline.caps,
          cmd: "",
          transcript: nextLog,
          files: Array.isArray(p.files) ? (p.files as ReadonlyArray<string>) : st.offline.files,
          syncMessage: errStr,
        },
      };
    }
    case "offline.sync":
      return {
        ...st,
        offline: {
          ...st.offline,
          syncing: false,
          syncMessage: errStr
            ? errStr
            : `Synced ${String(p.synced ?? 0)}/${String(p.total ?? 0)} OPFS files to /box/${String(p.targetBox || "offline-sync")}`,
        },
      };
    case "community.load":
      return {
        ...st,
        community: {
          ...st.community,
          loading: false,
          error: errStr,
          items: Array.isArray(p.items) ? (p.items as ReadonlyArray<FeedBoxItem>) : st.community.items,
        },
      };
    case "community.star": {
      if (errStr) {
        return { ...st, community: { ...st.community, error: errStr } };
      }
      const starred=Boolean(p.starred);
      const matches=(item:FeedBoxItem)=>`${item.ownerHandle}/${item.name}`===arg;
      const update=<T extends FeedBoxItem>(item:T)=>matches(item) ? {...item,starredByViewer:starred,stars:Number(p.starCount)} : item;
      const profile=st.profile.profile;
      const boxes=profile?.boxes.map(update) ?? [];
      let favorites=profile?.starredBoxes.map(update) ?? [];
      if (profile && p.viewerProfile===profile.handle) {
        const current=boxes.find(matches);
        if (!starred) {favorites=favorites.filter(item=>!matches(item));}
        else if (current && !favorites.some(matches)) {favorites=[current,...favorites];}
      }
      return {
        ...st,
        community:{...st.community,items:st.community.items.map(update)},
        profile:profile ? {...st.profile,profile:{...profile,boxes,starredBoxes:favorites}} : st.profile,
      };
    }
    case "community.fork":
      return {
        ...st,
        community: {
          ...st.community,
          forkingBox: null,
          error: errStr,
        },
      };
    case "profile.load": {
      const rawProf = (p.profile || null) as Record<string, unknown> | null;
      const boxes = Array.isArray(p.boxes)
        ? (p.boxes as ReadonlyArray<ProfileBoxItem>)
        : Array.isArray(rawProf?.boxes)
          ? (rawProf.boxes as ReadonlyArray<ProfileBoxItem>)
          : [];
      const starredBoxes = Array.isArray(p.starredBoxes)
        ? (p.starredBoxes as ReadonlyArray<ProfileBoxItem>)
        : [];
      const prof: PublicProfileData | null = rawProf
        ? {
            handle: String(rawProf.handle || st.profile.handle || ""),
            displayName: String(rawProf.displayName || rawProf.handle || ""),
            bio: String(rawProf.bio || ""),
            location: String(rawProf.location || ""),
            company: String(rawProf.company || ""),
            website: String(rawProf.website || ""),
            github: String(rawProf.github || ""),
            xHandle: String(rawProf.xHandle || ""),
            cellUrl: String(rawProf.cellUrl || ""),
            avatarUrl: String(rawProf.avatarUrl || ""),
            pinned: Array.isArray(rawProf.pinned) ? rawProf.pinned.map(String) : [],
            createdAt: String(rawProf.createdAt || ""),
            updatedAt: String(rawProf.updatedAt || ""),
            isOwnProfile: Boolean(rawProf.isOwnProfile),
            boxes,
            starredBoxes,
          }
        : null;
      return {
        ...st,
        profile: {
          ...st.profile,
          loading: false,
          handle: prof ? prof.handle : st.profile.handle,
          error: errStr,
          profile: prof,
          editHandle: prof ? prof.handle : st.profile.editHandle,
          editDisplayName: prof ? prof.displayName : st.profile.editDisplayName,
          editBio: prof ? prof.bio : st.profile.editBio,
          editCompany: prof ? prof.company : st.profile.editCompany,
          editLocation: prof ? prof.location : st.profile.editLocation,
          editWebsite: prof ? prof.website : st.profile.editWebsite,
          editGithub: prof ? prof.github : st.profile.editGithub,
          editXHandle: prof ? prof.xHandle : st.profile.editXHandle,
          editCellUrl: prof ? prof.cellUrl : st.profile.editCellUrl,
        },
      };
    }
    case "profile.save":
    case "profile.togglePin": {
      const rawProf = (p.profile || null) as Record<string, unknown> | null;
      const renamed=String(rawProf?.handle || "");
      const prevBoxes=afterRename(st.profile.profile?.boxes ?? [],st.profile.handle,renamed);
      const prevStarred=afterRename(st.profile.profile?.starredBoxes ?? [],st.profile.handle,renamed);
      const prof: PublicProfileData | null = rawProf
        ? {
            handle: String(rawProf.handle || st.profile.handle || ""),
            displayName: String(rawProf.displayName || rawProf.handle || ""),
            bio: String(rawProf.bio || ""),
            location: String(rawProf.location || ""),
            company: String(rawProf.company || ""),
            website: String(rawProf.website || ""),
            github: String(rawProf.github || ""),
            xHandle: String(rawProf.xHandle || ""),
            cellUrl: String(rawProf.cellUrl || ""),
            avatarUrl: String(rawProf.avatarUrl || st.profile.profile?.avatarUrl || ""),
            pinned: Array.isArray(rawProf.pinned) ? rawProf.pinned.map(String) : [],
            createdAt: String(rawProf.createdAt || st.profile.profile?.createdAt || ""),
            updatedAt: String(rawProf.updatedAt || ""),
            isOwnProfile: Boolean(rawProf.isOwnProfile ?? true),
            boxes: Array.isArray(rawProf.boxes) ? (rawProf.boxes as ReadonlyArray<ProfileBoxItem>) : prevBoxes,
            starredBoxes: Array.isArray(rawProf.starredBoxes)
              ? (rawProf.starredBoxes as ReadonlyArray<ProfileBoxItem>)
              : prevStarred,
          }
        : st.profile.profile;
      return {
        ...st,
        profile: {
          ...st.profile,
          saving: false,
          busyBox: null,
          handle: prof ? prof.handle : st.profile.handle,
          editHandle: prof && !errStr ? prof.handle : st.profile.editHandle,
          editing: action === "profile.save" ? (errStr ? st.profile.editing : false) : st.profile.editing,
          error: errStr,
          profile: prof,
          savedNotice: errStr ? null : action === "profile.togglePin" ? "Pinned repositories updated." : "Profile saved.",
        },
      };
    }
    case "account.deletePreview": {
      const manifest = (p.manifest || {}) as Record<string, unknown>;
      const rawCounts = (manifest.counts || null) as AccountDeleteCounts | null;
      const rawBoxes = Array.isArray(manifest.boxes)
        ? (manifest.boxes as ReadonlyArray<Record<string, unknown>>).map((b) => String(b.name || "")).filter(Boolean)
        : [];
      return {
        ...st,
        accountDelete: {
          ...st.accountDelete,
          open: true,
          loadingPreview: false,
          handle: String(p.handle || st.profile.handle || ""),
          email: String(p.email || ""),
          requiredPhrase: String(p.requiredPhrase || ""),
          challengeToken: String(p.challengeToken || ""),
          counts: rawCounts,
          boxNames: rawBoxes,
          error: errStr,
        },
      };
    }
    case "account.deleteConfirm": {
      if (!p.ok && !p.verifiedClean) {
        return {
          ...st,
          accountDelete: {
            ...st.accountDelete,
            deleting: false,
            error: errStr || "Account deletion could not be verified clean.",
          },
        };
      }
      const receipt: AccountDeleteReceipt = {
        verifiedClean: Boolean(p.verifiedClean),
        verifiedAt: String(p.verifiedAt || new Date().toISOString()),
        handle: String(p.handle || st.accountDelete.handle || st.profile.handle || ""),
        deleted: (p.deleted && typeof p.deleted === "object" ? p.deleted : {}) as Record<string, number>,
        remaining: (p.remaining && typeof p.remaining === "object" ? p.remaining : {}) as Record<string, number>,
      };
      return {
        ...st,
        profile: INITIAL_PROFILE_STATE,
        accountDelete: {
          ...INITIAL_ACCOUNT_DELETE_STATE,
          receipt,
        },
      };
    }
    case "profile.toggleVisibility": {
      const [boxName, nextVis] = arg.split(":");
      const vis: "public" | "private" = nextVis === "public" ? "public" : "private";
      const cur = st.profile.profile;
      if (p.profileOwner && p.profileOwner!==cur?.handle) {return st;}
      return {
        ...st,
        profile: {
          ...st.profile,
          busyBox: null,
          error: errStr,
          savedNotice: errStr ? null : `${boxName} is now ${vis}.`,
          profile:
            !errStr && cur
              ? {
                  ...cur,
                  boxes: cur.boxes.map((b) => (b.name === boxName ? { ...b, visibility: vis } : b)),
                }
              : cur,
        },
      };
    }
    case "cffs.run":
      return {
        ...st,
        cffs: {
          ...st.cffs,
          running: false,
          error: errStr,
          result: errStr
            ? st.cffs.result
            : (p as unknown as CfFsLabState["result"]),
        },
      };
    case "mariovm.run":
      return {
        ...st,
        mariovm: {
          ...st.mariovm,
          running: false,
          error: errStr,
          result: errStr
            ? st.mariovm.result
            : (p as unknown as MarioVmLabState["result"]),
        },
      };
    case "tier10.run":
      return {
        ...st,
        tier10: {
          ...st.tier10,
          running: null,
          error: errStr,
          results: errStr ? st.tier10.results : { ...st.tier10.results, [arg]: p },
        },
      };
    case "three.run": {
      const sep = arg.indexOf("::");
      const lab = sep === -1 ? arg : arg.slice(0, sep);
      const nextSplatCode =
        !errStr && lab === "splat" && typeof p.cSource === "string" && !st.three.splatCode.trim()
          ? p.cSource
          : st.three.splatCode;
      return {
        ...st,
        three: {
          ...st.three,
          running: null,
          runSeq: st.three.runSeq + 1,
          error: errStr,
          splatCode: nextSplatCode,
          results: errStr ? st.three.results : { ...st.three.results, [lab]: p },
        },
      };
    }
    case "marionette.run": {
      const sep = arg.indexOf("::");
      const lab = sep === -1 ? arg : arg.slice(0, sep);
      return {
        ...st,
        marionette: {
          ...st.marionette,
          running: null,
          error: errStr,
          results: errStr ? st.marionette.results : { ...st.marionette.results, [lab]: p },
        },
      };
    }
    case "traces.refresh":
    case "traces.unfreeze": {
      const rawTraces = Array.isArray(p.traces) ? (p.traces as ReadonlyArray<Record<string, unknown>>) : [];
      const mapped: Array<BoxDrawerTraceEntry> = rawTraces.map((t) => ({
        ts: String(t.ts || t.created_at || ""),
        kind: String(t.kind || t.event_kind || "event"),
        detail: String(t.detail || t.argv0 || t.path_shape || ""),
        bitboardHex: t.bitboardHex ? String(t.bitboardHex) : undefined,
        ok: t.ok === undefined ? true : Boolean(t.ok),
        ms: typeof t.ms === "number" ? t.ms : typeof t.duration_ms === "number" ? t.duration_ms : undefined,
      }));
      return {
        ...st,
        boxTracesLoading: false,
        boxTraces: mapped,
        boxLoopFrozen: Boolean(p.loopFrozen),
        boxLoopReason: p.loopReason ? String(p.loopReason) : null,
      };
    }
    case "rail.load":
    case "rail.release":
    case "rail.rollback": {
      const live = (p.live || null) as BoxRailRelease | null;
      const releases = Array.isArray(p.releases) ? (p.releases as ReadonlyArray<BoxRailRelease>) : st.boxRail.releases;
      const notice =
        action === "rail.release" && !errStr
          ? `Promoted release #${live?.id ?? "?"} atomically to /live`
          : action === "rail.rollback" && !errStr
            ? `Rolled back live pointer to release #${live?.id ?? "?"}`
            : null;
      return {
        ...st,
        boxRail: { loading: false, live, releases, notice, error: errStr },
      };
    }
    case "doos.vfsSwap":
      return {
        ...st,
        boxDoOs: {
          ...st.boxDoOs,
          busy: null,
          error: errStr,
          vfsText: errStr ? st.boxDoOs.vfsText : `Hot-swapped ${String(p.name || "memfs")} -> v${String(p.version ?? "?")} · rebooted: ${String(Boolean(p.rebooted))}`,
        },
      };
    case "doos.aiGuardrail":
    case "doos.aiTaint": {
      const guard = (p.guardrail || {}) as Record<string, unknown>;
      const label = String(guard.label ?? p.label ?? "allow");
      return {
        ...st,
        boxDoOs: {
          ...st.boxDoOs,
          busy: null,
          error: errStr,
          aiText: errStr
            ? st.boxDoOs.aiText
            : `tier=${String(p.tier)} · engine=${String(p.engine || "")} · label=${label} · taintBlocked=${String(Boolean(p.externalBlockedByTaint))} · ${String(p.ms ?? 0)}ms`,
        },
      };
    }
    case "doos.memAlloc":
    case "doos.memReclaim": {
      const stats = (p.stats || {}) as Record<string, unknown>;
      return {
        ...st,
        boxDoOs: {
          ...st.boxDoOs,
          busy: null,
          error: errStr,
          memText: errStr
            ? st.boxDoOs.memText
            : `allocated=${String(stats.allocatedBytes ?? 0)} B / ${String(stats.maxBytes ?? 67108864)} B (${String(stats.utilizationPct ?? 0)}%) · buffers=${String(stats.count ?? 0)}`,
        },
      };
    }
    case "doos.overlayMount":
      return {
        ...st,
        boxDoOs: {
          ...st.boxDoOs,
          busy: null,
          error: errStr,
          overlayText: errStr
            ? st.boxDoOs.overlayText
            : `Mounted ${String(p.id || "c-dev")} (${Array.isArray(p.bins) ? p.bins.join(", ") : ""}) · ${String(p.totalFetchedBytes ?? 0)} B fetched from R2`,
        },
      };
    case "repo.load": {
      const nextBox = String(p.box || arg || st.repo.box);
      const nextFiles = Array.isArray(p.files) ? (p.files as ReadonlyArray<RepoFileEntry>) : [];
      const sameBox = nextBox === st.repo.box;
      const curSelected = (st.repo.selectedPath || "").replace(/^\/+/, "");
      const stillExists =
        Boolean(curSelected) &&
        nextFiles.some((f) => f.kind !== "dir" && f.path.replace(/^\/+/, "") === curSelected);
      const isDirty = st.repo.fileContent !== null && st.repo.draftContent !== st.repo.fileContent;
      const keepActiveSelection = sameBox && (st.repo.editing || isDirty || stillExists);
      return {
        ...st,
        repo: {
          ...st.repo,
          box: nextBox,
          loading: false,
          error: errStr,
          files: nextFiles,
          selectedPath: keepActiveSelection
            ? st.repo.selectedPath
            : typeof p.selectedPath === "string"
              ? p.selectedPath
              : null,
          fileContent: keepActiveSelection
            ? st.repo.fileContent
            : typeof p.fileContent === "string"
              ? p.fileContent
              : null,
          draftContent: keepActiveSelection
            ? st.repo.draftContent
            : typeof p.fileContent === "string"
              ? p.fileContent
              : "",
          editing: keepActiveSelection ? st.repo.editing : false,
          history: Array.isArray(p.history) ? (p.history as ReadonlyArray<RepoHistoryStep>) : [],
          currentStep: Number(p.currentStep || 0),
        },
      };
    }
    case "repo.open":
      return {
        ...st,
        repo: {
          ...st.repo,
          fileLoading: false,
          error: errStr,
          selectedPath: errStr ? st.repo.selectedPath : String(p.path || arg),
          fileContent: errStr ? st.repo.fileContent : String(p.content ?? ""),
          draftContent: errStr ? st.repo.draftContent : String(p.content ?? ""),
          editing: false,
        },
      };
    case "repo.save":
      return {
        ...st,
        repo: {
          ...st.repo,
          saving: false,
          editing: false,
          error: errStr,
          notice: errStr ? null : `Saved /workspace/${String(p.path || st.repo.selectedPath || "")} straight into DO SQLite.`,
          fileContent: errStr ? st.repo.fileContent : String(p.content ?? st.repo.draftContent),
          files: Array.isArray(p.files) ? (p.files as ReadonlyArray<RepoFileEntry>) : st.repo.files,
          history: Array.isArray(p.history) ? (p.history as ReadonlyArray<RepoHistoryStep>) : st.repo.history,
          currentStep: Number(p.currentStep ?? st.repo.currentStep),
        },
      };
    case "repo.create":
      return {
        ...st,
        repo: {
          ...st.repo,
          saving: false,
          error: errStr,
          newFilePath: errStr ? st.repo.newFilePath : "",
          selectedPath: errStr ? st.repo.selectedPath : String(p.path || ""),
          fileContent: errStr ? st.repo.fileContent : "",
          draftContent: "",
          editing: !errStr,
          notice: errStr ? null : `Created /workspace/${String(p.path || "")} — edit and save to commit.`,
          files: Array.isArray(p.files) ? (p.files as ReadonlyArray<RepoFileEntry>) : st.repo.files,
          history: Array.isArray(p.history) ? (p.history as ReadonlyArray<RepoHistoryStep>) : st.repo.history,
          currentStep: Number(p.currentStep ?? st.repo.currentStep),
        },
      };
    case "repo.rename":
    case "repo.duplicate":
      return {
        ...st,
        repo: {
          ...st.repo,
          saving: false,
          error: errStr,
          selectedPath: errStr ? st.repo.selectedPath : String(p.path || ""),
          fileContent: errStr ? st.repo.fileContent : String(p.content ?? ""),
          draftContent: errStr ? st.repo.draftContent : String(p.content ?? ""),
          editing: false,
          notice: errStr
            ? null
            : action === "repo.rename"
              ? `Moved to /workspace/${String(p.path || "")}.`
              : `Duplicated to /workspace/${String(p.path || "")}.`,
          files: Array.isArray(p.files) ? (p.files as ReadonlyArray<RepoFileEntry>) : st.repo.files,
          history: Array.isArray(p.history) ? (p.history as ReadonlyArray<RepoHistoryStep>) : st.repo.history,
          currentStep: Number(p.currentStep ?? st.repo.currentStep),
        },
      };
    case "repo.delete": {
      const deletedPath = String(p.deletedPath || arg || "").replace(/^\/+/, "");
      const wasSelected = (st.repo.selectedPath || "").replace(/^\/+/, "") === deletedPath;
      return {
        ...st,
        repo: {
          ...st.repo,
          saving: false,
          error: errStr,
          selectedPath: !errStr && wasSelected ? null : st.repo.selectedPath,
          fileContent: !errStr && wasSelected ? null : st.repo.fileContent,
          draftContent: !errStr && wasSelected ? "" : st.repo.draftContent,
          editing: !errStr && wasSelected ? false : st.repo.editing,
          notice: errStr ? null : `Deleted /workspace/${deletedPath}.`,
          files: Array.isArray(p.files) ? (p.files as ReadonlyArray<RepoFileEntry>) : st.repo.files,
          history: Array.isArray(p.history) ? (p.history as ReadonlyArray<RepoHistoryStep>) : st.repo.history,
          currentStep: Number(p.currentStep ?? st.repo.currentStep),
        },
      };
    }
    case "repo.rewind":
      return {
        ...st,
        repo: {
          ...st.repo,
          loading: false,
          error: errStr,
          notice: errStr ? null : `Rewound /workspace to step #${String(p.step ?? arg)}.`,
          files: Array.isArray(p.files) ? (p.files as ReadonlyArray<RepoFileEntry>) : st.repo.files,
          history: Array.isArray(p.history) ? (p.history as ReadonlyArray<RepoHistoryStep>) : st.repo.history,
          currentStep: Number(p.currentStep ?? st.repo.currentStep),
        },
      };
    case "repo.seal":
      return {
        ...st,
        repo: {
          ...st.repo,
          loading: false,
          error: errStr,
          sealHash: typeof p.sealHash === "string" ? p.sealHash : st.repo.sealHash,
          sealFileCount: Number(p.fileCount || st.repo.files.length),
          notice: errStr ? null : `Sealed commit imprint ${String(p.sealHash || "").slice(0, 12)} into .spore/imprint.json`,
        },
      };
    case "repo.ask":
      return {
        ...st,
        repo: {
          ...st.repo,
          loading: false,
          error: errStr,
          sealHash: typeof p.sealHash === "string" ? p.sealHash : st.repo.sealHash,
          askAnswer: errStr ? null : String(p.answer ?? ""),
          askCitations: Array.isArray(p.citations) ? (p.citations as ReadonlyArray<RepoImprintCitation>) : [],
        },
      };
    default:
      return st;
  }
}

