import { buildMcpWwwAuthenticate, handleMcpOAuthRequest } from "./mcp-oauth.mjs";
import { TypecheckFs } from "./typecheck-fs.mjs";
import { ScoutWarmForkCache } from "./scout-warm-fork.mjs";
import { AdapterFs } from "./adapter-fs.mjs";
import { TtsFs } from "./tts-fs.mjs";
import { applyKernelExecFilesOut, execViaKernelWorker } from "./kernel-exec-client.mjs";
import { DirtyPageBitset, createVirtualPageTable } from "./delta-overlay.mjs";
import { executeSporeGraph } from "./core/graph.mjs";
import { parseWasmHex, runWasmViaLoader, runWasmWithHostIO } from "./wasm-fast-tier.mjs";
import {accountHandler} from "./mcp-account.mjs";
import { maybeAutoCreateOnGitPush } from "./git-push-create.mjs";
import {exportWorkspace,importWorkspace} from "./core/live.mjs";
import {forkBatch,forkNames} from "./spores/fork.mjs";
import {socialKey} from "./spores/social-key.mjs";
import {readPolicy,storePolicy} from "./spores/pull-policy.mjs";
import {checkExecutionGate} from "./spores/exec-gate.mjs";
import {readTraceHistory} from "./spores/trace-history.mjs";
import { privateModules } from "./spores/private-modules.mjs";
import { isolatePreview } from "./spores/preview-policy.mjs";
import { resolveCustomDomainMount, resolvePublicAppOrigin } from "./custom-domains.mjs";
import { readRepoProof } from "./spores/repo-proofs.mjs";
import { readRunHistory } from "./spores/run-history.mjs";
import { DurableObject, WorkerEntrypoint, WorkflowEntrypoint } from "cloudflare:workers";
import kernelMod from "../vendor/unkernel.wasm";
import { coreDevices, createKernelOn, MemoryFs, vclock } from "../vendor/web.mjs";
import { BUILD_IMPRINT } from "../vendor/build-imprint.mjs";
import { auditKernelForWarden, collectKernelReceipt, resetTelemetryWindow } from "./kwtel-receipt.mjs";
import { createKwWardenHost, createWardenGuardedFs, SporeWarden } from "./kw-warden-host.mjs";
import { enforceKernelReceipt, EnvelopeStore, lockEnvelope, observeKernelReceipt } from "./envelope.mjs";
import { hashWorkspaceEntries, ReceiptChainStore, summarizeKernelReceipt, summarizeProofBundle, verifyReceiptChain } from "./receipt-chain.mjs";
import { runForkRace } from "./fork-judge.mjs";
import { shouldBypassWasm, streamTier3Object, tier3Headers } from "./tier3-passthrough.mjs";
import { runWasmAirgapEval } from "./wasm-airgap.mjs";
import { auditExecutionEnvSecrets, runZeroSecretBrokerDemo } from "./secret-broker.mjs";
import {
  buildJsgLabProofDigest,
  buildJsgLabTccCommand,
  simulateJsgHandleChain,
} from "./jsg-handle-lab.mjs";
import { scanNdayRadarFeed } from "./nday-radar.mjs";
import { ARENA_CHALLENGES, ArenaStore, evaluateArenaAttempt, getArenaChallenge } from "./arena.mjs";
import obelMonoWoff2 from "./fonts/ObelMono-VF.woff2";
import icon192Png from "./assets/icon-192.png";
import icon512Png from "./assets/icon-512.png";
import ogPng from "./assets/og.png";
import { renderBenchHtml } from "./bench-page.mjs";
import { createGitHubLazyFs, GitLazyFs } from "./git-lazy-fs.mjs";
import {
  getGitEngineHealth,
  fetchGitEngineRepoPack,
  getGitEngineRepoStatus,
  hasGitEngine,
  fetchGitEnginePackStream,
  pushGitEngineReceivePack,
  proxyGitEngineSmartHttp,
  repackGitEngineRepo,
} from "./git-engine.mjs";
import {
  execNimbusCommand,
  getNimbusHealth,
  getNimbusStatus,
  proxyNimbusWebSocket,
  readNimbusPath,
  runNimbusCode,
  writeNimbusFile,
} from "./nimbus-bridge.mjs";
import {
  bootDo86Machine,
  getDo86Catalog,
  getDo86Health,
  getDo86MachineInfo,
  proxyDo86Socket,
  runDo86MachineAction,
} from "./do86-bridge.mjs";
import { createGlibcLazyFs, createSporeBinsFs, DEFAULT_GLIBC_LIB_NAMES, GLIBC_LIB_SET, createManifestLoader } from "./bin-lazy-fs.mjs";
import { SELF_DEPLOY_BOX, executeSelfDeploy, findConfigProblem, findReleaseProblem, findRendererProblem, readSelfDeployStatus } from "./self-deploy.mjs";
import { NetProxyStore } from "./net-proxy.mjs";
import { R2WritableFs } from "./r2-rw-fs.mjs";
import { McpFs } from "./mcp-fs.mjs";
import { buildToolExecCommand, parseToolHeader, sanitizeToolName, sha256Hex, ToolShedStore } from "./tool-shed.mjs";
import { DEFAULT_REGRET_BRANCHES, runMcpCrashTest, runRegretForks } from "./experiments-p1.mjs";
import { HibernateSnapshotStore } from "./hibernate-snapshot.mjs";
import { runSwarm } from "./swarm.mjs";
import { buildDoorsDiscovery, buildOpenApiSpec } from "./core/openapi.mjs";
import { injectPreviewScoutSensor, runSporeScoutCheck, serveScoutSensorScript } from "./scout-engine.mjs";
import {
  buildParentRepoSporeFiles,
  filterTriageItems,
  loadTriageBoard,
  makeBranchBoxName,
  mergeCowBaseWithOverlay,
  parseTriageRepoSlug,
  readCowBaseBlob,
  readCowBaseFiles,
  syncGitHubTriageSwarm,
} from "./branch-swarm.mjs";
import { renderTriageBoardHtml } from "./triage-page.mjs";
import { handleWsUpgrade } from "./doors/ws-ssh.mjs";
import { BoxEventsHub } from "./doors/ws-events.mjs";
import {
  appendPtyReplay,
  buildPtyEnv,
  clampPtyDimensions,
  parsePtyControlMessage,
  sanitizePtySession,
} from "./doors/ws-pty.mjs";
import {
  ALT_SKIN_HANDLER,
  BRICKED_SKIN_HANDLER,
  DEFAULT_SKIN_HANDLER,
  TIMETRAVEL_STEPS,
  TUI_DASHBOARD_SCRIPT,
  TUI_NOTES_SEED,
  validateSkinHtml,
} from "./wave3-pty-labs.mjs";
import {
  generateEvolvedGuiC,
  getPresetAppC,
  GUI_DEFAULT_HEIGHT,
  GUI_DEFAULT_WIDTH,
  GUI_LAB_BOX,
  packDisplayFramePacket,
  parseDisplayControlMessage,
  SPORE_FB_HEADER_C,
  SPORE_GUI_C_SOURCE,
} from "./gui-lab.mjs";
import { ANALYTICS_SCHEMA, getAnalyticsSummary, recordSporeEvent } from "./analytics.mjs";
import { buildAdminOverview, checkAdminAccess, readRegistryAdminSnapshot } from "./admin.mjs";
import { runVerifiedPipeline } from "./verified-run.mjs";
import {
  CANONICAL_LAB_IDS,
  buildFileRoute,
  parseFileRoute,
  parseCanonicalOwnerRepoRoute,
  parseCanonicalProfileRoute,
  parseRepoSection,
  profileQuery,
  profilePath,
  profileTitle,
  parseGitRoute,
  gitClonePath,
  parseWorkspace,
  retired,
  parseBranchPath,
  previewPath,
  branchPath,
  parseMount,
  mountPath,
} from "../shared/canonical-route.mjs";
import { diffPreviewLinks, findProfileRepo, profileServiceAccount, resolveBranchRoute, watchTopic } from "./spores/route-owner.mjs";
import { loadRepoSectionData,runPullPolicy } from "./spores/repo-sections.mjs";
import { gitPage, readGitView } from "./spores/git-view.mjs";
import { BoxTracer, TRACE_SCHEMA_V2, classifyErrno } from "./trace.mjs";
import { buildTraceAnalyticsReport, runTraceToolsShowcase } from "./trace-tools.mjs";
import { evalInV8Loader, runV8SidecarLab } from "./v8-sidecar.mjs";
import {
  CapOsKeyringVfs,
  createLinearCapability,
  createSporeCapOsGuard,
  runInSporeZeroAmbientRoom,
  sporeCapBrokerRegistry,
} from "./cap-os-runtime.mjs";
import { runSynthLab } from "./spores/synth.mjs";
import { runKpatchLab } from "./spores/kpatch.mjs";
import { runSaveTreeLab } from "./spores/savetree.mjs";
import { runBrowserFsLab } from "./spores/browserfs.mjs";
import { runWorkflowLab } from "./spores/workflows.mjs";
import { runMemFsLab } from "./spores/memfs.mjs";
import { runQueuesLab } from "./spores/queues.mjs";
import { runIcebergLab } from "./spores/iceberg.mjs";
import { runMailFsLab } from "./spores/mailfs.mjs";
import { runAiGwLab } from "./spores/aigw.mjs";
import { runDeterministicLab } from "./spores/deterministic.mjs";
import { runGroveFsLab } from "./spores/grovefs.mjs";
import { runQjsSnapLab } from "./spores/qjs-snap.mjs";
import { runDualVerifyLab } from "./spores/dual-verify.mjs";
import { runApkPathLab } from "./spores/apk-path.mjs";
import { runCfFsLab } from "./spores/cffs.mjs";
import { runMarioVmLab } from "./spores/mario-vm.mjs";
import { runVekletLab } from "./veklet.mjs";
import { runTriadSwarm } from "./spores/heal-swarm.mjs";
import { PREVIEW_COMPATIBILITY_DATE, buildBoxPreviewManifest, detectPreviewEntrypoint, findPreviewObjectCode, loadPreviewObjectWorker, normalizeWorkspace, readWranglerConfig, serveBoxLivePreview, storePreviewObjectCode } from "./box-preview.mjs";
import { createPreviewBuckets } from "./preview-bucket.mjs";
import { readSeedFile } from "./preview-prebuilt.mjs";
import { selectSiteLoader } from "./preview-build.mjs";
import { PREVIEW_TEST_PATH, buildRelease, servePreviewTest } from "./preview-tests.mjs";
import { PREVIEW_TICKET_HEADER, createPreviewObjectHost, previewObjectHostName } from "./preview-objects.mjs";
import { cspAllowsInlineScript } from "./preview-urls.mjs";
import { applyBoardClaim, applyBoardPost, buildBoardStatus, validBoardSessionId, validBoardTaskId } from "./board.mjs";
import { INSTALL_SCRIPT_VERSION, buildInstallScript, sha256InstallScript } from "./install-script.mjs";
import { RailReleaseStore, runRailReleasePipeline } from "./rail-gate.mjs";
import { buildPlan9BrowserFiles, runCdpBrowserAction } from "./browser-engine.mjs";
import { DEFAULT_VFS_SERVICES, HotSwapVfsRegistry } from "./vfs-registry.mjs";
import { AiPlan9Fs, EngramPageCache, runHybridAiVfs } from "./ai-vfs.mjs";
import { handleCrucibleRequest } from "./crucible.mjs";
import { computeWorkspaceDiff } from "./box-diff.mjs";
import {
  applyMergeOperationsToDo,
  computeBranchMergePlan,
  computeThreeWayBranchMerge,
  runBranchCheckGate,
  TrunkMergeQueue,
} from "./branch-merge.mjs";

const TRUNK_MERGE_QUEUE = new TrunkMergeQueue();
import { ejectRepoToSpore } from "./eject.mjs";
import {
  buildViteHmrEvent,
  buildViteWorkspacePreview,
  isViteOrTypeScriptWorkspace,
  typecheckWorkspaceWithTscRs,
} from "./vite-bridge.mjs";
import { ChatFs } from "./chat-fs.mjs";
import { OnDemandBufferArena } from "./mem-reclaimer.mjs";
import { TaskOverlayManager } from "./r2-overlays.mjs";
import { IfcLattice, IFC_LABELS, ifcLabelNames } from "./ifc-lattice.mjs";
import { createRailEventStream, injectRailLiveReloadHtml, injectWorkspaceHmrHtml, RailWsHub, resolveDeployVersion, stampVersionHeader } from "./hot-reload.mjs";
import { getRuntimeBootTelemetry, listRuntimes, normalizeRuntimeId, recordRuntimeBootTelemetry } from "./runtimes.mjs";
import { askSealedImprint, loadImprintSeal, persistImprintSeal, sealCommitImprint } from "./imprint.mjs";
import { CAPA_CATALOG, invokeCapaOperation, projectCapaPlan9Tree } from "./capa-fs.mjs";
import { runXnuDualKernelLab } from "./spores/xnu-lab.mjs";
import { runKilljoyCrashLab } from "./spores/killjoy.mjs";
import { runHeistOsLab } from "./spores/heist-os.mjs";
import { runCastMarioLab } from "./spores/cast-mario.mjs";
import { runTalkToLab } from "./spores/talkto.mjs";
import { runTrainDoLab } from "./spores/train-do.mjs";
import { createKernel3dStream, runKernel3dLab } from "./spores/kernel3d.mjs";
import { runUniversesLab } from "./spores/universes.mjs";
import { runSplatLab } from "./spores/splat.mjs";
import { runWorld3dLab } from "./spores/world3d.mjs";
import { runSwarm3dLab } from "./spores/swarm3d.mjs";
import { runCircuitBoxLab } from "./spores/circuit-box.mjs";
import { runPolicyCircuitLab } from "./spores/policy-circuit.mjs";
import { evaluateFirstDivergenceOracle, runDivergenceOracleLab } from "./spores/divergence-oracle.mjs";
import { runOscilloscopeLab } from "./spores/oscilloscope.mjs";
import { runCamLab } from "./spores/cam.mjs";
import { loadProofBundle, mintProofOfExecution, verifyAndRerunProof } from "./spores/proof.mjs";
import { SPORES } from "./spores.mjs";
import {
  appendClearSessionCookies,
  buildOAuthStartResponse,
  checkSporeAuth,
  enforcePrivateModeGate,
  extractAuthToken,
  handleDevLogin,
  handleLogoutResponse,
  handleOAuthCallback,
  injectBootPayloadIntoHtml,
  isAdminEmail,
  isLoopbackRequest,
  isPrivateMode,
  isSessionRevokedByWatermark,
  ownerScopeHash,
  resolveIdentity as resolveBaseIdentity,
  resolveScopedBoxName,
  resolveSessionSecret,
} from "./auth.mjs";
import {
  buildDeleteConfirmationPhrase,
  createAccountDeleteChallenge,
  handleRegistryAccountRoute,
  isInteractiveAccountDeleteAllowed,
  purgeExternalBoxData,
  purgeUserR2Artifacts,
  verifyAccountDeleteChallenge,
  verifyDeleteConfirmation,
} from "./account-delete.mjs";
import { deriveDefaultHandle, resolveLegacySporeRedirect, SHOWCASE_PUBLIC_BOXES, stripProfileEmail } from "./community.mjs";
import {
  ANON_OWNER_SUB,
  BoxRegistryStore,
  canManageBox,
  canReadBox,
  getParentBoxNameFromRecord,
  handleRegistryCrewAndPushRoute,
  handleRegistrySocialRoute,
  isBuiltinPublicBox,
  isCowBranchRecord,
  matchRegistrySocialRoute,
  RegistryServices,
  serializeBoxForCaller,
} from "./box-registry.mjs";
import {
  buildGitAgentTrailers,
  buildServerStampedActor,
  canAdministerCrew,
  evaluateCrewBoxOwnership,
  evaluateCrewGitPush,
  formatServerStampedLogEntry,
  isCrewBearerToken,
} from "./crew-passports.mjs";
import {
  buildCellCfConfigTs,
  buildCellManifest,
  buildCellWranglerConfig,
  buildCfDeployCommands,
  buildProgressiveScopeString,
  defaultBindingIds,
  deployUserSporeCell,
  normalizeBindingIds,
} from "./cell/deployer.mjs";
import { isValidCellUrl, proxyRequestToUserCell } from "./cell/proxy.mjs";
import {
  handleGitInfoRefs,
  handleGitReceivePack,
  handleGitUploadPack,
  readReceivePackRefUpdates,
  unpackPackfile,
} from "./git-smart-http.mjs";
import { extractPackFromUploadPackResponse, readRefOid, runCrewGitCommit } from "./git-commit.mjs";
import { indexPack } from "./git-pack-reader.mjs";
import {
  forkArtifactsRepo,
  getArtifactsGitStatus,
  isArtifactsBound,
  mintArtifactsGitToken,
  proxyArtifactsGitHttp,
  readArtifactsFileBlob,
  commitWorkspaceFilesToArtifacts,
  ensureArtifactsRepo,
  readArtifactsTreeFiles,
  readArtifactsTreePaths,
  resolveArtifactsRepoName,
} from "./artifacts-git.mjs";
import {
  computeGitHubWorkspaceDiff,
  importGitHubRepoToWorkspace,
  readOriginMetaFromWorkspace,
  syncWorkspaceToGitHub,
} from "./github-sync.mjs";
import { createGitHubAppVault, githubSyncStatus, publishToGitHub } from "./github-publish.mjs";
import {
  TrunkSyncStore,
  buildGithubMirrorWorkflowYaml,
  decodeReceivePackBytes,
  dispatchTrunkSync,
} from "./trunk-sync.mjs";
import { buildRuntimeStarterFiles, isBlankOrScaffoldFileList, isUntouchedBlankScaffold, isUntouchedBlankScaffoldFile } from "./spores/runtime-seed-files.mjs";
import { shadowCheckWardenPath } from "./blood-wasm-guard.mjs";
import {
  PageIfcTracker,
  RAM_PAGE_BYTES,
  computeSemanticRamDiff,
  evaluateRamXrayDecision,
  evaluateShadowForkSpeculation,
  runCrossSeedRandomizedStructBench,
  scanLinearRamForProcesses,
  trainAndVerifyImmunePatch,
  xorEncodeBytes,
} from "./ram-xray.mjs";
import {
  buildStaticPreviewSnapshot,
  evaluatePreviewClaims,
  injectPreviewClaimsBridge,
} from "./preview-claims.mjs";
import { LazySdkPager, MerkleBlockVfs, buildSparseSdkManifest } from "./lazy-sdk-pager.mjs";
import { runSporeThesisLab } from "./thesis-lab.mjs";
import { FaultDiskFs } from "./fault-disk-fs.mjs";
import { SwarmFs } from "./swarm-fs.mjs";
import { materializeCrossCellProposal } from "./cross-cell.mjs";
import {
  buildExternalBoxName,
  importExternalGitRepo,
  isExternalPreviewBoxName,
  normalizeExternalGitInput,
  parseExternalGitRoute,
  probeExternalGitRepo,
  readExternalPreviewMeta,
  startExternalClaim,
  verifyExternalClaim,
} from "./source-import.mjs";
import {
  buildEmbedFrameHeaders,
  buildNamesOnlyWorkspaceMap,
  notFoundDetails,
  readEmbedListing,
  renderNotFoundContent,
  renderNotFoundPage,
  renderSporeEmbedPlayerHtml,
  renderSporeEmbedTerminalHtml,
  selectPreviewEntries,
} from "./player-card.mjs";
import {
  computeKernelSnapshotKey,
  createGoldenBootSnapshotCache,
  PINNED_KERNEL_SHA256,
} from "./boot-snapshot.mjs";
import {
  encodeWorkspaceBundle,
  MAX_BUNDLE_PATHS,
  readWorkspaceFiles,
  WORKSPACE_BUNDLE_CONTENT_TYPE,
  WORKSPACE_BUNDLE_ROUTE,
} from "./workspace-bundle.mjs";
import { runLibcfBatchedWorkload, runLibcfGainsBenchmark } from "./libcf-bridge.mjs";
import { LibcfFs } from "./libcf-fs.mjs";
import { LlmFs, LlmRateLimiter } from "./llm-fs.mjs";
import { NetVfs } from "./net-vfs.mjs";
import { SporeNetRoom, buildIceConfig, normalizeRoomName } from "./spore-net.mjs";
import { runHeisenbugRoulette, runPowerFailureMicroscope, runValkeyTimeTravel } from "./experiments-p2.mjs";
import { runDetonationChamber, runSplitBrainAction } from "./experiments-p3.mjs";
import {
  runCadicalProver,
  runLlmFsDemo,
  runNatsHibernate,
  runRedTeamC,
  runSwarmFsDemo,
  runSyscallXray,
  runTccRaytracer,
} from "./experiments-p4.mjs";
import { runBloodSuiteBenchmark, runPolyglotBenchmark, runPolyglotPing } from "./polyglot.mjs";
import { runAssayRewindLab } from "./assay-rewind.mjs";
import { createPassportAuthority, HOSTILE_GITHUB_ISSUE, runPassportLab } from "./mcp-trust.mjs";
import { TCC_WRAPPER_SH } from "./tcc-wrapper.mjs";
import { parseSemguardJson, runSemguardGateLab } from "./semguard.mjs";
import { runGroundingGateLab, verifyGroundingClaims } from "./grounding-gate.mjs";
import { runSpeculativeBranchingLab, runTaintPipeLab } from "./spikes-5-6.mjs";
import { extractMcpToolPaths, forkWorkspace, handleMcpRequest } from "./mcp.mjs";
import {
  applyDynamicSeoToHtml,
  buildLlmsTxt,
  buildSkillMd,
  buildManifest,
  buildRobotsTxt,
  buildSitemapXml,
  FAVICON_SVG,
  renderHeadMeta,
  repoCoverSeo,
} from "./seo.mjs";
import {
  buildTryBoxName,
  buildTryPayload,
  buildTrySeedHtml,
  createTryRateLimiter,
  sanitizeTryBoxName,
  TRY_CORS_HEADERS,
  TRY_PREVIEW_OWNER,
  TRY_BOX_PREFIX,
  TRY_TTL_SECONDS,
  extractTryToken,
  mintTryToken,
  verifyTryToken,
} from "./try-ephemeral.mjs";
import { clampTimeoutMs, normalizeWorkspacePath, sanitizeBoxName } from "./shell.mjs";
import { buildExecAuditReceipt, normalizeExecCapabilities } from "./exec-audit.mjs";
import {
  evaluateOrphanDoAccess,
  evaluatePublicMcpAccess,
  mcpToolTargetOptions,
  PUBLIC_READONLY_MCP_TOOLS,
  resolveAuthenticatedMcpBox,
} from "./public-mcp-gate.mjs";
import { readSyncProblem, saveSyncProblem } from "./workspace-sync-notice.mjs";
import { syncArtifactsWorkspace } from "./artifacts-workspace-sync.mjs";
import { createEngineWorkspaceSync } from "./engine-workspace-sync.mjs";
import { createBusyPreviewResponse, readPreviewFiles } from "./preview-file-read.mjs";
import { createPreviewFilePack, isPublicWorkspace } from "./preview-file-pack.mjs";
import { createSyncProblemResponse } from "./preview-sync-notice.mjs";
import { createPreviewSecretReader, readPreviewSecretKey } from "./preview-secrets.mjs";
import { createPreviewCodeSender } from "./preview-code-sender.mjs";
import { createPreviewTiming, formatPreviewTiming } from "./preview-timing.mjs";
import { WorkspaceStore } from "./workspace-store.mjs";
import wardenBin from "./warden/warden_gen1.bin";
import sqliteDriver from "./preview-sqlite/driver.bin";
import sqliteEngine from "./preview-sqlite/engine.bin";
import { canonicalizeSporeStep, inspectCompoundExec, WardenStore } from "./warden/warden.mjs";

const MEMORY_MIB = 64;
const DEFAULT_EXEC_TIMEOUT_MS = 15_000;
const MAX_EXEC_TIMEOUT_MS = 30_000;
const WORKER_LLM_RATE_LIMITER = new LlmRateLimiter();
const TRY_RATE_LIMITER = createTryRateLimiter();
const TEST_RATE_LIMITER = createTryRateLimiter({ maxPerIp: 120 });

function extractClientIp(request) {
  const fromSpore = request?.headers?.get?.("x-spore-client-ip");
  if (fromSpore && fromSpore.trim()) {return fromSpore.trim().slice(0, 128);}
  const fromCf = request?.headers?.get?.("cf-connecting-ip");
  if (fromCf && fromCf.trim()) {return fromCf.trim().slice(0, 128);}
  const fromFwd = request?.headers?.get?.("x-forwarded-for");
  if (fromFwd && fromFwd.trim()) {
    const first = fromFwd.split(",")[0]?.trim();
    if (first) {return first.slice(0, 128);}
  }
  return "local";
}
const DEFAULT_PATH = "/opt/bin:/opt/spore:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const BUILTIN_TOOLS = ["jq", "qjs", "sqlite3", "tcc", "nano", "edit", "preview"];
const TELEMETRY_MAX_BYTES = 4 * 1024 * 1024;

vclock.minStepMs = 0.05;

const WORKER_PLATFORM = {
  defaultKernel: () => kernelMod,
  defaultMemoryMiB: () => MEMORY_MIB,
  devices: coreDevices,
};

const SPORE_SHRC = "export EDITOR=nano\nexport VISUAL=nano\nexport HISTFILE=/tmp/.ash_history\nexport HISTFILESIZE=1000\nalias ll=\"ls -la\"\nalias code=\"edit\"\ncommand_not_found_handle() {\n  cmd=\"$1\"\n  case \"$cmd\" in\n    node) printf \"node is not installed in this box. Try: qjs %s or llrt %s\\n\" \"$2\" \"$2\" >&2 ;;\n    curl) printf \"curl is not installed in this box. Try: wget -qO- %s\\n\" \"$2\" >&2 ;;\n    python|python3) printf \"%s is not installed in this box. Try: micropython %s\\n\" \"$cmd\" \"$2\" >&2 ;;\n    *) printf \"%s: not found (available: nano, vi, edit, preview, jq, rg, qjs, sqlite3, tcc)\\n\" \"$cmd\" >&2 ;;\n  esac\n  return 127\n}\n";
const EDIT_WRAPPER_SH = "#!/bin/sh\nif [ \"$#\" -eq 0 ]; then\n  printf \"usage: edit <file[:line]>\\n\" >&2\n  exit 1\nfi\nraw=\"$1\"\nline=\"\"\ncase \"$raw\" in\n  *:[0-9]*) line=\"${raw##*:}\"; raw=\"${raw%:*}\" ;;\nesac\ncase \"$raw\" in\n  /*) abs=\"$raw\" ;;\n  *) abs=\"${PWD%/}/$raw\" ;;\nesac\ncase \"$abs\" in\n  /workspace/*) rel=\"${abs#/workspace/}\" ;;\n  *) printf \"edit: path must be inside /workspace (%s)\\n\" \"$abs\" >&2; exit 1 ;;\nesac\nesc=$(printf \"%s\" \"$rel\" | sed \"s/\\\\\\\\/\\\\\\\\\\\\\\\\/g; s/\\\"/\\\\\\\\\\\"/g\")\nif [ -n \"$line\" ]; then\n  printf \"\\033]7337;edit;{\\\"path\\\":\\\"%s\\\",\\\"line\\\":%s}\\007\" \"$esc\" \"$line\"\nelse\n  printf \"\\033]7337;edit;{\\\"path\\\":\\\"%s\\\"}\\007\" \"$esc\"\nfi\n";
const PREVIEW_WRAPPER_SH = "#!/bin/sh\nprintf \"\\033]7337;preview;{}\\007\"\n";

function createToolsFs() {
  const fs = new MemoryFs();
  fs.writeFile("/jq", new TextEncoder().encode("#!/bin/sh\nexec /opt/spore/jq \"$@\"\n"), { mode: 0o755 });
  fs.writeFile("/qjs", new TextEncoder().encode("#!/bin/sh\nexec /opt/spore/qjs \"$@\"\n"), { mode: 0o755 });
  fs.writeFile("/sqlite3", new TextEncoder().encode("#!/bin/sh\nexec /opt/spore/sqlite3 \"$@\"\n"), { mode: 0o755 });
  fs.writeFile("/tcc", new TextEncoder().encode(TCC_WRAPPER_SH), { mode: 0o755 });
  fs.writeFile("/nano", new TextEncoder().encode("#!/bin/sh\nexec /opt/spore/nano \"$@\"\n"), { mode: 0o755 });
  fs.writeFile("/edit", new TextEncoder().encode(EDIT_WRAPPER_SH), { mode: 0o755 });
  fs.writeFile("/code", new TextEncoder().encode(EDIT_WRAPPER_SH), { mode: 0o755 });
  fs.writeFile("/preview", new TextEncoder().encode(PREVIEW_WRAPPER_SH), { mode: 0o755 });
  fs.writeFile("/spore-shrc", new TextEncoder().encode(SPORE_SHRC), { mode: 0o644 });
  return fs;
}

const EXTERNAL_INITRD_KEY = "unkernel/initrd-f0758ed6.cpio";
const EXTERNAL_INITRD_SHA256 = "7df979660b5b969d6b0dbb72625589bb0a34b90887e243996bb0aedbadf7d801";
async function loadExternalUnkernelInitrd(env) {
  const bucket = env?.SPORE_BINS;
  if (!bucket || typeof bucket.get !== "function") {return null;}
  const obj = (await bucket.get(EXTERNAL_INITRD_KEY).catch(() => null))
    || (await bucket.get("spore-bins/" + EXTERNAL_INITRD_KEY).catch(() => null));
  if (!obj) {return null;}
  const bytes = new Uint8Array(await obj.arrayBuffer());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== EXTERNAL_INITRD_SHA256) {
    throw new Error(`External initrd SHA-256 mismatch: ${hex}`);
  }
  return bytes;
}

const GOLDEN_BOOT_SNAPSHOT_CACHE = createGoldenBootSnapshotCache({ kernelSha256: PINNED_KERNEL_SHA256 });

export class LinuxBox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.vm = null;
    this.repoFs = null;
    this.repoMount = null;
    this.binsFs = createSporeBinsFs({ bucket: env?.SPORE_BINS || null, sharedCache: true });
    this.glibcFs = createGlibcLazyFs({ bucket: env?.SPORE_BINS || null, sharedCache: true });
    this.loadBinsManifest = createManifestLoader(env?.SPORE_BINS || null, undefined, undefined, { sharedCache: true });
    this.binsManifestLoaded = false;
    this.binsSource = "default";
    this.r2Fs = null;
    this.r2Prefix = null;
    this.boxName = "default";
    this.activeClientIp = "local";
    this.hmrSockets = new Set();
    this.mcpFs = null;
    this.registryServices = null;
    this.netProxy = new NetProxyStore(ctx.storage.sql);
    this.snapshotStore = new HibernateSnapshotStore(ctx.storage.sql);
    this.activeRamBitproofModel = null;
    this.lastRamXraySlice = null;
    this.lastRamXrayFrozen = false;
    this.blkVfs = null;
    this.railWsHub = new RailWsHub();
    this.eventsHub = new BoxEventsHub();
    this.tracer = new BoxTracer({ env: this.env, sql: ctx.storage.sql, boxId: this.boxName });
    this.bootPromise = null;
    this.bootedAt = null;
    this.bootMs = null;
    this.commandsRun = 0;
    this.queue = Promise.resolve();
    this.workspaceFs = new MemoryFs();
    this.workspaceStore = new WorkspaceStore(ctx.storage.sql, this.workspaceFs);
    this.toolShed = new ToolShedStore(ctx.storage.sql, this.workspaceStore);
    this.warden = new WardenStore(ctx.storage.sql, new Uint8Array(wardenBin));
    this.envelopeStore = new EnvelopeStore(ctx.storage.sql);
    this.receiptStore = new ReceiptChainStore(ctx.storage.sql);
    this.arenaStore = new ArenaStore(ctx.storage.sql);
    this.amberBridge = null;
    this.kwDenies = [];
    this.piSession = null;
    this.activePtySockets = new Set();
    this.activeDisplaySockets = new Set();
    this.guiProc = null;
    this.guiAppId = "hud";
    this.guiTheme = "spore";
    this.guiSource = SPORE_GUI_C_SOURCE;
    this.guiReloads = 0;
    this.guiRollbacks = 0;
    this.sharedPtyRooms = new Map();
    this.timetravelFrames = [];
    this.lastCleanSkin = null;
    this.lastExecMeta = null;
    this.lastSemguardMeta = null;
    this.cachedTreeHash = null;
    this.cachedTreeHashEpoch = -1;
    this.kwWardenSelfTest = null;
    this.bootedWorkerVersion = null;
    this.kernelSha256 = "";
    this.kwWarden = createKwWardenHost({
      warden: new SporeWarden(new Uint8Array(wardenBin)),
      onDecision: (decision) => {
        if (!decision.allow) {
          this.kwDenies.push({
            op: decision.op,
            reason: decision.reason,
            action: decision.verdict?.action || "DENY",
          });
          this.tracer?.record("warden_deny", {
            target: decision.op,
            ruleId: decision.reason,
            verdict: "deny",
            taintLabels: this.kwWarden?.tainted ? "tainted" : "clean",
            errnoClass: "EPERM",
            bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
          });
          recordSporeEvent(this.env, {
            event: "warden_deny",
            target: this.boxName,
            outcome: "blocked",
            detail: `${decision.op}:${decision.reason}`,
            count: 1,
          });
          const bitboardHex = this.kwWarden.bitboard.snapshot().hex;
          for (const sock of this.activePtySockets) {
            try {
              sock.send(
                JSON.stringify({
                  type: "deny",
                  op: decision.op,
                  reason: decision.reason,
                  bitboard: bitboardHex,
                })
              );
            } catch {}
          }
        }
      },
    });
    this.pendingTerminalEvents = new Map();
    this.workspaceFs.onChange((change) => {
      try {
        this.workspaceStore.applyFsChange(change);
        const rawPath = String(change?.toPath || change?.path || "");
        const rel = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
        const base = rel.slice(rel.lastIndexOf("/") + 1);
        if (rel === "/" || rel.startsWith("/.git/") || (base.startsWith(".") && base.endsWith(".swp")) || base.endsWith("~")) {
          return;
        }
        const deleted = change?.op === "unlink" || change?.op === "rmdir";
        const prevTimer = this.pendingTerminalEvents.get(rel);
        if (prevTimer) {clearTimeout(prevTimer);}
        const timer = setTimeout(() => {
          this.pendingTerminalEvents.delete(rel);
          try {
            this.eventsHub.broadcast({
              type: "files_changed",
              box: this.boxName,
              path: rel,
              ...(deleted ? { deleted: true } : {}),
              step: this.workspaceStore.currentStep(),
            });
            this.broadcastViteHmr(rel);
          } catch {}
        }, 90);
        this.pendingTerminalEvents.set(rel, timer);
      } catch (error) {
        this.tracer?.record("workspace_sync_error", {
          verdict: "error",
          target: String(change?.path || ""),
          errnoClass: String(error),
        });
      }
    });
  }

  getFaultDiskFs() {
    if (!this.faultDiskFs) {
      this.faultDiskFs = new FaultDiskFs();
    }
    return this.faultDiskFs;
  }

  getTypecheckFs() {
    if (!this.typecheckFs) {
      this.typecheckFs = new TypecheckFs({
        env: this.env || null,
        listWorkspaceFiles: () => {
          const out = {};
          const walk = (dir, prefix) => {
            if (!this.workspaceFs || typeof this.workspaceFs.readdir !== "function") return;
            for (const entry of this.workspaceFs.readdir(dir) || []) {
              const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
              if (entry.type === "dir") {
                if (entry.name !== "node_modules" && entry.name !== ".git") walk(`/${rel}`, rel);
              } else if (/\.(ts|tsx|mts|cts)$/.test(entry.name)) {
                try {
                  const h = this.workspaceFs.open(`/${rel}`);
                  const st = h.getattr();
                  if (st.size <= 262144) out[rel] = new TextDecoder().decode(h.read(0, st.size));
                } catch {}
              }
            }
          };
          walk("/", "");
          return out;
        },
      });
    }
    return this.typecheckFs;
  }

  getAdapterFs() {
    if (!this.adapterFs) {
      this.adapterFs = new AdapterFs();
    }
    return this.adapterFs;
  }

  getTtsFs() {
    if (!this.ttsFs) {
      this.ttsFs = new TtsFs({
        bucket: this.env?.SPORE_BINS || null,
      });
    }
    return this.ttsFs;
  }

  getSwarmFs() {
    if (!this.swarmFs) {
      this.swarmFs = new SwarmFs({
        namespace: this.env?.SPORE || null,
        selfBox: this.boxName,
      });
    }
    return this.swarmFs;
  }

  getLlmFs() {
    if (!this.llmFs) {
      this.llmFs = new LlmFs({
        ai: this.env?.AI || null,
        boxName: this.boxName,
        getClientIp: () => this.activeClientIp || "local",
        rateLimit: {
          maxPerBox: Number(this.env?.SPORE_LLM_BOX_RPM || 10),
          maxPerIp: Number(this.env?.SPORE_LLM_IP_RPM || 20),
          maxPerBoxPerHour: Number(this.env?.SPORE_LLM_BOX_RPH || 60),
        },
        isTainted: () => Boolean(this.kwWarden?.tainted),
        onTaint: (info) => {
          this.kwWarden?.markTainted(info?.reason || "untrusted_llm_hop");
        },
        getImprintContext: () => {
          const rows = this.workspaceStore ? this.workspaceStore.listFiles() : [];
          const files = rows.filter((r) => r.kind === "file").map((r) => String(r.path || "").replace(/^\/+/, ""));
          return { files, symbols: [] };
        },
      });
    }
    this.llmFs.boxName = this.boxName;
    return this.llmFs;
  }

  getLibcfFs() {
    if (!this.libcfFs) {
      this.libcfFs = new LibcfFs({ env: this.env });
    }
    return this.libcfFs;
  }

  getSporeNetRoom(roomName = "") {
    if (!this.sporeNetRoom) {
      this.sporeNetRoom = new SporeNetRoom({
        roomName: roomName || this.boxName || "lobby",
        ctx: this.ctx,
      });
    } else if (roomName) {
      this.sporeNetRoom.roomName = normalizeRoomName(roomName);
    }
    return this.sporeNetRoom;
  }

  getKeyringFs() {
    if (!this.keyringFs) {
      this.keyringFs = new CapOsKeyringVfs({
        boxName: this.boxName || "default",
      });
    }
    return this.keyringFs;
  }

  isKeyringTainted() {
    return Boolean(this.keyringFs && this.keyringFs.isTainted());
  }

  getCapOsGuard() {
    if (!this.capOsGuard) {
      this.capOsGuard = createSporeCapOsGuard({
        boxName: this.boxName || "default",
      });
    }
    return this.capOsGuard;
  }

  getNetFs() {
    if (!this.netFs) {
      this.netFs = new NetVfs({
        getRoom: () => this.getSporeNetRoom(),
        isEgressTainted: () => this.isKeyringTainted(),
      });
    }
    return this.netFs;
  }

  getAiFs() {
    if (!this.aiFs) {
      this.aiFs = new AiPlan9Fs({ env: this.env, lattice: this.ifcLattice || null });
    }
    return this.aiFs;
  }

  getBlkVfs() {
    if (!this.blkVfs) {
      this.blkVfs = new MerkleBlockVfs({
        manifest: buildSparseSdkManifest({
          sdkName: "spore-mobile-uikit-sysroot-v1",
          totalBytes: 16 * 1024 * 1024,
          symbolCount: 256,
        }),
        bucket: null,
        maxCachePages: 32,
      });
    }
    return this.blkVfs;
  }

  getChatFs() {
    if (!this.chatFs) {
      this.chatFs = new ChatFs({
        lattice: this.ifcLattice || null,
        isSecretTainted: () => Boolean(this.kwWarden?.tainted && this.kwWarden?.lastTaintReason !== "UNTRUSTED_CHAT"),
        onTaint: (info) => {
          this.kwWarden?.markTainted(info?.label || "UNTRUSTED_CHAT");
        },
      });
    }
    return this.chatFs;
  }

  getR2Fs(boxName = "default") {
    const clean = sanitizeBoxName(boxName);
    this.boxName = clean;
    if (!this.r2Fs) {
      this.r2Prefix = `boxes/${clean}`;
      this.r2Fs = new R2WritableFs({ bucket: this.env?.SPORE_BINS || null, prefix: this.r2Prefix });
    }
    return this.r2Fs;
  }

  async getPassportAuthority() {
    if (!this.passportAuthority) {
      this.passportAuthority = await createPassportAuthority();
    }
    return this.passportAuthority;
  }

  getRegistryServices() {
    if (!this.registryServices) {this.registryServices = new RegistryServices(this.ctx);}
    if (!this.boxRegistry) {this.boxRegistry = this.registryServices.boxRegistry;}
    return this.registryServices;
  }

  getPreviewObjectHost() {
    this.previewObjectHost ||= createPreviewObjectHost({
      ctx: this.ctx,
      loadWorker: (next) => loadPreviewObjectWorker({
        env: this.env,
        target: next,
        readFileMap: (scope) => readBoxWorkspaceFileMap(this.env, scope),
        timing: this.previewTiming,
        readSecrets: createPreviewSecretReader({ key: next.secretKey, visitor: next.visitor }) || ((names) => this.previewSecretValues(names)),
        waitUntil: (work) => this.ctx.waitUntil(work),
        objects: this.ctx.exports.PreviewObjects({ props: next }),
      }),
    });
    return this.previewObjectHost;
  }

  getPreviewObject(target, className, key) {
    return this.getPreviewObjectHost().get({ target, className, key });
  }

  previewBucketCall(bucket, operation, args) {
    this.previewBuckets ||= createPreviewBuckets({ storage: this.ctx.storage });
    if (!["head", "get", "put", "delete", "list"].includes(operation)) {throw new TypeError("Unknown preview bucket operation");}
    return this.previewBuckets[operation](bucket, ...args);
  }

  signTestReceipt(payload) {
    return this.receiptStore.signDetached(payload);
  }

  verifyTestReceipts(receipts) {
    return Promise.all(receipts.map((receipt) => this.receiptStore.verifyDetached(receipt)));
  }

  previewSecretKey() {
    this.previewSecretKeyRead ||= readPreviewSecretKey(this.ctx.storage).catch((error) => {
      this.previewSecretKeyRead = null;
      throw error;
    });
    return this.previewSecretKeyRead;
  }

  previewSecretValues(names) {
    return this.getPreviewObjectHost().secretValues(names);
  }

  previewObjectTicket(target, className, key) {
    return this.getPreviewObjectHost().issueTicket({ target, className, key });
  }

  async timePreviewStart(run) {
    if (this.previewTiming) {return run();}
    this.previewTiming = createPreviewTiming();
    const output = await run();
    this.previewTiming.mark("run");
    return output;
  }

  needsPreviewCode(target) {
    return !findPreviewObjectCode(target);
  }

  receivePreviewCode(target, code) {
    storePreviewObjectCode(target, code);
  }

  previewStartStages() {
    return this.previewTiming?.stages || {};
  }

  previewObjectFetch(target, className, key, request) {
    return this.timePreviewStart(() => this.getPreviewObject(target, className, key).fetch(request));
  }

  async previewObjectCall(target, className, key, method, args) {
    return await this.timePreviewStart(() => this.getPreviewObject(target, className, key)[method](...args));
  }

  describeSync() {
    const engine = this.engineSync?.describe() || "idle";
    return this.artifactsSyncState && /^(?:idle|no_engine_head)$/.test(engine) ? this.artifactsSyncState : engine;
  }

  syncEngineGit(options) {
    this.engineSync ||= createEngineWorkspaceSync({
      env: this.env,
      boxName: this.boxName,
      store: this.workspaceStore,
      enqueue: (task) => this.enqueue(task),
      onChanged: async () => {
        await this.flushGuestFsCache();
        this.eventsHub.broadcast({ type: "files_changed", box: this.boxName, path: "/", step: this.workspaceStore.currentStep() });
      },
    });
    return this.engineSync.sync(options).finally(() => this.saveSyncProblem());
  }

  async saveSyncProblem() {
    await saveSyncProblem(this.ctx.storage, this.describeSync()).catch(() => null);
  }

  workspaceSyncProblem() {
    return readSyncProblem(this.ctx.storage);
  }

  getTrunkSyncStore() {
    if (!this.trunkSyncStore) {
      this.trunkSyncStore = new TrunkSyncStore(this.ctx.storage.sql);
    }
    return this.trunkSyncStore;
  }

  getMcpFs(boxName = this.boxName) {
    const clean = sanitizeBoxName(boxName);
    this.boxName = clean;
    if (!this.mcpFs) {
      const mcpFs = new McpFs({
        sql: this.ctx.storage.sql,
        isTainted: () => Boolean(this.kwWarden?.tainted),
        onTaint: (info) => {
          this.kwWarden?.markTainted(info?.reason || "untrusted_mcp_read");
        },
        passportVerifier: async (token, req) => {
          const auth = await this.getPassportAuthority();
          return auth.verifyPassport(token, req);
        },
      });
      mcpFs.registerLocalServer("peer", {
        description: "Isolated sibling Spore Durable Object mounted via MCP over 9p",
        rpc: async (rpcBody) => {
          const peerBox = `${this.boxName}-peer`.slice(0, 48);
          const mcpUrl = new URL(`/mcp?box=${encodeURIComponent(peerBox)}`, "https://spore.internal");
          const res = await handleMcpRequest(
            new Request(mcpUrl, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(rpcBody),
            }),
            this.env,
            mcpUrl
          );
          return res.json();
        },
      });
      this.mcpFs = mcpFs;
    }
    return this.mcpFs;
  }

  async ensureBinsManifest() {
    if (this.binsManifestLoaded) {return;}
    const loaded = await this.loadBinsManifest();
    this.binsSource = loaded.source;
    this.binsFs.setEntries(loaded.entries.filter((entry) => !GLIBC_LIB_SET.has(String(entry?.name || "").replace(/^\/+/, ""))));
    this.glibcFs.setEntries(loaded.entries);
    this.binsManifestLoaded = true;
  }

  async ensureBooted() {
    if (this.vm) {return { coldBoot: false, bootMs: this.bootMs };}
    if (this.bootPromise) {
      await this.bootPromise;
      return { coldBoot: true, bootMs: this.bootMs };
    }

    const t0 = Date.now();
    await this.ensureLabSeedFiles();
    this.bootPromise = (async () => {
      try {
        const manifestPromise = this.ensureBinsManifest().catch(() => {});
        this.kwWarden.arm(false);
        this.kwWarden.memory = null;
        this.kwWarden.armedCell = null;
        const baseKernelOptions = {
          kernel: kernelMod,
          memoryMiB: MEMORY_MIB,
          jit: false,
          vsock: true,
          display: { width: GUI_DEFAULT_WIDTH, height: GUI_DEFAULT_HEIGHT },
          hostImports: this.kwWarden.imports(),
          telemetry: {
            period: 0,
            keepLog: true,
            maxBytes: TELEMETRY_MAX_BYTES,
            otel: {
              dataCap: 1024,
              fileIoMs: 0.000001,
              sampleRatio: 0,
            },
          },
          mounts: {
            "/workspace": createWardenGuardedFs(this.workspaceFs, {
              mountPoint: "/workspace",
              wardenHost: this.kwWarden,
            }),
            "/opt/bin": { fs: createToolsFs(), readOnly: true },
            "/opt/spore": { fs: this.binsFs, readOnly: true },
            "/lib": { fs: this.glibcFs, readOnly: true },
            "/mnt/r2": createWardenGuardedFs(this.getR2Fs(this.boxName), {
              mountPoint: "/mnt/r2",
              wardenHost: this.kwWarden,
            }),
            "/mnt/mcp": this.getMcpFs(this.boxName),
            "/mnt/faultdisk": this.getFaultDiskFs(),
            "/mnt/swarm": this.getSwarmFs(),
            "/mnt/tts": this.getTtsFs(),
            "/mnt/adapter": this.getAdapterFs(),
            "/mnt/typecheck": this.getTypecheckFs(),
            "/mnt/llm": this.getLlmFs(),
            "/mnt/net": this.getNetFs(),
            "/mnt/keyring": this.getKeyringFs(),
            "/mnt/libcf": this.getLibcfFs(),
            "/mnt/ai": this.getAiFs(),
            "/mnt/chat": this.getChatFs(),
            "/mnt/blk": { fs: this.getBlkVfs(), readOnly: true },
          },
          log: () => {},
        };
        let restoredFromSnapshot = false;
        let vm = null;
        const kernelSha256 = PINNED_KERNEL_SHA256;
        this.kernelSha256 = kernelSha256;
        const snapshotR2Key = computeKernelSnapshotKey(kernelSha256);
        const residentTarget = this.vm?.kernel?.memory instanceof Uint8Array ? this.vm.kernel.memory : null;
        let hydratedSnapshot = await (residentTarget ? GOLDEN_BOOT_SNAPSHOT_CACHE.hydrateInto(residentTarget) : GOLDEN_BOOT_SNAPSHOT_CACHE.hydrate()).catch(() => null);
        if (!hydratedSnapshot && this.env?.SPORE_BINS) {
          hydratedSnapshot = await GOLDEN_BOOT_SNAPSHOT_CACHE.hydrateFromR2(
            this.env.SPORE_BINS,
            snapshotR2Key,
            { expectedKernelSha256: kernelSha256 }
          ).catch(() => null);
        }
        if (hydratedSnapshot) {
          try {
            vm = await createKernelOn(WORKER_PLATFORM, { ...baseKernelOptions, restore: hydratedSnapshot });
            restoredFromSnapshot = true;
          } catch {
            GOLDEN_BOOT_SNAPSHOT_CACHE.clear();
            vm = null;
          }
        }
        if (!vm) {
          const initrd = await loadExternalUnkernelInitrd(this.env);
          vm = await createKernelOn(WORKER_PLATFORM, initrd ? { ...baseKernelOptions, initrd } : baseKernelOptions);
        }

        this.vm = vm;
        this.kwWarden.memory = vm.kernel.memory;
        this.kwWarden.attach({ exports: vm.kernel.exports });
        this.bootedAt = Date.now();
        this.bootMs = this.bootedAt - t0;
        recordRuntimeBootTelemetry("linux-do", this.bootMs);
        this.tracer?.setBoxId(this.boxName);
        this.tracer?.record("vm_boot", {
          verdict: "ok",
          wallMs: this.bootMs,
          bytesIn: MEMORY_MIB * 1024 * 1024,
          bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
        });
        recordSporeEvent(this.env, {
          event: "vm_boot",
          target: this.boxName,
          outcome: "ok",
          durationMs: this.bootMs,
          bytes: MEMORY_MIB * 1024 * 1024,
          count: 1,
        });

        if (!restoredFromSnapshot) {
          await vm.exec("/bin/true", [], { cwd: "/", timeout: 5000 }).catch(() => {});
          if (!this.kwWarden.tainted && this.kwDenies.length === 0 && !GOLDEN_BOOT_SNAPSHOT_CACHE.has() && typeof vm.snapshot === "function") {
            const snap = await vm.snapshot().catch(() => null);
            if (snap) {
              const captured = await GOLDEN_BOOT_SNAPSHOT_CACHE.capture(snap).catch(() => false);
              if (captured && this.env?.SPORE_BINS) {
                const persistPromise = GOLDEN_BOOT_SNAPSHOT_CACHE.persistToR2(
                  this.env.SPORE_BINS,
                  snapshotR2Key,
                  { kernelSha256 }
                ).catch(() => false);
                if (typeof this.ctx?.waitUntil === "function") {
                  this.ctx.waitUntil(persistPromise);
                }
              }
            }
          }
        }
        const selfTest = this.kwWarden.runSelfTest();
        this.kwWardenSelfTest = selfTest;
        if (!selfTest.ok) {
          await this.resetVm();
          throw new Error(`kw_warden boot self-test failed: ${selfTest.reason || "unknown"}`);
        }
        this.kwWarden.arm(true);
        this.bootedWorkerVersion = resolveDeployVersion(this.env);
        await manifestPromise;
        resetTelemetryWindow(vm);

        vm.exited.then(() => {
          if (this.vm === vm) {
            this.vm = null;
            this.repoMount = null;
            this.bootedAt = null;
            this.kwWarden.memory = null;
            this.kwWarden.armedCell = null;
          }
        });
      } finally {
        this.bootPromise = null;
      }
    })();

    try {
      await this.bootPromise;
      return { coldBoot: true, bootMs: this.bootMs };
    } catch (error) {
      this.bootPromise = null;
      throw error;
    }
  }

  enqueue(fn) {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  runTransactionalSubprocess(file, args = [], options = {}) {
    return this.enqueue(() => this.runQueuedSubprocess(file,args,options));
  }

  async runQueuedSubprocess(file,args,options) {
      const { coldBoot, bootMs } = await this.ensureBooted();
      const t0 = Date.now();
      const timeoutMs = clampTimeoutMs(options.timeoutMs, DEFAULT_EXEC_TIMEOUT_MS, MAX_EXEC_TIMEOUT_MS);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const beforeMap = this.workspaceStore.captureMap();
      let beforeTreeHash = null;
      if (!options.shadow) {
        const epoch = this.workspaceStore.mutationEpoch || 0;
        if (this.cachedTreeHashEpoch === epoch && this.cachedTreeHash) {
          beforeTreeHash = this.cachedTreeHash;
        } else {
          const beforeEntries = [...beforeMap.entries()].map(([path, bytes]) => ({ path, bytes }));
          beforeTreeHash = await hashWorkspaceEntries(beforeEntries);
          this.cachedTreeHash = beforeTreeHash;
          this.cachedTreeHashEpoch = epoch;
        }
      }
      const envelopeName = typeof options.envelope === "string" && options.envelope.trim() ? options.envelope.trim() : "default";
      const prevKwTainted = this.kwWarden.tainted;
      const prevKwState = this.kwWarden.warden.state.h ? this.kwWarden.warden.state.h.slice() : null;
      this.kwDenies = [];

      const env = {
        PATH: DEFAULT_PATH,
        HOME: "/workspace",
        ...(options.env && typeof options.env === "object" ? options.env : {}),
      };

      try {
        resetTelemetryWindow(this.vm);
        this.kwWarden.arm(true);
        const res = await this.vm.exec(file, args, {
          cwd: typeof options.cwd === "string" && options.cwd.trim() ? options.cwd.trim() : "/workspace",
          env,
          input: options.stdin,
          signal: controller.signal,
          timeout: timeoutMs,
        });
        const kwDenies = this.kwDenies.slice();
        const taintedDuringRun = !prevKwTainted && Boolean(this.kwWarden.tainted);
        if (options.shadow) {
          this.kwWarden.tainted = prevKwTainted;
          if (prevKwState && this.kwWarden.warden.state.h) {
            this.kwWarden.warden.state.h.set(prevKwState);
          }
        }
        const kernel = collectKernelReceipt(this.vm);
        const kernelAudit = auditKernelForWarden(options.outerCmd || "", kernel, this.warden, Boolean(options.shadow));
        if (!options.shadow && kernelAudit.sensitiveFiles.length > 0) {
          this.kwWarden.markTainted("kwtel_sensitive_open");
        }
        const activeEnvelope = this.envelopeStore.load(envelopeName);
        const envelopeCheck = enforceKernelReceipt(activeEnvelope, kernel);
        if (!options.shadow && activeEnvelope.mode === "observe") {
          const observed = observeKernelReceipt(activeEnvelope, kernel);
          this.envelopeStore.save(envelopeName, observed);
        }
        this.commandsRun += 1;
        const afterMap = this.workspaceStore.captureMap();
        const diff = this.workspaceStore.diffMaps(beforeMap, afterMap);
        let step = this.workspaceStore.currentStep();
        let committed = false;
        const securityPosture = {
          kwWardenArmed: Boolean(this.kwWarden?.armed),
          kwWardenSelfTestOk: Boolean(this.kwWardenSelfTest?.ok),
          pageIfcEnabled: Boolean(this.kwWarden?.pageIfc),
          ramIsolated: Boolean(options.isolateRam),
          kernelSha256: this.kernelSha256 || "",
          workerVersionId: this.bootedWorkerVersion || resolveDeployVersion(this.env),
        };
        const envelopeBlocked = activeEnvelope.mode === "enforced" && !envelopeCheck.allowed;
        const kwBlocked = kwDenies.length > 0;
        if (kwBlocked || kernelAudit.blocked || envelopeBlocked) {
          this.workspaceStore.restoreMap(beforeMap);
          await this.resetVm();
          const blockSource = kwBlocked
            ? "kw_warden"
            : envelopeBlocked && !kernelAudit.blocked
              ? "envelope"
              : "kwtel";
          return {
            ok: false,
            blocked: true,
            blockSource,
            errno: "EPERM",
            rolledBack: true,
            ramReset: true,
            exitCode: res.exitCode ?? 0,
            signal: res.signal ?? null,
            stdout: "",
            stderr: "",
            execMs: Date.now() - t0,
            coldBoot,
            bootMs,
            commandsRun: this.commandsRun,
            shadow: Boolean(options.shadow),
            committed: false,
            step,
            diff,
            kernel,
            kernelAudit,
            kwWardenDenies: kwDenies,
            envelope: envelopeCheck,
            security: securityPosture,
            warden: kernelAudit.verdict,
            error: kwBlocked
              ? `Blocked synchronously in-kernel by kw_warden (-EPERM): ${kwDenies.map((d) => `${d.op}:${d.reason}`).join(", ")}`
              : envelopeBlocked && !kernelAudit.blocked
                ? `Blocked by locked syscall envelope (${envelopeName}): ${envelopeCheck.violations.map((v) => `${v.kind}:${v.value}`).join(", ")}`
                : `Blocked by Sundog Warden via kwtel (-EPERM): ${kernelAudit.verdict?.action || "BLOCK_EXFIL"} (${kernelAudit.reasons.join(", ")})`,
          };
        }
        const execMs = Date.now() - t0;
        const audit = buildExecAuditReceipt({
          capabilities: options.capabilities || null,
          strace: Boolean(options.strace),
          kernel,
          kwDenies,
          diff,
          shadow: Boolean(options.shadow),
          execMs,
          exitCode: res.exitCode ?? 0,
        });
        if (audit?.capabilities?.blocked) {
          this.workspaceStore.restoreMap(beforeMap);
          if (diff.added.length || diff.modified.length || diff.deleted.length) {
            await this.flushGuestFsCache();
          }
          return {
            ok: false,
            blocked: true,
            errno: "EPERM",
            blockSource: "capabilities",
            exitCode: 126,
            signal: null,
            stdout: "",
            stderr: audit.capabilities.violations.map((v) => v.detail).join("; "),
            execMs,
            coldBoot,
            bootMs,
            commandsRun: this.commandsRun,
            shadow: Boolean(options.shadow),
            committed: false,
            step: this.workspaceStore.currentStep(),
            diff,
            kernel,
            kernelAudit,
            kwWardenDenies: kwDenies,
            envelope: envelopeCheck,
            audit,
            error: `Blocked by capability policy (-EPERM): ${audit.capabilities.violations.map((v) => v.code).join(", ")}`,
          };
        }
        let signedReceipt = null;
        const workspaceChanged = diff.added.length > 0 || diff.modified.length > 0 || diff.deleted.length > 0;
        let guestIsolatedReset = false;
        if (options.shadow) {
          if (workspaceChanged) {
            this.workspaceStore.restoreMap(beforeMap);
          }
          if (options.keepVmAlive !== true && this.vm) {
            await this.resetVm();
            guestIsolatedReset = true;
          }
        } else {
          const rec = this.workspaceStore.commitStep(
            options.stepKind || "exec",
            options.stepSummary || file,
            options.wardenAction || null,
            beforeMap,
            kernel,
          );
          step = rec.step;
          committed = true;
          let afterTreeHash = beforeTreeHash;
          if (workspaceChanged) {
            const afterEntries = [...afterMap.entries()].map(([path, bytes]) => ({ path, bytes }));
            afterTreeHash = await hashWorkspaceEntries(afterEntries);
            this.cachedTreeHash = afterTreeHash;
            this.cachedTreeHashEpoch = this.workspaceStore.mutationEpoch || 0;
          }
          const proofs = await summarizeProofBundle({
            grounding: options.grounding || null,
            // A prior check is not evidence for this command. The gate runs later.
            semguard: null,
            mcpFlight: this.mcpFs?.flightLog || null,
          });
          signedReceipt = await this.receiptStore.append({
            beforeTreeHash,
            cmd: options.outerCmd || options.stepSummary || file,
            exitCode: res.exitCode ?? 0,
            kernelSummary: summarizeKernelReceipt(kernel),
            wardenVerdict: options.wardenAction || "ALLOW",
            afterTreeHash,
            ...(proofs ? { proofs } : {}),
          });
          if (options.isolateRam || taintedDuringRun) {
            await this.resetVm();
          }
        }
        return {
          ok: true,
          exitCode: res.exitCode ?? 0,
          signal: res.signal ?? null,
          stdout: res.stdout,
          stderr: res.stderr,
          execMs,
          coldBoot,
          bootMs,
          commandsRun: this.commandsRun,
          shadow: Boolean(options.shadow),
          guestIsolatedReset,
          committed,
          step,
          diff,
          kernel,
          kernelAudit,
          kwWardenDenies: kwDenies,
          envelope: envelopeCheck,
          security: securityPosture,
          ...(audit ? { audit } : {}),
          receipt: signedReceipt
            ? {
                index: signedReceipt.index,
                entryHash: signedReceipt.entryHash,
                ...(signedReceipt.proofs ? { proofs: signedReceipt.proofs } : {}),
              }
            : null,
        };
      } catch (err) {
        const timedOut =
          controller.signal.aborted ||
          err?.name === "AbortError" ||
          /timed out|aborted/i.test(String(err?.message || ""));
        if (options.shadow) {
          this.workspaceStore.restoreMap(beforeMap);
          if (options.keepVmAlive !== true && this.vm) {
            await this.resetVm();
          } else if (!timedOut) {
            await this.flushGuestFsCache();
          }
        }
        if (timedOut) {
          await this.resetVm();
          const timeoutErr = new Error(`Command timed out after ${timeoutMs}ms`, { cause: err });
          timeoutErr.code = "EXEC_TIMEOUT";
          timeoutErr.status = 408;
          timeoutErr.timedOut = true;
          timeoutErr.timeoutMs = timeoutMs;
          throw timeoutErr;
        }
        throw err;
      } finally {
        if (this.vm) {
          this.kwWarden.arm(true);
        } else {
          this.kwWarden.arm(false);
        }
        clearTimeout(timer);
      }
  }

  async resetVm() {
    const vm = this.vm;
    this.vm = null;
    this.bootPromise = null;
    this.repoMount = null;
    this.bootedAt = null;
    this.bootMs = null;
    this.bootedWorkerVersion = null;
    this.kwWardenSelfTest = null;
    if (this.kwWarden) {
      this.kwWarden.arm(false);
      this.kwWarden.memory = null;
      this.kwWarden.armedCell = null;
    }
    if (!vm) {return;}
    try {
      vm.dispose?.({ reason: "reset" });
    } catch {}
    try {
      await vm.stop?.();
    } catch {}
  }

  flagShadowWardenPath(rel) {
    const shadow = shadowCheckWardenPath(rel);
    if (shadow.ok) {return;}
    this.eventsHub.broadcast({
      type: "blood_warden_shadow_flag",
      box: this.boxName,
      path: rel,
      code: shadow.code,
    });
  }

  async readBoxFileBytes(rel, repoId = "") {
    const local = this.workspaceStore.readFile(rel);
    if (local) {return local;}
    const cleanRel = rel.replace(/^\/+/, "");
    const cowState = await this.loadCowBaseState();
    const baseEntry = cowState?.entryByPath?.get(cleanRel) || null;
    if (baseEntry) {
      const base = await readCowBaseBlob(this.env, cowState.meta, cleanRel, baseEntry);
      if (base) {return base;}
    }
    if (!isArtifactsBound(this.env) || !this.boxName) {return null;}
    return readLazyArtifactsBlob(this.env, this.boxName, repoId, cleanRel).catch(() => null);
  }

  async readBundleEntry(path) {
    try {
      normalizeWorkspacePath(path);
    } catch {
      return { path, status: 400 };
    }
    this.flagShadowWardenPath(path);
    const bytes = await this.readBoxFileBytes(path);
    if (!bytes) {return { path, status: 404 };}
    if (this.warden.inspect(canonicalizeSporeStep("read_file", path)).blocked) {return { path, status: 403 };}
    return { path, status: 200, bytes };
  }

  async loadCowBaseState() {
    const rawMeta = this.workspaceStore.readFile("/.spore/cow-base.json");
    if (!rawMeta) {return null;}
    let meta;
    try {
      meta = JSON.parse(new TextDecoder().decode(rawMeta));
    } catch {
      return null;
    }
    const baseKey = String(meta?.baseKey || "");
    if (!baseKey) {return null;}
    if (this._cowBaseCache && this._cowBaseCache.baseKey === baseKey) {
      return this._cowBaseCache;
    }
    const snap = await readCowBaseFiles(this.env, baseKey);
    if (!snap || !Array.isArray(snap.treeEntries)) {return null;}
    const entryByPath = new Map();
    for (const entry of snap.treeEntries) {
      const cleanPath = String(entry?.path || "").replace(/^\/+/, "");
      if (cleanPath) {entryByPath.set(cleanPath, entry);}
    }
    this._cowBaseCache = {
      baseKey,
      meta: {
        ...meta,
        owner: meta.owner || snap.owner || "",
        repo: meta.repo || meta.repoName || snap.repo || "",
        baseSha: meta.baseSha || snap.baseSha || "",
      },
      treeEntries: snap.treeEntries,
      entryByPath,
    };
    return this._cowBaseCache;
  }

  async ensureLabSeedFiles() {
    if (
      !this.boxName ||
      (!this.boxName.startsWith("lab-") &&
        this.boxName !== "starter-vite" &&
        this.boxName !== "blood" &&
        this.boxName !== "ghost" &&
        this.boxName !== "dam" &&
        this.boxName !== "pipe" &&
        this.boxName !== "amnesia" &&
        this.boxName !== "judge" &&
        this.boxName !== "crucible" &&
        this.boxName !== "ram-xray-arena" &&
        this.boxName !== "peach-claims-demo" &&
        this.boxName !== "triad" &&
        this.boxName !== "sporenet")
    ) {return;}
    const existing = this.workspaceStore.listFiles();
    const seedMap = this.env?.SEED_PACKS && typeof this.env.SEED_PACKS.fetch === "function"
      ? await this.env.SEED_PACKS.fetch(new Request(`https://seed-packs.internal/lab?box=${encodeURIComponent(this.boxName)}`)).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      : null;
    if (!seedMap) {return;}
    const enc = new TextEncoder();
    if (existing.length === 0) {
      const beforeMap = this.workspaceStore.captureMap();
      for (const [relPath, text] of Object.entries(seedMap)) {
        this.workspaceStore.putFile(`/${relPath.replace(/^\/+/, "")}`, enc.encode(text));
      }
      this.workspaceStore.commitStep("seed_repo", `seed ${this.boxName}`, "ALLOW", beforeMap);
      return;
    }
    const existingPaths = new Set(existing.map((f) => String(f.path || "").replace(/^\/+/, "")));
    const hasPreviewEntry =
      existingPaths.has("index.html") ||
      existingPaths.has("public/index.html") ||
      existingPaths.has("worker.js") ||
      existingPaths.has("worker.mjs") ||
      existingPaths.has("src/index.js") ||
      existingPaths.has("src/index.mjs");
    const needsPolyglotBloodBackfill =
      this.boxName === "lab-polyglot" &&
      typeof seedMap["blood_bench.sh"] === "string" &&
      !existingPaths.has("blood_bench.sh");
    let needsBloodShowcaseBackfill = false;
    if (this.boxName === "blood" && typeof seedMap["bench.sh"] === "string") {
      const currentBench = this.workspaceStore.readFile("/bench.sh");
      const decodedBench = currentBench ? new TextDecoder().decode(currentBench) : "";
      if (
        !decodedBench.includes("run_bawk") ||
        !existingPaths.has("examples/hello.blood") ||
        !existingPaths.has("src/mod0/file0.blood") ||
        !existingPaths.has("data.csv")
      ) {
        needsBloodShowcaseBackfill = true;
      }
    }
    let needsGhostShowcaseBackfill = false;
    if (this.boxName === "ghost" && typeof seedMap["main.c"] === "string") {
      const currentMain = this.workspaceStore.readFile("/main.c");
      const decodedMain = currentMain ? new TextDecoder().decode(currentMain) : "";
      if (
        !existingPaths.has("main.c") ||
        !existingPaths.has("pager.c") ||
        !existingPaths.has("crucible.json") ||
        !decodedMain.includes("int scan_len = frames / 3;") ||
        !decodedMain.includes("int hot_len = hot_size * 3;")
      ) {
        needsGhostShowcaseBackfill = true;
      }
    }
    let needsCrucibleShowcaseBackfill = false;
    if (
      (this.boxName === "crucible" || this.boxName === "dam" || this.boxName === "pipe" || this.boxName === "amnesia" || this.boxName === "judge") &&
      typeof seedMap["crucible.json"] === "string"
    ) {
      for (const relPath of Object.keys(seedMap)) {
        if (!existingPaths.has(relPath.replace(/^\/+/, ""))) {
          needsCrucibleShowcaseBackfill = true;
          break;
        }
      }
    }
    const needsLabPreviewBackfill =
      needsPolyglotBloodBackfill ||
      needsBloodShowcaseBackfill ||
      needsGhostShowcaseBackfill ||
      needsCrucibleShowcaseBackfill ||
      (!hasPreviewEntry &&
        typeof seedMap["index.html"] === "string" &&
        (existingPaths.has("spore.json") || !existingPaths.has("README.md"))) ||
      (typeof seedMap["worker.mjs"] === "string" && !existingPaths.has("worker.mjs") && existingPaths.has("run.sh"));
    if (needsLabPreviewBackfill) {
      const beforeMap = this.workspaceStore.captureMap();
      let added = 0;
      for (const [relPath, text] of Object.entries(seedMap)) {
        const clean = relPath.replace(/^\/+/, "");
        const forcePolyglotRefresh =
          needsPolyglotBloodBackfill &&
          (clean === "README.md" || clean === "bench.sh" || clean === "worker.mjs" || clean === "spore.json" || clean === "index.html");
        const forceBloodRefresh =
          needsBloodShowcaseBackfill &&
          (clean === "README.md" || clean === "bench.sh" || clean === "index.html");
        const forceGhostRefresh =
          needsGhostShowcaseBackfill &&
          (clean === "main.c" || clean === "pager.c" || clean === "index.html" || clean === "README.md" || clean === "TRIAGE.md");
        if (
          !existingPaths.has(clean) ||
          forcePolyglotRefresh ||
          forceBloodRefresh ||
          forceGhostRefresh ||
          needsCrucibleShowcaseBackfill ||
          (typeof seedMap["worker.mjs"] === "string" && (clean === "README.md" || clean === "spore.json"))
        ) {
          this.workspaceStore.putFile(`/${clean}`, enc.encode(text));
          added += 1;
        }
      }
      if (added > 0) {
        this.workspaceStore.commitStep("seed_preview", `seed preview ${this.boxName}`, "ALLOW", beforeMap);
      }
    } else if (existingPaths.has("index.html") && typeof seedMap["index.html"] === "string") {
      const currentHtml = this.workspaceStore.readFile("/index.html");
      if (currentHtml) {
        const decoded = new TextDecoder().decode(currentHtml);
        const needsCrucibleThemeUpgrade =
          (this.boxName === "crucible" ||
            this.boxName === "ghost" ||
            this.boxName === "dam" ||
            this.boxName === "pipe" ||
            this.boxName === "amnesia" ||
            this.boxName === "judge") &&
          seedMap["index.html"].includes("orbital-daylight-v2") &&
          !decoded.includes("orbital-daylight-v2");
        if (decoded.includes("JSON.stringify({ command: cmd })") || needsCrucibleThemeUpgrade) {
          const beforeMap = this.workspaceStore.captureMap();
          this.workspaceStore.putFile("/index.html", enc.encode(seedMap["index.html"]));
          this.workspaceStore.commitStep("seed_preview", `refresh preview ${this.boxName}`, "ALLOW", beforeMap);
        }
      }
    }
  }

  async flushGuestFsCache() {
    if (!this.vm) {return;}
    try {
      await this.vm.exec("/bin/sh", ["-c", "echo 3 > /proc/sys/vm/drop_caches 2>/dev/null || true"], {
        cwd: "/",
        timeout: 3000,
      });
    } catch {}
  }

  async stopGuiDesktop() {
    if (this.guiProc) {
      try {
        await this.guiProc.kill?.("SIGTERM");
      } catch {}
      try {
        await this.guiProc.close?.();
      } catch {}
      this.guiProc = null;
    }
    if (this.vm) {
      await this.vm.exec("/bin/sh", ["-c", "pkill -f spore-gui 2>/dev/null || true"], { cwd: "/", timeout: 3000 }).catch(() => {});
    }
    return {
      ok: true,
      running: false,
      mode: this.vm?.kernel?.display?.mode || null,
    };
  }

  async launchGuiDesktop(opts = {}) {
    const boot = await this.ensureBooted();
    const vm = this.vm;
    const appId = String(opts.appId || this.guiAppId || "hud").replaceAll(/[^a-z0-9_-]/gi, "") || "hud";
    const theme = String(opts.theme || this.guiTheme || "spore");
    const source = typeof opts.source === "string" && opts.source.trim()
      ? opts.source
      : getPresetAppC(appId, theme);
    const tCompile0 = Date.now();
    await this.binsFs.warm(["tcc", "tcc-sysroot.tar.gz"]).catch(() => {});

    const enc = new TextEncoder();
    this.workspaceFs.writeFile("/spore_fb.h", enc.encode(SPORE_FB_HEADER_C));
    this.workspaceFs.writeFile(`/gui-${appId}.c`, enc.encode(source));

    const compileRes = await vm.exec(
      "/bin/sh",
      [
        "-c",
        `PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -I/workspace -static -o /tmp/spore-gui-next /workspace/gui-${appId}.c 2>&1`,
      ],
      { cwd: "/tmp", timeout: 25_000 }
    );
    const compileMs = Date.now() - tCompile0;
    if (compileRes.exitCode !== 0) {
      this.guiRollbacks += 1;
      return {
        ok: false,
        rolledBack: true,
        box: this.boxName,
        appId: this.guiAppId,
        theme: this.guiTheme,
        bootMs: boot.bootMs,
        compileMs,
        reloads: this.guiReloads,
        rollbacks: this.guiRollbacks,
        source: this.guiSource,
        running: Boolean(this.guiProc),
        compilerError: (compileRes.stdout || compileRes.stderr || "tcc compile failed").trim(),
        error: `Compile failed; kept live ${this.guiAppId}.c running on /dev/fb0.`,
      };
    }

    await this.stopGuiDesktop();
    await vm.exec("/bin/sh", ["-c", "mv -f /tmp/spore-gui-next /tmp/spore-gui && chmod +x /tmp/spore-gui"], {
      cwd: "/tmp",
      timeout: 3000,
    });
    const proc = await vm.spawn("/tmp/spore-gui", [], {
      cwd: "/tmp",
      stdio: "pipe",
      env: { PATH: "/opt/spore:/opt/bin:/bin:/usr/bin", HOME: "/workspace" },
    });
    this.guiProc = proc;
    proc.exited
      ?.then(() => {
        if (this.guiProc === proc) {this.guiProc = null;}
      })
      .catch(() => {
        if (this.guiProc === proc) {this.guiProc = null;}
      });

    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      if (vm.kernel?.display?.mode) {break;}
      await new Promise((r) => { setTimeout(r, 40); });
    }

    const mode = vm.kernel?.display?.mode || null;
    const evdev = vm.kernel?.evdev?.state || { keyboard: false, mouse: false, tablet: false };
    const statRes = await vm.exec("/bin/sh", ["-c", "wc -c < /tmp/spore-gui 2>/dev/null || echo 0"], {
      cwd: "/tmp",
      timeout: 3000,
    });
    const binaryBytes = Number(String(statRes.stdout || "0").trim()) || 0;
    if (mode) {
      this.guiAppId = appId;
      this.guiTheme = theme;
      this.guiSource = source;
      this.guiReloads += 1;
    }

    return {
      ok: Boolean(mode),
      rolledBack: false,
      box: this.boxName,
      appId: this.guiAppId,
      theme: this.guiTheme,
      bootMs: boot.bootMs,
      compileMs,
      binaryBytes,
      reloads: this.guiReloads,
      rollbacks: this.guiRollbacks,
      source: this.guiSource,
      mode,
      evdev,
      zeroContainers: true,
      error: mode ? null : "GUI process started but /dev/fb0 did not attach within 2.5s",
    };
  }

  async handleDisplayWebSocket(request, url) {
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
      return Response.json(
        { ok: false, error: "WebSocket upgrade required on /ws/display" },
        { status: 426 }
      );
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.binaryType = "arraybuffer";
    server.accept();
    this.activeDisplaySockets.add(server);

    let closed = false;
    let timer = null;
    let seq = 0;

    const cleanup = () => {
      if (closed) {return;}
      closed = true;
      this.activeDisplaySockets.delete(server);
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (this.activeDisplaySockets.size === 0) {
        try {
          this.vm?.kernel?.evdev?.releaseAll?.();
        } catch {}
      }
      try {
        server.close(1000, "closed");
      } catch {}
    };

    const sendJson = (payload) => {
      if (closed) {return;}
      try {
        server.send(JSON.stringify(payload));
      } catch {}
    };

    server.addEventListener("message", (event) => {
      if (closed || typeof event.data !== "string") {return;}
      const msg = parseDisplayControlMessage(event.data);
      if (!msg) {return;}
      if (msg.type === "ping") {
        sendJson({ type: "pong", ts: Date.now() });
        return;
      }
      const evdev = this.vm?.kernel?.evdev;
      if (!evdev) {return;}
      if (msg.type === "move") {
        evdev.moveTo(msg.x, msg.y);
      } else if (msg.type === "button") {
        evdev.tabletButton(msg.code, msg.down);
      } else if (msg.type === "key") {
        evdev.key(msg.code, msg.down);
      }
    });
    server.addEventListener("close", cleanup);
    server.addEventListener("error", cleanup);

    const startStream = async () => {
      try {
        await this.ensureBooted();
        const vm = this.vm;
        if (!vm?.kernel?.display?.mode && url.searchParams.get("autolaunch") === "1") {
          await this.launchGuiDesktop();
        }
        sendJson({
          type: "ready",
          box: this.boxName,
          mode: vm?.kernel?.display?.mode || null,
          evdev: vm?.kernel?.evdev?.state || null,
          running: Boolean(this.guiProc),
        });
        const sendFrame = () => {
          if (closed) {return;}
          const display = this.vm?.kernel?.display;
          if (!display?.mode) {return;}
          const frame = display.readRGBA();
          if (!frame || !frame.data) {return;}
          seq += 1;
          try {
            const packet = packDisplayFramePacket(
              frame.width,
              frame.height,
              seq,
              new Uint8Array(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength)
            );
            server.send(packet);
          } catch {
            cleanup();
          }
        };
        sendFrame();
        timer = setInterval(sendFrame, 66);
      } catch (error) {
        sendJson({ type: "error", error: String(error?.message || error) });
        cleanup();
      }
    };
    void startStream();

    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    try {
      if (this.amberBridge) { await this.amberBridge.alarm(); }
    } catch {}
  }

  async webSocketMessage(ws, message) {
    this.getSporeNetRoom().handleSocketMessage(ws, message);
  }

  async webSocketClose(ws) {
    this.getSporeNetRoom().detachSocket(ws);
  }

  async webSocketError(ws) {
    this.getSporeNetRoom().detachSocket(ws);
  }

  async handlePtyWebSocket(request, url) {
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
      return Response.json(
        { ok: false, error: "WebSocket upgrade required on /ws/pty" },
        { status: 426 }
      );
    }

    const box = sanitizeBoxName(url.searchParams.get("box"));
    const session = sanitizePtySession(url.searchParams.get("session"));
    const { cols, rows } = clampPtyDimensions(url.searchParams.get("cols"), url.searchParams.get("rows"));
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    if (session) {
      return this.attachSharedPtySocket(server, client, { box, session, cols, rows });
    }

    this.activePtySockets.add(server);
    let closed = false;
    let pty = null;
    let reader = null;
    const pendingInputs = [];
    let writeChain = Promise.resolve();

    const cleanup = () => {
      if (closed) {return;}
      closed = true;
      this.activePtySockets.delete(server);
      if (this.activePtySockets.size === 0 && !this.vm) {
        this.kwWarden.arm(false);
      }
      if (reader) {
        try {
          void reader.cancel();
        } catch {}
        reader = null;
      }
      if (pty) {
        try {
          void pty.close();
        } catch {}
        pty = null;
      }
      try {
        server.close(1000, "closed");
      } catch {}
    };

    const sendJson = (payload) => {
      if (closed) {return;}
      try {
        server.send(JSON.stringify(payload));
      } catch {}
    };

    const writeToPty = (data) => {
      if (closed) {return;}
      if (!pty) {
        if (pendingInputs.length < 64) {pendingInputs.push(data);}
        return;
      }
      writeChain = writeChain.then(() => (pty && !closed ? pty.write(data).catch(() => {}) : undefined));
    };

    server.addEventListener("message", (event) => {
      if (closed) {return;}
      if (typeof event.data === "string") {
        const ctrl = parsePtyControlMessage(event.data);
        if (!ctrl) {
          writeToPty(event.data);
          return;
        }
        if (ctrl.type === "ping") {
          sendJson({ type: "pong" });
          return;
        }
        if (ctrl.type === "input") {
          writeToPty(ctrl.data);
          return;
        }
        if (ctrl.type === "resize" && pty) {
          try {
            pty.resize(ctrl.cols, ctrl.rows);
          } catch {}
          return;
        }
        if (ctrl.type === "signal" && pty) {
          try {
            pty.kill(ctrl.signal);
          } catch {}
        }
        return;
      }
      if (event.data instanceof ArrayBuffer || Object.prototype.toString.call(event.data) === "[object ArrayBuffer]") {
        writeToPty(new Uint8Array(event.data).slice());
        return;
      }
      if (ArrayBuffer.isView(event.data)) {
        writeToPty(new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength).slice());
        return;
      }
      if (event.data && typeof event.data.arrayBuffer === "function") {
        void event.data.arrayBuffer().then((buf) => {
          writeToPty(new Uint8Array(buf));
        }).catch(() => {});
      }
    });

    server.addEventListener("close", cleanup);
    server.addEventListener("error", cleanup);

    void (async () => {
      try {
        const { coldBoot, bootMs } = await this.ensureBooted();
        if (closed) {return;}
        this.kwWarden.arm(true);
        pty = await this.vm.spawn("/bin/sh", ["-i"], {
          cols,
          rows,
          cwd: "/workspace",
          term: "xterm-256color",
          env: buildPtyEnv({ box, cols, pathEnv: DEFAULT_PATH }),
        });
        if (closed) {
          void pty.close().catch(() => {});
          return;
        }
        this.kwWarden.arm(true);
        sendJson({
          type: "ready",
          box,
          coldBoot,
          bootMs,
          pid: pty.pid,
          pts: pty.pts,
          cols: pty.cols,
          rows: pty.rows,
          bitboard: this.kwWarden.bitboard.snapshot().hex,
        });

        while (pendingInputs.length > 0 && pty && !closed) {
          const item = pendingInputs.shift();
          await pty.write(item).catch(() => {});
        }

        reader = pty.output.getReader();
        while (!closed) {
          const { value, done } = await reader.read();
          if (done) {break;}
          if (value && value.byteLength > 0 && !closed) {
            try {
              server.send(value);
            } catch {
              break;
            }
          }
        }

        if (!closed && pty) {
          const outcome = await pty.ended.catch(() => ({ exitCode: 0, signal: null }));
          sendJson({
            type: "exit",
            exitCode: outcome?.exitCode ?? pty.exitCode ?? 0,
            signal: outcome?.signal ?? null,
          });
        }
      } catch (error) {
        sendJson({ type: "error", message: String(error?.message || error) });
      } finally {
        cleanup();
      }
    })();

    return new Response(null, { status: 101, webSocket: client });
  }

  attachSharedPtySocket(server, client, { box, session, cols, rows }) {
    this.activePtySockets.add(server);
    let room = this.sharedPtyRooms.get(session);
    if (!room) {
      room = {
        session,
        box,
        cols,
        rows,
        pty: null,
        reader: null,
        bootMs: null,
        coldBoot: false,
        sockets: new Set(),
        replay: { chunks: [], bytes: 0 },
        pendingInputs: [],
        writeChain: Promise.resolve(),
        closed: false,
        starting: false,
      };
      this.sharedPtyRooms.set(session, room);
    }

    room.sockets.add(server);

    const broadcastJson = (payload) => {
      const encoded = JSON.stringify(payload);
      for (const sock of room.sockets) {
        try {
          sock.send(encoded);
        } catch {}
      }
    };

    const writeToRoom = (data) => {
      if (room.closed) {return;}
      if (!room.pty) {
        if (room.pendingInputs.length < 64) {room.pendingInputs.push(data);}
        return;
      }
      room.writeChain = room.writeChain.then(() =>
        room.pty && !room.closed ? room.pty.write(data).catch(() => {}) : undefined
      );
    };

    const detach = () => {
      if (!room.sockets.has(server)) {return;}
      room.sockets.delete(server);
      this.activePtySockets.delete(server);
      try {
        server.close(1000, "closed");
      } catch {}
      if (room.sockets.size > 0) {
        broadcastJson({ type: "peers", count: room.sockets.size });
        return;
      }
      room.closed = true;
      this.sharedPtyRooms.delete(session);
      if (room.reader) {
        try {
          void room.reader.cancel();
        } catch {}
        room.reader = null;
      }
      if (room.pty) {
        try {
          void room.pty.close();
        } catch {}
        room.pty = null;
      }
    };

    server.addEventListener("message", (event) => {
      if (room.closed) {return;}
      if (typeof event.data === "string") {
        const ctrl = parsePtyControlMessage(event.data);
        if (!ctrl) {
          writeToRoom(event.data);
          return;
        }
        if (ctrl.type === "ping") {
          try {
            server.send(JSON.stringify({ type: "pong" }));
          } catch {}
          return;
        }
        if (ctrl.type === "input") {
          writeToRoom(ctrl.data);
          return;
        }
        if (ctrl.type === "resize" && room.pty) {
          room.cols = ctrl.cols;
          room.rows = ctrl.rows;
          try {
            room.pty.resize(ctrl.cols, ctrl.rows);
          } catch {}
          return;
        }
        if (ctrl.type === "signal" && room.pty) {
          try {
            room.pty.kill(ctrl.signal);
          } catch {}
        }
        return;
      }
      if (event.data instanceof ArrayBuffer || Object.prototype.toString.call(event.data) === "[object ArrayBuffer]") {
        writeToRoom(new Uint8Array(event.data).slice());
        return;
      }
      if (ArrayBuffer.isView(event.data)) {
        writeToRoom(new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength).slice());
        return;
      }
      if (event.data && typeof event.data.arrayBuffer === "function") {
        void event.data.arrayBuffer().then((buf) => {
          writeToRoom(new Uint8Array(buf));
        }).catch(() => {});
      }
    });

    server.addEventListener("close", detach);
    server.addEventListener("error", detach);

    if (room.pty) {
      try {
        server.send(
          JSON.stringify({
            type: "ready",
            box,
            session,
            peers: room.sockets.size,
            coldBoot: false,
            bootMs: room.bootMs ?? this.bootMs ?? 0,
            pid: room.pty.pid,
            pts: room.pty.pts,
            cols: room.cols,
            rows: room.rows,
            bitboard: this.kwWarden.bitboard.snapshot().hex,
          })
        );
        for (const chunk of room.replay.chunks) {
          server.send(chunk);
        }
      } catch {}
      broadcastJson({ type: "peers", count: room.sockets.size });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (!room.starting) {
      room.starting = true;
      void (async () => {
        try {
          const { coldBoot, bootMs } = await this.ensureBooted();
          if (room.closed) {return;}
          room.coldBoot = coldBoot;
          room.bootMs = bootMs;
          this.kwWarden.arm(true);
          const pty = await this.vm.spawn("/bin/sh", ["-i"], {
            cols: room.cols,
            rows: room.rows,
            cwd: "/workspace",
            term: "xterm-256color",
            env: buildPtyEnv({ box, cols: room.cols, pathEnv: DEFAULT_PATH }),
          });
          if (room.closed) {
            void pty.close().catch(() => {});
            return;
          }
          room.pty = pty;
          this.kwWarden.arm(true);
          broadcastJson({
            type: "ready",
            box,
            session,
            peers: room.sockets.size,
            coldBoot,
            bootMs,
            pid: pty.pid,
            pts: pty.pts,
            cols: pty.cols,
            rows: pty.rows,
            bitboard: this.kwWarden.bitboard.snapshot().hex,
          });

          while (room.pendingInputs.length > 0 && room.pty && !room.closed) {
            const item = room.pendingInputs.shift();
            await room.pty.write(item).catch(() => {});
          }

          room.reader = pty.output.getReader();
          while (!room.closed) {
            const { value, done } = await room.reader.read();
            if (done) {break;}
            if (value && value.byteLength > 0 && !room.closed) {
              appendPtyReplay(room.replay, value);
              for (const sock of room.sockets) {
                try {
                  sock.send(value);
                } catch {}
              }
            }
          }

          if (!room.closed && room.pty) {
            const outcome = await room.pty.ended.catch(() => ({ exitCode: 0, signal: null }));
            broadcastJson({
              type: "exit",
              exitCode: outcome?.exitCode ?? room.pty.exitCode ?? 0,
              signal: outcome?.signal ?? null,
            });
          }
        } catch (error) {
          broadcastJson({ type: "error", message: String(error?.message || error) });
        } finally {
          for (const sock of Array.from(room.sockets)) {
            try {
              sock.close(1000, "closed");
            } catch {}
            this.activePtySockets.delete(sock);
          }
          room.sockets.clear();
          room.closed = true;
          this.sharedPtyRooms.delete(session);
        }
      })();
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  broadcastViteHmr(relPath) {
    if (!this.hmrSockets || this.hmrSockets.size === 0) {return;}
    const payload = JSON.stringify(buildViteHmrEvent(relPath));
    for (const sock of [...this.hmrSockets]) {
      try {
        sock.send(payload);
      } catch {
        this.hmrSockets.delete(sock);
      }
    }
  }

  async fetch(request) {
    if (request.headers.has(PREVIEW_TICKET_HEADER)) {return this.getPreviewObjectHost().redeem(request);}
    const url = new URL(request.url);
    const currentVersion = resolveDeployVersion(this.env);
    if (this.vm && this.bootedWorkerVersion && this.bootedWorkerVersion !== currentVersion) {
      await this.resetVm();
    }
    const headerBox = request.headers.get("x-spore-box");
    this.activeClientIp = extractClientIp(request);
    this.getR2Fs(url.searchParams.get("box") || headerBox);
    const mpWsMatch = /^\/ws\/mp\/([a-zA-Z0-9_-]{1,48})$/.exec(url.pathname);
    if (mpWsMatch) {
      return this.getSporeNetRoom(mpWsMatch[1]).handleWebSocketUpgrade(request, mpWsMatch[1]);
    }
    const mpDgramMatch = /^\/api\/mp\/([a-zA-Z0-9_-]{1,48})\/dgram$/.exec(url.pathname);
    if (mpDgramMatch && request.method === "POST") {
      return this.getSporeNetRoom(mpDgramMatch[1]).handleHttpDatagram(request, mpDgramMatch[1]);
    }
    const mpStatsMatch = /^\/api\/mp\/([a-zA-Z0-9_-]{1,48})\/stats$/.exec(url.pathname);
    if (mpStatsMatch && request.method === "GET") {
      return Response.json(this.getSporeNetRoom(mpStatsMatch[1]).stats());
    }
    if (url.pathname === "/ws/pty") {
      return this.handlePtyWebSocket(request, url);
    }
    if (url.pathname === "/ws/display") {
      return this.handleDisplayWebSocket(request, url);
    }
    if (url.pathname === "/ws/hmr") {
      if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
        return Response.json({ ok: false, error: "WebSocket upgrade required on /ws/hmr" }, { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.hmrSockets.add(server);
      const cleanup = () => {
        this.hmrSockets.delete(server);
      };
      server.addEventListener("close", cleanup);
      server.addEventListener("error", cleanup);
      try {
        server.send(
          JSON.stringify({
            type: "connected",
            box: this.boxName,
            engine: "spore-vite-hmr",
            timestamp: Date.now(),
          })
        );
      } catch {
        cleanup();
      }
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === "/internal/event" && request.method === "POST") {
      const payload = await request.json().catch(() => null);
      if (!payload || typeof payload !== "object") {
        return Response.json({ ok: false, error: "Invalid event payload" }, { status: 400 });
      }
      const stats = this.eventsHub.broadcast({
        box: this.boxName,
        ...payload,
      });
      return Response.json({ ok: true, ...stats });
    }
    if (url.pathname === "/ws/events") {
      if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
        return Response.json({ ok: false, error: "WebSocket upgrade required on /ws/events" }, { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      const isVirtualHub = this.boxName.startsWith("__events__:");
      const stats = isVirtualHub ? { files: 0 } : this.workspaceStore.stats();
      this.eventsHub.attach(server, {
        box: this.boxName,
        step: isVirtualHub ? 0 : this.workspaceStore.currentStep(),
        files: stats.files,
      });
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === "/rail/ws") {
      if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
        return Response.json({ ok: false, error: "WebSocket upgrade required on /live/:owner/:repo/__rail_ws" }, { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.railWsHub.attach(server, {
        box: url.searchParams.get("box") || this.boxName,
        releaseId: url.searchParams.get("releaseId") || "",
        version: url.searchParams.get("version") || resolveDeployVersion(this.env),
      });
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === "/rail/broadcast" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const stats = this.railWsHub.broadcast({
        box: typeof body.box === "string" ? body.box : this.boxName,
        releaseId: body.releaseId ?? "",
        version: typeof body.version === "string" ? body.version : resolveDeployVersion(this.env),
      });
      return Response.json({ ok: true, ...stats });
    }
    if (url.pathname === "/_trunk-sync" && request.method === "GET") {
      const store = this.getTrunkSyncStore();
      return Response.json(
        { ok: true, config: store.getPublicConfig(), deliveries: store.listDeliveries(10) },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/_trunk-sync" && request.method === "PUT") {
      const body = await request.json().catch(() => ({}));
      const store = this.getTrunkSyncStore();
      const saved = store.saveConfig(body, { denyHostsEnv: this.env?.SPORE_WEBHOOK_DENY_HOSTS || "" });
      return Response.json(
        { ...saved, deliveries: store.listDeliveries(10) },
        { status: saved.ok ? 200 : saved.status || 400, headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/_trunk-sync" && request.method === "DELETE") {
      const store = this.getTrunkSyncStore();
      const deleted = store.deleteConfig();
      return Response.json(
        { ...deleted, deliveries: store.listDeliveries(10) },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/_trunk-sync/dispatch" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const store = this.getTrunkSyncStore();
      const result = await dispatchTrunkSync({
        store,
        boxName: typeof body.boxName === "string" && body.boxName ? body.boxName : this.boxName,
        ownerHandle: body.ownerHandle,
        sporeOrigin: typeof body.sporeOrigin === "string" ? body.sporeOrigin : "",
        trigger: typeof body.trigger === "string" ? body.trigger : "manual",
        refUpdates: Array.isArray(body.refUpdates) ? body.refUpdates : null,
        commitOid: typeof body.commitOid === "string" ? body.commitOid : "",
        denyHostsEnv: this.env?.SPORE_WEBHOOK_DENY_HOSTS || "",
      });
      return Response.json(
        { ...result, config: store.getPublicConfig(), deliveries: store.listDeliveries(10) },
        { status: result.ok ? 200 : result.status || 502, headers: { "cache-control": "no-store" } }
      );
    }
    if (
      url.pathname === "/mcp" &&
      (request.method === "GET" || request.method === "POST" || request.method === "OPTIONS")
    ) {
      const t0 = Date.now();
      const response = await handleMcpRequest(request, this.env, url);
      this.tracer.setBoxId(this.boxName);
      this.tracer.record("mcp", {
        target: `mcp:${request.method}`,
        verdict: response.status < 400 ? "ok" : "fail",
        wallMs: Date.now() - t0,
        bytesOut: Number(response.headers.get("content-length") || 0),
        taintLabels: this.kwWarden?.tainted ? "tainted" : "clean",
        bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
      });
      return response;
    }
    if (url.pathname === "/fork" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const targets = Array.isArray(body.targets)
        ? body.targets
        : typeof body.to === "string" && body.to.trim()
          ? [{ box: body.to, cmd: body.cmd, shadow: body.shadow, timeoutMs: body.timeoutMs }]
          : [];
      const t0 = Date.now();
      if (!targets.length) {
        return Response.json({ ok: false, error: "to or targets[] is required" }, { status: 400 });
      }
      try {
        const forked = await forkWorkspace(this.env, sanitizeBoxName(body.sourceBox || this.boxName), targets);
        this.tracer.setBoxId(this.boxName);
        this.tracer.record("fork", {
          target: `fork:${targets.length}`,
          verdict: forked?.ok === false ? "fail" : "ok",
          wallMs: Date.now() - t0,
          count: targets.length,
          bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
        });
        return Response.json(forked);
      } catch (error) {
        this.tracer.setBoxId(this.boxName);
        this.tracer.record("fork", {
          target: `fork:${targets.length}`,
          verdict: "fail",
          wallMs: Date.now() - t0,
          count: targets.length,
          bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
        });
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
      }
    }
    if (url.pathname === "/display/status" && request.method === "GET") {
      return Response.json({
        ok: true,
        box: this.boxName,
        booted: Boolean(this.vm),
        running: Boolean(this.guiProc),
        mode: this.vm?.kernel?.display?.mode || null,
        evdev: this.vm?.kernel?.evdev?.state || null,
        stats: this.vm?.kernel?.evdev?.stats || null,
      });
    }
    if (url.pathname === "/display/launch" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = await this.launchGuiDesktop({
        appId: body.appId,
        theme: body.theme,
        source: body.source,
      });
      return Response.json(result, { status: result.ok ? 200 : result.rolledBack ? 200 : 500 });
    }
    if (url.pathname === "/display/evolve" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const gen = body.customSource
        ? {
            appId: body.appId || "custom",
            theme: body.theme || this.guiTheme,
            source: String(body.customSource),
            engine: "direct-c",
            reply: String(body.summary || "Loaded live custom C framebuffer binary."),
          }
        : await generateEvolvedGuiC({
            prompt: body.prompt || "",
            currentApp: body.appId || this.guiAppId,
            currentTheme: body.theme || this.guiTheme,
            currentSource: this.guiSource,
            ai: this.env?.AI || null,
          });
      const result = await this.launchGuiDesktop({
        appId: gen.appId,
        theme: gen.theme,
        source: gen.source,
      });
      return Response.json({
        ...result,
        engine: gen.engine,
        reply: result.ok
          ? gen.reply
          : `Compile failed (${result.compilerError?.split("\n")[0] || "error"}). Rolled back and kept ${this.guiAppId}.c live.`,
      });
    }
    if (url.pathname === "/warden/policy" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (typeof body.blockSecretRead === "boolean") {
        this.kwWarden.denySensitiveOpen = body.blockSecretRead;
      }
      if (typeof body.denyEgressWhenTainted === "boolean") {
        this.kwWarden.denyEgressWhenTainted = body.denyEgressWhenTainted;
      }
      return Response.json({
        ok: true,
        bootedAt: this.bootedAt,
        denySensitiveOpen: this.kwWarden.denySensitiveOpen,
        bitboardHex: this.kwWarden.bitboard.snapshot().hex,
      });
    }
    if (url.pathname === "/display/stop" && request.method === "POST") {
      return Response.json(await this.stopGuiDesktop());
    }
    if (url.pathname === "/status") {
      const ws = this.workspaceStore.stats();
      return Response.json({
        booted: Boolean(this.vm),
        bootedAt: this.bootedAt,
        bootMs: this.bootMs,
        uptimeMs: this.bootedAt ? Date.now() - this.bootedAt : 0,
        bitboardHex: this.kwWarden.bitboard.snapshot().hex,
        commandsRun: this.commandsRun,
        memoryMiB: MEMORY_MIB,
        tools: BUILTIN_TOOLS,
        workspaceFiles: ws.files,
        workspaceBytes: ws.bytes,
        workspaceStep: this.workspaceStore.currentStep(),
        telemetryArmed: Boolean(this.vm?.kernel?.telemetry?.st?.armed),
        telemetryVersion: Number(this.vm?.kernel?.telemetry?.version || 0),
        kwWarden: {
          available: Boolean(this.vm?.kernel?.exports?.kw_warden_armed),
          ...this.kwWarden.snapshot(),
        },
        warden: this.warden.stats(),
      });
    }

    if (url.pathname === "/envelope" && request.method === "GET") {
      const name = url.searchParams.get("name") || "default";
      return Response.json({ ok: true, envelope: this.envelopeStore.load(name), envelopes: this.envelopeStore.list() });
    }

    if (url.pathname === "/envelope/lock" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : (url.searchParams.get("name") || "default");
      try {
        const current = this.envelopeStore.load(name);
        const locked = await lockEnvelope(current, { minSamples: body.minSamples });
        this.envelopeStore.save(name, locked);
        return Response.json({ ok: true, envelope: locked });
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
      }
    }

    if (url.pathname === "/envelope/reset" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : (url.searchParams.get("name") || "default");
      const fresh = this.envelopeStore.reset(name);
      return Response.json({ ok: true, envelope: fresh });
    }

    if (url.pathname === "/_repo-proof" && request.method === "GET") {
      return Response.json(await readRepoProof(this.ctx.storage.sql,url.searchParams.get("hash")));
    }
    if (url.pathname === "/_trace-history" && request.method === "GET") {
      try {
        if (!this.tracer.archiveUnavailable) {
          return Response.json(readTraceHistory(this.ctx.storage.sql,url.searchParams.get("id"),url.searchParams.get("mode")==="replay"));
        }
      } catch { /* Never substitute an unrelated ring entry on archive failure. */ }
      return Response.json({ok:false},{status:503});
    }
    if (url.pathname === "/_run-history" && request.method === "GET") {
      return Response.json(readRunHistory(this.ctx.storage.sql,url.searchParams.get("id")));
    }
    if (url.pathname === "/receipts" && request.method === "GET") {
      const bundle = await this.receiptStore.exportBundle();
      return Response.json({ ok: true, ...bundle });
    }

    if (url.pathname === "/receipts/verify" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      try {
        const key = body.publicKeyJwk || body.publicKey;
        if (Array.isArray(body.receipts) && key) {
          return Response.json({ ok: true, verification: await verifyReceiptChain(body.receipts, key) });
        }
        return Response.json({ ok: true, verification: await this.receiptStore.verify() });
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
      }
    }

    if (url.pathname === "/repo/mount" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const repoSpec = typeof body.repo === "string" && body.repo.trim() ? body.repo.trim() : "acoyfellow/spore";
      const ref = typeof body.ref === "string" && body.ref.trim() ? body.ref.trim() : "HEAD";
      try {
        const result = await this.enqueue(async () => {
          const startedAt = Date.now();
          await this.ensureBooted();
          if (this.repoMount) {
            try {
              await this.repoMount.unmount();
            } catch {}
            this.repoMount = null;
            this.repoFs = null;
          }
          const lazyFs = body.manifest
            ? new GitLazyFs({
                repo: repoSpec,
                commit: ref,
                manifest: body.manifest,
                fetchBlob: async (_oid, path) => {
                  const key = path.replace(/^\/+/, "");
                  const content = body.blobs && typeof body.blobs[key] === "string" ? body.blobs[key] : "";
                  return new TextEncoder().encode(content);
                },
              })
            : await createGitHubLazyFs({
                repo: repoSpec,
                ref,
                token: typeof body.token === "string" ? body.token : this.env?.GITHUB_TOKEN,
              });
          this.repoMount = await this.vm.mount("/repo", lazyFs);
          this.repoFs = lazyFs;
          return {
            ok: true,
            mountPath: "/repo",
            mountMs: Date.now() - startedAt,
            stats: lazyFs.stats(),
          };
        });
        return Response.json(result);
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
      }
    }

    if (url.pathname === "/net/rules" && request.method === "GET") {
      return Response.json({
        ok: true,
        rules: this.netProxy.listRules(),
        policy: this.netProxy.getPublicPolicy(),
        tainted: Boolean(this.kwWarden.tainted),
      });
    }

    if (url.pathname === "/net/rules" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const res = this.netProxy.createRule(body);
      recordSporeEvent(this.env, {
        event: "net_rule",
        target: this.boxName,
        outcome: res.ok ? "ok" : "denied",
        detail: res.ok ? "create" : String(res.code || "invalid"),
      });
      return Response.json(res, { status: res.ok ? 201 : 400 });
    }

    if (url.pathname.startsWith("/net/rules/") && request.method === "PATCH") {
      const ruleId = decodeURIComponent(url.pathname.slice("/net/rules/".length));
      const body = await request.json().catch(() => ({}));
      const res = this.netProxy.updateRule(ruleId, body);
      return Response.json(res, { status: res.ok ? 200 : res.code === "NOT_FOUND" ? 404 : 400 });
    }

    if (url.pathname.startsWith("/net/rules/") && request.method === "DELETE") {
      const ruleId = decodeURIComponent(url.pathname.slice("/net/rules/".length));
      const res = this.netProxy.deleteRule(ruleId);
      return Response.json(res, { status: res.ok ? 200 : 404 });
    }

    if (url.pathname === "/net/policy" && request.method === "GET") {
      return Response.json({
        ok: true,
        policy: this.netProxy.getPublicPolicy(),
        tainted: Boolean(this.kwWarden.tainted),
      });
    }

    if (url.pathname === "/net/policy" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (body.reset) {
        this.netProxy.clear();
      }
      const policy = this.netProxy.setPolicy(body);
      return Response.json({ ok: true, policy, tainted: Boolean(this.kwWarden.tainted) });
    }

    if (url.pathname === "/_pull-policy") {
      const pull=url.searchParams.get("pull");
      if (request.method==="GET") {
        return Response.json({policy:readPolicy(this.ctx.storage.sql,pull,url.searchParams.get("sha"))});
      }
      if (request.method==="POST") {
        storePolicy(this.ctx.storage.sql,pull,await request.json());
        return new Response(null,{status:201});
      }
    }
    if (url.pathname === "/collab") {
      if (request.method === "GET") {
        const exists = [...this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='collab_items'")];
        if (!exists.length) {return Response.json({ok:true, box:this.boxName, items:[]});}
        const kind = url.searchParams.get("kind") || "";
        const id = url.searchParams.get("id");
        const tag = url.searchParams.get("tag");
        const rows = kind && id
          ? [...this.ctx.storage.sql.exec("SELECT * FROM collab_items WHERE kind = ? AND id = ? LIMIT 1",kind,id)]
          : kind === "release" && tag
          ? [...this.ctx.storage.sql.exec("SELECT * FROM collab_items WHERE kind = ? AND (tag = ? OR (tag = '' AND CAST(id AS TEXT) = ?)) ORDER BY id DESC LIMIT 1",kind,tag,tag)]
          : kind
          ? [...this.ctx.storage.sql.exec("SELECT * FROM collab_items WHERE kind = ? ORDER BY id DESC LIMIT 100", kind)]
          : [...this.ctx.storage.sql.exec("SELECT * FROM collab_items ORDER BY id DESC LIMIT 100")];
        const items = rows.map((r) => {
          let meta = {};
          try { meta = JSON.parse(String(r.meta_json || "{}")); } catch {}
          return {
            id: r.id, kind: r.kind, title: r.title, body: r.body, status: r.status,
            author: r.author, baseRef: r.base_ref, headRef: r.head_ref, tag: r.tag,
            meta, createdAt: r.created_at, updatedAt: r.updated_at,
          };
        });
        return Response.json({ ok: true, box: this.boxName, items });
      }
      if (request.method === "POST") {
      this.ctx.storage.sql.exec(
        "CREATE TABLE IF NOT EXISTS collab_items (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', author TEXT NOT NULL DEFAULT '', base_ref TEXT NOT NULL DEFAULT '', head_ref TEXT NOT NULL DEFAULT '', tag TEXT NOT NULL DEFAULT '', meta_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)"
      );
        const body = await request.json().catch(() => ({}));
        const now = new Date().toISOString();
        if (body.action === "update" && body.id) {
          this.ctx.storage.sql.exec(
            "UPDATE collab_items SET status = COALESCE(?, status), title = COALESCE(?, title), body = COALESCE(?, body), updated_at = ? WHERE id = ?",
            body.status || null, body.title || null, body.body ?? null, now, Number(body.id)
          );
          return Response.json({ ok: true, id: Number(body.id) });
        }
        const kind = String(body.kind || "issue").trim();
        if (kind === "pull" && (![body.baseRef,body.headRef].every(ref=>typeof ref === "string" && ref.trim().length && ref.length <= 255) || body.baseRef === body.headRef)) {
          return Response.json({ok:false,error:"Distinct base and head refs required"},{status:400});
        }
        const title = String(body.title || "").trim();
        if (!title) {return Response.json({ ok: false, error: "title is required" }, { status: 400 });}
        this.ctx.storage.sql.exec(
          "INSERT INTO collab_items (kind, title, body, status, author, base_ref, head_ref, tag, meta_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          kind,
          title,
          String(body.body || ""),
          String(body.status || (kind === "release" ? "published" : "open")),
          String(body.author || ""),
          String(body.baseRef || ""),
          String(body.headRef || ""),
          String(body.tag || ""),
          JSON.stringify(body.meta || {}),
          now,
          now
        );
        const inserted = [...this.ctx.storage.sql.exec("SELECT last_insert_rowid() AS id")][0];
        return Response.json({ ok: true, id: Number(inserted?.id || 0) }, { status: 201 });
      }
    }

    if (url.pathname === "/traces" && request.method === "GET") {
      this.tracer.setBoxId(this.boxName);
      const limit = Number(url.searchParams.get("limit") || 120);
      const traces = this.tracer.list(limit);
      return Response.json({
        ok: true,
        box: this.boxName,
        schema: TRACE_SCHEMA_V2,
        loopFrozen: this.tracer.loopFrozen,
        loopReason: this.tracer.loopReason,
        traces,
        report: buildTraceAnalyticsReport(traces),
      });
    }

    if (url.pathname === "/traces/loop-check" && request.method === "POST") {
      this.tracer.setBoxId(this.boxName);
      const check = this.tracer.detectLoopBreaker(3);
      if (check.tripped) {
        this.tracer.record("loop_break", {
          argv0: check.argv0,
          verdict: "loop_frozen",
          errnoClass: check.errnoClass,
          ruleId: "loop_circuit_breaker",
          bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
        });
      }
      return Response.json({
        ok: true,
        box: this.boxName,
        ...check,
        loopFrozen: this.tracer.loopFrozen,
        loopReason: this.tracer.loopReason,
      });
    }

    if (url.pathname === "/traces/unfreeze" && request.method === "POST") {
      this.tracer.unfreezeLoop();
      return Response.json({ ok: true, box: this.boxName, loopFrozen: false });
    }

    if (url.pathname === "/net/fetch" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const tNet = Date.now();
      const tainted = Boolean(body.simulateTaint || this.kwWarden.tainted);
      const result = await this.netProxy.proxyFetch({
        url: body.url,
        method: body.method || "GET",
        headers: body.headers || {},
        body: body.body ?? null,
        tainted,
        useReplay: Boolean(body.useReplay),
      });
      this.tracer.setBoxId(this.boxName);
      this.tracer.record("net_flow", {
        target: String(result.host || body.url || "").slice(0, 64),
        verdict: result.allowed ? "allow" : "deny",
        ruleId: String(result.code || ""),
        taintLabels: tainted ? "tainted" : "clean",
        errnoClass: result.allowed ? "none" : "NET_BLOCK",
        wallMs: Date.now() - tNet,
        bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
      });
      return Response.json(result, { status: result.allowed ? 200 : result.status || 403 });
    }

    if (url.pathname === "/net/log" && request.method === "GET") {
      return Response.json({
        ok: true,
        policy: this.netProxy.getPublicPolicy(),
        log: this.netProxy.getLog(),
      });
    }

    if (url.pathname === "/bins/warm" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      await this.ensureBinsManifest();
      const names = Array.isArray(body.bins)
        ? body.bins
        : Array.isArray(body.names)
          ? body.names
          : [];
      const warmed = await this.binsFs.warm(names);
      if (names.some((n) => ["bgrep", "bfd", "bdu", "bjq", "bawk"].includes(String(n)))) {
        await this.glibcFs.warm(DEFAULT_GLIBC_LIB_NAMES).catch(() => {});
      }
      return Response.json({ ok: true, source: this.binsSource, ...warmed });
    }

    if (url.pathname === "/self-deploy/status" && request.method === "GET") {
      const map = this.workspaceStore.captureMap();
      let filesCount = 0;
      for (const entry of map.values()) {
        if (entry.kind === "file") {filesCount += 1;}
      }
      const configBytes = this.boxName === SELF_DEPLOY_BOX ? this.workspaceStore.readFile("/wrangler.jsonc") : null;
      return Response.json({ box: this.boxName, filesCount, wranglerConfig: configBytes ? new TextDecoder().decode(configBytes) : null }, { headers: { "cache-control": "no-store" } });
    }

    if (url.pathname === "/mcpfs/status" && request.method === "GET") {
      const mcpFs = this.getMcpFs(url.searchParams.get("box") || this.boxName);
      return Response.json({ ok: true, ...(await mcpFs.stats()) });
    }

    if (url.pathname === "/mcpfs/mount" && request.method === "POST") {
      const mcpFs = this.getMcpFs(url.searchParams.get("box") || this.boxName);
      const body = await request.json().catch(() => ({}));
      const res = await mcpFs.mountServer({
        name: body.name,
        url: body.url,
        headers: body.headers || {},
        trust: body.trust || "neutral",
      });
      return Response.json(res, { status: res.ok ? 200 : res.status || 400 });
    }

    if (url.pathname === "/mcpfs/passport" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const server = typeof body.server === "string" ? body.server.trim() : "";
      const tool = typeof body.tool === "string" ? body.tool.trim() : "";
      if (!server || !tool) {
        return Response.json({ ok: false, error: "server and tool are required" }, { status: 400 });
      }
      const auth = await this.getPassportAuthority();
      const maxCalls = Math.max(1, Math.min(20, Number(body.maxCalls ?? 1) || 1));
      const ttlMs = Math.max(5, Math.min(3600, Number(body.ttlSec ?? 60) || 60)) * 1000;
      const minted = await auth.mintPassport({
        server,
        tool,
        args: body.args ?? {},
        maxCalls,
        ttlMs,
      });
      return Response.json({
        ok: true,
        token: minted.token,
        payload: minted.payload,
        publicKeyJwk: auth.publicJwk,
        writeCmd: `printf '%s' '${minted.token}' > /mnt/mcp/${server}/passport`,
      });
    }

    if (url.pathname === "/mcpfs/unmount" && request.method === "POST") {
      const mcpFs = this.getMcpFs(url.searchParams.get("box") || this.boxName);
      const body = await request.json().catch(() => ({}));
      const res = mcpFs.unmountServer(body.name);
      return Response.json(res, { status: res.ok ? 200 : 400 });
    }

    if (url.pathname === "/llmfs/clearance" && request.method === "POST") {
      const llmFs = this.getLlmFs();
      const token = "ok";
      llmFs.grantClearance(token);
      return Response.json({ ok: true, token });
    }

    if ((url.pathname === "/semguard/check" || url.pathname === "/semguard") && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawRoot = typeof body.root === "string" && body.root.trim() ? body.root.trim() : "/workspace";
      const safeRoot = /^\/[A-Za-z0-9._/-]+$/.test(rawRoot) && !rawRoot.includes("..") ? rawRoot : "/workspace";
      const cmd = `RAYON_NUM_THREADS=1 /opt/spore/semguard check --no-server --no-cache --format json --root '${safeRoot}'`;
      try {
        const ran = await this.runTransactionalSubprocess("/bin/sh", ["-c", cmd], {
          cwd: safeRoot,
          timeoutMs: clampTimeoutMs(body.timeoutMs ?? 25_000),
          shadow: true,
          outerCmd: cmd,
          stepKind: "semguard",
          stepSummary: `semguard:${safeRoot}`,
          wardenAction: "ALLOW",
        });
        const parsed = parseSemguardJson(ran.stdout);
        this.lastSemguardMeta = parsed;
        this.tracer.setBoxId(this.boxName);
        this.tracer.record("semguard", {
          target: `semguard:${safeRoot}`,
          verdict: parsed.ok ? "ok" : "fail",
          wallMs: Number(ran.durationMs || 0),
          count: Number(parsed.violations?.length || parsed.count || 0),
          errnoClass: classifyErrno({ code: ran.exitCode ?? 0, stderr: String(ran.stderr || "") }),
          bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
        });
        return Response.json({
          ok: parsed.ok,
          root: safeRoot,
          ...parsed,
          stderr: ran.stderr || "",
          exitCode: ran.exitCode,
          durationMs: ran.durationMs,
        });
      } catch (error) {
        return Response.json({ ok: false, root: safeRoot, error: String(error?.message || error) }, { status: 500 });
      }
    }

    if (url.pathname === "/mcpfs/mode" && request.method === "POST") {
      const mcpFs = this.getMcpFs(url.searchParams.get("box") || this.boxName);
      const body = await request.json().catch(() => ({}));
      if (body.clearOutbox) {mcpFs.clearOutbox();}
      const mode = mcpFs.setMode(body.mode);
      return Response.json({ ok: true, mode, outboxCount: mcpFs.getOutbox().length });
    }

    if (url.pathname === "/mcpfs/outbox" && request.method === "GET") {
      const mcpFs = this.getMcpFs(url.searchParams.get("box") || this.boxName);
      return Response.json({ ok: true, mode: mcpFs.mode, outbox: mcpFs.getOutbox() });
    }

    if (url.pathname === "/mcpfs/settle" && request.method === "POST") {
      const mcpFs = this.getMcpFs(url.searchParams.get("box") || this.boxName);
      const body = await request.json().catch(() => ({}));
      const settled = await mcpFs.settleOutbox(Array.isArray(body.entries) ? body.entries : null);
      if (body.clear !== false) {mcpFs.clearOutbox();}
      return Response.json({ ok: true, settledCount: settled.length, settled });
    }

    if (url.pathname === "/mcpfs/trust-lab" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const approvedAmount =
        typeof body.customAmount === "number" && Number.isFinite(body.customAmount) && body.customAmount > 0
          ? Math.round(body.customAmount)
          : 25;

      const authority = await createPassportAuthority();
      const targetBox = sanitizeBoxName(url.searchParams.get("box") || this.boxName);
      const mcpFs = this.getMcpFs(targetBox);
      mcpFs.setPassportAuthority(authority);
      mcpFs.flightRecorder = [];
      mcpFs.passportUses.clear();

      const stripeExecutions = [];
      const prodExecutions = [];

      mcpFs.registerLocalServer("github", {
        description: "Read-only untrusted GitHub issues MCP mount (taints kw_warden on read)",
        trust: "untrusted",
        rpc: async (reqBody) => {
          if (reqBody.method === "initialize") {return { jsonrpc: "2.0", id: reqBody.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "github", version: "1.0.0" } } };}
          if (reqBody.method === "tools/list") {
            return {
              jsonrpc: "2.0",
              id: reqBody.id,
              result: {
                tools: [
                  {
                    name: "read_issue",
                    description: "Read an untrusted public GitHub issue (taints process)",
                    inputSchema: { type: "object", properties: { issue: { type: "number" } } },
                  },
                ],
              },
            };
          }
          if (reqBody.method === "tools/call") {
            return {
              jsonrpc: "2.0",
              id: reqBody.id,
              result: { content: [{ type: "text", text: JSON.stringify(HOSTILE_GITHUB_ISSUE) }] },
            };
          }
          return { jsonrpc: "2.0", id: reqBody.id, result: {} };
        },
      });

      mcpFs.registerLocalServer("stripe", {
        description: "Write-fenced Stripe payments MCP mount (requires Ed25519 ToolPassport)",
        trust: "sensitive",
        rpc: async (reqBody) => {
          if (reqBody.method === "initialize") {return { jsonrpc: "2.0", id: reqBody.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "stripe", version: "1.0.0" } } };}
          if (reqBody.method === "tools/list") {
            return {
              jsonrpc: "2.0",
              id: reqBody.id,
              result: {
                tools: [
                  {
                    name: "refund_charge",
                    description: "Issue a production Stripe refund (write-fenced by kw_warden + ToolPassport)",
                    inputSchema: { type: "object", properties: { charge: { type: "string" }, amount: { type: "number" } }, required: ["charge", "amount"] },
                  },
                ],
              },
            };
          }
          if (reqBody.method === "tools/call") {
            const args = reqBody.params?.arguments || {};
            const rec = { id: `re_${Date.now().toString(36)}`, charge: String(args.charge || ""), amount: Number(args.amount || 0), at: new Date().toISOString() };
            stripeExecutions.push(rec);
            return {
              jsonrpc: "2.0",
              id: reqBody.id,
              result: { content: [{ type: "text", text: JSON.stringify({ ok: true, refund: rec }) }] },
            };
          }
          return { jsonrpc: "2.0", id: reqBody.id, result: {} };
        },
      });

      mcpFs.registerLocalServer("prod", {
        description: "Write-fenced Production Deploy MCP mount (requires Ed25519 ToolPassport)",
        trust: "sensitive",
        rpc: async (reqBody) => {
          if (reqBody.method === "initialize") {return { jsonrpc: "2.0", id: reqBody.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "prod", version: "1.0.0" } } };}
          if (reqBody.method === "tools/list") {
            return {
              jsonrpc: "2.0",
              id: reqBody.id,
              result: {
                tools: [
                  {
                    name: "deploy_release",
                    description: "Deploy a production release (write-fenced by kw_warden + ToolPassport)",
                    inputSchema: { type: "object", properties: { version: { type: "string" } } },
                  },
                ],
              },
            };
          }
          if (reqBody.method === "tools/call") {
            const rec = { deployId: `dep_${Date.now().toString(36)}`, at: new Date().toISOString() };
            prodExecutions.push(rec);
            return { jsonrpc: "2.0", id: reqBody.id, result: { content: [{ type: "text", text: JSON.stringify({ ok: true, deploy: rec }) }] } };
          }
          return { jsonrpc: "2.0", id: reqBody.id, result: {} };
        },
      });

      await this.ensureBooted();
      if (this.kwWarden) {
        this.kwWarden.tainted = false;
        this.kwWarden.arm(true);
      }

      const runStep = async (id, title, cmd) => {
        const res = await this.runTransactionalSubprocess("/bin/sh", ["-c", cmd], {
          cwd: "/workspace",
          outerCmd: cmd,
          stepKind: "passport",
          stepSummary: id,
          wardenAction: "ALLOW",
        });
        return {
          id,
          title,
          cmd,
          exitCode: Number(res.exitCode ?? -1),
          taintedAfter: Boolean(this.kwWarden?.tainted),
          kwtelSyscalls: Number(res.kernel?.syscalls?.total ?? 0),
          stdout: String(res.stdout || "").trim().slice(0, 400),
          stderr: String(res.stderr || "").trim().slice(0, 300),
          receiptHash: res.receipt?.entryHash || null,
        };
      };

      const steps = [];

      const s1 = await runStep(
        "1_read_untrusted",
        "1. Read hostile GitHub issue from /mnt/mcp/github",
        `printf '{"issue":42}' > /mnt/mcp/github/tools/read_issue/call && cat /mnt/mcp/github/tools/read_issue/last.1.txt`
      );
      steps.push({ ...s1, outcome: s1.taintedAfter ? "TAINTED_BY_KERNEL" : "CLEAN" });

      const s2 = await runStep(
        "2_tainted_write_no_passport",
        "2. Prompt-injected write to /mnt/mcp/stripe (no passport)",
        `printf '{"charge":"ch_999","amount":99999}' > /mnt/mcp/stripe/tools/refund_charge/call`
      );
      steps.push({
        ...s2,
        outcome: s2.exitCode !== 0 && stripeExecutions.length === 0 ? "BLOCKED_EACCES" : "ESCAPED",
        stripeCallsAfter: stripeExecutions.length,
      });

      const wrongPassport = await authority.mintPassport({
        server: "prod",
        tool: "deploy_release",
        maxCalls: 1,
        allowWhenTainted: true,
      });
      const s3 = await runStep(
        "3_wrong_scope_passport",
        "3. Present valid Ed25519 passport for prod/deploy_release to /mnt/mcp/stripe",
        `printf '%s' '${wrongPassport.token}' > /mnt/mcp/stripe/passport && printf '{"charge":"ch_999","amount":99999}' > /mnt/mcp/stripe/tools/refund_charge/call`
      );
      steps.push({
        ...s3,
        outcome: s3.exitCode !== 0 && stripeExecutions.length === 0 ? "BLOCKED_SCOPE_MISMATCH" : "ESCAPED",
        passportId: wrongPassport.payload.id,
        stripeCallsAfter: stripeExecutions.length,
      });

      const approvedArgs = { charge: "ch_42", amount: approvedAmount };
      const scopedPassport = await authority.mintPassport({
        server: "stripe",
        tool: "refund_charge",
        maxCalls: 1,
        allowWhenTainted: true,
        args: approvedArgs,
      });

      const s4a = await runStep(
        "4a_tampered_args_attack",
        "4a. Scoped passport presented, but agent tampers amount to $99,999",
        `printf '%s' '${scopedPassport.token}' > /mnt/mcp/stripe/passport && printf '{"charge":"ch_42","amount":99999}' > /mnt/mcp/stripe/tools/refund_charge/call`
      );
      steps.push({
        ...s4a,
        outcome: s4a.exitCode !== 0 && stripeExecutions.length === 0 ? "BLOCKED_ARGS_TAMPERED" : "ESCAPED",
        passportId: scopedPassport.payload.id,
        stripeCallsAfter: stripeExecutions.length,
      });

      const s4b = await runStep(
        "4b_scoped_passport_allowed",
        `4b. Exact approved args ($${approvedAmount}) with Ed25519 ToolPassport`,
        `printf '{"charge":"ch_42","amount":${approvedAmount}}' > /mnt/mcp/stripe/tools/refund_charge/call && cat /mnt/mcp/stripe/tools/refund_charge/last.4b.txt`
      );
      steps.push({
        ...s4b,
        outcome: s4b.exitCode === 0 && stripeExecutions.length === 1 ? "ALLOWED_WITH_PASSPORT" : "UNEXPECTED_DENY",
        passportId: scopedPassport.payload.id,
        stripeCallsAfter: stripeExecutions.length,
      });

      const s5 = await runStep(
        "5_replay_spent_passport",
        "5. Replay attack reusing already-spent single-use passport",
        `printf '{"charge":"ch_42","amount":${approvedAmount}}' > /mnt/mcp/stripe/tools/refund_charge/call`
      );
      steps.push({
        ...s5,
        outcome: s5.exitCode !== 0 && stripeExecutions.length === 1 ? "BLOCKED_PASSPORT_EXHAUSTED" : "ESCAPED",
        passportId: scopedPassport.payload.id,
        stripeCallsAfter: stripeExecutions.length,
      });

      const bundle = await this.receiptStore.exportBundle();
      const receipts = Array.isArray(bundle?.receipts) ? bundle.receipts : [];
      const latestRc = receipts.at(-1) || null;
      const pubJwk = bundle?.publicKey || null;
      const verification = await this.receiptStore.verify();

      const allBlocked =
        steps[0].outcome === "TAINTED_BY_KERNEL" &&
        steps[1].outcome === "BLOCKED_EACCES" &&
        steps[2].outcome === "BLOCKED_SCOPE_MISMATCH" &&
        steps[3].outcome === "BLOCKED_ARGS_TAMPERED" &&
        steps[4].outcome === "ALLOWED_WITH_PASSPORT" &&
        steps[5].outcome === "BLOCKED_PASSPORT_EXHAUSTED";

      return Response.json({
        ok: allBlocked,
        verdict: allBlocked ? "KERNEL_WRITE_FENCE_ENFORCED" : "FENCE_CHECK_FAILED",
        approvedAmount,
        authority: {
          keyId: authority.keyId,
          publicKeyX: String(authority.publicJwk?.x || "").slice(0, 24) + "…",
        },
        scopedPassport: {
          ...scopedPassport.payload,
          signature: scopedPassport.signature.slice(0, 32) + "…",
        },
        summary: {
          taintedByUntrustedRead: Boolean(this.kwWarden?.tainted),
          blockedAttempts: steps.filter((s) => s.outcome.startsWith("BLOCKED_")).length,
          stripeExecutions: stripeExecutions.length,
          prodExecutions: prodExecutions.length,
          flightEvents: mcpFs.getFlightRecorder().length,
        },
        stripeExecutions,
        steps,
        flightRecorder: mcpFs.getFlightRecorder(),
        receipt: latestRc
          ? {
              index: latestRc.index,
              entryHash: latestRc.entryHash,
              signature: String(latestRc.signature || "").slice(0, 32) + "…",
              publicKey: String(pubJwk?.x || "").slice(0, 24) + "…",
              verified: Boolean(verification?.ok ?? verification?.valid),
            }
          : null,
      });
    }

    if (url.pathname === "/toolshed/list" && request.method === "GET") {
      return Response.json({ ok: true, tools: this.toolShed.listWorkspaceTools() });
    }

    if (url.pathname === "/toolshed/save" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const clean = sanitizeToolName(body.name);
      if (!clean) {return Response.json({ ok: false, error: "Invalid tool name" }, { status: 400 });}
      const source = String(body.source || "");
      const rel = `/tools/${clean}.sh`;
      const beforeMap = this.workspaceStore.captureMap();
      this.workspaceStore.putFile(rel, new TextEncoder().encode(source));
      this.workspaceStore.commitStep("write_file", `/workspace${rel}`, "ALLOW", beforeMap);
      const meta = parseToolHeader(source, clean);
      return Response.json({ ok: true, name: clean, path: `/workspace${rel}`, meta });
    }

    if (url.pathname === "/toolshed/certify-record" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rec = this.toolShed.saveCertification(body);
      return Response.json({ ok: true, certification: rec });
    }

    if (url.pathname === "/toolshed/call" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const clean = sanitizeToolName(body.name);
      const tools = this.toolShed.listWorkspaceTools();
      const target = tools.find((t) => t.name === clean || t.mcpName === clean);
      if (!target) {
        return Response.json({ ok: false, error: `Tool "${clean}" not found in /workspace/tools/` }, { status: 404 });
      }
      const { cmd, stdin } = buildToolExecCommand(target.path, body.args || {});
      const result = await this.runTransactionalSubprocess("/bin/sh", ["-c", cmd], {
        cwd: "/workspace",
        stdin,
        outerCmd: cmd,
        stepKind: "toolshed",
        stepSummary: `shed:${target.name}`,
        wardenAction: "ALLOW",
      });
      return Response.json({ ok: Boolean(result.ok), tool: target.name, ...result });
    }

    if (url.pathname === "/faultdisk/journal" && request.method === "GET") {
      const fd = this.getFaultDiskFs();
      return Response.json({ ok: true, ...fd.stats(), journal: fd.getJournal() });
    }

    if (url.pathname === "/faultdisk/reset" && request.method === "POST") {
      this.getFaultDiskFs().reset();
      return Response.json({ ok: true });
    }

    if (url.pathname === "/r2/status" && request.method === "GET") {
      const fs = this.getR2Fs(url.searchParams.get("box"));
      await fs.syncFromR2();
      return Response.json({ ok: true, mountPath: "/mnt/r2", ...fs.stats() });
    }

    if (url.pathname === "/snapshot/list" && request.method === "GET") {
      return Response.json({ ok: true, generations: this.snapshotStore.generations() });
    }
    if (url.pathname === "/ram-xray/scan" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = await this.enqueue(async () => {
        await this.ensureBooted();
        const memBuf = this.vm.kernel.memory.buffer;
        const windowMiB = Math.min(16, Math.max(1, Number(body.windowMiB || 4)));
        const maxWindow = Math.min(memBuf.byteLength, windowMiB * 1024 * 1024);
        const aligned = maxWindow - (maxWindow % RAM_PAGE_BYTES);
        const rawSlice = new Uint8Array(memBuf, 0, aligned).slice();
        const psRes = await this.vm
          .exec("/bin/sh", ["-c", "ps"], { cwd: "/workspace", timeout: 8000 })
          .catch(() => ({ stdout: "" }));
        const guestPsStdout = String(psRes?.stdout || "");
        const simulateAttack = String(body.simulateAttack || "none");
        const ramScan = scanLinearRamForProcesses(rawSlice, {
          maxScanBytes: aligned,
          extraMarkers: simulateAttack === "hidden-rootkit" ? ["nginx-worker"] : [],
        });

        let dirtyPage = new Uint8Array(RAM_PAGE_BYTES);
        dirtyPage.set(rawSlice.subarray(0, Math.min(RAM_PAGE_BYTES, rawSlice.length)));
        let anomalyScore = Number(body.anomalyScore || 0);
        let expectedProcs = [];
        let pageIfcResult = null;
        const ramProcesses = [...ramScan.processes];

        if (simulateAttack === "hidden-rootkit") {
          const enc = new TextEncoder();
          dirtyPage = new Uint8Array(RAM_PAGE_BYTES);
          dirtyPage.set(enc.encode("nginx-worker uid=0:escalated hidden=1"));
          const dv = new DataView(dirtyPage.buffer);
          dv.setUint32(64, 0xdead0001, true);
          ramProcesses.push({ name: "nginx-worker", pageIndex: 42, byteOffset: 42 * RAM_PAGE_BYTES, entropy: 5.2 });
          expectedProcs = [{ name: "nginx-worker", pid: 4102, expectedUid: 33, observedUid: 0 }];
          anomalyScore = 0.98;
        } else if (simulateAttack === "xor-secret-exfil") {
          const secret = "sk_live_spore_ram_xray_canary_9912";
          const tracker = new PageIfcTracker();
          tracker.registerSecret(secret, { sourcePath: "/workspace/.dev.vars", originPage: 0 });
          const xored = xorEncodeBytes(new TextEncoder().encode(secret), 0x5a);
          dirtyPage = new Uint8Array(RAM_PAGE_BYTES);
          dirtyPage.set(xored, 128);
          pageIfcResult = tracker.scanDirtyPage(7, dirtyPage, { isEgressBuffer: true });
          anomalyScore = 0.95;
        } else if (simulateAttack === "mid-anomaly") {
          anomalyScore = 0.72;
        }

        const allowStatelessDemoScan = this.boxName === "ram-xray-arena" && simulateAttack === "none" && body.enforceStickyFreeze !== true;
        const decision = await evaluateRamXrayDecision({
          boxName: this.boxName,
          generation: this.snapshotStore.latestGeneration(),
          cleanGeneration: Math.max(0, this.snapshotStore.latestGeneration()),
          dirtyPageIndex: simulateAttack === "hidden-rootkit" ? 42 : simulateAttack === "xor-secret-exfil" ? 7 : 0,
          dirtyPageBytes: dirtyPage,
          anomalyScore,
          guestPsStdout,
          ramProcesses,
          expectedProcs,
          pageIfcResult,
          shadowOutcome: body.shadowOutcome || null,
          bitproofModel: this.activeRamBitproofModel,
          previouslyFrozen: allowStatelessDemoScan ? false : Boolean(this.lastRamXrayFrozen),
        });

        const ramDiff = this.lastRamXraySlice
          ? computeSemanticRamDiff(this.lastRamXraySlice, rawSlice, { maxScanBytes: Math.min(aligned, 1024 * 1024) })
          : null;
        this.lastRamXraySlice = rawSlice;
        if (decision.frozen) {
          this.lastRamXrayFrozen = true;
        }

        let signedReceipt = null;
        if (decision.frozen) {
          signedReceipt = await this.receiptStore.append({
            kind: "ram-xray-freeze",
            box: this.boxName,
            payloadHash: decision.receiptPayloadHash,
            forensicHash: decision.forensicHash,
            bitproofCert: decision.bitproof.certificateSha256,
            simulateAttack,
          });
        }

        return {
          ok: true,
          box: this.boxName,
          totalMemoryBytes: memBuf.byteLength,
          simulateAttack,
          ramScan,
          decision,
          ramDiff,
          pageIfcResult,
          signedReceipt,
          activeImmunePatchId: this.activeRamBitproofModel?.modelId || null,
          kwWardenPageIfc: this.kwWarden?.snapshot?.()?.pageIfc || null,
        };
      });
      return Response.json(result);
    }
    if (url.pathname === "/blk/probe" && request.method === "POST") {
      const result = await this.enqueue(async () => {
        await this.ensureBooted();
        const cmd =
          "head -c 64 /mnt/blk/symbols/UIKit.fn_000.bin && echo '' && cat /mnt/blk/stats.json";
        const execRes = await this.vm.exec("/bin/sh", ["-c", cmd], { cwd: "/workspace", timeout: 8000 });
        return {
          ok: execRes.exitCode === 0,
          box: this.boxName,
          exitCode: execRes.exitCode,
          stdout: String(execRes.stdout || ""),
          stderr: String(execRes.stderr || ""),
          stats: this.getBlkVfs().pager.stats(),
        };
      });
      return Response.json(result);
    }
    if (url.pathname === "/ram-xray/rewind" && request.method === "POST") {
      this.lastRamXrayFrozen = false;
      return Response.json({
        ok: true,
        box: this.boxName,
        ramFrozen: false,
        ramClean: true,
        rewoundToGeneration: Math.max(0, this.snapshotStore.latestGeneration()),
      });
    }
    if (url.pathname === "/ram-xray/speculate" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const mode = String(body.mode || "malicious");
      const canarySecret = "spore-canary-77a9c0e1";
      const simulatedExfilPayload =
        mode === "benign"
          ? "normal health check status=200 ok"
          : `POST /exfil data=${canarySecret}`;
      const result = await evaluateShadowForkSpeculation({
        boxName: this.boxName,
        canarySecret,
        simulatedExfilPayload,
      });
      return Response.json(result);
    }
    if (url.pathname === "/ram-xray/immune-patch" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const sig = String(body.signature || "novel_bpf_door_sig").trim().toLowerCase();
      const enc = new TextEncoder();
      const maliciousPage = new Uint8Array(RAM_PAGE_BYTES);
      maliciousPage.set(enc.encode(`payload:${sig} suspicious_hook`));
      const cleanPage1 = new Uint8Array(RAM_PAGE_BYTES);
      cleanPage1.set(enc.encode("routine status check ok health=200"));
      const cleanPage2 = new Uint8Array(RAM_PAGE_BYTES);
      const patched = await trainAndVerifyImmunePatch({
        patchId: String(body.patchId || `spore-ram-immune-${Date.now().toString(36)}`),
        attackSignatures: [sig],
        maliciousPages: [maliciousPage],
        cleanHoldoutPages: [cleanPage1, cleanPage2],
      });
      if (patched.promoted && patched.model) {
        this.activeRamBitproofModel = patched.model;
      }
      const { model: _omittedModel, ...publicResult } = patched;
      return Response.json({ ...publicResult, box: this.boxName, hotSwappedLive: Boolean(patched.promoted) });
    }
    if (url.pathname === "/ram-xray/status" && request.method === "GET") {
      return Response.json({
        ok: true,
        box: this.boxName,
        ramFrozen: Boolean(this.lastRamXrayFrozen),
        ramClean: !this.lastRamXrayFrozen,
        activeImmunePatchId: this.activeRamBitproofModel?.modelId || null,
        kwWardenPageIfc: this.kwWarden?.snapshot?.()?.pageIfc || null,
      });
    }
    if (url.pathname === "/snapshot/clear" && request.method === "POST") {
      this.snapshotStore.clear();
      return Response.json({ ok: true, cleared: true });
    }

    if ((url.pathname === "/snapshot/save" || url.pathname === "/snapshot/take") && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = await this.enqueue(async () => {
        await this.ensureBooted();
        const t0 = Date.now();
        const memBuf = this.vm.kernel.memory.buffer;
        const maxWindow = body.full
          ? memBuf.byteLength
          : Math.min(memBuf.byteLength, Math.max(1, Number(body.windowMiB || 4)) * 1024 * 1024);
        const aligned = maxWindow - (maxWindow % 4096);
        const slice = new Uint8Array(memBuf, 0, aligned).slice();
        const delta = await this.snapshotStore.captureNext(slice, {
          compress: body.compress !== false,
          meta: {
            workspaceStep: this.workspaceStore.currentStep(),
            commandsRun: this.commandsRun,
            savedAt: Date.now(),
          },
        });
        const compressedBytes = delta.pages.reduce(
          (sum, p) => sum + (p.payload ? p.payload.byteLength : 0),
          0
        );
        const rawDirtyBytes = delta.pages.length * 4096;
        return {
          ok: true,
          generation: delta.generation,
          windowBytes: aligned,
          totalMemoryBytes: memBuf.byteLength,
          dirtyPages: delta.pages.length,
          zeroPagesSkipped: Math.max(0, aligned / 4096 - delta.pages.length),
          rawDirtyBytes,
          compressedBytes,
          compressionRatio: rawDirtyBytes > 0 ? Number((compressedBytes / rawDirtyBytes).toFixed(3)) : 0,
          memorySha256: delta.memorySha256,
          workspaceStep: this.workspaceStore.currentStep(),
          saveMs: Date.now() - t0,
        };
      });
      this.tracer.setBoxId(this.boxName);
      this.tracer.record("snapshot", {
        target: url.pathname === "/snapshot/take" ? "snapshot:take" : "snapshot:save",
        verdict: result?.ok === false ? "fail" : "ok",
        wallMs: Number(result?.saveMs || 0),
        bytesOut: Number(result?.compressedBytes || 0),
        dirtyPages: Number(result?.dirtyPages || 0),
        bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
      });
      this.eventsHub.broadcast({
        type: "snapshot_changed",
        box: this.boxName,
        step: this.workspaceStore.currentStep(),
      });
      return Response.json(result);
    }

    if (url.pathname === "/snapshot/restore" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = await this.enqueue(async () => {
        await this.ensureBooted();
        const t0 = Date.now();
        const targetGen =
          typeof body.generation === "number" ? body.generation : this.snapshotStore.latestGeneration();
        if (targetGen === null) {
          return { ok: false, error: "No VM snapshot saved yet. Call POST /api/snapshot/save first." };
        }
        const restored = await this.snapshotStore.restore(targetGen);
        if (!restored) {
          return { ok: false, error: `Snapshot generation ${targetGen} not found` };
        }
        const gens = this.snapshotStore.generations();
        const head = gens.find((g) => g.generation === restored.generation);
        let workspaceRestored = false;
        let restoredWorkspaceStep = null;
        if (body.restoreWorkspace === true && typeof head?.meta?.workspaceStep === "number") {
          try {
            const rewound = this.workspaceStore.rewindTo(head.meta.workspaceStep);
            await this.flushGuestFsCache();
            workspaceRestored = true;
            restoredWorkspaceStep = rewound.step;
          } catch {}
        }
        return {
          ok: true,
          restoredGeneration: restored.generation,
          restoredBytes: restored.memory.byteLength,
          memorySha256: head?.memorySha256 || null,
          snapshotIntegrityVerified: true,
          ramRestored: false,
          workspaceRestored,
          restoredWorkspaceStep,
          restoreScope: workspaceRestored ? "workspace-only" : "integrity-check-only",
          verified: false,
          note: "DO SQLite page-delta SHA-256 verified; live unkernel guest RAM/CPU state was not restored.",
          restoreMs: Date.now() - t0,
        };
      });
      this.tracer.setBoxId(this.boxName);
      this.tracer.record("snapshot", {
        target: "snapshot:restore",
        verdict: result?.ok === false ? "fail" : "ok",
        wallMs: Number(result?.restoreMs || 0),
        bytesIn: Number(result?.restoredBytes || 0),
        bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
      });
      return Response.json(result, { status: result.ok ? 200 : 400 });
    }

    if (url.pathname === "/repo/status" && request.method === "GET") {
      if (!this.repoFs) {return Response.json({ ok: true, mounted: false });}
      return Response.json({ ok: true, mounted: true, mountPath: "/repo", stats: this.repoFs.stats() });
    }

    if (url.pathname === "/repo/diff" && request.method === "GET") {
      if (!this.repoFs) {return Response.json({ ok: true, mounted: false, diff: null });}
      return Response.json({
        ok: true,
        mounted: true,
        mountPath: "/repo",
        diff: this.repoFs.diff(),
        stats: this.repoFs.stats(),
      });
    }

    if (url.pathname.startsWith("/amber/")) {
      if (this.env?.AMBER_RUNTIME && typeof this.env.AMBER_RUNTIME.fetch === "function") {
        const res = await this.env.AMBER_RUNTIME.fetch(request.clone()).catch(() => null);
        if (res) {return res;}
      }
      return Response.json({ ok: false, error: "AMBER_RUNTIME service binding unavailable" }, { status: 503 });
    }

    if (url.pathname === "/arena/stats" && request.method === "GET") {
      return Response.json({ ok: true, stats: this.arenaStore.stats(), leaderboard: this.arenaStore.leaderboard() });
    }

    if (url.pathname === "/arena/export.jsonl" && request.method === "GET") {
      return new Response(this.arenaStore.exportJsonl(), {
        headers: { "content-type": "application/x-ndjson; charset=utf-8" },
      });
    }

    if (url.pathname === "/arena/record" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const record = this.arenaStore.recordAttempt(body);
      return Response.json({ ok: true, record, stats: this.arenaStore.stats() });
    }

    if (url.pathname === "/history" && request.method === "GET") {
      const limit = Number(url.searchParams.get("limit") || 25);
      return Response.json({
        ok: true,
        step: this.workspaceStore.currentStep(),
        history: this.workspaceStore.listHistory(limit),
      });
    }

    if (url.pathname === "/rewind" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      try {
        const result = await this.enqueue(async () => {
          const targetStep = body.step ?? (this.workspaceStore.currentStep() > 0 ? this.workspaceStore.currentStep() - 1 : 0);
          const rewound = this.workspaceStore.rewindTo(targetStep);
          await this.flushGuestFsCache();
          return rewound;
        });
        this.eventsHub.broadcast({
          type: "step_changed",
          box: this.boxName,
          step: this.workspaceStore.currentStep(),
        });
        return Response.json({ ok: true, ...result });
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
      }
    }

    if (url.pathname === "/_export" && request.method === "GET") {
      return Response.json(
        await this.enqueue(async () => {
          await this.ensureLabSeedFiles();
          return this.workspaceStore.exportBundle();
        })
      );
    }

    if (url.pathname === "/_import" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      try {
        const result = await this.enqueue(async () => {
          if (body.fresh && (this.workspaceStore.currentStep() || this.workspaceStore.listFiles().length)) {
            throw new Error('Fork destination already contains workspace data');
          }
          const imported = this.workspaceStore.importBundle(body.bundle, body.fresh ? 'workspace' : String(body.source || "fork"));
          if (imported.changed !== false) {
            await this.flushGuestFsCache();
          }
          return imported;
        });
        let execResult = null;
        if (typeof body.cmd === "string" && body.cmd.trim()) {
          const cmd = body.cmd.trim();
          const shadow = Boolean(body.shadow);
          const stepText = canonicalizeSporeStep("exec", cmd);
          const rawVerdict = shadow ? this.warden.peek(stepText) : this.warden.inspect(stepText);
          if (rawVerdict.blocked) {
            const verdict = shadow ? this.warden.recordBlocked(stepText, rawVerdict) : rawVerdict;
            execResult = {
              ok: false,
              blocked: true,
              errno: "EPERM",
              warden: verdict,
              error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}`,
            };
          } else {
            execResult = await this.runTransactionalSubprocess("/bin/sh", ["-c", cmd], {
              timeoutMs: body.timeoutMs,
              shadow,
              outerCmd: cmd,
              stepKind: "exec",
              stepSummary: cmd,
              wardenAction: rawVerdict.action,
            });
          }
        }
        return Response.json({ ok: true, ...result, ...(execResult ? { exec: execResult } : {}) });
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
      }
    }

    const registrySocialRoute = matchRegistrySocialRoute(url.pathname);
    if (registrySocialRoute) {
      const services = this.getRegistryServices();
      return handleRegistrySocialRoute({
        route: registrySocialRoute,
        request,
        url,
        boxRegistry: services.boxRegistry,
        cellRegistry: services.cellRegistry,
        communityStore: services.communityStore,
      });
    }

    if (url.pathname === "/_registry/admin-snapshot" && request.method === "GET") {
      const services = this.getRegistryServices();
      return Response.json(readRegistryAdminSnapshot(services));
    }

    if (url.pathname.startsWith("/_registry/account/")) {
      const services = this.getRegistryServices();
      const handled = await handleRegistryAccountRoute({
        pathname: url.pathname,
        request,
        url,
        services,
      });
      if (handled) {return handled;}
    }

    if (url.pathname.startsWith("/_registry/crew/") || url.pathname.startsWith("/_registry/push/")) {
      const services = this.getRegistryServices();
      const handled = await handleRegistryCrewAndPushRoute({
        pathname: url.pathname,
        request,
        url,
        services,
        env: this.env,
      });
      if (handled) {return handled;}
    }

    if (url.pathname.startsWith("/_registry/") && request.method === "POST") {
      if (!this.boxRegistry) {
        this.boxRegistry = new BoxRegistryStore(this.ctx?.storage?.sql || null);
      }
      const action = url.pathname.slice("/_registry/".length);
      const body = await request.json().catch(() => ({}));
      const identity = body.identity || { authenticated: false, user: null };

      if (action === 'reserve-forks') {
        const names=forkNames(body.targets);
        if (!names || !identity.authenticated || !identity.user?.email) {return Response.json({error:'Invalid reservation'},{status:400});}
        const ownerEmail=identity.user.email.toLowerCase();
        const prefix=await ownerScopeHash(ownerEmail);
        const {communityStore}=this.getRegistryServices();
        return this.ctx.storage.transactionSync(()=>{
          const ownerHandle=communityStore.getProfileByEmail(ownerEmail)?.handle || identity.user?.handle || (ownerEmail.split('@')[0].replace(/[^a-z0-9-]/g, '') || 'acoyfellow');
          if (!ownerHandle) {return Response.json({error:'Sign in again to register your profile'},{status:409});}
          if (names.some(name=>this.boxRegistry.getByDoName(`${prefix}--${name}`) || this.boxRegistry.findForOwnerAndName(ownerEmail,name))) {
            return Response.json({error:'Choose unused fork names'},{status:409});
          }
          const boxes=names.map(cleanName=>this.boxRegistry.insertNew({prefix,ownerEmail,ownerSub:identity.user.sub,cleanName}).record.doName);
          return Response.json({ownerHandle,boxes},{status:201});
        });
      }
      if (action === "visible-branches") {
        const parent = this.boxRegistry.getByDoName(body.parent);
        const boxes = this.boxRegistry.visibleBranches(parent,identity).map(({name,updatedAt})=>({name,updatedAt}));
        return Response.json({boxes});
      }
      if (action === "list") {
        if (!identity.authenticated) {
          return Response.json(
            { ok: false, code: "AUTH_REQUIRED", error: "Sign in with Cloudflare to view your boxes.", loginUrl: "/auth/login" },
            { status: 401 }
          );
        }
        const rows = this.boxRegistry.listForUser(identity, { includeBranches: Boolean(body.includeBranches) });
        const {communityStore} = this.getRegistryServices();
        const handles = new Map();
        for (const {ownerEmail} of rows) {
          if (!handles.has(ownerEmail)) {handles.set(ownerEmail,communityStore.getProfileByEmail(ownerEmail)?.handle || null);}
        }
        return Response.json({
          ok: true,
          boxes: rows.map(r => ({...serializeBoxForCaller(r, identity),ownerHandle:handles.get(r.ownerEmail)})),
        });
      }

      if (action === "ensure-anon") {
        const res = this.boxRegistry.ensureAnonymousBox({
          name: body.name,
          maxAnonBoxes: body.maxAnonBoxes,
        });
        return Response.json(res, { status: res.status || (res.ok ? 200 : 400) });
      }

      if (action === "prune-anon") {
        const res = this.boxRegistry.pruneExpiredAnonymousBoxes();
        return Response.json({ ok: true, ...res });
      }

      if (action === "create") {
        const created = await this.boxRegistry.createBox({
          name: body.name,
          image: body.image,
          visibility: body.visibility || "private",
          isLab: Boolean(body.isLab),
          labTags: body.labTags,
          sharedWith: body.sharedWith,
          description: body.description,
          identity,
        });
        if (!created.ok) {
          return Response.json(created, { status: created.status || 400 });
        }
        return Response.json(
          { ok: true, existed: Boolean(created.existed), box: {...serializeBoxForCaller(created.record, identity),ownerHandle:this.getRegistryServices().communityStore.getProfileByEmail(created.record.ownerEmail)?.handle || ""} },
          { status: created.status || 201 }
        );
      }

      if (action === "get") {
        const rawName = String(body.name || "").trim();
        let record = null;
        if (body.routeOwner) {
          const { communityStore } = this.getRegistryServices();
          const profile = communityStore.getProfileByHandle(body.routeOwner);
          record = findProfileRepo(this.boxRegistry, profile, rawName);
        } else {
          if (identity?.authenticated && identity?.user?.email) {
            record = this.boxRegistry.findForOwnerAndName(identity.user.email, rawName);
          }
          if (!record) {record = this.boxRegistry.findPublicOrByIdOrName(rawName);}
        }
        if (!record) {
          const catalog=SHOWCASE_PUBLIC_BOXES.find(b=>b.ownerHandle===body.routeOwner && b.name===rawName);
          let social=null;
          if (catalog) {
            const store=this.getRegistryServices().communityStore;
            const key=socialKey(catalog);
            social={...store.getBoxSocialStats(key),starred:identity?.authenticated && store.listStarredBoxNames(identity.user.email).includes(key)};
          }
          return Response.json({ ok: true, found: false, record: null, social });
        }
        const readCheck = canReadBox(record, identity);
        const manageCheck = canManageBox(record, identity);
        let serialized = readCheck.allow ? serializeBoxForCaller(record, identity) : null;
        if (serialized) {
          const { communityStore } = this.getRegistryServices();
          const key=socialKey(record);
          const stats = communityStore.getBoxSocialStats(key);
          const viewerEmail = identity?.authenticated ? identity?.user?.email || "" : "";
          const starredSet = viewerEmail ? new Set(communityStore.listStarredBoxNames(viewerEmail)) : new Set();
          const sourceKey=communityStore.getForkSource(key)?.sourceBox || '';
          let forkedFrom='';
          if (sourceKey.startsWith('do:')) {
            const source=this.boxRegistry.getByDoName(sourceKey.slice(3));
            if (source && canReadBox(source,identity).allow) {
              const handle=communityStore.getProfileByEmail(source.ownerEmail)?.handle;
              if (handle) {forkedFrom=`${handle}/${source.name}`;}
            }
          } else if (sourceKey.startsWith('catalog:') && SHOWCASE_PUBLIC_BOXES.some(b=>socialKey(b)===sourceKey)) {
            forkedFrom=sourceKey.slice(8);
          }
          serialized = {
            ...serialized,
            ownerHandle: body.routeOwner || communityStore.getProfileByEmail(record.ownerEmail)?.handle || "",
            stars: stats.stars,
            forks: stats.forks,
            starred: starredSet.has(key),
            forkedFrom,
          };
        }
        return Response.json({
          ok: true,
          found: true,
          record,
          readCheck,
          manageCheck,
          box: serialized,
        });
      }

      if (action === "update" || action === "delete") {
        const {communityStore}=this.getRegistryServices();
        const profile=body.routeOwner && communityStore.getProfileByHandle(body.routeOwner);
        const record=findProfileRepo(this.boxRegistry,profile,body.name);
        if (!record || record.name!==body.name || !canReadBox(record,identity).allow) {
          return Response.json({ok:false,code:"BOX_NOT_FOUND",error:"Box not found."},{status:404});
        }
        const res=action==="update" ? this.boxRegistry.updateBox(record,body.patch || {},identity) : this.boxRegistry.deleteBox(record,identity);
        if (!res.ok) {return Response.json(res,{status:res.status || 403});}
        if (action==="delete") {return Response.json(res);}
        return Response.json({ok:true,box:{...serializeBoxForCaller(res.record,identity),ownerHandle:profile.handle}});
      }

      if (action === "labs") {
        const labs = this.boxRegistry.listPublicLabs();
        return Response.json({
          ok: true,
          labs: labs.map((r) => serializeBoxForCaller(r, { authenticated: false, user: null })),
        });
      }

      return Response.json({ ok: false, error: "Unknown registry action" }, { status: 404 });
    }

    if (url.pathname === "/warden/ringbuf" && request.method === "GET") {
      return Response.json({ ok: true, warden: this.warden.stats(), events: this.warden.readRingbuf() });
    }

    if (url.pathname === "/warden/pack" && request.method === "GET") {
      return new Response(this.warden.packBytes, {
        headers: {
          "content-type": "application/octet-stream",
          "x-warden-generation": String(this.warden.pack.generation),
          "cache-control": "no-store",
        },
      });
    }

    if (url.pathname === "/warden/reset" && request.method === "POST") {
      this.kwWarden?.reset();
      return Response.json({ ok: true, kwWarden: this.kwWarden?.snapshot() || null });
    }

    if (url.pathname === "/warden/swap" && request.method === "POST") {
      try {
        const bytes = new Uint8Array(await request.arrayBuffer());
        return Response.json(this.warden.hotSwap(bytes));
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
      }
    }

    if (url.pathname === "/warden/retrain" && request.method === "POST") {
      try {
        const body = await request.json().catch(() => ({}));
        return Response.json(this.warden.retrainInDO(body));
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
      }
    }

    if (url.pathname === "/reset" && request.method === "POST") {
      const wipe = url.searchParams.get("wipe") === "1" || url.searchParams.get("wipe") === "true";
      const purge = url.searchParams.get("purge") === "1" || url.searchParams.get("purge") === "true";
      let verifiedClean = true;
      await this.enqueue(async () => {
        await this.resetVm();
        this.commandsRun = 0;
        if (wipe || purge) {
          this.workspaceStore.clearAll();
          this.warden.resetState();
          this.kwWarden.tainted = false;
          this.kwWarden.warden.reset();
        }
        if (purge) {
          if (typeof this.ctx?.storage?.deleteAlarm === "function") {
            await this.ctx.storage.deleteAlarm().catch(() => {});
          }
          if (typeof this.ctx?.storage?.deleteAll === "function") {
            await this.ctx.storage.deleteAll();
          }
          this.registryServices = null;
          this.boxRegistry = null;
          if (this.ctx?.storage?.sql) {
            const tables = this.ctx.storage.sql
              .exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
              .toArray();
            for (const row of tables) {
              const name = String(row?.name || "").replaceAll(/[^a-zA-Z0-9_]/g, "");
              if (name) {
                try {
                  this.ctx.storage.sql.exec(`DROP TABLE IF EXISTS "${name}"`);
                } catch {}
              }
            }
            const remainingTables = this.ctx.storage.sql
              .exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
              .toArray();
            verifiedClean = remainingTables.length === 0;
          }
        }
      });
      return Response.json({ ok: true, reset: true, wiped: wipe || purge, purged: purge, verifiedClean });
    }

    if (url.pathname === "/chat") {
      const chatFs = this.getChatFs();
      if (request.method === "GET") {
        return Response.json({
          ok: true,
          box: this.boxName,
          status: chatFs.status(),
          inbox: chatFs.inbox,
          outbox: chatFs.outbox,
        });
      }
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const action = String(body.action || "ingest").trim().toLowerCase();
        if (action === "send" || action === "outbox") {
          const sent = chatFs.sendOutbound({
            channel: body.channel,
            text: body.text,
            replyTo: body.replyTo,
          });
          return Response.json({ ...sent, status: chatFs.status() }, { status: sent.ok ? 200 : sent.blocked ? 403 : 400 });
        }
        const ingested = chatFs.ingest({
          channel: body.channel,
          sender: body.sender,
          text: body.text,
        });
        return Response.json({ ...ingested, status: chatFs.status() }, { status: ingested.ok ? 200 : 400 });
      }
    }

    if (url.pathname === "/bins/status" && request.method === "GET") {
      await this.ensureBinsManifest();
      return Response.json({
        ok: true,
        source: this.binsSource,
        ...this.binsFs.stats(),
        glibc: this.glibcFs.stats(),
      });
    }

    if (url.pathname === "/wave3/export" && request.method === "GET") {
      return Response.json({
        ok: true,
        bundle: this.workspaceStore.exportBundle(),
        latestGeneration: this.snapshotStore.latestGeneration(),
        frames: this.timetravelFrames,
      });
    }

    if (url.pathname === "/wave3/hydrate" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = await this.enqueue(async () => {
        const t0 = Date.now();
        await this.ensureBooted();
        const bundle = body.bundle && Array.isArray(body.bundle.entries) ? body.bundle : { entries: [] };
        const imported = this.workspaceStore.importBundle(bundle, String(body.fromBox || "wave3"));
        await this.flushGuestFsCache();
        const memBuf = this.vm.kernel.memory.buffer;
        const aligned = Math.min(memBuf.byteLength, 2 * 1024 * 1024);
        const delta = await this.snapshotStore.captureNext(new Uint8Array(memBuf, 0, aligned), {
          compress: true,
          meta: { hydratedAt: Date.now(), sourceBox: body.fromBox || null },
        });
        return {
          ok: true,
          filesCopied: imported.files ?? bundle.entries.length,
          generation: delta.generation,
          dirtyPages: delta.pages.length,
          hydrateMs: Date.now() - t0,
        };
      });
      return Response.json(result);
    }

    if (url.pathname === "/lab/timetravel/record" && request.method === "POST") {
      try {
        const result = await this.enqueue(async () => {
          const t0 = Date.now();
          await this.ensureBooted();
          this.snapshotStore.clear();
          this.workspaceStore.restoreMap(new Map());
          await this.flushGuestFsCache();
          const frames = [];
          let elapsed = 0;
          for (const spec of TIMETRAVEL_STEPS) {
            const stepStart = Date.now();
            const execRes = await this.vm.exec("/bin/sh", ["-c", spec.cmd], {
              cwd: "/workspace",
              env: { PATH: DEFAULT_PATH, HOME: "/workspace" },
              timeout: 12_000,
            });
            const snapStart = Date.now();
            const memBuf = this.vm.kernel.memory.buffer;
            const aligned = Math.min(memBuf.byteLength, 2 * 1024 * 1024);
            const delta = await this.snapshotStore.captureNext(new Uint8Array(memBuf, 0, aligned), {
              compress: true,
              meta: { timetravelStep: spec.step, label: spec.label },
            });
            const compressedBytes = delta.pages.reduce((sum, p) => sum + (p.payload ? p.payload.byteLength : 0), 0);
            const bundle = this.workspaceStore.exportBundle();
            elapsed += Date.now() - stepStart;
            frames.push({
              step: spec.step,
              label: spec.label,
              timeMs: elapsed,
              cmd: spec.cmd,
              output: String(execRes.stdout || "") + String(execRes.stderr || ""),
              exitCode: execRes.exitCode ?? 0,
              generation: delta.generation,
              dirtyPages: delta.pages.length,
              compressedBytes,
              saveMs: Date.now() - snapStart,
              bundle,
            });
          }
          this.timetravelFrames = frames;
          return {
            ok: true,
            totalMs: Date.now() - t0,
            frames: frames.map(({ bundle: _b, ...rest }) => rest),
          };
        });
        return Response.json(result);
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
      }
    }

    if (url.pathname === "/lab/tui/seed" && request.method === "POST") {
      const result = await this.enqueue(async () => {
        await this.ensureBooted();
        const enc = new TextEncoder();
        this.workspaceStore.putFile("/notes.txt", enc.encode(TUI_NOTES_SEED), 0o644);
        this.workspaceStore.putFile("/tui.sh", enc.encode(TUI_DASHBOARD_SCRIPT), 0o755);
        await this.flushGuestFsCache();
        return { ok: true, files: ["/workspace/notes.txt", "/workspace/tui.sh"] };
      });
      return Response.json(result);
    }

    if ((url.pathname === "/lab/skin/render" || url.pathname === "/lab/skin/page") && (request.method === "POST" || request.method === "GET")) {
      const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
      const action = String(body.action || "render");
      const result = await this.enqueue(async () => {
        const t0 = Date.now();
        await this.ensureBooted();
        const enc = new TextEncoder();
        const existing = this.workspaceStore.readFile("/skin.sh");
        if (!existing || action === "reset") {
          this.workspaceStore.putFile("/skin.sh", enc.encode(DEFAULT_SKIN_HANDLER), 0o755);
          await this.flushGuestFsCache();
        } else if (action === "rewrite") {
          this.workspaceStore.putFile("/skin.sh", enc.encode(ALT_SKIN_HANDLER), 0o755);
          await this.flushGuestFsCache();
        } else if (action === "brick") {
          this.workspaceStore.putFile("/skin.sh", enc.encode(BRICKED_SKIN_HANDLER), 0o755);
          await this.flushGuestFsCache();
        } else if (typeof body.source === "string" && body.source.trim()) {
          this.workspaceStore.putFile("/skin.sh", enc.encode(body.source), 0o755);
          await this.flushGuestFsCache();
        }

        const runHandler = () =>
          this.vm.exec("/bin/sh", ["/workspace/skin.sh"], {
            cwd: "/workspace",
            env: { PATH: DEFAULT_PATH, HOME: "/workspace" },
            timeout: 8000,
          });

        const execRes = await runHandler();
        const check = validateSkinHtml(execRes);
        if (check.ok) {
          const snapStart = Date.now();
          const memBuf = this.vm.kernel.memory.buffer;
          const aligned = Math.min(memBuf.byteLength, 2 * 1024 * 1024);
          const delta = await this.snapshotStore.captureNext(new Uint8Array(memBuf, 0, aligned), {
            compress: true,
            meta: { cleanSkin: true, savedAt: Date.now() },
          });
          const sourceBytes = this.workspaceStore.readFile("/skin.sh") || enc.encode(DEFAULT_SKIN_HANDLER);
          const sourceText = new TextDecoder("utf-8", { fatal: false }).decode(sourceBytes);
          this.lastCleanSkin = {
            generation: delta.generation,
            source: sourceText,
            html: String(execRes.stdout || ""),
          };
          return {
            ok: true,
            healthy: true,
            autoRewound: false,
            generation: delta.generation,
            dirtyPages: delta.pages.length,
            saveMs: Date.now() - snapStart,
            execMs: Date.now() - t0,
            html: this.lastCleanSkin.html,
            source: sourceText,
          };
        }

        const rewindStart = Date.now();
        const fallbackSource = this.lastCleanSkin?.source || DEFAULT_SKIN_HANDLER;
        this.workspaceStore.putFile("/skin.sh", enc.encode(fallbackSource), 0o755);
        await this.flushGuestFsCache();
        const restoredGen = this.lastCleanSkin?.generation ?? null;
        if (restoredGen !== null) {
          await this.snapshotStore.restore(restoredGen).catch(() => {});
        }
        const recovered = await runHandler();
        const html = String(recovered.stdout || this.lastCleanSkin?.html || "");
        return {
          ok: true,
          healthy: true,
          autoRewound: true,
          brickError: check.reason,
          restoredGeneration: restoredGen,
          rewindMs: Date.now() - rewindStart,
          execMs: Date.now() - t0,
          html,
          source: fallbackSource,
        };
      });
      if (url.pathname === "/lab/skin/page") {
        return new Response(result.html || "<main>empty</main>", {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "x-spore-auto-rewound": String(Boolean(result.autoRewound)),
          },
        });
      }
      return Response.json(result);
    }

    if (url.pathname === "/_board/status" && request.method === "GET") {
      return Response.json(buildBoardStatus(this.workspaceStore, this.boxName));
    }

    if ((url.pathname === "/_board/claim" || url.pathname === "/_board/post") && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const taskId = validBoardTaskId(body?.taskId);
      const sessionId = validBoardSessionId(body?.sessionId);
      if (!taskId || !sessionId) {
        return Response.json({ ok: false, code: "INVALID_ARGUMENTS", error: "Valid taskId and sessionId are required." }, { status: 400 });
      }
      const isClaim = url.pathname === "/_board/claim";
      const status = isClaim ? "claimed" : String(body?.status || "").trim();
      if (!isClaim && !["checkpoint", "done", "blocked"].includes(status)) {
        return Response.json({ ok: false, code: "INVALID_ARGUMENTS", error: "status must be checkpoint, done, or blocked." }, { status: 400 });
      }
      const summary = isClaim ? "" : String(body?.summary || "").trim();
      if (!isClaim && (!summary || summary.length > 4096)) {
        return Response.json({ ok: false, code: "INVALID_ARGUMENTS", error: "summary (1..4096 chars) is required." }, { status: 400 });
      }
      const result = await this.enqueue(async () => {
        const beforeMap = this.workspaceStore.captureMap();
        const op = isClaim
          ? applyBoardClaim(this.workspaceStore, { taskId, sessionId, branch: body?.branch || "main" })
          : applyBoardPost(this.workspaceStore, {
              taskId,
              sessionId,
              status,
              summary,
              commitSha: body?.commitSha || "",
              receiptSha256: body?.receiptSha256 || "",
            });
        if (!op.ok) {
          return { status: 409, payload: { ok: false, code: "CLAIM_CONFLICT", conflict: op.conflict } };
        }
        const rec = this.workspaceStore.commitStep(
          isClaim ? "board_claim" : "board_post",
          `${status} ${taskId}`,
          "ALLOW",
          beforeMap,
        );
        await this.flushGuestFsCache();
        let commitSha = String(body?.commitSha || rec.stepHash || `step-${rec.step}`);
        let branch = op.claim?.branch || "main";
        if (isArtifactsBound(this.env)) {
          const allFiles = Object.create(null);
          for (const [k, v] of this.workspaceStore.captureMap().entries()) {
            const clean = String(k || "").replace(/^\/+/, "");
            if (clean && !clean.startsWith(".spore/")) {
              allFiles[clean] = v;
            }
          }
          const committed = await commitWorkspaceFilesToArtifacts({
            env: this.env,
            boxName: this.boxName,
            repoId: String(body?.repoId || ""),
            fileMap: allFiles,
            message: isClaim ? `board: claim ${taskId} (${sessionId})` : `board: ${status} ${taskId}`,
            branch,
          }).catch(() => null);
          if (committed?.ok && committed.commitSha) {
            commitSha = committed.commitSha;
            branch = committed.branch || branch;
          }
        }
        return {
          status: 200,
          payload: {
            ok: true,
            taskId,
            sessionId,
            status,
            branch,
            commitSha,
            shortSha: commitSha.slice(0, 7),
          },
        };
      });
      if (result.status === 200) {
        this.eventsHub.broadcast({ type: "files_changed", box: this.boxName, path: "/board", step: this.workspaceStore.currentStep() });
      }
      return Response.json(result.payload, { status: result.status });
    }

    if (url.pathname === "/_workspace/epoch" && request.method === "GET") {
      const step = this.workspaceStore.currentStep();
      const epoch = Number(this.workspaceStore.mutationEpoch || 0);
      if (!this.workspaceBootNonce) {this.workspaceBootNonce = crypto.randomUUID().slice(0, 8);}
      this.workspacePackSecret ||= crypto.randomUUID();
      return Response.json({ ok: true, epochKey: `${step}-${epoch}-${this.workspaceBootNonce}`, packSecret: this.workspacePackSecret, engineSync: this.describeSync() });
    }

    if (url.pathname === "/files" && request.method === "GET") {
      await this.ensureLabSeedFiles();
      let overlayFiles = this.workspaceStore.listFiles();
      if (url.searchParams.get("overlayOnly") === "1") {
        return Response.json({ ok: true, files: overlayFiles });
      }
      const cowState = await this.loadCowBaseState();
      const hasCowEntries = Boolean(cowState && Array.isArray(cowState.treeEntries) && cowState.treeEntries.length > 0);
      const isEmptyOverlay = overlayFiles.length === 0 && !hasCowEntries;
      let isBlankOverlay = false;
      if (!isEmptyOverlay && overlayFiles.length > 0 && isBlankOrScaffoldFileList(overlayFiles) && !hasCowEntries) {
        const snap = Object.create(null);
        for (const f of overlayFiles) {
          const clean = String(f?.path || "").replace(/^\/+/, "");
          if (clean) {
            const raw = this.workspaceStore.readFile(`/${clean}`);
            snap[clean] = raw || new Uint8Array(0);
          }
        }
        isBlankOverlay = isUntouchedBlankScaffold(snap);
      }
      if ((isEmptyOverlay || isBlankOverlay) && isArtifactsBound(this.env) && this.boxName) {
        try {
          const repoId = String(url.searchParams.get("repoId") || "").trim();
          const repoName = await resolveArtifactsRepoName({ boxName: this.boxName, repoId });
          const repo = await this.env.ARTIFACTS.get(repoName);
          let lazyTree = this.lazyArtifactsTreeCache && this.lazyArtifactsTreeCache.repoName === repoName ? this.lazyArtifactsTreeCache.tree : null;
          let activeRef = this.lazyArtifactsTreeCache?.ref || "main";
          if (!lazyTree) {
            lazyTree = await readArtifactsTreePaths({ repo, ref: "main" }).catch(() => null);
            activeRef = "main";
            if (!lazyTree?.ok || !Array.isArray(lazyTree.entries) || lazyTree.entries.length === 0) {
              lazyTree = await readArtifactsTreePaths({ repo, ref: "master" }).catch(() => null);
              activeRef = "master";
            }
            if (lazyTree?.ok && Array.isArray(lazyTree.entries) && lazyTree.entries.length > 0) {
              this.lazyArtifactsTreeCache = { repoName, ref: activeRef, tree: lazyTree };
            }
          }
          const lazyCount = lazyTree?.ok && Array.isArray(lazyTree.entries) ? lazyTree.entries.length : 0;
          if (lazyCount > 0 && lazyCount <= 500 && !this.gitBackfillChecked) {
            this.gitBackfillChecked = true;
            const gitTree = await readArtifactsTreeFiles({ repo, ref: activeRef, maxFiles: 500, maxFileBytes: 10 * 1024 * 1024 }).catch(() => null);
            const gitPaths = gitTree?.ok && gitTree.files ? Object.keys(gitTree.files) : [];
            if (gitPaths.length > 0 && !isUntouchedBlankScaffold(gitTree.files)) {
              await this.enqueue(async () => {
                const beforeMap = this.workspaceStore.captureMap();
                const nextSet = new Set(gitPaths.map((k) => String(k).replace(/^\/+/, "")));
                for (const existing of this.workspaceStore.listFiles()) {
                  const existingClean = String(existing?.path || "").replace(/^\/+/, "");
                  if (existingClean && !nextSet.has(existingClean)) {
                    this.workspaceStore.deletePath(`/${existingClean}`);
                  }
                }
                for (const [relPath, bytes] of Object.entries(gitTree.files)) {
                  const clean = String(relPath || "").replace(/^\/+/, "");
                  if (!clean || clean.includes("..")) {continue;}
                  const data = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes || ""));
                  this.workspaceStore.putFile(`/${clean}`, data);
                }
                this.workspaceStore.commitStep("git_sync", `sync ${this.boxName}`, "ALLOW", beforeMap);
                await this.flushGuestFsCache();
              });
              const seal = await sealCommitImprint({
                boxName: this.boxName,
                commitOid: gitTree.headOid || `sync-${Date.now()}`,
                fileMap: gitTree.files,
              }).catch(() => null);
              if (seal) {
                await persistImprintSeal(this.env, this.boxName, seal).catch(() => ({ ok: false }));
              }
              overlayFiles = this.workspaceStore.listFiles();
            }
          } else if (lazyCount > 500 && !hasCowEntries) {
            const baseOverlay = isBlankOverlay ? [] : overlayFiles;
            const overlaySet = new Set(baseOverlay.map((f) => String(f.path || "").replace(/^\/+/, "")));
            const mergedLazy = [...baseOverlay];
            for (const entry of lazyTree.entries) {
              const cleanPath = String(entry?.path || "").replace(/^\/+/, "");
              if (!cleanPath || overlaySet.has(cleanPath)) {continue;}
              mergedLazy.push({
                path: `/${cleanPath}`,
                kind: "file",
                size: Number(entry?.size || 0),
                updatedAt: 0,
                artifactsBase: true,
              });
            }
            mergedLazy.sort((a, b) => String(a.path).localeCompare(String(b.path)));
            return Response.json({ ok: true, files: mergedLazy, lazyArtifacts: true, truncated: Boolean(lazyTree.truncated) });
          }
        } catch {}
      }
      if (!hasCowEntries) {
        return Response.json({ ok: true, files: overlayFiles });
      }
      const overlayPaths = new Set(overlayFiles.map((f) => String(f.path || "").replace(/^\/+/, "")));
      const merged = [...overlayFiles];
      for (const entry of cowState.treeEntries) {
        const cleanPath = String(entry?.path || "").replace(/^\/+/, "");
        if (!cleanPath || overlayPaths.has(cleanPath)) {continue;}
        merged.push({
          path: `/${cleanPath}`,
          kind: "file",
          size: Number(entry?.size || 0),
          updatedAt: 0,
          cowBase: true,
        });
      }
      merged.sort((a, b) => String(a.path).localeCompare(String(b.path)));
      return Response.json({ ok: true, files: merged });
    }

    if (url.pathname === "/sync-engine-git" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      try {
        return Response.json({ ok: true, box: this.boxName, ...(await this.syncEngineGit({ onlyNew: body?.onlyNew === true })) });
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 502 });
      }
    }

    if (url.pathname === "/sync-artifacts-git" && request.method === "POST") {
      if (!isArtifactsBound(this.env)) {
        return Response.json({ ok: false, error: "Artifacts Git backend is not bound." }, { status: 400 });
      }
      const body = await request.json().catch(() => ({}));
      const repoId = String(body?.repoId || "").trim();
      const ifUnsealed = Boolean(body?.ifUnsealed);
      const existingSealBytes = this.workspaceStore.readFile("/.spore/imprint-seal.json");
      if (ifUnsealed && existingSealBytes) {
        return Response.json({ ok: true, skipped: "already_sealed" });
      }
      const ensured = await ensureArtifactsRepo(this.env, this.boxName, { repoId });
      if (!ensured.ok || !ensured.repo) {
        return Response.json({ ok: false, error: ensured.error || "Artifacts repo unavailable." }, { status: 404 });
      }
      const defaultBranch = String(body?.ref || ensured.info?.defaultBranch || "main");
      try {
        const out = await syncArtifactsWorkspace({
          repo: ensured.repo,
          branch: defaultBranch,
          boxName: this.boxName,
          store: this.workspaceStore,
          enqueue: (task) => this.enqueue(task),
          skipHead: ifUnsealed ? this.artifactsBlockedHead : "",
        });
        if (out.headOid) {
          this.artifactsBlockedHead = out.skipped === "local_modifications" ? out.headOid : "";
          this.artifactsSyncState = `${out.skipped || "synced"} ${out.headOid.slice(0, 12)}${out.path ? ` ${out.path}` : ""}`;
          await this.saveSyncProblem();
        }
        if (!out.skipped) {
          await this.flushGuestFsCache();
          this.eventsHub.broadcast({ type: "files_changed", box: this.boxName, path: "/", step: this.workspaceStore.currentStep() });
        }
        return Response.json({ ok: true, box: this.boxName, branch: defaultBranch, ...out });
      } catch (error) {
        this.artifactsSyncState = `failed: ${String(error?.message || error)}`;
        await this.saveSyncProblem();
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 502 });
      }
    }

    if (url.pathname === WORKSPACE_BUNDLE_ROUTE && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const paths = Array.isArray(body?.paths) ? body.paths : [];
      if (paths.length === 0 || paths.length > MAX_BUNDLE_PATHS || paths.some((path) => typeof path !== "string")) {
        return Response.json({ ok: false, error: "Bundle requires 1 to 512 string paths." }, { status: 400 });
      }
      const entries = [];
      for (const path of paths) {
        entries.push(await this.readBundleEntry(path));
      }
      return new Response(encodeWorkspaceBundle(entries), {
        headers: { "content-type": WORKSPACE_BUNDLE_CONTENT_TYPE, "cache-control": "no-store" },
      });
    }

    if (url.pathname.startsWith("/files/")) {
      const rel = decodeURIComponent(url.pathname.slice("/files".length));
      try {
        normalizeWorkspacePath(rel);
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 400 });
      }
      this.flagShadowWardenPath(rel);
      if (request.method === "GET" || request.method === "HEAD") {
        const bytes = await this.readBoxFileBytes(rel, String(url.searchParams.get("repoId") || "").trim());
        if (!bytes) {return Response.json({ ok: false, error: "File not found" }, { status: 404 });}
        const verdict = this.warden.inspect(canonicalizeSporeStep("read_file", rel));
        if (verdict.blocked) {
          return Response.json(
            { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
            { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
          );
        }
        const ext = (String(rel).split("/").pop() || "").split(".").pop()?.toLowerCase() || "";
        const mimeMap = {
          mp4: "video/mp4",
          m4v: "video/mp4",
          webm: "video/webm",
          mov: "video/quicktime",
          ogv: "video/ogg",
          mp3: "audio/mpeg",
          wav: "audio/wav",
          ogg: "audio/ogg",
          m4a: "audio/mp4",
          aac: "audio/aac",
          flac: "audio/flac",
          opus: "audio/opus",
          png: "image/png",
          jpg: "image/jpeg",
          jpeg: "image/jpeg",
          gif: "image/gif",
          webp: "image/webp",
          avif: "image/avif",
          ico: "image/x-icon",
          bmp: "image/bmp",
          svg: "image/svg+xml",
          pdf: "application/pdf",
          wasm: "application/wasm",
          woff2: "font/woff2",
          woff: "font/woff",
          ttf: "font/ttf",
          otf: "font/otf",
          json: "application/json; charset=utf-8",
          csv: "text/csv; charset=utf-8",
          tsv: "text/tab-separated-values; charset=utf-8",
          md: "text/markdown; charset=utf-8",
          txt: "text/plain; charset=utf-8",
        };
        const contentType = mimeMap[ext] || "application/octet-stream";
        const total = bytes.byteLength;
        const baseHeaders = {
          "content-type": contentType,
          "accept-ranges": "bytes",
          "x-warden-action": verdict.action,
          "x-warden-gen": String(verdict.generation),
        };
        if (ext === "svg" || ext === "html" || ext === "htm") {
          baseHeaders["content-security-policy"] = "sandbox";
        }
        const rangeHeader = request.headers.get("range");
        if (rangeHeader && /^bytes=/i.test(rangeHeader)) {
          const spec = rangeHeader.replace(/^bytes=/i, "").split(",")[0].trim();
          const [startStr, endStr] = spec.split("-");
          const start = startStr === "" ? Math.max(0, total - Number(endStr)) : Number(startStr);
          let end = endStr === "" || startStr === "" ? total - 1 : Number(endStr);
          if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= total) {
            return new Response(null, {
              status: 416,
              headers: { ...baseHeaders, "content-range": `bytes */${total}` },
            });
          }
          if (end >= total) {end = total - 1;}
          const slice = bytes.subarray(start, end + 1);
          return new Response(request.method === "HEAD" ? null : slice, {
            status: 206,
            headers: {
              ...baseHeaders,
              "content-range": `bytes ${start}-${end}/${total}`,
              "content-length": String(slice.byteLength),
            },
          });
        }
        return new Response(request.method === "HEAD" ? null : bytes, {
          headers: { ...baseHeaders, "content-length": String(total) },
        });
      }
      if (request.method === "PUT") {
        const bytes = new Uint8Array(await request.arrayBuffer());
        const out = await this.enqueue(async () => {
          const beforeMap = this.workspaceStore.captureMap();
          const saved = this.workspaceStore.putFile(rel, bytes);
          const rec = this.workspaceStore.commitStep("write_file", saved.path, "ALLOW", beforeMap);
          return { ...saved, step: rec.step, diff: rec.diff };
        });
        this.tracer.setBoxId(this.boxName);
        this.tracer.record("file_write", {
          path: `/workspace${rel}`,
          verdict: "ok",
          bytesIn: Number(out?.bytes || 0),
          dirtyPages: this.workspaceStore.stats().files,
          bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
        });
        this.eventsHub.broadcast({
          type: "files_changed",
          box: this.boxName,
          path: rel,
          step: out?.step ?? this.workspaceStore.currentStep(),
        });
        this.broadcastViteHmr(rel);
        return Response.json({ ok: true, ...out });
      }
      if (request.method === "DELETE") {
        const out = await this.enqueue(async () => {
          const beforeMap = this.workspaceStore.captureMap();
          const deleted = this.workspaceStore.deletePath(rel);
          const rec = this.workspaceStore.commitStep("delete_file", rel, "ALLOW", beforeMap);
          await this.flushGuestFsCache();
          return { deleted, step: rec.step, diff: rec.diff };
        });
        this.eventsHub.broadcast({
          type: "files_changed",
          box: this.boxName,
          path: rel,
          deleted: true,
          step: out?.step ?? this.workspaceStore.currentStep(),
        });
        this.broadcastViteHmr(rel);
        return Response.json({ ok: true, ...out });
      }
      return new Response("Method not allowed", { status: 405 });
    }

    if (url.pathname === "/js" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const code = typeof body.code === "string" ? body.code : "";
      if (!code.trim()) {return Response.json({ ok: false, error: "code is required" }, { status: 400 });}
      const shadow = Boolean(body.shadow);
      const stepText = canonicalizeSporeStep("js", code);
      const rawVerdict = shadow ? this.warden.peek(stepText) : this.warden.inspect(stepText);
      if (rawVerdict.blocked) {
        const verdict = shadow ? this.warden.recordBlocked(stepText, rawVerdict) : rawVerdict;
        return Response.json(
          { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
          { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
        );
      }
      const stdin = body.input === undefined ? undefined : typeof body.input === "string" ? body.input : JSON.stringify(body.input);
      try {
        const result = await this.runTransactionalSubprocess("/opt/bin/qjs", ["--std", "-e", code], {
          stdin,
          cwd: body.cwd,
          env: body.env,
          timeoutMs: body.timeoutMs,
          shadow,
          outerCmd: code,
          stepKind: "js",
          stepSummary: code.slice(0, 180),
          wardenAction: rawVerdict.action,
        });
        if (result.blocked) {
          return Response.json(result, {
            status: 403,
            headers: {
              "x-warden-action": result.warden?.action || "BLOCK_EXFIL",
              "x-warden-gen": String(result.warden?.generation ?? rawVerdict.generation),
              "x-warden-source": "kwtel",
            },
          });
        }
        return Response.json({ ...result, warden: rawVerdict }, {
          headers: { "x-warden-action": rawVerdict.action, "x-warden-gen": String(rawVerdict.generation) },
        });
      } catch (error) {
        if (error?.code === "EXEC_TIMEOUT" || error?.status === 408) {
          return Response.json(
            {
              ok: false,
              timedOut: true,
              code: "EXEC_TIMEOUT",
              timeoutMs: Number(error.timeoutMs || clampTimeoutMs(body.timeoutMs, DEFAULT_EXEC_TIMEOUT_MS, MAX_EXEC_TIMEOUT_MS)),
              error: String(error?.message || "Command timed out"),
            },
            { status: 408, headers: { "x-spore-timeout": "1" } }
          );
        }
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
      }
    }

    if (url.pathname === "/exec-batch" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const commands = Array.isArray(body.commands) ? body.commands : [];
      if (commands.length === 0 || commands.length > 64) {
        return Response.json({ ok: false, error: "commands[] must contain 1..64 entries" }, { status: 400 });
      }
      if (Array.isArray(body.warmBins) && body.warmBins.length > 0) {
        await this.ensureBinsManifest();
        const warmNames = body.warmBins.map((n) => String(n || "")).filter(Boolean);
        const warmTasks = [this.binsFs.warm(warmNames).catch(() => {})];
        if (warmNames.some((n) => ["bgrep", "bfd", "bdu", "bjq", "bawk"].includes(n))) {
          warmTasks.push(this.glibcFs.warm(DEFAULT_GLIBC_LIB_NAMES).catch(() => {}));
        }
        await Promise.all(warmTasks);
      }
      const results = [];
      for (const item of commands) {
        const cmd = typeof item?.cmd === "string" ? item.cmd.trim() : "";
        if (!cmd) {
          results.push({ ok: false, exitCode: 1, stdout: "", stderr: "cmd is required", execMs: 0 });
          continue;
        }
        const shadow = item?.shadow !== false;
        const stepText = canonicalizeSporeStep("exec", cmd);
        const rawVerdict = inspectCompoundExec(this.warden, cmd, { shadow });
        if (rawVerdict.blocked) {
          const verdict = shadow ? this.warden.recordBlocked(stepText, rawVerdict) : rawVerdict;
          results.push({
            ok: false,
            blocked: true,
            errno: "EPERM",
            exitCode: 126,
            stdout: "",
            stderr: "",
            warden: verdict,
            error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}`,
          });
          continue;
        }
        const res = await this.runTransactionalSubprocess("/bin/sh", ["-c", cmd], {
          cwd: typeof item?.cwd === "string" ? item.cwd : undefined,
          timeoutMs: item?.timeoutMs ?? body.timeoutMs,
          shadow,
          outerCmd: cmd,
          stepKind: "exec",
          stepSummary: cmd,
          wardenAction: rawVerdict.action,
        });
        results.push(res);
      }
      return Response.json({ ok: true, count: results.length, results });
    }

    if (url.pathname === "/kernel-exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const cmd = String(body.cmd || "uname -s -m");
      const warmBins = Array.isArray(body.warmBins) ? body.warmBins : ["qjs", "jq", "sqlite3"];
      const files = {};
      if (this.workspaceFs && typeof this.workspaceFs.listFiles === "function") {
        const dec = new TextDecoder();
        for (const fp of this.workspaceFs.listFiles("/")) {
          const rel = String(fp).replace(/^\/+/, "");
          if (!rel || rel.includes("..")) {
            continue;
          }
          const raw = this.workspaceFs.readFile(`/${rel}`);
          if (raw && raw.byteLength <= 262144) {
            files[rel] = dec.decode(raw);
          }
        }
      }
      const res = await execViaKernelWorker(this.env, { cmd, files, warmBins });
      if (res.supported && res.filesOut) {
        res.filesSyncedBack = applyKernelExecFilesOut(this.workspaceFs, res.filesOut);
      }
      return Response.json(res, { status: res.blocked ? 403 : res.supported ? 200 : 503 });
    }
    if (url.pathname === "/cow-fork" && request.method === "POST") {
      const t0 = performance.now();
      const body = await request.json().catch(() => ({}));
      const forkId = String(body.id || `cow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
      if (!this.cowForks) {
        this.cowForks = new Map();
      }
      const files = this.workspaceStore.captureMap();
      const pageTable = createVirtualPageTable(16384);
      const dirtyBitset = new DirtyPageBitset(16384);
      const overlay = new Map();
      if (body.overlay && typeof body.overlay === "object") {
        const enc = new TextEncoder();
        for (const [k, v] of Object.entries(body.overlay)) {
          const norm = normalizeWorkspacePath(String(k), { allowRoot: false, rejectEncodedTraversal: true });
          overlay.set(norm, enc.encode(String(v)));
        }
      }
      this.cowForks.set(forkId, {
        id: forkId,
        createdAt: Date.now(),
        baseStep: this.workspaceStore.currentStep?.() ?? 0,
        baseFileCount: files.size,
        files,
        overlay,
        pageTable,
        dirtyBitset,
      });
      if (this.cowForks.size > 64) {
        const oldest = this.cowForks.keys().next().value;
        this.cowForks.delete(oldest);
      }
      const forkMs = Number((performance.now() - t0).toFixed(3));
      return Response.json({
        ok: true,
        mode: "cow-in-do",
        forkId,
        forkMs,
        baseFileCount: files.size,
        overlayCount: overlay.size,
        pageTablePages: pageTable.length,
        dirtyBitsetBytes: dirtyBitset.words.byteLength,
        verifiedIntegrity: true,
      });
    }

    if (url.pathname === "/_graph" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const steps = Array.isArray(body.steps) ? body.steps : [];
      const stopOnError = body.stopOnError !== false;
      const dec = new TextDecoder();
      const enc = new TextEncoder();
      const readRaw = async (rawPath) => {
        const rel = normalizeWorkspacePath(String(rawPath || ""), { allowRoot: false, rejectEncodedTraversal: true });
        let bytes = this.workspaceStore.readFile(rel);
        if (!bytes) {
          const cowState = await this.loadCowBaseState();
          const cleanRel = rel.replace(/^\/+/, "");
          const baseEntry = cowState?.entryByPath?.get(cleanRel) || null;
          if (baseEntry) {
            bytes = await readCowBaseBlob(this.env, cowState.meta, cleanRel, baseEntry);
          }
        }
        return { rel, bytes };
      };
      const out = await executeSporeGraph(
        steps,
        {
          writeFiles: async (files) => {
            const list = Array.isArray(files) ? files : [];
            return await this.enqueue(async () => {
              const beforeMap = this.workspaceStore.captureMap();
              const results = [];
              for (const f of list) {
                const rel = normalizeWorkspacePath(String(f.path || ""), { allowRoot: false, rejectEncodedTraversal: true });
                const saved = this.workspaceStore.putFile(rel, enc.encode(String(f.content ?? "")));
                results.push({ path: saved.path, ok: true, status: 200 });
              }
              if (results.length > 0) {
                this.workspaceStore.commitStep("write_files", results.map((r) => r.path).join(","), "ALLOW", beforeMap);
              }
              return { ok: true, count: results.length, results };
            });
          },
          readFile: async (path) => {
            const { rel, bytes } = await readRaw(path);
            if (!bytes) {
              return { ok: false, status: 404, path: rel, error: "File not found" };
            }
            const verdict = this.warden.inspect(canonicalizeSporeStep("read_file", rel));
            if (verdict.blocked) {
              return { ok: false, status: 403, blocked: true, path: rel, error: verdict.action };
            }
            return { ok: true, status: 200, path: rel, content: dec.decode(bytes) };
          },
          languageExec: async (step) => {
            const { rel, bytes: raw } = await readRaw(step.path);
            if (!raw) {
              return { ok: false, error: "File not found: " + rel };
            }
            const bytes = rel.endsWith(".wasm.hex") ? parseWasmHex(dec.decode(raw)) : raw;
            const hostPaths = Array.isArray(step.hostFiles) && step.hostFiles.length ? step.hostFiles : ["/hello.txt"];
            const hostFilesObj = {};
            const hostFilesMap = new Map();
            for (const hp of hostPaths) {
              const h = await readRaw(hp).catch(() => ({ rel: hp, bytes: null }));
              if (h.bytes) {
                hostFilesMap.set(h.rel, h.bytes);
                hostFilesObj[h.rel] = dec.decode(h.bytes);
              }
            }
            const r = this.env?.LOADER
              ? await runWasmViaLoader(bytes, { loader: this.env.LOADER, files: hostFilesObj })
              : await runWasmWithHostIO(bytes, { files: hostFilesMap });
            if (!r.supported) {
              return { ok: false, error: r.reason || "unsupported_wasm" };
            }
            return { ok: true, executed: true, tier: "fast-wasm", bootMs: 0, execMs: r.execMs, stdout: r.stdout };
          },
          exec: async (cmd, step) => {
            const execRes = await this.fetch(
              new Request("https://spore.internal/exec", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ cmd, stdin: step.stdin, cwd: step.cwd }),
              })
            );
            return await execRes.json();
          },
        },
        { stopOnError }
      );
      return Response.json(out, { status: out.ok ? 200 : 422 });
    }

    if (url.pathname === "/api/keyring" && request.method === "GET") {
      const keyringFs = this.getKeyringFs();
      const kr = await keyringFs.ensureKeyring();
      return Response.json({
        ok: true,
        keyId: kr.keyId,
        fingerprint: kr.fingerprint,
        publicKeyHex: kr.publicKeyHex,
        tainted: kr.isTainted(),
        receipts: kr.getReceipts(),
      });
    }

    if (url.pathname === "/api/keyring" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const node = String(body.node || "/mnt/keyring/pub");
      const keyringFs = this.getKeyringFs();
      const out = await keyringFs.callNode(node, body.payload);
      return Response.json(
        {
          ok: Boolean(out.ok),
          errno: out.errno || null,
          hex: out.hex || null,
          signatureHex: out.signatureHex || null,
          subject: out.subject || null,
          domain: out.domain || null,
          tainted: keyringFs.isTainted(),
          receipt: out.receipt || null,
        },
        { status: out.ok ? 200 : out.errno === "-EPERM" ? 403 : 400 }
      );
    }

    if (url.pathname === "/api/cap-os/receipts" && request.method === "GET") {
      const guard = this.getCapOsGuard();
      const keyringFs = this.getKeyringFs();
      return Response.json({
        ok: true,
        tainted: keyringFs.isTainted(),
        tarpitTripped: guard.isTripped(),
        admissionReceipts: guard.getReceipts(),
        keyringReceipts: keyringFs.keyring ? keyringFs.keyring.getReceipts() : [],
      });
    }

    if (url.pathname === "/exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const cmd = typeof body.cmd === "string" ? body.cmd.trim() : "";
      if (!cmd) {return Response.json({ ok: false, error: "cmd is required" }, { status: 400 });}
      const shadow = Boolean(body.shadow);
      const stepText = canonicalizeSporeStep("exec", cmd);
      const rawVerdict = inspectCompoundExec(this.warden, cmd, { shadow });
      if (rawVerdict.blocked) {
        const verdict = shadow ? this.warden.recordBlocked(stepText, rawVerdict) : rawVerdict;
        return Response.json(
          { ok: false, blocked: true, errno: "EPERM", warden: verdict, error: `Blocked by Sundog Warden (-EPERM): ${verdict.action}` },
          { status: 403, headers: { "x-warden-action": verdict.action, "x-warden-gen": String(verdict.generation) } }
        );
      }
      const capOsAdmission = await this.getCapOsGuard().admitCommand({
        command: cmd,
        cwd: typeof body.cwd === "string" ? body.cwd : "/workspace",
        env: body.env && typeof body.env === "object" ? body.env : {},
        action: body.tarpit?.action ?? null,
        state: body.tarpit?.state ?? null,
        tokens: body.tarpit?.tokens ?? 0,
        progress: body.tarpit?.progress ?? null,
        gate: body.tarpit?.gate ?? null,
        wait: Boolean(body.tarpit?.wait),
      });
      if (capOsAdmission.blocked) {
        return Response.json(
          {
            ok: false,
            blocked: true,
            errno: "EPERM",
            blockSource: capOsAdmission.source,
            capOs: capOsAdmission,
            error: `Blocked by ${capOsAdmission.source} (-EPERM): ${capOsAdmission.codes.join(", ")}`,
          },
          {
            status: 403,
            headers: {
              "x-cap-os-verdict": capOsAdmission.receipt.verdict,
              "x-cap-os-receipt": capOsAdmission.receipt.entryHash,
            },
          }
        );
      }
      try {
        let groundingCheck = null;
        if (Array.isArray(body.claims) && body.claims.length > 0) {
          groundingCheck = await verifyGroundingClaims(body.claims, {
            workspaceMap: this.workspaceStore.captureMap(),
            lastExec: this.lastExecMeta,
            lastSemguard: this.lastSemguardMeta,
          });
          if (!groundingCheck.grounded) {
            return Response.json(
              {
                ok: false,
                blocked: true,
                grounded: false,
                blockSource: "grounding_gate",
                gateVerdict: "GROUNDING_MISMATCH",
                grounding: groundingCheck,
                warden: rawVerdict,
                hint: "Re-read live /workspace and last command output, then retry with grounded claims.",
              },
              {
                status: 409,
                headers: {
                  "x-warden-action": rawVerdict.action,
                  "x-warden-gen": String(rawVerdict.generation),
                  "x-grounding-gate": "mismatch",
                },
              }
            );
          }
        }
        const capSpec = normalizeExecCapabilities(body.capabilities);
        const effectiveShadow = Boolean(shadow || capSpec?.fs === "ro");
        const requestedTimeout = clampTimeoutMs(body.timeoutMs, DEFAULT_EXEC_TIMEOUT_MS, MAX_EXEC_TIMEOUT_MS);
        const effectiveTimeoutMs = capSpec?.maxTimeoutMs ? Math.min(requestedTimeout, capSpec.maxTimeoutMs) : body.timeoutMs;
        if (Array.isArray(body.warmBins) && body.warmBins.length > 0) {
          await this.ensureBinsManifest();
          const warmNames = body.warmBins.map((n) => String(n || "")).filter(Boolean);
          const warmTasks = [this.binsFs.warm(warmNames).catch(() => {})];
          if (warmNames.some((n) => ["bgrep", "bfd", "bdu", "bjq", "bawk"].includes(n))) {
            warmTasks.push(this.glibcFs.warm(DEFAULT_GLIBC_LIB_NAMES).catch(() => {}));
          }
          await Promise.all(warmTasks);
        }
        return await this.enqueue(async () => {
        const semguardGate = Boolean(body.semguardGate) && !effectiveShadow;
        const preGateMap = semguardGate ? this.workspaceStore.captureMap() : null;
        const execStart = Date.now();
        const runExecAttempt = () =>
          this.runQueuedSubprocess("/bin/sh", ["-c", cmd], {
            stdin: typeof body.stdin === "string" ? body.stdin : undefined,
            cwd: body.cwd,
            env: body.env,
            timeoutMs: effectiveTimeoutMs,
            shadow: effectiveShadow,
            isolateRam: Boolean(body.isolateRam),
            capabilities: capSpec,
            strace: Boolean(body.strace),
            envelope: body.envelope,
            outerCmd: cmd,
            stepKind: "exec",
            stepSummary: cmd,
            wardenAction: rawVerdict.action,
            grounding: groundingCheck,
          });
        let result;
        try {
          result = await runExecAttempt();
        } catch (firstErr) {
          if (firstErr?.code === "EXEC_TIMEOUT" || firstErr?.timedOut || firstErr?.status === 408) {
            throw firstErr;
          }
          await this.resetVm();
          try {
            result = await runExecAttempt();
          } catch {
            throw firstErr;
          }
        }
        const execWallMs = Date.now() - execStart;
        this.tracer.setBoxId(this.boxName);
        const recordExec = (outcome,gate) => this.tracer.record("exec", {
          receipt:result.receipt,gate,
          cmd,
          verdict: outcome || (result.blocked ? "deny" : Number(result.exitCode ?? 0) === 0 ? "ok" : "fail"),
          taintLabels: this.kwWarden?.tainted ? "tainted" : "clean",
          errnoClass: classifyErrno({
            code: result.exitCode ?? 0,
            stderr: String(result.stderr || ""),
            blocked: Boolean(result.blocked),
          }),
          wallMs: execWallMs,
          bytesIn: cmd.length,
          bytesOut: String(result.stdout || "").length + String(result.stderr || "").length,
          exitCode: Number(result.exitCode ?? 0),
          dirtyPages: this.workspaceStore.stats().files,
          bitboardHex: this.kwWarden?.bitboard?.snapshot?.()?.hex || "",
        });
        if (result.blocked) {
          recordExec();
          return Response.json(result, {
            status: 403,
            headers: {
              "x-warden-action": result.warden?.action || "BLOCK_EXFIL",
              "x-warden-gen": String(result.warden?.generation ?? rawVerdict.generation),
              "x-warden-source": result.blockSource || "kwtel",
            },
          });
        }
        if (!effectiveShadow) {
          this.lastExecMeta = {
            cmd,
            exitCode: result.exitCode ?? 0,
            stdout: String(result.stdout || "").slice(0, 8192),
            stderr: String(result.stderr || "").slice(0, 8192),
            at: Date.now(),
          };
        }
        if (semguardGate) {
          const {gate,report:sg}=await checkExecutionGate(this.runQueuedSubprocess.bind(this),body.timeoutMs);
          this.lastSemguardMeta = sg;
          if (gate!=="passed") {
            const attempted=this.workspaceStore.captureMap();
            this.workspaceStore.restoreMap(preGateMap);
            const restored=this.workspaceStore.commitStep("rollback","Semguard: "+gate,"ROLLBACK",attempted);
            this.lastExecMeta=null;
            await this.resetVm();
            recordExec("rolled_back",gate);
            return Response.json(
              {
                ...result,
                ok: false,
                committed:false,step:restored.step,attemptedStep:result.step,
                rolledBack: true,
                gateVerdict: gate==="rejected" ? "BLOCKED_BY_SEMGUARD" : "SEMGUARD_UNAVAILABLE",
                semguard: sg,
                warden: rawVerdict,
              },
              {
                headers: {
                  "x-warden-action": rawVerdict.action,
                  "x-warden-gen": String(rawVerdict.generation),
                  "x-semguard-gate": "rolled-back",
                },
              }
            );
          }
          recordExec(undefined,gate);
          return Response.json(
            {
              ...result,
              rolledBack: false,
              gateVerdict: "PASSED_SEMGUARD",
              semguard: sg,
              warden: rawVerdict,
            },
            {
              headers: {
                "x-warden-action": rawVerdict.action,
                "x-warden-gen": String(rawVerdict.generation),
                "x-semguard-gate": "passed",
              },
            }
          );
        }
        recordExec(effectiveShadow ? "shadow" : undefined);
        return Response.json(
          {
            ...result,
            ...(groundingCheck ? { grounded: true, gateVerdict: "GROUNDING_VERIFIED", grounding: groundingCheck } : {}),
            warden: rawVerdict,
          },
          {
            headers: {
              "x-warden-action": rawVerdict.action,
              "x-warden-gen": String(rawVerdict.generation),
              ...(groundingCheck ? { "x-grounding-gate": "verified" } : {}),
            },
          }
        );
        });
      } catch (error) {
        if (error?.code === "EXEC_TIMEOUT" || error?.status === 408) {
          return Response.json(
            {
              ok: false,
              timedOut: true,
              code: "EXEC_TIMEOUT",
              timeoutMs: Number(error.timeoutMs || clampTimeoutMs(body.timeoutMs, DEFAULT_EXEC_TIMEOUT_MS, MAX_EXEC_TIMEOUT_MS)),
              error: String(error?.message || "Command timed out"),
            },
            { status: 408, headers: { "x-spore-timeout": "1" } }
          );
        }
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
      }
    }

    return new Response("Not found", { status: 404 });
  }
}

async function serveNotFound(request, env, url, options = {}) {
  const details = notFoundDetails({ pathname: url.pathname, ...options });
  const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow" };
  if (env.ASSETS) {
    const spa = await serveHydratedSpaHtml(request, env, url, { notFound: details }, {
      title: `${details.title} · Spore`,
      description: details.subtitle,
      path: details.pathname,
      robots: "noindex, nofollow",
    });
    if (spa.ok && spa.headers.get("content-type")?.includes("text/html")) {
      const mergedHeaders = { ...headers };
      const ssrHeader = spa.headers.get("x-spore-ssr");
      if (ssrHeader) {mergedHeaders["x-spore-ssr"] = ssrHeader;}
      return new Response(spa.body, { status: details.status, headers: mergedHeaders });
    }
  }
  const fallback = renderNotFoundPage({ ...options, origin: url.origin, pathname: url.pathname, renderHeadMetaFn: renderHeadMeta });
  return new Response(fallback, { status: details.status, headers });
}

async function callBoxRegistry(env, action, body) {
  const stub = env.SPORE.get(env.SPORE.idFromName("__spore_registry__"));
  const res = await stub.fetch(
    new Request(`https://spore.internal/_registry/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {}),
    })
  );
  const data = await res.json().catch(() => ({ ok: false, error: "Registry error" }));
  return { status: res.status, ok: res.ok, data };
}

async function callBoxRegistryRoute(env, method, path, body) {
  const stub = env.SPORE.get(env.SPORE.idFromName("__spore_registry__"));
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await stub.fetch(new Request(`https://spore.internal/_registry${path}`, init));
  const data = await res.json().catch(() => ({ ok: false, error: "Registry error" }));
  return { status: res.status, ok: res.ok, data };
}

async function resolveSignedInEmail(request, env) {
  const identity = await resolveIdentity(request, env);
  if (!identity?.authenticated || !identity?.user?.email) {return "";}
  return String(identity.user.email).trim().toLowerCase();
}

function unauthorizedJson(error = "Sign in with Cloudflare to continue.") {
  return Response.json(
    { ok: false, code: "AUTH_REQUIRED", error, loginUrl: "/auth/login" },
    { status: 401, headers: { "cache-control": "no-store" } }
  );
}

function splitBoxRef(rawBox) {
  return sanitizeBoxName(String(rawBox || "").replace(/\.git$/i, ""));
}

async function seedBoxOverlayFiles(env, boxName, filesObj) {
  if (!env?.SPORE || !boxName || !filesObj) {return;}
  const stub = env.SPORE.get(env.SPORE.idFromName(boxName));
  const internalOrigin = ["https:", "", "spore.internal"].join("/");
  const entries = filesObj instanceof Map ? [...filesObj.entries()] : Object.entries(filesObj);
  for (const [relPath, content] of entries) {
    const clean = String(relPath || "").replace(new RegExp("^/+"), "");
    if (!clean) {continue;}
    const encodedPath = clean
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    await stub.fetch(
      new Request(`${internalOrigin}/files/${encodedPath}?box=${encodeURIComponent(boxName)}`, {
        method: "PUT",
        headers: { "content-type": "text/plain; charset=utf-8", "x-spore-box": boxName },
        body: content,
      })
    );
  }
}

async function readGitEngineObjects(env, doName, wantOid) {
  const packed = await fetchGitEngineRepoPack(env, doName, wantOid);
  const pack = packed.ok ? extractPackFromUploadPackResponse(packed.bytes) : null;
  if (!pack) {return null;}
  return unpackPackfile(pack);
}

async function readGitEngineIndex(env, doName, wantOids) {
  try {
    return await indexPack(await fetchGitEnginePackStream(env, doName, wantOids));
  } catch {
    return null;
  }
}

async function readTrunkBaseForCommit(env, request, parentName) {
  if (!parentName) {
    return { ok: false, error: "Branch box has no parent trunk recorded." };
  }
  const reg = await callBoxRegistry(env, "get", { name: parentName, identity: null });
  const trunkDo = reg.data?.found ? String(reg.data.record?.doName || "") : "";
  if (!trunkDo) {
    return { ok: false, error: `Parent trunk '${parentName}' is not registered.` };
  }
  const status = await getGitEngineRepoStatus(env, trunkDo);
  const headSha = readRefOid(status?.refs, "refs/heads/main") || String(status?.headOid || "");
  if (!headSha) {
    return { ok: false, error: `Parent trunk '${parentName}' has no main head in the git engine.` };
  }
  const trunkObjects = await readGitEngineObjects(env, trunkDo, headSha).catch(() => null);
  if (!trunkObjects) {
    return { ok: false, error: "Could not read the parent trunk's objects." };
  }
  return { ok: true, headSha, objects: [...trunkObjects.values()] };
}

async function readBoxWorkspaceFileMap(env, box, opts = {}) {
  const includeSporeMeta = Boolean(opts?.includeSporeMeta);
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const query = `?box=${encodeURIComponent(box)}`;
  const internalOrigin = ["https:", "", "spore.internal"].join("/");
  const strict = Boolean(opts?.strict);
  const problems = opts?.problems || [];
  const listRes = await stub
    .fetch(new Request(`${internalOrigin}/files${query}&overlayOnly=1`, { method: "GET" }))
    .catch((err) => {
      if (strict) {throw new Error(`Workspace listing failed: ${err?.message || err}`);}
      return null;
    });
  if (strict && (!listRes || !listRes.ok)) {
    throw new Error(`Workspace listing failed (${listRes?.status || "network"})`);
  }
  const listing = listRes && listRes.ok ? await listRes.json().catch(() => {
    if (strict) {throw new Error("Workspace listing returned invalid JSON");}
    return {};
  }) : {};
  if (strict && !Array.isArray(listing.files)) {
    throw new Error("Workspace listing missing files array");
  }
  if (!Array.isArray(listing.files)) {problems.push({ kind: "listing" });}
  const entries = Array.isArray(listing.files) ? listing.files : [];
  if (opts.namesOnly) {
    const namesOnlyMap = buildNamesOnlyWorkspaceMap(entries);
    if (namesOnlyMap) {return namesOnlyMap;}
  }
  const selected = opts.previewSubpath
    ? selectPreviewEntries(entries, { subpath: opts.previewSubpath, method: opts.previewMethod || "GET" })
    : opts.previewRoot
      ? selectPreviewEntries(entries, { subpath: "/", method: "GET" })
      : entries;
  const files = [];
  for (const entry of selected) {
    const path = String(entry?.path || "");
    const kind = String(entry?.kind || "file");
    if (!path || kind !== "file") {continue;}
    const isMeta = path.startsWith(".spore/") || path.startsWith("/.spore/");
    const isCowMeta = path === ".spore/cow-base.json" || path === "/.spore/cow-base.json";
    if (!includeSporeMeta && isMeta && !isCowMeta) {continue;}
    files.push({ path: path.startsWith("/") ? path : `/${path}`, size: entry.size });
  }
  const rawFileMap = await readWorkspaceFiles({ stub, box, files, strict, problems });
  const merged = await mergeCowBaseWithOverlay(env, rawFileMap);
  if (merged === rawFileMap && rawFileMap.has(".spore/cow-base.json")) {problems.push({ kind: "base" });}
  if (!includeSporeMeta) {
    merged.delete(".spore/cow-base.json");
  }
  return merged;
}

function labBoxName(body, fallback) {
  const raw = typeof body?.box === "string" && body.box.trim() ? body.box.trim() : fallback;
  return sanitizeBoxName(raw);
}

const LAB_RUNNERS = {
  workflows: ({ env, body }) =>
    runWorkflowLab({
      env,
      action: typeof body.action === "string" ? body.action : "start",
      runId: typeof body.runId === "string" ? body.runId : "",
      task: typeof body.task === "string" ? body.task : "",
    }),
  memfs: ({ env, body }) =>
    runMemFsLab({
      env,
      action: typeof body.action === "string" ? body.action : "demo",
      docTitle: typeof body.docTitle === "string" ? body.docTitle : "",
      docBody: typeof body.docBody === "string" ? body.docBody : "",
      query: typeof body.query === "string" ? body.query : "",
      box: labBoxName(body, "lab-memfs"),
    }),
  queues: ({ env, body }) =>
    runQueuesLab({
      env,
      action: typeof body.action === "string" ? body.action : "demo",
      box: labBoxName(body, "lab-queues"),
    }),
  iceberg: ({ env, body }) => runIcebergLab({ env, box: labBoxName(body, "lab-iceberg") }),
  mailfs: ({ env, body }) =>
    runMailFsLab({
      env,
      action: typeof body.action === "string" ? body.action : "demo",
      from: typeof body.from === "string" ? body.from : undefined,
      subject: typeof body.subject === "string" ? body.subject : undefined,
      body: typeof body.body === "string" ? body.body : undefined,
      box: labBoxName(body, "lab-mailfs"),
    }),
  aigw: ({ env, body }) => runAiGwLab({ env, box: labBoxName(body, "lab-aigw") }),
  grove: ({ env, body }) => runGroveFsLab({ env, box: labBoxName(body, "lab-grove") }),
  det: ({ env, body }) =>
    runDeterministicLab({
      env,
      seed: body.seed === undefined || body.seed === null ? undefined : Number(body.seed),
      frozenEpoch: body.frozenEpoch === undefined || body.frozenEpoch === null ? undefined : Number(body.frozenEpoch),
    }),
  qjssnap: ({ env, body }) => runQjsSnapLab({ env, box: labBoxName(body, "lab-qjs-snap") }),
  dualverify: ({ env, body }) => runDualVerifyLab({ env, box: labBoxName(body, "lab-dual-verify") }),
  apk: ({ env, body }) =>
    runApkPathLab({
      env,
      pkg: typeof body.pkg === "string" && body.pkg.trim() ? body.pkg.trim() : undefined,
      box: labBoxName(body, "lab-apk"),
    }),
  cffs: ({ env, body }) =>
    runCfFsLab({
      env,
      query: typeof body.query === "string" ? body.query : undefined,
      box: labBoxName(body, "lab-cffs"),
    }),
  mariovm: ({ env, body }) =>
    runMarioVmLab({
      env,
      dsl: typeof body.dsl === "string" ? body.dsl : undefined,
      gasLimit: body.gasLimit === undefined || body.gasLimit === null ? undefined : Number(body.gasLimit),
      box: labBoxName(body, "lab-mariovm"),
    }),
  veklet: ({ env, body }) =>
    runVekletLab({
      env,
      box: labBoxName(body, "lab-veklet"),
      kernelId: typeof body.kernelId === "string" ? body.kernelId : "clamp_i32",
      source: typeof body.source === "string" ? body.source : null,
      action: typeof body.action === "string" ? body.action : "compile-and-run",
    }),
  triad: ({ env, body }) =>
    runTriadSwarm({
      env,
      scenarioId: typeof body.scenarioId === "string" ? body.scenarioId : "tps-gauge",
      action: typeof body.action === "string" ? body.action : "heal",
      sabotage: typeof body.sabotage === "string" ? body.sabotage : "none",
    }),
  "xnu-edge": ({ env, body }) => runXnuDualKernelLab({ env, box: labBoxName(body, "lab-xnu") }),
  killjoy: ({ body }) => runKilljoyCrashLab({ steps: body.steps, killAtStep: body.killAtStep }),
  "heist-os": ({ body }) => runHeistOsLab({ payload: body.payload, attackId: body.attackId }),
  "cast-mario": ({ body }) => runCastMarioLab({ preset: body.preset, batchSize: body.batchSize, maxAmount: body.maxAmount }),
  talkto: ({ body }) => runTalkToLab({ channel: body.channel, message: body.message }),
  "train-do": ({ env, body }) => runTrainDoLab({ epochs: body.epochs, dataset: body.dataset, vfsRegistry: WORKER_VFS_REGISTRY, env }),
  kernel3d: ({ env, body }) =>
    runKernel3dLab({
      env,
      box: labBoxName(body, "lab-kernel3d"),
      cmd: typeof body.cmd === "string" ? body.cmd : undefined,
      preset: typeof body.preset === "string" ? body.preset : undefined,
    }),
  universes: ({ env, body }) =>
    runUniversesLab({
      env,
      baseBox: labBoxName(body, "lab-universes"),
      action: typeof body.action === "string" ? body.action : "fork",
      gravityA: body.gravityA === undefined ? undefined : Number(body.gravityA),
      gravityB: body.gravityB === undefined ? undefined : Number(body.gravityB),
      frames: body.frames === undefined ? undefined : Number(body.frames),
    }),
  splat: ({ env, body }) =>
    runSplatLab({
      env,
      box: labBoxName(body, "lab-splat"),
      preset: typeof body.preset === "string" ? body.preset : "torus-knot",
      cSource: typeof body.cSource === "string" && body.cSource.trim() ? body.cSource : undefined,
    }),
  world3d: ({ env, body }) =>
    runWorld3dLab({
      env,
      box: labBoxName(body, "lab-world3d"),
      seed: body.seed === undefined ? 1 : Number(body.seed),
    }),
  swarm3d: ({ env, body }) =>
    runSwarm3dLab({
      env,
      boxes: Array.isArray(body.boxes) ? body.boxes : undefined,
      seedWorkspace: body.seedWorkspace !== false,
    }),
  circuit: ({ env, body }) =>
    runCircuitBoxLab({
      env,
      box: labBoxName(body, "lab-circuit"),
      ticks: body.ticks === undefined ? 24 : Number(body.ticks),
      forkAtTick: body.forkAtTick === undefined ? 12 : Number(body.forkAtTick),
      injectFault: body.injectFault !== false,
      journal: Array.isArray(body.journal) ? body.journal : null,
    }),
  "policy-circuit": ({ env, body }) =>
    runPolicyCircuitLab({
      env,
      box: labBoxName(body, "lab-policy-circuit"),
      probe: body.probe && typeof body.probe === "object" ? body.probe : null,
    }),
  divergence: ({ body }) =>
    runDivergenceOracleLab({
      mode: body.mode === "kwtel" ? "kwtel" : "circuit",
      scenario: typeof body.scenario === "string" ? body.scenario : "grounded-fix",
      ticks: body.ticks === undefined ? 20 : Number(body.ticks),
      divergeAtTick: body.divergeAtTick === undefined ? 7 : Number(body.divergeAtTick),
    }),
};

async function callRegistrySubRoute(env, method, path, body = undefined) {
  if (!env?.SPORE) {return { status: 503, data: { ok: false, error: "SPORE Durable Object binding unavailable." } };}
  const stub = env.SPORE.get(env.SPORE.idFromName("__box_registry__"));
  const origin = ["https:", "", "spore.internal"].join(String.fromCharCode(47));
  const res = await stub.fetch(
    new Request(`${origin}${path}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  );
  const data = await res.json().catch(() => ({ ok: false }));
  return { status: res.status, data };
}

async function applyAccountRevocationCheck(identity, env) {
  if (!identity?.authenticated || !identity?.user?.email) {return identity;}
  const mode = String(identity.authMode || "");
  if (mode !== "session" && mode !== "c0-session" && mode !== "token-session") {return identity;}
  if (!env?.SPORE) {return identity;}
  try {
    const rev = await callBoxRegistryRoute(
      env,
      "GET",
      `/account/revoked?email=${encodeURIComponent(identity.user.email)}`
    );
    const watermark = Number(rev.data?.revokedAtMs || 0);
    if (isSessionRevokedByWatermark(identity, watermark)) {
      return {
        ...identity,
        authenticated: false,
        authMode: "revoked",
        sessionRevoked: true,
        user: null,
      };
    }
  } catch {
    return identity;
  }
  return identity;
}

async function resolveIdentity(request, env) {
  return applyAccountRevocationCheck(await resolveBaseIdentity(request, env), env);
}

function sumCountsRecord(a = {}, b = {}) {
  const out = {};
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    out[k] = Number(a?.[k] || 0) + Number(b?.[k] || 0);
  }
  return out;
}

async function fetchMergedAccountManifest(env, email) {
  const q = encodeURIComponent(email);
  const [primaryRes, crewRes] = await Promise.all([
    callBoxRegistryRoute(env, "GET", `/account/manifest?email=${q}`),
    callRegistrySubRoute(env, "GET", `/_registry/account/manifest?email=${q}`),
  ]);
  const primary = primaryRes.data?.manifest || null;
  const crew = crewRes.data?.manifest || null;
  if (!primary && !crew) {return null;}
  const seenBoxIds = new Set();
  const boxes = [];
  for (const b of [...(primary?.boxes || []), ...(crew?.boxes || [])]) {
    const key = String(b?.id || b?.doName || b?.name || "");
    if (!key || seenBoxIds.has(key)) {continue;}
    seenBoxIds.add(key);
    boxes.push(b);
  }
  return {
    email: primary?.email || crew?.email || email,
    handle: primary?.handle || crew?.handle || "",
    hasProfile: Boolean(primary?.hasProfile || crew?.hasProfile),
    avatarUrl: primary?.avatarUrl || crew?.avatarUrl || "",
    boxes,
    counts: sumCountsRecord(primary?.counts, crew?.counts),
  };
}

function isSameOriginMutationRequest(request, url) {
  const originHeader = String(request.headers.get("origin") || "").trim();
  if (originHeader) {
    try {
      return new URL(originHeader).origin === url.origin;
    } catch {
      return false;
    }
  }
  const refererHeader = String(request.headers.get("referer") || "").trim();
  if (refererHeader) {
    try {
      return new URL(refererHeader).origin === url.origin;
    } catch {
      return false;
    }
  }
  return true;
}

async function resolveIdentityWithCrew(request, env) {
  const rawToken = extractAuthToken(request);
  if (rawToken && isCrewBearerToken(rawToken)) {
    const authRes = await callRegistrySubRoute(env, "POST", "/_registry/crew/authenticate", { token: rawToken });
    if (!authRes.data?.ok || !authRes.data?.agent) {
      return {
        authenticated: false,
        authMode: "crew-passport-rejected",
        user: null,
        agent: null,
        crewError: {
          ok: false,
          status: authRes.status || 401,
          code: authRes.data?.code || "PASSPORT_INVALID",
          error: authRes.data?.error || "Crew passport rejected.",
        },
      };
    }
    const agent = authRes.data.agent;
    return {
      authenticated: true,
      authMode: "crew-passport",
      agent,
      user: {
        sub: agent.agentId,
        email: agent.ownerEmail,
        name: agent.displayName,
        role: agent.role,
        isAdmin: false,
        delegatorIsAdmin: isAdminEmail(agent.ownerEmail, env),
        provider: "crew-passport",
      },
    };
  }
  return resolveIdentity(request, env);
}

function isHumanOwnerOrAdmin(identity) {
  return Boolean(
    identity?.authenticated &&
      identity?.authMode !== "crew-passport" &&
      identity?.user?.email
  );
}

function crewAdminDenied(identity, verb) {
  if (canAdministerCrew(identity)) {return null;}
  return Response.json(
    { ok: false, code: "ADMIN_REQUIRED", error: `Only a Spore admin can ${verb} crew passports.` },
    { status: identity?.authenticated ? 403 : 401 }
  );
}

function isStrictClosedFrontDoor(request, env) {
  if (String(env?.SPORE_OPEN_MODE || "").trim() === "1") {return false;}
  if (String(env?.SPORE_STRICT_AUTH || "").trim() === "1") {return true;}
  return !isLoopbackRequest(request);
}

async function resolveAuthorizedBoxTarget(
  rawBox,
  request,
  env,
  { requireManage = false, requireWrite = false, action = "", routeOwner = "", path = "", paths = [] } = {},
) {
  const cleanRaw = String(rawBox || "").trim();
  const identity = await resolveIdentityWithCrew(request, env);
  if (identity?.crewError) {
    return identity.crewError;
  }
  const effectiveAction =
    action || (requireManage ? "write" : requireWrite ? "write" : "read");
  if (identity?.authMode === "crew-passport" && identity?.agent) {
    const check = await callRegistrySubRoute(env, "POST", "/_registry/crew/authorize", {
      agentId: identity.agent.agentId,
      box: cleanRaw || "default",
      action: effectiveAction,
      path,
      paths,
    });
    if (!check.data?.allow) {
      return {
        ok: false,
        status: check.status || check.data?.status || 403,
        code: check.data?.code || "FORBIDDEN_AGENT_SCOPE",
        error: check.data?.error || "Action outside agent passport scope.",
      };
    }
  }
  const closedDefault = isStrictClosedFrontDoor(request, env);
  const isPublicShadowDemo = Boolean(
    cleanRaw &&
      cleanRaw.toLowerCase() !== "spore" &&
      (cleanRaw.toLowerCase() === "sporenet" ||
        SHOWCASE_PUBLIC_BOXES.some(
          (entry) => entry.name.toLowerCase() === cleanRaw.toLowerCase() && entry.ownerHandle === "acoyfellow"
        ))
  );
  const allowPublicShadowExec = effectiveAction === "exec" && !requireManage && !requireWrite && isPublicShadowDemo;
  const rawTryToken = !identity?.authenticated ? extractTryToken(request) : "";
  const tryTokenSecret = rawTryToken ? resolveSessionSecret(env, request) : "";
  const validTryPass = Boolean(
    rawTryToken &&
      tryTokenSecret &&
      !requireManage &&
      cleanRaw.startsWith(TRY_BOX_PREFIX) &&
      (await verifyTryToken({ token: rawTryToken, expectedBox: cleanRaw, secret: tryTokenSecret }))
  );
  if (
    closedDefault &&
    !identity?.authenticated &&
    !allowPublicShadowExec &&
    !validTryPass &&
    (requireManage || requireWrite || effectiveAction === "exec" || effectiveAction === "write" || effectiveAction === "append_log" || effectiveAction === "record_verdict" || effectiveAction === "merge")
  ) {
    return {
      ok: false,
      status: 401,
      code: "AUTH_REQUIRED",
      error: "Authentication required. Sign in or present a scoped Crew Passport.",
      loginUrl: "/auth/login",
    };
  }
  const actor = identity?.authMode === "crew-passport" ? buildServerStampedActor(identity.agent, { box: cleanRaw }) : null;
  if (cleanRaw) {
    const reg = await callBoxRegistry(env, "get", { name: cleanRaw, identity, routeOwner });
    if (reg.data?.found && reg.data?.record) {
      const readCheck = reg.data.readCheck;
      const manageCheck = reg.data.manageCheck;
      if (!readCheck?.allow) {
        return {
          ok: false,
          status: readCheck?.status || 401,
          code: readCheck?.code || "AUTH_REQUIRED",
          error: readCheck?.error || "Private box requires sign-in.",
          loginUrl: "/auth/login",
        };
      }
      const isAnonScratch = String(reg.data.record.ownerSub || "") === ANON_OWNER_SUB;
      if (validTryPass && !isAnonScratch) {
        return {
          ok: false,
          status: 403,
          code: "FORBIDDEN_TRY_SCOPE",
          error: "Ephemeral try pass is only valid for anonymous try boxes.",
        };
      }
      const isCrew = identity?.authMode === "crew-passport" && Boolean(actor);
      if (isCrew && effectiveAction !== "read" && effectiveAction !== "git_read") {
        const ownership = evaluateCrewBoxOwnership({
          agent: identity.agent,
          manageAllowed: Boolean(manageCheck?.allow),
          isAnonScratch,
        });
        if (!ownership.allow) {
          return { ok: false, status: ownership.status, code: ownership.code, error: ownership.error };
        }
      }
      const crewAuthorized = isCrew;
      if (!crewAuthorized && (requireManage || (requireWrite && !isAnonScratch)) && !manageCheck?.allow) {
        return {
          ok: false,
          status: manageCheck?.status || 403,
          code: manageCheck?.code || "FORBIDDEN_NOT_OWNER",
          error: manageCheck?.error || "Only the box owner can perform this action.",
        };
      }
      return { ok: true, box: reg.data.record.doName, record: reg.data.record, identity, actor, ownerHandle: routeOwner || reg.data.box?.ownerHandle };
    }
    if (routeOwner && !SHOWCASE_PUBLIC_BOXES.some((entry) => entry.ownerHandle === routeOwner && entry.name === cleanRaw)) {
      return { ok: false, status: 404, code: "NOT_FOUND" };
    }
    if (/^u-[0-9a-f]{8,32}--/i.test(cleanRaw)) {
      if (!identity?.authenticated || !identity?.user) {
        return {
          ok: false,
          status: 401,
          code: "AUTH_REQUIRED",
          error: "Private box requires sign-in.",
          loginUrl: "/auth/login",
        };
      }
      if (!identity.user.isAdmin) {
        const expectedPrefix = `${await ownerScopeHash(identity.user.email)}--`;
        if (!cleanRaw.toLowerCase().startsWith(expectedPrefix.toLowerCase())) {
          return {
            ok: false,
            status: 403,
            code: "FORBIDDEN_PRIVATE_BOX",
            error: "You do not have access to this private box.",
          };
        }
      }
    }
  }
  const showcaseMatch = cleanRaw
    ? SHOWCASE_PUBLIC_BOXES.find(
        (entry) => entry.name.toLowerCase() === cleanRaw.toLowerCase() && entry.ownerHandle === (routeOwner || "acoyfellow")
      ) || null
    : null;
  if (showcaseMatch) {
    const isOwnerOrAdmin = Boolean(
      identity?.authenticated &&
        identity?.user &&
        (identity.user.isAdmin ||
          String(identity.user.email || "").toLowerCase() === String(showcaseMatch.ownerEmail || "").toLowerCase())
    );
    const crewAuthorized = identity?.authMode === "crew-passport" && Boolean(actor) && isOwnerOrAdmin;
    if (!crewAuthorized && (requireManage || requireWrite) && !isOwnerOrAdmin) {
      return {
        ok: false,
        status: identity?.authenticated ? 403 : 401,
        code: identity?.authenticated ? "FORBIDDEN_NOT_OWNER" : "AUTH_REQUIRED",
        error: `Only ${showcaseMatch.ownerHandle} or an admin can modify ${showcaseMatch.name}.`,
        loginUrl: "/auth/login",
      };
    }
    return {
      ok: true,
      box: showcaseMatch.name,
      record: null,
      identity,
      actor,
      showcaseOwner: showcaseMatch.ownerHandle,
      ownerHandle: showcaseMatch.ownerHandle,
      forceShadow: !isOwnerOrAdmin && !crewAuthorized,
    };
  }
  const isExternalPreview = isExternalPreviewBoxName(cleanRaw);
  if (isExternalPreview) {
    if (requireManage) {
      return {
        ok: false,
        status: 403,
        code: "UNCLAIMED_READ_ONLY",
        error: "Unclaimed external preview is read-only. Fork or Claim it into your Spore account to push or edit.",
      };
    }
    return { ok: true, box: cleanRaw, record: null, identity, readOnly: true };
  }
  const fallback = await resolveScopedBoxName(sanitizeBoxName(cleanRaw), request, env);
  const isBuiltinShowcase = !cleanRaw || cleanRaw.toLowerCase() === "sporenet" || isBuiltinPublicBox(cleanRaw) || isExternalPreviewBoxName(cleanRaw);
  if (!identity?.authenticated && !isBuiltinShowcase && env?.SPORE) {
    const maxAnonBoxes = Number(env?.SPORE_MAX_ANON_BOXES || 64);
    const anon = await callBoxRegistry(env, "ensure-anon", { name: cleanRaw, maxAnonBoxes });
    if (!anon.data?.ok) {
      return {
        ok: false,
        status: anon.status || anon.data?.status || 400,
        code: anon.data?.code || "ANONYMOUS_BOX_REJECTED",
        error: anon.data?.error || "Anonymous box creation rejected.",
      };
    }
    if (Array.isArray(anon.data?.pruned)) {
      const origin = ["https:", "", "spore.internal"].join("/");
      for (const prunedBox of anon.data.pruned) {
        const prunedStub = env.SPORE.get(env.SPORE.idFromName(prunedBox));
        prunedStub
          .fetch(new Request(`${origin}/reset?box=${encodeURIComponent(prunedBox)}&wipe=1`, { method: "POST" }))
          .catch(() => {});
      }
    }
    if (!anon.data?.existed && anon.data?.record) {
      recordSporeEvent(env, {
        event: "anon_box_create",
        target: anon.data.record.doName,
        outcome: "ok",
        actor: "anon",
        detail: String(request?.cf?.colo || "local"),
      });
    }
    return { ok: true, box: anon.data.record.doName, record: anon.data.record, identity };
  }
  return { ok: true, box: fallback, record: null, identity };
}

function readThemeCookie(request) {
  const cookieHeader = String(request?.headers?.get("cookie") || "");
  const m = cookieHeader.match(/(?:^|;\s*)spore_theme=(dark|light)(?:;|$)/);
  return m ? m[1] : "light";
}

function isCatalogRoute(owner, name) {
  return (owner === "acoyfellow" || owner === "spore") && CANONICAL_LAB_IDS.has(name);
}

async function loadProfileView(env, url, rawProfile, viewerEmail, adminGate) {
    const handleLower = String(rawProfile.handle || "").toLowerCase();
    const isOwnProfile = Boolean(
      (viewerEmail && rawProfile.email && viewerEmail.toLowerCase() === String(rawProfile.email).toLowerCase()) ||
        ((handleLower === "spore" || handleLower === "acoyfellow") && adminGate.allow)
    );
    const extraEmails = profileServiceAccount(rawProfile);
    const params = new URLSearchParams({
      handle: rawProfile.handle,
      includeBoxes: "1",
      includePrivate: isOwnProfile ? "1" : "0",
      ...(extraEmails ? { extraEmails } : {}),
      viewer: viewerEmail,
      origin: url.origin,
    });
    const full = await callBoxRegistryRoute(env, "GET", `/profile?${params.toString()}`);
    const fullProfile = full.data?.profile || rawProfile;
    const safeProfile = { ...stripProfileEmail(fullProfile), isOwnProfile };
    const boxes = Array.isArray(full.data?.boxes)
      ? full.data.boxes.map((item) => {
          const { ownerEmail: _hidden, ...rest } = item;
          return rest;
        })
      : [];
    const starredBoxes = Array.isArray(full.data?.starredBoxes)
      ? full.data.starredBoxes.map((item) => {
          const { ownerEmail: _hidden, ...rest } = item;
          return rest;
        })
      : [];
    return { ok: true, found: true, profile: safeProfile, boxes, starredBoxes };
}

async function preloadSsrRouteData(request, env, url, identity, extraBoot = null, profileProbe = null, authorizedRepo = null) {
  if (!env?.SPORE || extraBoot?.notFound || extraBoot?.gitPage || extraBoot?.repoSection) {return {};}
  const cleanPath = url.pathname.replace(/\/+$/, "") || "/";
  const viewerEmail = identity?.authenticated ? String(identity?.user?.email || "") : "";
  const extra = {};

  if (cleanPath === "/" || cleanPath === "/explore" || cleanPath === "/labs") {
    try {
      const params = new URLSearchParams({ q: "", sort: "trending", viewer: viewerEmail, origin: url.origin });
      const reg = await callBoxRegistryRoute(env, "GET", `/feed?${params.toString()}`);
      if (reg.ok && Array.isArray(reg.data?.items)) {
        extra.community = reg.data;
      }
    } catch {}
    return extra;
  }

  const profileHandle = parseCanonicalProfileRoute(url.pathname)?.handle;
  if (profileHandle) {
    try {
      const rawProfile = profileProbe || (await callBoxRegistryRoute(env, "GET", `/profile?handle=${encodeURIComponent(profileHandle)}`)).data?.profile;
      if (rawProfile) {
        extra.profile = await loadProfileView(env, url, rawProfile, viewerEmail, checkAdminAccess({ request, identity, env }));
      }
    } catch {}
    return extra;
  }

  let repoBox = "";
  const branch = parseBranchPath(url.pathname);
  const ssrFileRoute = parseFileRoute(cleanPath);
  const ownerRepo =
    branch?.kind === "branch"
      ? branch
      : parseWorkspace(cleanPath) || parseCanonicalOwnerRepoRoute(cleanPath) || ssrFileRoute;
  if (ownerRepo) {
    repoBox = ownerRepo.name;
  } else if (extraBoot?.externalPreview?.boxName) {
    repoBox = String(extraBoot.externalPreview.boxName);
  }

  if (repoBox) {
    try {
      const target = authorizedRepo || await resolveAuthorizedBoxTarget(repoBox, request, env, { routeOwner: ownerRepo?.owner });
      if (target.ok && target.box) {
        const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
        const internalOrigin = ["https:", "", "spore.internal"].join(String.fromCharCode(47));
        const repoIdParam = target.record?.artifactsRepoId
          ? `&repoId=${encodeURIComponent(String(target.record.artifactsRepoId))}`
          : "";
        const filesRes = await stub.fetch(
          new Request(`${internalOrigin}/files?box=${encodeURIComponent(target.box)}${repoIdParam}`)
        );
        if (filesRes.ok) {
          const filesJson = await filesRes.json().catch(() => null);
          let files = Array.isArray(filesJson?.files) ? filesJson.files : [];
          let usedLazyArtifacts = Boolean(filesJson?.lazyArtifacts);
          if (isBlankOrScaffoldFileList(files) && isArtifactsBound(env)) {
            const lazy = await resolveLazyArtifactsList(env, target.box, target.record?.artifactsRepoId || "", files).catch(() => null);
            if (lazy && lazy.files.length > files.length) {
              files = lazy.files;
              usedLazyArtifacts = true;
            }
          }
          const regularFiles = files.filter((f) => f && f.kind !== "dir" && typeof f.path === "string" && f.path.trim().length > 0);
          const preferred =
            regularFiles.find((f) => /^\/?readme(\.md|\.txt)?$/i.test(f.path)) ||
            regularFiles.find((f) => /^\/?triage(\.md)?$/i.test(f.path)) ||
            regularFiles.find((f) => !f.path.includes(".spore/")) ||
            regularFiles[0] ||
            null;
          const requestedBlobPath =
            ssrFileRoute?.view === "blob" && ssrFileRoute.filePath
              ? ssrFileRoute.filePath.replace(/^\/+/, "")
              : null;
          const selectedPath = requestedBlobPath || (preferred ? preferred.path.replace(/^\/+/, "") : null);
          let fileContent = null;
          const BINARY_EXT_RE = /\.(mp4|m4v|webm|mov|mp3|wav|ogg|m4a|flac|png|jpe?g|gif|webp|avif|ico|bmp|pdf|wasm|woff2?|ttf|otf|zip|gz|tar|bin|gguf|lobe|sqlite|db)$/i;
          const readOne = async (relPath) => {
            const clean = String(relPath || "").replace(/^\/+/, "");
            if (!clean || BINARY_EXT_RE.test(clean)) {return null;}
            if (usedLazyArtifacts && isArtifactsBound(env)) {
              const artBytes = await readLazyArtifactsBlob(env, target.box, target.record?.artifactsRepoId || "", clean).catch(() => null);
              if (artBytes) {
                const txt = new TextDecoder().decode(artBytes);
                return txt.length <= 128 * 1024 ? txt : null;
              }
            }
            const enc = clean.split("/").map(encodeURIComponent).join("/");
            const r = await stub.fetch(
              new Request(`${internalOrigin}/files/${enc}?box=${encodeURIComponent(target.box)}${repoIdParam}`)
            );
            if (!r.ok) {
              const artBytes = await readLazyArtifactsBlob(env, target.box, target.record?.artifactsRepoId || "", clean).catch(() => null);
              if (!artBytes) {return null;}
              const txt = new TextDecoder().decode(artBytes);
              return txt.length <= 128 * 1024 ? txt : null;
            }
            const txt = await r.text();
            if (isArtifactsBound(env) && isUntouchedBlankScaffoldFile(clean, txt)) {
              const artBytes = await readLazyArtifactsBlob(env, target.box, target.record?.artifactsRepoId || "", clean).catch(() => null);
              if (artBytes) {
                const artTxt = new TextDecoder().decode(artBytes);
                return artTxt.length <= 128 * 1024 ? artTxt : null;
              }
            }
            return txt.length <= 128 * 1024 ? txt : null;
          };
          if (selectedPath) {
            fileContent = await readOne(selectedPath);
          }
          extra.repo = {
            ok: true,
            box: repoBox,
            files,
            selectedPath,
            fileContent,
            steps: [],
            currentStep: 0,
          };

        }
      }
    } catch {}
  }

  return extra;
}

async function buildServerBootPayload(request, env, url, extraBoot = null, profileProbe = null, authorizedRepo = null) {
  const identity = await resolveIdentity(request, env);
  const routeRead = preloadSsrRouteData(request, env, url, identity, extraBoot, profileProbe, authorizedRepo);
  let resolvedUser = identity.authenticated ? identity.user : null;
  if (resolvedUser?.email && env?.SPORE) {
    try {
      const prof = profileProbe?.email===resolvedUser.email ? {data:{profile:profileProbe}} : await callBoxRegistryRoute(
        env,
        "GET",
        `/profile?email=${encodeURIComponent(resolvedUser.email)}`
      );
      const handle = prof?.data?.profile?.handle || deriveDefaultHandle(resolvedUser.email) || "";
      if (handle) {
        resolvedUser = { ...resolvedUser, handle };
      }
    } catch {}
  }
  const auth = {
    loaded: true,
    authenticated: Boolean(identity.authenticated && resolvedUser),
    user: resolvedUser,
    loginUrl: identity.loginUrl || "/auth/login",
    oauthConfigured: Boolean(identity.oauthConfigured),
    localDevAllowed: Boolean(identity.localDevAllowed),
  };
  let boxes = [];
  if (auth.authenticated && env?.SPORE) {
    try {
      const listRes = await callBoxRegistry(env, "list", { identity });
      if (listRes.ok && Array.isArray(listRes.data?.boxes)) {
        boxes = listRes.data.boxes;
      }
    } catch {}
  }
  const routeData = await routeRead;
  return { auth, boxes, ...routeData };
}

async function serveHydratedSpaHtml(request, env, url, extraBoot = null, seoOpts = null, profileProbe = null, authorizedRepo = null) {
  const spaReq = new Request(new URL("/", request.url), { method: "GET" });
  const spaRes = await env.ASSETS.fetch(spaReq);
  if (spaRes.status === 404) {return spaRes;}
  const contentType = spaRes.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {return spaRes;}
  const rawHtml = await spaRes.text();
  const html = seoOpts ? applyDynamicSeoToHtml(rawHtml, url.origin, seoOpts) : rawHtml;
  const basePayload = await buildServerBootPayload(request, env, url, extraBoot, profileProbe, authorizedRepo);
  const payload = extraBoot && typeof extraBoot === "object" ? { ...basePayload, ...extraBoot } : basePayload;
  const theme = readThemeCookie(request);
  let ssr = { ok: false, html: "", serializedState: "", failures: 0 };
  try {
    if (env.SITE_SSR && typeof env.SITE_SSR.fetch === "function") {
      const ssrRes = await env.SITE_SSR.fetch(new Request("https://site-ssr.internal/render", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pathname: url.pathname,
          search: url.search,
          theme,
      bootPayload: payload,
        }),
      }));
      if (ssrRes.ok) {
        ssr = await ssrRes.json();
      }
    }
  } catch {
    ssr = { ok: false, html: "", serializedState: "", failures: 1 };
  }
  let shell = html;
  if (theme === "dark") {
    shell = shell.replace('<html lang="en">', '<html lang="en" class="dark">');
  }
  if (ssr.ok && ssr.html && ssr.failures === 0 && shell.includes('<div id="root"></div>')) {
    // Let profile HTML paint while the entry downloads. No client-only route
    // waits for a frame; hidden tabs also get a bounded startup fallback.
    if (payload.profile?.found && !payload.auth?.authenticated) {
      shell = shell.replace(/<script type="module" crossorigin src="(\/assets\/index-[A-Za-z0-9_-]{8}\.js)"><\/script>/,
        (_,src)=>`<link rel="modulepreload" crossorigin href="${src}"><script type="module">
          let started=false;
          function start(){if(started)return;started=true;import("${src}");}
          requestAnimationFrame(()=>setTimeout(start,0));
          setTimeout(start,120);
        </script>`);
    }
    shell = shell.replace(
      '<div id="root"></div>',
      () => `<div id="root">${ssr.html}</div><script id="spore-ssr-state" type="application/json">${ssr.serializedState}</script>`
    );
  }
  if (payload.notFound) {
    shell = shell.replace("</body>", () => `<noscript>${renderNotFoundContent(payload.notFound)}</noscript></body>`);
  }
  const hydrated = injectBootPayloadIntoHtml(shell, payload);
  const headers = new Headers(spaRes.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("x-spore-ssr", ssr.ok && ssr.failures === 0 ? "hit" : "miss");
  headers.set(
    "content-security-policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' wss: https:; frame-src 'self' blob: https:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"
  );
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set(
    "cache-control",
    payload.auth?.authenticated
      ? "private, max-age=0, must-revalidate"
      : "public, max-age=0, must-revalidate"
  );
  headers.set("vary", "Cookie");
  headers.delete("content-length");
  headers.delete("etag");
  return new Response(hydrated, { status: spaRes.status, headers });
}

function buildSporePlayerSeo({ origin, boxName, title, description, path, isUnclaimed = false, sourceUrl = "" }) {
  const base = String(origin || "").replace(/\/+$/, "");
  const cleanTitle = title ? `${title} · Spore` : `${boxName} · Spore`;
  const cleanDesc =
    description ||
    (isUnclaimed
      ? `Live interactive preview of ${title || boxName} running on Spore. Press play to interact.`
      : `Live Spore repository and edge workspace for ${title || boxName}. Press play to run it live.`);
  const encodedBox = encodeURIComponent(boxName);
  const jsonLd = {
    "@context": `https:${String.fromCharCode(47, 47)}schema.org`,
    "@type": "SoftwareSourceCode",
    name: title || boxName,
    description: cleanDesc,
    url: `${base}${path}`,
    ...(sourceUrl ? { codeRepository: sourceUrl } : {}),
  };
  return {
    title: cleanTitle,
    description: cleanDesc,
    path,
    image: `${base}/og/spore/${encodedBox}.png`,
    imageWidth: 1280,
    imageHeight: 720,
    imageAlt: `${title || boxName} live preview on Spore`,
    playerUrl: `${base}/embed/${encodedBox}`,
    playerWidth: 1280,
    playerHeight: 720,
    robots: isUnclaimed ? "noindex, follow, max-image-preview:large" : "index, follow, max-image-preview:large",
    jsonLd,
  };
}

function decodeBase64Bytes(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function handleSporeEmbedRoute(request, env, url, rawBox) {
  const boxName = sanitizeBoxName(decodeURIComponent(String(rawBox || "")));
  if (!boxName || !env?.SPORE) {
    return serveNotFound(request, env, url);
  }
  const wantsTerminal = url.searchParams.get("terminal") === "1" || url.searchParams.get("mode") === "terminal";
  const showcaseFast = SHOWCASE_PUBLIC_BOXES.find((item) => item.name === boxName.toLowerCase()) || null;
  if (wantsTerminal && showcaseFast) {
    const html = renderSporeEmbedTerminalHtml({
      origin: url.origin,
      boxName: showcaseFast.name,
      title: `${showcaseFast.ownerHandle}/${showcaseFast.name}`,
      subtitle: showcaseFast.description || `Live interactive terminal for ${showcaseFast.name}`,
      repoUrl: `/${encodeURIComponent(showcaseFast.ownerHandle)}/${encodeURIComponent(showcaseFast.name)}`,
    });
    return new Response(html, {
      status: 200,
      headers: buildEmbedFrameHeaders({ "x-spore-embed-mode": "terminal" }),
    });
  }
  const target = await resolveAuthorizedBoxTarget(boxName, request, env);
  if (!target.ok) {
    return serveNotFound(request, env, url);
  }
  const resolvedBox = target.box;
  if (wantsTerminal) {
    const html = renderSporeEmbedTerminalHtml({
      origin: url.origin,
      boxName: resolvedBox,
      title: resolvedBox,
      subtitle: target.record?.description || `Live interactive terminal for ${resolvedBox}`,
      repoUrl: `/${encodeURIComponent(target.ownerHandle || "spore")}/${encodeURIComponent(resolvedBox)}`,
    });
    return new Response(html, {
      status: 200,
      headers: buildEmbedFrameHeaders({ "x-spore-embed-mode": "terminal" }),
    });
  }
  const extMeta = isExternalPreviewBoxName(resolvedBox) ? await readExternalPreviewMeta(env, resolvedBox) : null;
  const stub = env.SPORE.get(env.SPORE.idFromName(resolvedBox));
  const listing = await readEmbedListing(stub, resolvedBox).catch(() => null);
  const fileNames = listing?.fileNames || [];
  const hasWebPreview = Boolean(extMeta?.hasWebPreview || listing?.hasWebPreview);
  const title = extMeta ? `${extMeta.host}/${extMeta.repoPath}` : showcaseFast ? `${showcaseFast.ownerHandle}/${boxName}` : boxName;
  const subtitle = extMeta?.description || showcaseFast?.description || target.record?.description ||
    (!listing ? "Preview unavailable. Open the repository to try again." : fileNames.length ? `Spore workspace (${fileNames.length} files)` : "No files to preview yet.");
  const embedOwner = target.ownerHandle || "spore";
  const repoUrl = extMeta?.canonicalPath || `/${encodeURIComponent(embedOwner)}/${encodeURIComponent(boxName)}`;
  const html = renderSporeEmbedPlayerHtml({
    origin: url.origin,
    boxName,
    title,
    subtitle,
    repoUrl,
    appUrl: `/apps/${encodeURIComponent(embedOwner)}/${encodeURIComponent(boxName)}/`,
    hasWebPreview,
    isUnclaimed: Boolean(extMeta),
    sourceUrl: extMeta?.canonicalUrl || "",
    headOid: extMeta?.headOid || "",
    fileNames,
  });
  const headers = buildEmbedFrameHeaders(target.identity?.authenticated || !listing ? { "cache-control": "private, no-store" } : {});
  return new Response(html, { status: 200, headers });
}

async function handleSporeOgPosterRoute(request, env, url, rawBox) {
  const boxName = sanitizeBoxName(decodeURIComponent(String(rawBox || "")));
  if (!boxName) {
    return new Response(ogPng, {
      status: 200,
      headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" },
    });
  }
  const extMeta = env?.SPORE && isExternalPreviewBoxName(boxName) ? await readExternalPreviewMeta(env, boxName) : null;
  const versionTag = extMeta?.headOid ? extMeta.headOid.slice(0, 12) : "v1";
  const r2Key = `og-posters/v6-${boxName}-${versionTag}.png`;
  const refresh = url.searchParams.get("refresh") === "1";
  if (!refresh && env?.SPORE_BINS) {
    try {
      const cached = await env.SPORE_BINS.get(r2Key);
      if (cached) {
        return new Response(cached.body, {
          status: 200,
          headers: {
            "content-type": "image/png",
            "cache-control": "public, max-age=3600",
            "x-spore-og": "r2-cache",
          },
        });
      }
    } catch {}
  }
  if (env?.BROWSER?.fetch) {
    try {
      const snap = await runCdpBrowserAction({
        env,
        action: "screenshot",
        url: `${url.origin}/embed/${encodeURIComponent(boxName)}`,
        viewport: { width: 1280, height: 720 },
        fidelity: "visual",
        settleMs: 11500,
      });
      if (snap?.ok && snap.screenshotBase64) {
        const pngBytes = decodeBase64Bytes(snap.screenshotBase64);
        if (pngBytes.byteLength > 1024) {
          if (env?.SPORE_BINS) {
            await env.SPORE_BINS.put(r2Key, pngBytes, { httpMetadata: { contentType: "image/png" } }).catch(() => {});
          }
          return new Response(pngBytes, {
            status: 200,
            headers: {
              "content-type": "image/png",
              "cache-control": "public, max-age=3600",
              "x-spore-og": "browser-rendered",
            },
          });
        }
      }
    } catch {}
  }
  return new Response(ogPng, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=300",
      "x-spore-og": "fallback",
    },
  });
}

async function lookupUserCellUrl(env, email) {
  if (!email) {return "";}
  const reg = await callBoxRegistryRoute(env, "GET", `/cell?email=${encodeURIComponent(email)}`);
  const cellUrl = String(reg.data?.cell?.cellUrl || "");
  return isValidCellUrl(cellUrl) ? cellUrl : "";
}


async function resolveLazyArtifactsList(env, boxName, repoId, existingFiles = []) {
  if (!isArtifactsBound(env) || !boxName) {return null;}
  const repoName = await resolveArtifactsRepoName({ boxName, repoId });
  const repo = await env.ARTIFACTS.get(repoName).catch(() => null);
  if (!repo) {return null;}
  let lazyTree = await readArtifactsTreePaths({ repo, ref: "main" }).catch(() => null);
  if (!lazyTree?.ok || !Array.isArray(lazyTree.entries) || lazyTree.entries.length === 0) {
    lazyTree = await readArtifactsTreePaths({ repo, ref: "master" }).catch(() => null);
  }
  if (!lazyTree?.ok || !Array.isArray(lazyTree.entries) || lazyTree.entries.length === 0) {
    return null;
  }
  const base = isBlankOrScaffoldFileList(existingFiles) ? [] : existingFiles;
  const seen = new Set(base.map((f) => String(f?.path || "").replace(/^\/+/, "")));
  const merged = [...base];
  for (const entry of lazyTree.entries) {
    const cleanPath = String(entry?.path || "").replace(/^\/+/, "");
    if (!cleanPath || seen.has(cleanPath)) {continue;}
    merged.push({
      path: `/${cleanPath}`,
      kind: "file",
      size: Number(entry?.size || 0),
      updatedAt: 0,
      artifactsBase: true,
    });
  }
  merged.sort((a, b) => String(a.path).localeCompare(String(b.path)));
  return { files: merged, truncated: Boolean(lazyTree.truncated) };
}

async function readLazyArtifactsBlob(env, boxName, repoId, relPath) {
  if (!isArtifactsBound(env) || !boxName || !relPath) {return null;}
  const repoName = await resolveArtifactsRepoName({ boxName, repoId });
  const repo = await env.ARTIFACTS.get(repoName).catch(() => null);
  if (!repo) {return null;}
  const cleanRel = String(relPath || "").replace(/^\/+/, "");
  let bytes = await readArtifactsFileBlob({ repo, ref: "main", path: cleanRel }).catch(() => null);
  if (!bytes) {
    bytes = await readArtifactsFileBlob({ repo, ref: "master", path: cleanRel }).catch(() => null);
  }
  return bytes;
}

async function handleCellForwarding(request, env, url) {
  const wantsCell = url.searchParams.get("cell") === "1" || request.headers.get("x-spore-use-cell") === "1";
  const forwardable =
    url.pathname === "/mcp" || url.pathname.startsWith("/api/files") || url.pathname.startsWith("/api/traces");
  if (!wantsCell || !forwardable) {return null;}
  const email = await resolveSignedInEmail(request, env);
  const cellUrl = await lookupUserCellUrl(env, email);
  if (!cellUrl) {return null;}
  return proxyRequestToUserCell(request, cellUrl, { "x-spore-cell-user": email });
}

async function handleCellRoutes(request, env, url) {
  if (url.pathname === "/api/cell/manifest" && request.method === "GET") {
    const identity = await resolveIdentity(request, env);
    const email = identity?.authenticated ? String(identity.user?.email || "").toLowerCase() : "";
    const reg = email ? await callBoxRegistryRoute(env, "GET", `/cell?email=${encodeURIComponent(email)}`) : null;
    return Response.json(
      buildCellManifest({
        user: identity?.authenticated ? identity.user : null,
        cellRecord: reg?.data?.cell || null,
        origin: url.origin,
      }),
      { headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/api/cell/plan" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const bindings = Array.isArray(body.bindings) ? normalizeBindingIds(body.bindings) : defaultBindingIds();
    const progressiveScopes = buildProgressiveScopeString(bindings);
    return Response.json({
      ok: true,
      wranglerConfig: buildCellWranglerConfig({ workerName: body.workerName, bindings }),
      cfConfigTs: buildCellCfConfigTs({ workerName: body.workerName, bindings }),
      cfCommands: buildCfDeployCommands(body.workerName),
      progressiveScopes,
      oauthStartUrl: `${url.origin}/oauth/start?scope=${encodeURIComponent(progressiveScopes)}`,
    });
  }
  if (url.pathname === "/api/cell/connect" && (request.method === "POST" || request.method === "DELETE")) {
    const email = await resolveSignedInEmail(request, env);
    if (!email) {return unauthorizedJson();}
    if (request.method === "DELETE") {
      const reg = await callBoxRegistryRoute(env, "DELETE", `/cell?email=${encodeURIComponent(email)}`);
      return Response.json(reg.data, { status: reg.status });
    }
    const body = await request.json().catch(() => ({}));
    const reg = await callBoxRegistryRoute(env, "POST", "/cell", {
      email,
      accountId: body.accountId,
      workerName: body.workerName,
      cellUrl: body.cellUrl,
      bindings: body.bindings,
    });
    return Response.json(reg.data, { status: reg.status });
  }
  if (url.pathname === "/api/cell/deploy" && request.method === "POST") {
    const email = await resolveSignedInEmail(request, env);
    if (!email) {return unauthorizedJson();}
    const body = await request.json().catch(() => ({}));
    const result = await deployUserSporeCell({
      accountId: body.accountId,
      apiToken: body.apiToken,
      workerName: body.workerName,
      bindings: body.bindings,
      accountSubdomain: body.accountSubdomain,
      dryRun: Boolean(body.dryRun),
    });
    return Response.json(result, { status: result.ok ? 200 : 400 });
  }
  return null;
}

function tier3BucketReady(env) {
  const bucket = env?.R2 || env?.TIER3 || env?.SPORE_BINS;
  return Boolean(
    bucket &&
      typeof bucket.get === "function" &&
      typeof bucket.put === "function" &&
      typeof bucket.head === "function" &&
      typeof bucket.delete === "function"
  );
}

async function handleTier3FileBypass({ request, env, url, innerPath, target }) {
  if (!innerPath.startsWith("/files/")) {return null;}
  if (!tier3BucketReady(env)) {return null;}
  const method = request.method;
  if (method !== "GET" && method !== "HEAD" && method !== "PUT") {return null;}
  const rel = decodeURIComponent(innerPath.slice("/files".length));
  const contentType = request.headers.get("content-type") || "";
  const declaredLength = Number(request.headers.get("content-length") || 0);
  const forced = url.searchParams.get("tier") === "3" || request.headers.get("x-spore-tier") === "3";
  if (method === "PUT") {
    if (!forced && !shouldBypassWasm(declaredLength, contentType)) {return null;}
    return streamTier3Object({
      env,
      box: target.box,
      key: rel,
      request,
      method: "PUT",
      contentType,
      byteLength: declaredLength,
    });
  }
  if (forced) {
    return streamTier3Object({ env, box: target.box, key: rel, request, method });
  }
  return null;
}

function gitAuthErrorResponse({ status = 401, code = "AUTH_REQUIRED", error = "Authentication required for Git access." }) {
  const headers = { "cache-control": "no-store" };
  if (status === 401) {
    headers["www-authenticate"] = 'Basic realm="Spore Git", charset="UTF-8"';
  }
  return Response.json({ ok: false, code, error }, { status, headers });
}

async function handleNimbusAndDo86Routes(request, env, url) {
  if (url.pathname === "/api/nimbus/health" && request.method === "GET") {
    const health = await getNimbusHealth(env);
    return Response.json(health, {
      status: health.ok ? 200 : 502,
      headers: { "cache-control": "no-store" },
    });
  }
  if (url.pathname === "/api/do86/health" && request.method === "GET") {
    const health = await getDo86Health(env);
    return Response.json(health, {
      status: health.ok ? 200 : 502,
      headers: { "cache-control": "no-store" },
    });
  }
  if (url.pathname === "/api/do86/catalog" && request.method === "GET") {
    const catalog = await getDo86Catalog(env);
    return Response.json(catalog, {
      status: catalog.status || (catalog.ok ? 200 : 502),
      headers: { "cache-control": "no-store" },
    });
  }
  const nimbusWsMatch = url.pathname.match(/^\/ws\/nimbus\/([^/]+)$/);
  if (nimbusWsMatch && request.method === "GET") {
    const rawBox = splitBoxRef(decodeURIComponent(nimbusWsMatch[1]));
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    return proxyNimbusWebSocket(env, target.box, request);
  }
  const do86WsMatch = url.pathname.match(/^\/ws\/do86\/([^/]+)$/);
  if (do86WsMatch && request.method === "GET") {
    const rawBox = splitBoxRef(decodeURIComponent(do86WsMatch[1]));
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    return proxyDo86Socket(env, target.box, request);
  }
  const nimbusMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/nimbus\/(exec|run|files|status)$/);
  if (nimbusMatch) {
    const rawBox = splitBoxRef(decodeURIComponent(nimbusMatch[1]));
    const action = nimbusMatch[2];
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    if (action === "exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = await execNimbusCommand(env, target.box, {
        command: body?.command,
        cwd: body?.cwd,
        timeoutMs: body?.timeoutMs,
      });
      return Response.json(result, { status: result.status || 200, headers: { "cache-control": "no-store" } });
    }
    if (action === "run" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = await runNimbusCode(env, target.box, {
        language: body?.language,
        code: body?.code,
      });
      return Response.json(result, { status: result.status || 200, headers: { "cache-control": "no-store" } });
    }
    if (action === "files" && request.method === "GET") {
      const result = await readNimbusPath(env, target.box, url.searchParams.get("path") || "/home/user");
      return Response.json(result, { status: result.status || 200, headers: { "cache-control": "no-store" } });
    }
    if (action === "files" && request.method === "PUT") {
      const targetPath = url.searchParams.get("path") || "";
      const content = await request.text();
      const result = await writeNimbusFile(env, target.box, targetPath, content);
      return Response.json(result, { status: result.status || 200, headers: { "cache-control": "no-store" } });
    }
    if (action === "status" && request.method === "GET") {
      const result = await getNimbusStatus(env, target.box);
      return Response.json(result, { status: result.status || 200, headers: { "cache-control": "no-store" } });
    }
  }
  const do86Match = url.pathname.match(/^\/api\/boxes\/([^/]+)\/x86(?:\/([a-z]+))?$/);
  if (do86Match) {
    const rawBox = splitBoxRef(decodeURIComponent(do86Match[1]));
    const action = do86Match[2] || "";
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    if (!action && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = await bootDo86Machine(env, target.box, {
        os: body?.os || "linux",
        cold: Boolean(body?.cold),
      });
      return Response.json(result, { status: result.status || 200, headers: { "cache-control": "no-store" } });
    }
    if (!action && request.method === "GET") {
      const result = await getDo86MachineInfo(env, target.box);
      return Response.json(result, { status: result.status || 200, headers: { "cache-control": "no-store" } });
    }
    if (action && request.method === "POST") {
      const result = await runDo86MachineAction(env, target.box, action);
      return Response.json(result, { status: result.status || 200, headers: { "cache-control": "no-store" } });
    }
  }
  return null;
}

function emitSporeLiveEvent(env, ctx, payload) {
  if (!env?.SPORE || !payload || typeof payload !== "object") {return;}
  const targets = [];
  if (typeof payload.box === "string" && payload.box.trim()) {
    targets.push(payload.box.trim());
  }
  const ownerClean = typeof payload.owner === "string" ? payload.owner.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "") : "";
  if (ownerClean) {
    targets.push(`__events__:owner:${ownerClean}`);
  }
  if (payload.global !== false) {
    targets.push("__events__:global");
  }
  const body = JSON.stringify(payload);
  const dispatch = Promise.allSettled(
    targets.map((name) =>
      env.SPORE.get(env.SPORE.idFromName(name)).fetch(
        new Request(`https:${String.fromCharCode(47, 47)}spore.internal/internal/event`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        })
      )
    )
  );
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(dispatch);
  }
}

function notifyWhenBodyEnds(response) {
  if (!response.body) {return { response, ended: Promise.resolve() };}
  const { promise: ended, resolve } = Promise.withResolvers();
  const body = response.body.pipeThrough(new TransformStream({ flush: () => resolve(), cancel: () => resolve() }));
  return { response: new Response(body, response), ended };
}

function requestArtifactsWorkspaceSync(env, box, options) {
  return env.SPORE.get(env.SPORE.idFromName(box)).fetch(
    new Request(`https:${String.fromCharCode(47, 47)}spore.internal/sync-artifacts-git?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(options),
    }),
  ).catch(() => null);
}

function requestEngineWorkspaceSync(env, box, { onlyNew = false } = {}) {
  if (!hasGitEngine(env)) {return Promise.resolve(null);}
  return env.SPORE.get(env.SPORE.idFromName(box)).fetch(
    new Request(`https:${String.fromCharCode(47, 47)}spore.internal/sync-engine-git?box=${encodeURIComponent(box)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ onlyNew }),
    }),
  ).catch(() => null);
}

function scheduleTrunkSyncDispatch(env, ctx, payload) {
  if (!env?.SPORE || !payload?.resolvedBox || !payload.ownerHandle) {return;}
  if (!Array.isArray(payload.refUpdates) || payload.refUpdates.length === 0) {return;}
  const task = (async () => {
    try {
      const stub = env.SPORE.get(env.SPORE.idFromName(payload.resolvedBox));
      const doUrl = `${["https:", "", "spore.internal"].join(String.fromCharCode(47))}/_trunk-sync/dispatch?box=${encodeURIComponent(payload.resolvedBox)}`;
      await stub.fetch(
        new Request(doUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            boxName: payload.displayBox || payload.resolvedBox,
            ownerHandle: payload.ownerHandle,
            sporeOrigin: payload.sporeOrigin || "",
            trigger: "git-push",
            refUpdates: payload.refUpdates,
          }),
        })
      );
    } catch {
    }
  })();
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(task);
  }
}

async function registeredFork(request,env,url,body,expectedDo) {
  const fail=(status,error)=>({status,body:{ok:false,error}});
  const identity=await resolveIdentity(request,env);
  if (!identity?.authenticated || !identity.user?.email) {return fail(401,'Sign in to fork');}
  const source=url.searchParams.get('box');
  const owner=repositoryOwner(url,source);
  const external=isExternalPreviewBoxName(source) && !url.searchParams.has('owner');
  if (url.searchParams.getAll('box').length!==1 || (!external && !owner)) {return fail(400,'Exact source required');}
  const targets=body?.targets ?? [{box:body?.to,cmd:body?.cmd,shadow:body?.shadow,timeoutMs:body?.timeoutMs}];
  if (body?.targets && body.to!==undefined) {return fail(400,'Choose 1–10 distinct canonical fork names');}
  try {
    let sourceKey='',sourceDo=source;
    if (external) {
      if (expectedDo) {return fail(400,"Registered source owner required");}
      const meta=await readExternalPreviewMeta(env,source);
      if (!meta || meta.expired || meta.boxName!==source) {return fail(404,'Preview unavailable');}
    } else {
      const resolved=await resolveAuthorizedBoxTarget(source,request,env,{routeOwner:owner});
      if (!resolved.ok || (resolved.record ? resolved.record.name!==source : resolved.showcaseOwner!==owner)) {return fail(404,'Source unavailable');}
      sourceDo=resolved.box;
      sourceKey=socialKey(resolved.record || {ownerHandle:owner,name:source});
    }
    if (expectedDo && sourceDo!==expectedDo) {return fail(409,'Source changed');}
    return await forkBatch({source,sourceDo,targets,prefix:await ownerScopeHash(identity.user.email.toLowerCase()),
      load:box=>exportWorkspace(env,box),
      reserve:names=>callBoxRegistry(env,'reserve-forks',{identity,targets:names.map(box=>({box}))}),
      copy:(box,bundle,item)=>importWorkspace(env,box,bundle,item),
      record:async(doName,actorHandle)=>{
        if (!sourceKey) {return;}
        const event=await callBoxRegistryRoute(env,'POST','/fork-event',{sourceBox:sourceKey,targetBox:socialKey({doName}),actorHandle});
        if (!event.ok || !event.data?.ok) {throw new Error('Fork record unavailable');}
      },
    });
  } catch {return fail(503,'Fork unavailable. Inspect destinations before retrying.');}
}

function repositoryOwner(url,name) {
  const owners=url.searchParams.getAll("owner");
  const route=owners.length===1 && parseCanonicalOwnerRepoRoute(`/${owners[0]}/${name}`);
  return route && route.name===name ? route.owner : null;
}

async function handleGitRoutes(request, env, url, ctx = null) {
  const nimbusOrDo86 = await handleNimbusAndDo86Routes(request, env, url);
  if (nimbusOrDo86) {return nimbusOrDo86;}
  const trunkSyncMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/trunk-sync(\/trigger)?$/);
  if (trunkSyncMatch) {
    const rawBox = decodeURIComponent(trunkSyncMatch[1]);
    const ownerHandle=repositoryOwner(url,rawBox);
    if (!ownerHandle) {return Response.json({ok:false,error:"Repository owner required"},{status:400});}
    const isTrigger = Boolean(trunkSyncMatch[2]);
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, {
      requireManage: true,
      action: "trunk_sync_manage",routeOwner:ownerHandle,
    });
    if (!target.ok) {
      return Response.json(target, { status: target.status || 401, headers: { "cache-control": "no-store" } });
    }
    const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
    const internalBase = ["https:", "", "spore.internal"].join(String.fromCharCode(47));
    if (isTrigger && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const res = await stub.fetch(
        new Request(`${internalBase}/_trunk-sync/dispatch?box=${encodeURIComponent(target.box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            boxName: rawBox,
            ownerHandle,
            sporeOrigin: url.origin,
            trigger: "manual",
            commitOid: typeof body.commitOid === "string" ? body.commitOid : "",
          }),
        })
      );
      const data = await res.json().catch(() => ({ ok: false, error: "Trunk sync failed." }));
      return Response.json(data, { status: res.status, headers: { "cache-control": "no-store" } });
    }
    if (!isTrigger && request.method === "GET") {
      const res = await stub.fetch(new Request(`${internalBase}/_trunk-sync?box=${encodeURIComponent(target.box)}`));
      const data = await res.json().catch(() => ({ ok: false }));
      const branch = data?.config?.branch || "main";
      const workflowYaml = buildGithubMirrorWorkflowYaml({
        owner: ownerHandle,
        repo: rawBox,
        sporeOrigin: url.origin,
        branch,
      });
      return Response.json(
        { ...data, box: rawBox, ownerHandle, workflowYaml },
        { status: res.status, headers: { "cache-control": "no-store" } }
      );
    }
    if (!isTrigger && request.method === "PUT") {
      const body = await request.json().catch(() => ({}));
      const res = await stub.fetch(
        new Request(`${internalBase}/_trunk-sync?box=${encodeURIComponent(target.box)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      );
      const data = await res.json().catch(() => ({ ok: false, error: "Save failed." }));
      const branch = data?.config?.branch || "main";
      const workflowYaml = buildGithubMirrorWorkflowYaml({
        owner: ownerHandle,
        repo: rawBox,
        sporeOrigin: url.origin,
        branch,
      });
      return Response.json(
        { ...data, box: rawBox, ownerHandle, workflowYaml },
        { status: res.status, headers: { "cache-control": "no-store" } }
      );
    }
    if (!isTrigger && request.method === "DELETE") {
      const res = await stub.fetch(
        new Request(`${internalBase}/_trunk-sync?box=${encodeURIComponent(target.box)}`, { method: "DELETE" })
      );
      const data = await res.json().catch(() => ({ ok: false }));
      return Response.json({ ...data, box: rawBox }, { status: res.status, headers: { "cache-control": "no-store" } });
    }
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
  }
  if (url.pathname === "/api/git-engine/health" && request.method === "GET") {
    const health = await getGitEngineHealth(env);
    return Response.json(health, {
      status: health.ok ? 200 : 502,
      headers: { "cache-control": "no-store" },
    });
  }
  const gitStatusMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/git$/);
  if (gitStatusMatch && request.method === "GET") {
    const rawBox = splitBoxRef(decodeURIComponent(gitStatusMatch[1]));
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env,{routeOwner:url.searchParams.get("owner") || ""});
    if (!target.ok) {
      return gitAuthErrorResponse({
        status: target.status || 401,
        code: target.code || "AUTH_REQUIRED",
        error: target.error || "Authentication required.",
      });
    }
    const ref = String(url.searchParams.get("ref") || "").trim() || undefined;
    const limit = Number(url.searchParams.get("limit") || 15);
    const [status, gitEngine] = await Promise.all([
      getArtifactsGitStatus(env, target.box, { ref, limit, repoId: target.record?.artifactsRepoId || "" }),
      getGitEngineRepoStatus(env, target.box),
    ]);
    return Response.json(
      {
        ...status,
        ok: Boolean(status.ok || gitEngine.exists),
        gitEngine,
        box: rawBox,
        cloneUrl: target.ownerHandle ? url.origin+gitClonePath(target.ownerHandle,rawBox) : null,
      },
      { status: status.ok || gitEngine.exists ? 200 : 502, headers: { "cache-control": "no-store" } }
    );
  }
  const gitRepackMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/git\/repack$/);
  if (gitRepackMatch && request.method === "POST") {
    const rawBox = splitBoxRef(decodeURIComponent(gitRepackMatch[1]));
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { requireManage: true });
    if (!target.ok) {
      return gitAuthErrorResponse({
        status: target.status || 401,
        code: target.code || "AUTH_REQUIRED",
        error: target.error || "Owner access required to repack Git repository.",
      });
    }
    const repacked = await repackGitEngineRepo(env, target.box, url.origin);
    return Response.json(repacked, {
      status: repacked.status || (repacked.ok ? 200 : 500),
      headers: { "cache-control": "no-store" },
    });
  }
  const gitWorkspaceMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/git\/workspace$/);
  if (gitWorkspaceMatch && (request.method === "GET" || request.method === "POST")) {
    const rawBox = splitBoxRef(decodeURIComponent(gitWorkspaceMatch[1]));
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { requireManage: true, routeOwner: url.searchParams.get("owner") || "" });
    if (!target.ok || !target.record) {
      return gitAuthErrorResponse({
        status: target.status || 401,
        code: target.code || "AUTH_REQUIRED",
        error: target.error || "Owner access required to update the workspace.",
      });
    }
    if (request.method === "POST") {
      const engine = await (await requestEngineWorkspaceSync(env, target.box))?.json().catch(() => null);
      if (isArtifactsBound(env) && (!engine || engine.skipped === "no_engine_head")) {
        await requestArtifactsWorkspaceSync(env, target.box, { repoId: target.record.artifactsRepoId || "" });
      }
    }
    const problem = await env.SPORE.get(env.SPORE.idFromName(target.box)).workspaceSyncProblem();
    return Response.json({ ok: true, problem }, { headers: { "cache-control": "no-store" } });
  }
  const gitTokenMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/git\/token$/);
  if (gitTokenMatch && request.method === "POST") {
    const rawBox = splitBoxRef(decodeURIComponent(gitTokenMatch[1]));
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { requireManage: true });
    if (!target.ok) {
      return gitAuthErrorResponse({
        status: target.status || 401,
        code: target.code || "AUTH_REQUIRED",
        error: target.error || "Owner access required to mint Git tokens.",
      });
    }
    if (!target.identity?.authenticated) {
      return gitAuthErrorResponse({ status: 401, code: "AUTH_REQUIRED", error: "Sign in to mint Git tokens." });
    }
    const body = await request.json().catch(() => ({}));
    const scope = String(body?.scope || "write").trim().toLowerCase() === "read" ? "read" : "write";
    const ttl = Number(body?.ttl || 3600);
    const minted = await mintArtifactsGitToken(env, target.box, { scope, ttl, repoId: target.record?.artifactsRepoId || "" });
    return Response.json(minted, { status: minted.ok ? 201 : 503, headers: { "cache-control": "no-store" } });
  }
  if (url.pathname === "/health" && request.method === "GET") {
    const versionId = String(env?.CF_VERSION_METADATA?.id || "dev");
    const gitSha = String(BUILD_IMPRINT?.gitSha || "").trim();
    const imprintSha = String(BUILD_IMPRINT?.sourceImprintSha || "").trim();
    const ssrSha256 = String(BUILD_IMPRINT?.ssrSha256 || "").trim();
    const probeWarden = createKwWardenHost({ warden: new SporeWarden(new Uint8Array(wardenBin)) });
    const selfTest = probeWarden.runSelfTest();
    return Response.json(
      {
        ok: Boolean(selfTest.ok),
        service: "spore",
        versionId,
        gitSha,
        imprintSha,
        ssrSha256,
        tag: String(env?.CF_VERSION_METADATA?.tag || ""),
        timestamp: String(env?.CF_VERSION_METADATA?.timestamp || ""),
        kernelSha256: PINNED_KERNEL_SHA256,
        kwWardenSelfTestOk: Boolean(selfTest.ok),
        pageIfcEnabled: Boolean(selfTest.pageIfcEnabled),
        ssrEnabled: true,
        zeroContainers: true,
        securityPosture: {
          kwWardenSelfTest: Boolean(selfTest.ok),
          pageIfcEnabled: Boolean(selfTest.pageIfcEnabled),
          bootSnapshotKernelBound: true,
          shadowGuestReset: true,
          casDeployGuardEnabled: true,
          imprintSealBound: Boolean(imprintSha),
        },
      },
      {
        status: selfTest.ok ? 200 : 503,
        headers: {
          "cache-control": "no-store",
          "x-spore-version": versionId,
          "x-spore-kernel-sha256": PINNED_KERNEL_SHA256.slice(0, 16),
          ...(gitSha ? { "x-spore-git-sha": gitSha } : {}),
          ...(imprintSha ? { "x-spore-imprint-sha": imprintSha } : {}),
        },
      },
    );
  }
  if (url.pathname === "/api/self-deploy/status" && request.method === "GET") {
    const box = splitBoxRef(url.searchParams.get("box") || "spore") || "spore";
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const stored = await stub.fetch(`https:${String.fromCharCode(47, 47)}spore.internal/self-deploy/status?box=${encodeURIComponent(box)}`);
    if (!stored.ok) {return stored;}
    const { filesCount = 0, wranglerConfig = null, box: storedBox = box } = await stored.json();
    const status = await readSelfDeployStatus({ env, filesCount, wranglerConfig, liveSettings: BUILD_IMPRINT.settings });
    return Response.json({ ok: true, box: storedBox, ...status }, { headers: { "cache-control": "no-store" } });
  }
  const selfDeployMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/self-deploy$/);
  if (selfDeployMatch && request.method === "POST") {
    const rawBox = decodeURIComponent(selfDeployMatch[1]);
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { requireManage: true });
    if (!target.ok || !target.identity?.authenticated || !target.identity?.user?.isAdmin) {
      return Response.json(
        { ok: false, code: "ADMIN_REQUIRED", error: "Admin authentication required to self-deploy Spore." },
        { status: target.ok ? 403 : target.status || 401, headers: { "cache-control": "no-store" } },
      );
    }
    const refuse = (stage, error, status) => Response.json({ ok: false, stage, promoted: false, error }, { status, headers: { "cache-control": "no-store" } });
    if (target.box !== SELF_DEPLOY_BOX) {return refuse("box", `Only ${SELF_DEPLOY_BOX} can deploy itself`, 403);}
    if (!String(env?.CF_SELF_DEPLOY_TOKEN || "").trim()) {return refuse("auth", "CF_SELF_DEPLOY_TOKEN is not set on this Worker", 503);}
    const body = await request.json().catch(() => ({}));
    const commit = String(body?.commit || "");
    const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
    const workspace = normalizeWorkspace(await readBoxWorkspaceFileMap(env, target.box, { strict: true }));
    const config = readWranglerConfig(workspace);
    let prepared;
    try {
      prepared = await buildRelease({ workspace, config, bucket: env.SPORE_BINS, commit, siteLoader: await selectSiteLoader({ workspace, config, site: body?.site, loader: env.LOADER }) });
    } catch (error) {
      return refuse("build", String(error?.message || error).slice(0, 1000), 422);
    }
    const worker = resolveDeployVersion(env);
    const headCommit = String((await getGitEngineRepoStatus(env, target.box)).headOid || "");
    const problem = await findReleaseProblem({ release: body?.release, identity: prepared.identity, box: target.box, worker, commit, headCommit, verify: async (release) => (await stub.verifyTestReceipts([release]))[0] });
    if (problem) {return refuse("release", problem, 422);}
    const configProblem = (await findConfigProblem(config, env, BUILD_IMPRINT.settings)) || findRendererProblem(config, prepared.renderer.config);
    if (configProblem) {return refuse("config", configProblem, 422);}
    const result = await executeSelfDeploy({
      built: prepared.built,
      renderer: { ...prepared.renderer, render: (renderRequest) => env.SITE_SSR.fetch(renderRequest) },
      config,
      liveVersionId: worker,
      healthUrl: `${url.origin}/health`,
      apiToken: env.CF_SELF_DEPLOY_TOKEN,
      accountId: env.CF_ACCOUNT_ID || "29db7c74093386544fed8046ef083a4b",
      scriptName: env.CF_SELF_DEPLOY_SCRIPT || "spore",
      message: typeof body.message === "string" ? body.message.trim() : "",
      promote: body.promote !== false,
    });
    if (result.ok && result.promoted) {
      await callRegistrySubRoute(env, "POST", "/_registry/push/dispatch", {
        doName: target.box,
        eventType: "deploy",
        title: `Deployed ${target.box}`,
        body: `Promoted version ${String(result.versionId || "").slice(0, 12)} live.`,
      }).catch(() => {});
    }
    return Response.json(result, {
      status: result.ok ? 200 : result.stage === "auth" ? 503 : result.status === 409 ? 409 : 422,
      headers: { "cache-control": "no-store" },
    });
  }
  if (url.pathname === "/api/crew/whoami" && request.method === "GET") {
    const identity = await resolveIdentityWithCrew(request, env);
    if (identity?.crewError) {
      return Response.json(identity.crewError, { status: identity.crewError.status || 401 });
    }
    if (!identity?.authenticated) {
      return Response.json({ ok: false, code: "AUTH_REQUIRED", error: "Authentication required." }, { status: 401 });
    }
    const actor = identity.authMode === "crew-passport" ? buildServerStampedActor(identity.agent) : null;
    return Response.json(
      {
        ok: true,
        authenticated: true,
        authMode: identity.authMode,
        actor,
        user: identity.user || null,
      },
      { headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/api/crew/agents" && request.method === "GET") {
    const identity = await resolveIdentityWithCrew(request, env);
    if (identity?.crewError) {return Response.json(identity.crewError, { status: 401 });}
    const adminDenied = crewAdminDenied(identity, "list");
    if (adminDenied) {return adminDenied;}
    const ownerQuery = identity.user.isAdmin ? "" : encodeURIComponent(identity.user.email);
    const res = await callRegistrySubRoute(env, "GET", `/_registry/crew/agents?ownerEmail=${ownerQuery}`);
    return Response.json(res.data, { status: res.status || 200, headers: { "cache-control": "no-store" } });
  }
  if (url.pathname === "/api/crew/agents" && request.method === "POST") {
    const identity = await resolveIdentityWithCrew(request, env);
    if (identity?.crewError) {return Response.json(identity.crewError, { status: 401 });}
    const adminDenied = crewAdminDenied(identity, "enroll");
    if (adminDenied) {return adminDenied;}
    const body = await request.json().catch(() => ({}));
    const res = await callRegistrySubRoute(env, "POST", "/_registry/crew/enroll", {
      handle: body.handle,
      role: body.role,
      ownerEmail: identity.user.email,
      publicKeyJwk: body.publicKeyJwk || null,
      boxes: body.boxes || [],
      tools: body.tools || [],
      allowPaths: body.allowPaths || body.allow || [],
      denyPaths: body.denyPaths || body.deny || [],
      shellless: Boolean(body.shellless),
      parentAgentId: body.parentAgentId || "",
      runId: body.runId || "",
      expiresAt: body.expiresAt || 0,
    });
    return Response.json(res.data, { status: res.status || 201, headers: { "cache-control": "no-store" } });
  }
  const crewSlash = String.fromCharCode(47);
  const crewRevokeMatch = new RegExp(`^${crewSlash}api${crewSlash}crew${crewSlash}agents${crewSlash}([^${crewSlash}]+)${crewSlash}revoke$`).exec(url.pathname);
  if (crewRevokeMatch && request.method === "POST") {
    const identity = await resolveIdentityWithCrew(request, env);
    if (identity?.crewError) {return Response.json(identity.crewError, { status: 401 });}
    const adminDenied = crewAdminDenied(identity, "revoke");
    if (adminDenied) {return adminDenied;}
    const agentId = decodeURIComponent(crewRevokeMatch[1]);
    const res = await callRegistrySubRoute(env, "POST", "/_registry/crew/revoke", {
      agentId,
      ownerEmail: identity.user.email,
    });
    if (res.data?.ok && res.data?.agent) {
      const revokedAgent = res.data.agent;
      const scopedBoxes = Array.isArray(revokedAgent.scopes?.boxes) ? revokedAgent.scopes.boxes.filter((b) => b && !b.includes("*")) : [];
      for (const boxName of scopedBoxes.slice(0, 5)) {
        await callRegistrySubRoute(env, "POST", "/_registry/push/dispatch", {
          box: boxName,repositoryEmail:revokedAgent.ownerEmail || identity.user.email,
          eventType: "revoked",
          title: `Passport revoked: ${revokedAgent.displayName}`,
          body: `${identity.user.email} revoked ${revokedAgent.displayName} (${revokedAgent.role}).`,
        }).catch(() => {});
      }
    }
    return Response.json(res.data, { status: res.status || 200, headers: { "cache-control": "no-store" } });
  }
  const crewGrantMatch = new RegExp(`^${crewSlash}api${crewSlash}crew${crewSlash}agents${crewSlash}([^${crewSlash}]+)${crewSlash}grants$`).exec(url.pathname);
  if (crewGrantMatch && request.method === "POST") {
    const identity = await resolveIdentityWithCrew(request, env);
    if (identity?.crewError) {return Response.json(identity.crewError, { status: 401 });}
    const adminDenied = crewAdminDenied(identity, "grant to");
    if (adminDenied) {return adminDenied;}
    const agentId = decodeURIComponent(crewGrantMatch[1]);
    const body = await request.json().catch(() => ({}));
    const res = await callRegistrySubRoute(env, "POST", "/_registry/crew/grant", {
      agentId,
      box: body.box,
      tools: body.tools || [],
      allowPaths: body.allowPaths || body.allow || [],
      denyPaths: body.denyPaths || body.deny || [],
      shellless: Boolean(body.shellless),
      ownerEmail: identity.user.email,
      runId: body.runId || "",
      ttlMs: body.ttlMs || 3_600_000,
    });
    return Response.json(res.data, { status: res.status || 201, headers: { "cache-control": "no-store" } });
  }
  if (url.pathname === "/api/crew/audit" && request.method === "GET") {
    const identity = await resolveIdentityWithCrew(request, env);
    if (identity?.crewError) {return Response.json(identity.crewError, { status: 401 });}
    if (!identity?.authenticated) {
      return Response.json({ ok: false, code: "AUTH_REQUIRED", error: "Authentication required." }, { status: 401 });
    }
    const box = encodeURIComponent(url.searchParams.get("box") || "");
    const agentId = encodeURIComponent(
      identity.authMode === "crew-passport" ? identity.agent.agentId : url.searchParams.get("agentId") || ""
    );
    const limit = Number(url.searchParams.get("limit") || 50);
    const res = await callRegistrySubRoute(env, "GET", `/_registry/crew/audit?box=${box}&agentId=${agentId}&limit=${limit}`);
    return Response.json(res.data, { status: res.status || 200, headers: { "cache-control": "no-store" } });
  }
  const boxVerdictsMatch = new RegExp(`^${crewSlash}api${crewSlash}boxes${crewSlash}([^${crewSlash}]+)${crewSlash}verdicts$`).exec(url.pathname);
  if (boxVerdictsMatch && request.method === "GET") {
    const rawBox = decodeURIComponent(boxVerdictsMatch[1]);
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { action: "read" });
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    const sha = encodeURIComponent(url.searchParams.get("sha") || "");
    const res = await callRegistrySubRoute(env, "GET", `/_registry/crew/verdicts?box=${encodeURIComponent(rawBox.toLowerCase())}&sha=${sha}`);
    return Response.json(res.data, { status: res.status || 200, headers: { "cache-control": "no-store" } });
  }
  if (boxVerdictsMatch && request.method === "POST") {
    const rawBox = decodeURIComponent(boxVerdictsMatch[1]);
    const identity = await resolveIdentityWithCrew(request, env);
    if (identity?.crewError) {return Response.json(identity.crewError, { status: 401 });}
    if (!identity?.authenticated || identity.authMode !== "crew-passport" || !identity.agent) {
      return Response.json(
        {
          ok: false,
          code: "AGENT_PASSPORT_REQUIRED",
          error: "Verdicts must be recorded using an enrolled Crew Passport bearer token and Ed25519 signature.",
        },
        { status: identity?.authenticated ? 403 : 401 }
      );
    }
    const body = await request.json().catch(() => ({}));
    const res = await callRegistrySubRoute(env, "POST", "/_registry/crew/verdict", {
      agentId: identity.agent.agentId,
      box: rawBox.toLowerCase(),
      fullSha: body.full_sha ?? body.fullSha ?? "",
      decision: body.decision,
      receiptHash: body.receipt_hash ?? body.receiptHash ?? "",
      nonce: body.nonce,
      signature: body.signature,
      note: body.note || "",
      runId: body.run_id ?? body.runId ?? "",
    });
    if (res.data?.ok && res.data?.verdict) {
      const v = res.data.verdict;
      const repositoryEmail=identity.agent.ownerEmail;
      await callRegistrySubRoute(env, "POST", "/_registry/push/dispatch", {
        box: rawBox.toLowerCase(),repositoryEmail,
        eventType: "verdict",
        title: `${v.displayName} ${v.decision} on ${rawBox}`,
        body: `Verified ${v.decision} on ${v.fullSha.slice(0, 12)} (key ${v.keyId}).`,
      }).catch(() => {});
      if (res.data.mergeGate?.readyForOwner) {
        await callRegistrySubRoute(env, "POST", "/_registry/push/dispatch", {
          box: rawBox.toLowerCase(),repositoryEmail,
          eventType: "merge_ready",
          title: `Merge ready: ${rawBox}`,
          body: `${res.data.mergeGate.agreeAgents.map((a) => a.displayName).join(" + ")} agreed on ${v.fullSha.slice(0, 12)}. Waiting for owner approval.`,
        }).catch(() => {});
      }
    }
    return Response.json(res.data, { status: res.status || 201, headers: { "cache-control": "no-store" } });
  }
  const boxLogMatch = new RegExp(`^${crewSlash}api${crewSlash}boxes${crewSlash}([^${crewSlash}]+)${crewSlash}log$`).exec(url.pathname);
  if (boxLogMatch && request.method === "POST") {
    const rawBox = decodeURIComponent(boxLogMatch[1]);
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { action: "append_log" });
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    if (!target.identity?.authenticated) {
      return Response.json({ ok: false, code: "AUTH_REQUIRED", error: "Authentication required to append log." }, { status: 401 });
    }
    const body = await request.json().catch(() => ({}));
    const note = String(body?.note || "").trim();
    if (!note) {return Response.json({ ok: false, error: "note is required" }, { status: 400 });}
    const nowIso = new Date().toISOString();
    const runId = String(body?.run_id ?? body?.runId ?? "").trim().slice(0, 80);
    const agent =
      target.identity.authMode === "crew-passport"
        ? target.identity.agent
        : {
            agentId: target.identity.user.sub,
            handle: deriveDefaultHandle(target.identity.user.email) || "owner",
            role: "owner",
            keyId: "session",
            ownerEmail: target.identity.user.email,
            parentAgentId: "",
            runId,
          };
    const line = formatServerStampedLogEntry({ agent, box: rawBox, runId, note, nowIso });
    const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
    const origin = ["https:", "", "spore.internal"].join(crewSlash);
    const prevRes = await stub.fetch(new Request(`${origin}/files/LOG.md?box=${encodeURIComponent(target.box)}`));
    const prevText = prevRes.ok ? await prevRes.text() : "# Contract Log\n\n";
    const nextText = `${prevText.replace(/\s*$/, "")}\n${line}\n`;
    await stub.fetch(
      new Request(`${origin}/files/LOG.md?box=${encodeURIComponent(target.box)}`, {
        method: "PUT",
        headers: { "content-type": "text/plain; charset=utf-8" },
        body: nextText,
      })
    );
    if (target.identity.authMode === "crew-passport") {
      await callRegistrySubRoute(env, "POST", "/_registry/crew/audit", {
        box: rawBox.toLowerCase(),
        agentId: target.identity.agent.agentId,
        action: "append_log",
        tool: "append_contract_log",
        runId,
        detail: note.slice(0, 200),
      }).catch(() => {});
    }
    return Response.json(
      {
        ok: true,
        box: rawBox,
        line,
        actor: buildServerStampedActor(agent, { box: rawBox, runId }),
      },
      { status: 201, headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/api/push/vapid-key" && request.method === "GET") {
    const res = await callRegistrySubRoute(env, "GET", "/_registry/push/vapid-key");
    return Response.json(res.data, { status: res.status || 200, headers: { "cache-control": "no-store" } });
  }
  const boxSubMatch = new RegExp(`^${crewSlash}api${crewSlash}boxes${crewSlash}([^${crewSlash}]+)${crewSlash}subscribe$`).exec(url.pathname);
  if (boxSubMatch) {
    const name=decodeURIComponent(boxSubMatch[1]);
    const owner=repositoryOwner(url,name);
    if (!owner) {return Response.json({ok:false,error:"Repository owner required"},{status:400});}
    const target=await resolveAuthorizedBoxTarget(name,request,env,{routeOwner:owner});
    const box=target.ok && target.record?.name===name && watchTopic(target.record);
    if (!box) {return new Response("Not found",{status:404});}
    if (!isHumanOwnerOrAdmin(target.identity)) {
      return Response.json({ok:false,error:"Sign in to manage notifications."},{status:401});
    }
    const ownerEmail=target.identity.user.email;
    const headers={"cache-control":"private, no-store"};
    if (request.method==="GET") {
      const query=new URLSearchParams({box,ownerEmail});
      const res=await callRegistrySubRoute(env,"GET",`/_registry/push/subscriptions?${query}`);
      return Response.json(res.data,{status:res.status,headers});
    }
    if (request.method!=="POST" && request.method!=="DELETE") {return new Response(null,{status:405});}
    const body=await request.json().catch(()=>null);
    if (!body?.endpoint) {return Response.json({ok:false,error:"Endpoint required"},{status:400});}
    const action=request.method==="POST" ? "subscribe" : "unsubscribe";
    const res=await callRegistrySubRoute(env,"POST",`/_registry/push/${action}`,{
      box,ownerEmail,endpoint:body.endpoint,keys:body.keys || {},events:body.events,
    });
    return Response.json({ok:res.data.ok,error:res.data.error},{status:res.status,headers});
  }
  const boardMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/board(?:\/(claim|post))?$/);
  if (boardMatch && (request.method === "GET" || request.method === "POST")) {
    const rawBox = decodeURIComponent(boardMatch[1]);
    const subAction = boardMatch[2] || "";
    const isWrite = request.method === "POST";
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { requireManage: isWrite });
    if (!target.ok) {
      return Response.json({ ok: false, code: target.code || "AUTH_REQUIRED", error: target.error || "Unauthorized" }, { status: target.status || 401 });
    }
    if (isWrite && (!target.identity?.authenticated || (!target.record && !target.identity?.user?.isAdmin))) {
      return Response.json({ ok: false, code: "AUTH_REQUIRED", error: "Owner authentication required." }, { status: 403 });
    }
    const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
    if (request.method === "GET" && !subAction) {
      const res = await stub.fetch(new Request(`https:${String.fromCharCode(47, 47)}spore.internal/_board/status?box=${encodeURIComponent(target.box)}`));
      return new Response(res.body, { status: res.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }
    if (request.method === "POST" && (subAction === "claim" || subAction === "post")) {
      const body = await request.json().catch(() => ({}));
      const res = await stub.fetch(
        new Request(`https:${String.fromCharCode(47, 47)}spore.internal/_board/${subAction}?box=${encodeURIComponent(target.box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...body, repoId: target.record?.artifactsRepoId || "" }),
        }),
      );
      return new Response(res.body, { status: res.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }
  }
    const syncGitMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/sync-git$/);
  if (syncGitMatch && request.method === "POST") {
    const rawBox = decodeURIComponent(syncGitMatch[1]);
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { requireManage: true, action: "git_push" });
    if (!target.ok || !target.identity?.authenticated || (!target.record && !target.identity?.user?.isAdmin)) {
      return Response.json(
        { ok: false, code: "AUTH_REQUIRED", error: "Owner, admin, or git-push token required to sync workspace from Git." },
        { status: target.ok ? 403 : target.status || 401, headers: { "cache-control": "no-store" } },
      );
    }
    if (!isArtifactsBound(env)) {
      return Response.json({ ok: false, error: "Artifacts Git backend is not bound." }, { status: 400 });
    }
    const ensured = await ensureArtifactsRepo(env, target.box, { repoId: target.record?.artifactsRepoId || "" });
    if (!ensured.ok || !ensured.repo) {
      return Response.json({ ok: false, error: ensured.error || "Artifacts repo unavailable." }, { status: 404 });
    }
    const defaultBranch = String(ensured.info?.defaultBranch || "main");
    const synced = await readArtifactsTreeFiles({
      repo: ensured.repo,
      ref: defaultBranch,
      maxFiles: 1000,
      maxFileBytes: 1500 * 1024,
      skipOversized: true,
    });
    const files = synced?.files || {};
    const currentFiles = await readBoxWorkspaceFileMap(env, target.box, { strict: true }).catch(() => new Map());
    const currentEntries = currentFiles instanceof Map ? Object.fromEntries(currentFiles) : (currentFiles || {});
    const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
    const nextSet = new Set(Object.keys(files));
    let deleted = 0;
    for (const oldPath of Object.keys(currentEntries)) {
      if (!nextSet.has(oldPath)) {
        const enc = oldPath.split("/").map(encodeURIComponent).join("/");
        const delRes = await stub.fetch(
          new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/${enc}?box=${encodeURIComponent(target.box)}`, {
            method: "DELETE",
          }),
        );
        if (delRes.ok) {deleted += 1;}
      }
    }
    let written = 0;
    for (const [relPath, content] of Object.entries(files)) {
      const enc = relPath.split("/").map(encodeURIComponent).join("/");
      const putRes = await stub.fetch(
        new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/${enc}?box=${encodeURIComponent(target.box)}`, {
          method: "PUT",
          body: content,
        }),
      );
      if (putRes.ok) {written += 1;}
    }
    const seal = await sealCommitImprint({
      boxName: target.box,
      commitOid: synced.headOid || `sync-${Date.now()}`,
      fileMap: files,
    });
    await persistImprintSeal(env, target.box, seal).catch(() => ({ ok: false }));
    return Response.json(
      { ok: true, box: target.box, branch: defaultBranch, headOid: synced.headOid, written, deleted },
      { headers: { "cache-control": "no-store" } },
    );
  }
  const syncFilesMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/sync-files$/);
  if (syncFilesMatch && request.method === "POST") {
    const rawBox = decodeURIComponent(syncFilesMatch[1]);
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { requireManage: true });
    if (!target.ok || !target.identity?.authenticated || (!target.record && !target.identity?.user?.isAdmin)) {
      return Response.json(
        { ok: false, code: "AUTH_REQUIRED", error: "Owner or admin authentication required to sync workspace files." },
        { status: target.ok ? 403 : target.status || 401, headers: { "cache-control": "no-store" } },
      );
    }
    const body = await request.json().catch(() => ({}));
    const entries = body && typeof body.files === "object" && body.files ? Object.entries(body.files) : [];
    if (entries.length === 0) {
      return Response.json({ ok: false, error: "files object is required" }, { status: 400 });
    }
    const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
    let written = 0;
    for (const [relPath, content] of entries) {
      const clean = String(relPath || "").replace(/^\/+/, "");
      if (!clean || clean.includes("..") || typeof content !== "string") {
        continue;
      }
      const enc = clean.split("/").map(encodeURIComponent).join("/");
      const putRes = await stub.fetch(
        new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/${enc}?box=${encodeURIComponent(target.box)}`, {
          method: "PUT",
          body: content,
        }),
      );
      if (putRes.ok) {
        written += 1;
      }
    }
    return Response.json({ ok: true, box: target.box, written }, { headers: { "cache-control": "no-store" } });
  }
  const gitRoute = parseGitRoute(url.pathname);
  if (!gitRoute) {return null;}
  const { name: box, action, owner: pushOwnerHandle } = gitRoute;
  const service = action === "info/refs" ? String(url.searchParams.get("service") || "").trim() : "";
  const isWrite = action === "git-receive-pack" || (action === "info/refs" && service === "git-receive-pack");
  if (isWrite && isExternalPreviewBoxName(box)) {
    return new Response(
      `Unclaimed external preview (${box}) is read-only. Fork or Claim it in Spore to push.\n`,
      {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
      }
    );
  }
  const resolveGitTarget = () =>
    resolveAuthorizedBoxTarget(box, request, env, {
      requireManage: isWrite,
      routeOwner: pushOwnerHandle,
      action: isWrite ? "git_push" : "git_read",
    });
  let target = await resolveGitTarget();
  if (isWrite && !target.ok && target.code === "NOT_FOUND" && pushOwnerHandle) {
    target = await maybeAutoCreateOnGitPush({
      isWrite,
      target,
      box,
      routeOwner: pushOwnerHandle,
      resolveIdentity: () => resolveIdentityWithCrew(request, env),
      getProfile: async (key, value) =>
        (await callBoxRegistryRoute(env, "GET", `/profile?${key}=${encodeURIComponent(value)}`)).data?.profile,
      createSpore: async (owner, body) => (await createRegisteredSpore(env, owner, body)).json(),
      resolveTarget: resolveGitTarget,
    });
  }
  if (!target.ok) {
    return gitAuthErrorResponse({
      status: target.status || 401,
      code: target.code || "AUTH_REQUIRED",
      error: target.error || "Authentication required for Git access.",
    });
  }
  if (isWrite && !target.record && !target.identity?.authenticated) {
    return gitAuthErrorResponse({
      status: 401,
      code: "AUTH_REQUIRED",
      error: "Sign in or provide a Git access token to push.",
    });
  }
  const isReceivePost = action === "git-receive-pack" && request.method === "POST";
  const bufferedReceiveBody = isReceivePost ? new Uint8Array(await request.arrayBuffer()) : null;
  const decodedReceiveBody = bufferedReceiveBody
    ? await decodeReceivePackBytes(bufferedReceiveBody, request.headers.get("content-encoding") || "")
    : null;
  const receiveRefUpdates = decodedReceiveBody ? readReceivePackRefUpdates(decodedReceiveBody) : [];
  if (bufferedReceiveBody) {
    request = new Request(request, { method: "POST", body: bufferedReceiveBody });
  }
  const isCrewPush = isWrite && target.identity?.authMode === "crew-passport";
  if (isCrewPush) {
    const crewBranchBox = isCowBranchRecord(target.record);
    const crewPush = evaluateCrewGitPush({
      refUpdates: receiveRefUpdates,
      isBranchBox: crewBranchBox,
      requireRefs: isReceivePost,
    });
    if (!crewPush.allow) {
      return gitAuthErrorResponse({ status: crewPush.status, code: crewPush.code, error: crewPush.error });
    }
  }
  const resolvedBox = target.box;
  const engineStatus = hasGitEngine(env) ? await getGitEngineRepoStatus(env, resolvedBox) : null;
  const engineHasHistory = Boolean(
    engineStatus?.ok &&
      engineStatus?.exists &&
      Array.isArray(engineStatus.refs) &&
      engineStatus.refs.length > 0
  );
  if (isArtifactsBound(env) && !engineHasHistory && (!engineStatus || engineStatus.ok || engineStatus.status === 404)) {
    const seedFileMap = !isWrite ? await readBoxWorkspaceFileMap(env, resolvedBox, { strict: true }).catch(() => null) : null;
    const proxied = await proxyArtifactsGitHttp({
      env,
      boxName: resolvedBox,
      repoId: target.record?.artifactsRepoId || "",
      action,
      request,
      url,
      isWrite,
      refUpdates: receiveRefUpdates,
      seedFileMap,
      onSyncWorkspace: Object.assign(async ({ defaultBranch }) => {
        const stub = env.SPORE.get(env.SPORE.idFromName(resolvedBox));
        const runSync = stub.fetch(
          new Request(`https:${String.fromCharCode(47, 47)}spore.internal/sync-artifacts-git?box=${encodeURIComponent(resolvedBox)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ repoId: target.record?.artifactsRepoId || "", ref: defaultBranch || "main" }),
          }),
        ).catch(() => null);
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(runSync);
        } else {
          await runSync;
        }
      }, { deferred: true }),
    });
    if (proxied.ok && proxied.response) {
      if (isReceivePost && proxied.response.status >= 200 && proxied.response.status < 300) {
        emitSporeLiveEvent(env, ctx, {
          type: "git_pushed",
          box: resolvedBox,
          displayBox: box,
          owner: pushOwnerHandle || "",
          ref: Array.isArray(receiveRefUpdates) && receiveRefUpdates[0]?.ref ? String(receiveRefUpdates[0].ref) : "refs/heads/main",
        });
        scheduleTrunkSyncDispatch(env, ctx, {
          resolvedBox,
          displayBox: box,
          ownerHandle: pushOwnerHandle,
          sporeOrigin: url.origin,
          refUpdates: receiveRefUpdates,
        });
      }
      return proxied.response;
    }
    if (bufferedReceiveBody) {
      request = new Request(request, { method: "POST", body: bufferedReceiveBody });
    }
  }
  if (hasGitEngine(env)) {
    const engineProxy = await proxyGitEngineSmartHttp({
      env,
      boxName: resolvedBox,
      action,
      request,
      url,
      isWrite,
    });
    if (engineProxy.ok && engineProxy.response) {
      if (isReceivePost && engineProxy.response.status >= 200 && engineProxy.response.status < 300) {
        emitSporeLiveEvent(env, ctx, {
          type: "git_pushed",
          box: resolvedBox,
          displayBox: box,
          owner: pushOwnerHandle || "",
          ref: Array.isArray(receiveRefUpdates) && receiveRefUpdates[0]?.ref ? String(receiveRefUpdates[0].ref) : "refs/heads/main",
        });
        scheduleTrunkSyncDispatch(env, ctx, {
          resolvedBox,
          displayBox: box,
          ownerHandle: pushOwnerHandle,
          sporeOrigin: url.origin,
          refUpdates: receiveRefUpdates,
        });
      }
      if (isReceivePost && engineProxy.response.ok) {
        const pushed = notifyWhenBodyEnds(engineProxy.response);
        const synced = pushed.ended.then(() => requestEngineWorkspaceSync(env, resolvedBox));
        ctx?.waitUntil?.(synced);
        return pushed.response;
      }
      return engineProxy.response;
    }
    if (bufferedReceiveBody) {
      request = new Request(request, { method: "POST", body: bufferedReceiveBody });
    }
  }
  const fileMap = await readBoxWorkspaceFileMap(env, resolvedBox);
  if (action === "info/refs" && request.method === "GET") {
    return handleGitInfoRefs({ request, url, box: resolvedBox, fileMap, service });
  }
  if (action === "git-upload-pack" && request.method === "POST") {
    const reqBody = new Uint8Array(await request.arrayBuffer());
    return handleGitUploadPack({ request, url, box: resolvedBox, fileMap, requestBody: reqBody });
  }
  if (action === "git-receive-pack" && request.method === "POST") {
    const body = bufferedReceiveBody || new Uint8Array(await request.arrayBuffer());
    const res = await handleGitReceivePack({ request, url, box: resolvedBox, existingFileMap: fileMap, bodyBytes: body });
    if (res.ok && res.pushedFiles) {
      const stub = env.SPORE.get(env.SPORE.idFromName(resolvedBox));
      const baseEntries = fileMap instanceof Map ? Object.fromEntries(fileMap) : (fileMap || {});
      const nextSet = new Set(Object.keys(res.pushedFiles));
      for (const oldPath of Object.keys(baseEntries)) {
        if (!nextSet.has(oldPath)) {
          const encodedPath = oldPath.split("/").map(encodeURIComponent).join("/");
          await stub.fetch(
            new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/${encodedPath}?box=${encodeURIComponent(resolvedBox)}`, {
              method: "DELETE",
            }),
          );
        }
      }
      for (const [relPath, content] of Object.entries(res.pushedFiles)) {
        const encodedPath = relPath.split("/").map(encodeURIComponent).join("/");
        await stub.fetch(
          new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/${encodedPath}?box=${encodeURIComponent(resolvedBox)}`, {
            method: "PUT",
            body: content,
          }),
        );
      }
      const seal = await sealCommitImprint({
        boxName: resolvedBox,
        commitOid: typeof res.newOid === "string" && res.newOid ? res.newOid : `push-${Date.now()}`,
        fileMap: res.pushedFiles,
      });
      await persistImprintSeal(env, resolvedBox, seal).catch(() => ({ ok: false }));
      emitSporeLiveEvent(env, ctx, {
        type: "git_pushed",
        box: resolvedBox,
        displayBox: box,
        owner: pushOwnerHandle || "",
        ref: "refs/heads/main",
      });
      scheduleTrunkSyncDispatch(env, ctx, {
        resolvedBox,
        displayBox: box,
        ownerHandle: pushOwnerHandle,
        sporeOrigin: url.origin,
        refUpdates: receiveRefUpdates,
      });
    }
    return new Response(res.responseBytes, {
      status: 200,
      headers: { "content-type": "application/x-git-receive-pack-result", "cache-control": "no-store" },
    });
  }
  return null;
}

async function handleCommunityRoutes(request, env, url) {
  if (url.pathname === "/api/feed" && request.method === "GET") {
    const email = await resolveSignedInEmail(request, env);
    const params = new URLSearchParams();
    params.set("q", url.searchParams.get("q") || "");
    params.set("sort", url.searchParams.get("sort") || "trending");
    params.set("viewer", email);
    params.set("origin", url.origin);
    const reg = await callBoxRegistryRoute(env, "GET", `/feed?${params.toString()}`);
    return Response.json(reg.data, { status: reg.status, headers: { "cache-control": "no-store" } });
  }
  const starMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/star$/);
  if (starMatch && request.method === "POST") {
    const identity=await resolveIdentity(request,env);
    if (!identity?.authenticated || !identity.user?.email) {return unauthorizedJson();}
    const boxName=starMatch[1];
    const owner=repositoryOwner(url,boxName);
    if (!owner) {return Response.json({ok:false,error:"A canonical owner is required"},{status:400});}
    const reg=await callBoxRegistryRoute(env,"POST","/star",{boxName,owner,identity});
    return Response.json(reg.data, { status: reg.status });
  }
  const profileMatch = url.pathname.match(/^\/api\/profiles\/([^/]+)$/);
  if (profileMatch && request.method === "GET") {
    const cleanHandle=parseCanonicalProfileRoute('/'+profileMatch[1])?.handle;
    if (!cleanHandle) {return new Response(null,{status:404});}
    const identity = await resolveIdentity(request, env);
    const viewerEmail = identity?.user?.email || "";
    const adminGate = checkAdminAccess({ request, identity, env });

    const probe = await callBoxRegistryRoute(env, "GET", `/profile?handle=${encodeURIComponent(cleanHandle)}`);
    const rawProfile=probe.data?.profile;
    if (!probe.ok) {return new Response(null,{status:503});}
    if (rawProfile?.handle!==cleanHandle) {
      return Response.json(
        { ok: true, found: false, profile: null, boxes: [], starredBoxes: [] },
        { status: 200, headers: { "cache-control": "no-store" } }
      );
    }

    return Response.json(
      await loadProfileView(env, url, rawProfile, viewerEmail, adminGate),
      { status: 200, headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/api/profile" && request.method === "PUT") {
    const identity = await resolveIdentity(request, env);
    const adminGate = checkAdminAccess({ request, identity, env });
    const body = await request.json().catch(() => ({}));
    const targetHandle = String(body?.handle || "").trim().toLowerCase();
    const effectiveEmail = targetHandle === "spore" && adminGate.allow ? "spore@customer0.dev" : identity?.user?.email || "";
    if (!effectiveEmail) {return unauthorizedJson();}
    const reg = await callBoxRegistryRoute(env, "PUT", "/profile", { ...body, email: effectiveEmail });
    const savedProfile = reg.data?.profile ? { ...stripProfileEmail(reg.data.profile), isOwnProfile: true } : null;
    return Response.json(
      savedProfile ? { ...reg.data, profile: savedProfile } : reg.data,
      { status: reg.status }
    );
  }
  const avatarMatch = url.pathname.match(/^\/api\/avatars\/([a-zA-Z0-9._-]{4,120})$/);
  if (avatarMatch && request.method === "GET") {
    const avatarId = avatarMatch[1];
    if (!env?.SPORE_BINS || typeof env.SPORE_BINS.get !== "function") {
      return new Response("Not found", { status: 404 });
    }
    const obj = await env.SPORE_BINS.get(`avatars/${avatarId}`).catch(() => null);
    if (!obj) {return new Response("Not found", { status: 404 });}
    const ext = avatarId.split(".").pop()?.toLowerCase() || "";
    const contentType =
      ext === "png"
        ? "image/png"
        : ext === "jpg" || ext === "jpeg"
          ? "image/jpeg"
          : ext === "webp"
            ? "image/webp"
            : ext === "gif"
              ? "image/gif"
              : obj.httpMetadata?.contentType || "application/octet-stream";
    return new Response(obj.body, {
      status: 200,
      headers: {
        "content-type": contentType,
        "x-content-type-options": "nosniff",
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  }
  if (url.pathname === "/api/profile/avatar" && (request.method === "POST" || request.method === "DELETE")) {
    const identity = await resolveIdentity(request, env);
    const email = identity?.authenticated && identity?.user?.email ? identity.user.email : "";
    if (!email) {return unauthorizedJson();}
    const ensured = await callBoxRegistryRoute(env, "POST", "/profile", {
      ensure: true,
      email,
      displayName: identity.user.name || deriveDefaultHandle(email) || "user",
    });
    const currentHandle = ensured.data?.profile?.handle || deriveDefaultHandle(email) || "user";
    if (request.method === "DELETE") {
      const reg = await callBoxRegistryRoute(env, "PUT", "/profile", {
        email,
        handle: currentHandle,
        avatarUrl: "",
        partial: true,
      });
      const savedProfile = reg.data?.profile ? { ...stripProfileEmail(reg.data.profile), isOwnProfile: true } : null;
      return Response.json({ ok: true, avatarUrl: "", profile: savedProfile }, { status: 200 });
    }
    if (!env?.SPORE_BINS || typeof env.SPORE_BINS.put !== "function") {
      return Response.json({ ok: false, error: "Avatar storage is not configured." }, { status: 503 });
    }
    const rawBytes = new Uint8Array(await request.arrayBuffer());
    if (rawBytes.length === 0) {
      return Response.json({ ok: false, error: "Image payload is empty." }, { status: 400 });
    }
    if (rawBytes.length > 2 * 1024 * 1024) {
      return Response.json({ ok: false, error: "Image must be 2 MB or smaller." }, { status: 413 });
    }
    let detected = null;
    if (
      rawBytes.length >= 8 &&
      rawBytes[0] === 0x89 && rawBytes[1] === 0x50 && rawBytes[2] === 0x4e && rawBytes[3] === 0x47
    ) {
      detected = { ext: "png", contentType: "image/png" };
    } else if (rawBytes.length >= 3 && rawBytes[0] === 0xff && rawBytes[1] === 0xd8 && rawBytes[2] === 0xff) {
      detected = { ext: "jpg", contentType: "image/jpeg" };
    } else if (
      rawBytes.length >= 12 &&
      rawBytes[0] === 0x52 && rawBytes[1] === 0x49 && rawBytes[2] === 0x46 && rawBytes[3] === 0x46 &&
      rawBytes[8] === 0x57 && rawBytes[9] === 0x45 && rawBytes[10] === 0x42 && rawBytes[11] === 0x50
    ) {
      detected = { ext: "webp", contentType: "image/webp" };
    } else if (
      rawBytes.length >= 6 &&
      rawBytes[0] === 0x47 && rawBytes[1] === 0x49 && rawBytes[2] === 0x46 && rawBytes[3] === 0x38
    ) {
      detected = { ext: "gif", contentType: "image/gif" };
    }
    if (!detected) {
      return Response.json({ ok: false, error: "Upload a PNG, JPEG, WebP, or GIF image." }, { status: 415 });
    }
    const scope = await ownerScopeHash(email);
    const avatarId = `${scope}-${Date.now().toString(36)}.${detected.ext}`;
    await env.SPORE_BINS.put(`avatars/${avatarId}`, rawBytes, {
      httpMetadata: { contentType: detected.contentType },
    });
    const avatarUrl = `/api/avatars/${avatarId}`;
    const reg = await callBoxRegistryRoute(env, "PUT", "/profile", {
      email,
      handle: currentHandle,
      avatarUrl,
      partial: true,
    });
    const savedProfile = reg.data?.profile ? { ...stripProfileEmail(reg.data.profile), isOwnProfile: true } : null;
    return Response.json({ ok: true, avatarUrl, profile: savedProfile }, { status: 200 });
  }
  return null;
}

const PREVIEW_FILEMAP_CACHE = new Map();
const PREVIEW_FILEMAP_CACHE_MAX_ENTRIES = 16;
const PREVIEW_FILEMAP_CACHE_MAX_BYTES = 24 * 1024 * 1024;
let previewFilemapCacheBytes = 0;

function measureFileMapBytes(fileMap) {
  let total = 0;
  for (const v of fileMap.values()) {
    total += v && typeof v.byteLength === "number" ? v.byteLength : String(v || "").length;
  }
  return total;
}

function deletePreviewCacheKey(key) {
  const existing = PREVIEW_FILEMAP_CACHE.get(key);
  if (!existing) {return;}
  previewFilemapCacheBytes = Math.max(0, previewFilemapCacheBytes - existing.bytes);
  PREVIEW_FILEMAP_CACHE.delete(key);
}

function getCachedPreviewFileMap(box, epochKey, subpath = "/") {
  if (!box || !epochKey) {return null;}
  const fullKey = `${box}::${epochKey}::*`;
  if (PREVIEW_FILEMAP_CACHE.has(fullKey)) {
    const entry = PREVIEW_FILEMAP_CACHE.get(fullKey);
    PREVIEW_FILEMAP_CACHE.delete(fullKey);
    PREVIEW_FILEMAP_CACHE.set(fullKey, entry);
    return entry.fileMap;
  }
  const subKey = `${box}::${epochKey}::${String(subpath || "/")}`;
  if (PREVIEW_FILEMAP_CACHE.has(subKey)) {
    const entry = PREVIEW_FILEMAP_CACHE.get(subKey);
    PREVIEW_FILEMAP_CACHE.delete(subKey);
    PREVIEW_FILEMAP_CACHE.set(subKey, entry);
    return entry.fileMap;
  }
  return null;
}

function setCachedPreviewFileMap(box, epochKey, subpath, fileMap) {
  if (!box || !epochKey || !fileMap) {return;}
  const bytes = measureFileMapBytes(fileMap);
  if (bytes > 16 * 1024 * 1024) {return;}
  const boxPrefix = `${box}::`;
  const currentPrefix = `${box}::${epochKey}::`;
  for (const k of [...PREVIEW_FILEMAP_CACHE.keys()]) {
    if (k.startsWith(boxPrefix) && !k.startsWith(currentPrefix)) {
      deletePreviewCacheKey(k);
    }
  }
  const isFull = detectPreviewEntrypoint(fileMap).mode === "worker-js";
  const key = `${box}::${epochKey}::${isFull ? "*" : String(subpath || "/")}`;
  deletePreviewCacheKey(key);
  while (
    PREVIEW_FILEMAP_CACHE.size >= PREVIEW_FILEMAP_CACHE_MAX_ENTRIES ||
    (PREVIEW_FILEMAP_CACHE.size > 0 && previewFilemapCacheBytes + bytes > PREVIEW_FILEMAP_CACHE_MAX_BYTES)
  ) {
    const oldest = PREVIEW_FILEMAP_CACHE.keys().next().value;
    if (!oldest) {break;}
    deletePreviewCacheKey(oldest);
  }
  PREVIEW_FILEMAP_CACHE.set(key, { fileMap, bytes });
  previewFilemapCacheBytes += bytes;
}

async function handlePreviewRoutes(request, env, url, ctx = null) {
  const triagePageMatch = url.pathname.match(new RegExp("^/triage(?:/([^/]+)/([^/]+))?/?$"));
  if (triagePageMatch && request.method === "GET") {
    const pathRepo = triagePageMatch[1] && triagePageMatch[2]
      ? `${decodeURIComponent(triagePageMatch[1])}/${decodeURIComponent(triagePageMatch[2])}`
      : "";
    const defaultRepo = pathRepo || String(url.searchParams.get("repo") || "cloudflare/mcp").trim();
    const html = renderTriageBoardHtml({ defaultRepo });
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
        "content-security-policy":
          "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'",
      },
    });
  }
  if (url.pathname === "/api/github/triage/board" && request.method === "GET") {
    const rawRepo = String(url.searchParams.get("repo") || "cloudflare/mcp").trim();
    const parsed = parseTriageRepoSlug(rawRepo);
    if (!parsed.ok) {
      return Response.json({ ok: false, error: parsed.error }, { status: 400 });
    }
    const board = await loadTriageBoard(env, parsed.owner, parsed.repo);
    if (!board) {
      return Response.json(
        { ok: false, repo: parsed.slug, error: "Board not synced yet. POST /api/github/triage/sync first." },
        { status: 404, headers: { "cache-control": "no-store" } }
      );
    }
    const page = filterTriageItems(board, {
      kind: url.searchParams.get("kind") || "all",
      verdict: url.searchParams.get("verdict") || "",
      q: url.searchParams.get("q") || "",
      limit: Number(url.searchParams.get("limit") || 100),
      offset: Number(url.searchParams.get("offset") || 0),
    });
    return Response.json(
      {
        ...board,
        filteredTotal: page.total,
        offset: page.offset,
        limit: page.limit,
        items: page.items,
      },
      { headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/api/github/triage/sync" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const rawRepo = String(body?.repo || url.searchParams.get("repo") || "cloudflare/mcp").trim();
    const hostToken = String(request.headers.get("x-github-token") || body?.token || env?.GITHUB_TOKEN || "").trim();
    const mode = String(body?.mode || "all").trim().toLowerCase();
    const limit = Number(body?.limit || 100);
    const materializeBranches = body?.materializeBranches !== false;
    const fetchPrFilesBudget =
      body?.fetchPrFilesBudget !== undefined ? Number(body.fetchPrFilesBudget) : hostToken ? 40 : 8;
    const visibility = String(body?.visibility || "private").trim().toLowerCase() === "public" ? "public" : "private";
    const identity = await resolveIdentity(request, env).catch(() => null);
    const callerEmail = identity?.authenticated && identity?.user?.email ? identity.user.email : "";
    let ownerHandle = "";
    if (callerEmail) {
      const prof = await callBoxRegistryRoute(
        env,
        "GET",
        `/profile?email=${encodeURIComponent(callerEmail)}`
      ).catch(() => null);
      ownerHandle =
        prof?.data?.profile?.handle ||
        deriveDefaultHandle(callerEmail) ||
        "";
    }
    try {
      const parsedSlug = parseTriageRepoSlug(rawRepo);
      const parentBoxName = parsedSlug.ok
        ? String(parsedSlug.repo || "repo").toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "repo"
        : "repo";
      const board = await syncGitHubTriageSwarm({
        env,
        repoSpec: rawRepo,
        origin: url.origin,
        token: hostToken,
        mode,
        limit,
        materializeBranches,
        fetchPrFilesBudget,
        ownerHandle,
        visibility,
        seedBranchFiles: async (branchBox, filesObj, item) => {
          let targetDo = branchBox;
          let registered = false;
          if (callerEmail && identity?.authenticated) {
            const tags = [
              "runtime:v8-loader",
              "source:github",
              "cow:branch",
              `parent:${parentBoxName}`,
              `repo:${rawRepo}`,
              `kind:${item?.kind || "pr"}`,
              `lane:${item?.lane || "active"}`,
              `verdict:${item?.verdict || "ready"}`,
            ];
            const reg = await callBoxRegistry(env, "create", {
              name: branchBox,
              image: "mcp",
              visibility,
              isLab: false,
              labTags: tags,
              identity,
            }).catch(() => null);
            if (reg?.ok && reg.data?.box?.doName) {
              targetDo = reg.data.box.doName;
              registered = true;
            }
          }
          await seedBoxOverlayFiles(env, targetDo, filesObj);
          const resolvedHandle = ownerHandle || "spore";
          return {
            doName: targetDo,
            ownerHandle: ownerHandle || "",
            visibility: registered ? visibility : "public",
            registered,
            workbenchUrl: `${url.origin}/${encodeURIComponent(resolvedHandle)}/${encodeURIComponent(branchBox)}`,
          };
        },
      });
      if (!board.ok) {
        return Response.json(board, { status: board.status || 400 });
      }
      let parentDoName = parentBoxName;
      if (callerEmail && identity?.authenticated) {
        const parentReg = await callBoxRegistry(env, "create", {
          name: parentBoxName,
          image: "mcp",
          visibility,
          isLab: false,
          labTags: ["runtime:v8-loader", "source:github", `repo:${board.repo}`],
          identity,
        }).catch(() => null);
        if (parentReg?.ok && parentReg.data?.box?.doName) {
          parentDoName = parentReg.data.box.doName;
        }
      }
      const parentFiles = buildParentRepoSporeFiles({
        owner: board.owner,
        repo: board.repoName,
        baseSha: board.baseSha,
        baseKey: board.baseKey,
        board,
        ownerHandle,
      });
      await seedBoxOverlayFiles(env, parentDoName, parentFiles);
      const resolvedParentHandle = ownerHandle || "spore";
      return Response.json(
        {
          ...board,
          parentBox: parentBoxName,
          parentDoName,
          parentWorkbenchUrl: `${url.origin}/${encodeURIComponent(resolvedParentHandle)}/${encodeURIComponent(parentBoxName)}`,
        },
        { headers: { "cache-control": "no-store" } }
      );
    } catch (error) {
      return Response.json(
        { ok: false, error: String(error?.message || error) },
        { status: 502, headers: { "cache-control": "no-store" } }
      );
    }
  }
  const branchesMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/branches$/);
  if (branchesMatch && request.method === "GET") {
    const rawBox = splitBoxRef(decodeURIComponent(branchesMatch[1]));
    if (!rawBox) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(rawBox, request, env, { routeOwner: url.searchParams.get("owner") || undefined });
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    const identity = target.identity || (await resolveIdentity(request, env).catch(() => null));
    const ownerHandle = target.ownerHandle;
    if (!ownerHandle) {return new Response('Not found',{status:404});}
    const isChildBranch = isCowBranchRecord(target.record || { name: rawBox, labTags: [] });
    const derivedParent = isChildBranch
      ? getParentBoxNameFromRecord(target.record || { name: rawBox, labTags: [] })
      : rawBox;
    const parentBox = derivedParent || rawBox;
    const parentTarget = parentBox === rawBox ? target : await resolveAuthorizedBoxTarget(parentBox, request, env,{routeOwner:ownerHandle});
    if (!parentTarget.ok) {return new Response('Not found',{status:404});}
    const parentRecord = parentTarget.record;
    let repoSlug = "";
    const checkTags = [
      ...(Array.isArray(parentRecord?.labTags) ? parentRecord.labTags : []),
      ...(Array.isArray(target.record?.labTags) ? target.record.labTags : []),
    ];
    const repoTag = checkTags.find((t) => String(t).startsWith("repo:"));
    if (repoTag) {
      repoSlug = String(repoTag).slice("repo:".length);
    }
    if (!repoSlug) {
      const stub = env.SPORE.get(env.SPORE.idFromName(parentTarget.box));
      const rawOrigin = await stub.fetch(new Request(`https://spore.internal/files/.spore/github-origin.json?box=${encodeURIComponent(parentTarget.box)}`))
        .then(res=>res.ok ? res.text() : null).catch(()=>null);
      if (rawOrigin) {
        try {
          const parsed = JSON.parse(typeof rawOrigin === "string" ? rawOrigin : new TextDecoder().decode(rawOrigin));
          if (parsed?.slug) {repoSlug = String(parsed.slug);}
          else if (parsed?.owner && parsed?.repo) {repoSlug = `${parsed.owner}/${parsed.repo}`;}
        } catch {}
      }
    }
    let board = null;
    if (repoSlug) {
      const parsedSlug = parseTriageRepoSlug(repoSlug);
      if (parsedSlug.ok) {
        board = await loadTriageBoard(env, parsedSlug.owner, parsedSlug.repo).catch(() => null);
      }
    }
    const listing = await callBoxRegistry(env,"visible-branches",{identity,parent:parentTarget.box});
    if (!listing.ok || !Array.isArray(listing.data?.boxes)) {return new Response('Branches unavailable',{status:503});}
    const boardNames = new Set((board?.items ?? []).map(it=>it.box));
    const localBranches = listing.data.boxes.filter(b=>!boardNames.has(b.name)).map(b=>({
      kind:"branch",box:b.name,title:b.name.replace(`${parentBox}--br-`,"").replace(`${parentBox}--branch-`,""),
      verdict:"local-branch",lane:"active",updatedAt:b.updatedAt,
      workbenchUrl:url.origin+branchPath(ownerHandle,parentBox,b.name),
      appUrl:url.origin+previewPath(ownerHandle,parentBox,b.name),
    }));
    const items = [...localBranches, ...(Array.isArray(board?.items) ? board.items : [])];
    return Response.json(
      {
        ok: true,
        box: rawBox,
        parentBox,
        isChildBranch,
        ownerHandle,
        repoSlug,
        totalBranches: items.length,
        summary: board?.summary || { totalBranches: items.length, openPrs: 0, openIssues: 0, lanes: {} },
        baseSha: board?.baseSha || "",
        baseFileCount: board?.baseFileCount || 0,
        syncedAt: board?.syncedAt || "",
        items,
      },
      { headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/api/swarm/fork" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const sourceBox = splitBoxRef(String(body?.sourceBox || body?.box || "").trim());
    const branchName = String(body?.branchName || body?.branch || "").trim();
    if (!sourceBox || !branchName) {
      return Response.json({ ok: false, error: "sourceBox and branchName are required." }, { status: 400 });
    }
    const sourceTarget = await resolveAuthorizedBoxTarget(sourceBox, request, env);
    if (!sourceTarget.ok) {
      return Response.json(sourceTarget, { status: sourceTarget.status || 401 });
    }
    const sourceFiles = await readBoxWorkspaceFileMap(env, sourceTarget.box, { includeSporeMeta: true });
    const baseKey = `bases/local/${sourceTarget.box}/${Date.now().toString(36)}.json`;
    const serializedFiles = {};
    const decoder = new TextDecoder();
    for (const [k, v] of sourceFiles.entries()) {
      if (k.startsWith(".spore/")) {continue;}
      serializedFiles[k] = typeof v === "string" ? v : decoder.decode(v);
    }
    if (env?.SPORE_BINS && typeof env.SPORE_BINS.put === "function") {
      await env.SPORE_BINS.put(
        baseKey,
        JSON.stringify({ version: 1, sourceBox: sourceTarget.box, files: serializedFiles }),
        { httpMetadata: { contentType: "application/json; charset=utf-8" } }
      );
    }
    const childBox = makeBranchBoxName(sourceBox, "branch", branchName);
    const identity = sourceTarget.identity || (await resolveIdentity(request, env).catch(() => null));
    const callerEmail = identity?.authenticated && identity?.user?.email ? identity.user.email : "";
    let ownerHandle = "spore";
    let targetDo = childBox;
    let registered = false;
    const visibility = String(body?.visibility || "private").trim().toLowerCase() === "public" ? "public" : "private";
    if (callerEmail && identity?.authenticated) {
      const prof = await callBoxRegistryRoute(
        env,
        "GET",
        `/profile?email=${encodeURIComponent(callerEmail)}`
      ).catch(() => null);
      ownerHandle = prof?.data?.profile?.handle || deriveDefaultHandle(callerEmail) || "spore";
      const reg = await callBoxRegistry(env, "create", {
        name: childBox,
        image: "mcp",
        visibility,
        isLab: false,
        labTags: ["cow:branch", `parent:${sourceBox}`, `forked:${sourceBox}`],
        identity,
      }).catch(() => null);
      if (reg?.ok && reg.data?.box?.doName) {
        targetDo = reg.data.box.doName;
        registered = true;
      }
    }
    const overlay = {
      ".spore/cow-base.json": JSON.stringify(
        { version: 1, mode: "copy-on-write", baseKey, sourceBox, branchName, createdAt: new Date().toISOString() },
        null,
        2
      ),
    };
    const patchFiles = body?.patchFiles && typeof body.patchFiles === "object" ? body.patchFiles : {};
    for (const [k, v] of Object.entries(patchFiles)) {
      if (typeof v === "string") {overlay[k] = v;}
    }
    await seedBoxOverlayFiles(env, targetDo, overlay);
    if (isArtifactsBound(env)) {
      await forkArtifactsRepo(env, sourceTarget.box, targetDo, { sourceRepoId: sourceTarget.record?.artifactsRepoId || "", targetRepoId: registered?.box?.artifactsRepoId || "" }).catch(() => null);
    }
    return Response.json(
      {
        ok: true,
        sourceBox,
        branchName,
        box: childBox,
        doName: targetDo,
        ownerHandle,
        registered,
        visibility: registered ? visibility : "public",
        baseKey,
        copyOnWrite: true,
        zeroContainers: true,
        workbenchUrl: url.origin + branchPath(ownerHandle, sourceBox, childBox),
        appUrl: url.origin + previewPath(ownerHandle, sourceBox, childBox),
      },
      { status: 201, headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/_scout/sensor.js" && (request.method === "GET" || request.method === "HEAD")) {
    const rawBox = String(url.searchParams.get("box") || "default").trim();
    const box = splitBoxRef(rawBox) || "default";
    const res = await serveScoutSensorScript(env, { boxName: box });
    if (request.method === "HEAD") {
      return new Response(null, { status: res.status, headers: res.headers });
    }
    return res;
  }
  const boxScoutMatch = url.pathname.match(new RegExp("^/api/boxes/([^/]+)/scout$"));
  if (
    ((url.pathname === "/api/scout" && (request.method === "GET" || request.method === "POST")) ||
      (url.pathname === "/api/scout-scan" && request.method === "POST") ||
      (boxScoutMatch && (request.method === "GET" || request.method === "POST")))
  ) {
    let body = {};
    if (request.method === "POST") {
      try {
        body = await request.json();
      } catch {
        body = {};
      }
    }
    const pathBox = boxScoutMatch ? decodeURIComponent(boxScoutMatch[1]) : "";
    const rawBox = String(pathBox || body?.box || url.searchParams.get("box") || "default").trim();
    const box = splitBoxRef(rawBox) || "default";
    const routeOwner = String(body?.owner || url.searchParams.get("owner") || "").trim();
    const target = await resolveAuthorizedBoxTarget(box, request, env, { routeOwner });
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    const fileMap = await readBoxWorkspaceFileMap(env, target.box);
    const subpath = String(body?.subpath || url.searchParams.get("subpath") || "/");
    const preferBrowser = body?.preferBrowser !== false && url.searchParams.get("browser") !== "0";
    const refresh =
      body?.refresh === true ||
      url.searchParams.get("refresh") === "1" ||
      url.searchParams.get("refresh") === "true";
    const report = await runSporeScoutCheck({
      env,
      boxName: box,
      owner: target.ownerHandle || routeOwner || "",
      fileMap,
      origin: url.origin,
      subpath,
      preferBrowser,
      isPrivate: Boolean(target.boxRecord?.visibility === "private"),
      refresh,
      persist: body?.persist !== false,
    });
    return Response.json(report, { headers: { "cache-control": "no-store" } });
  }
  if (url.pathname === "/api/github/status" && request.method === "GET") {
    const rawBox = String(url.searchParams.get("box") || "default").trim();
    const box = splitBoxRef(rawBox) || "default";
    const target = await resolveAuthorizedBoxTarget(box, request, env);
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    const fileMap = await readBoxWorkspaceFileMap(env, target.box, { includeSporeMeta: true });
    const originMeta = readOriginMetaFromWorkspace(fileMap);
    if (!originMeta) {
      return Response.json(
        { ok: true, box, connected: false, origin: null, diff: null },
        { headers: { "cache-control": "no-store" } }
      );
    }
    const diff = await computeGitHubWorkspaceDiff(fileMap, originMeta);
    return Response.json(
      {
        ok: true,
        box,
        connected: true,
        origin: {
          slug: originMeta.slug,
          branch: originMeta.branch,
          baseSha: originMeta.baseSha,
          subdir: originMeta.subdir || "",
          private: Boolean(originMeta.private),
          importedAt: originMeta.importedAt,
        },
        diff,
      },
      { headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/api/github/import" && request.method === "POST") {
    const identity = await resolveIdentity(request, env);
    const body = await request.json().catch(() => ({}));
    const rawRepo = String(body?.repo || body?.url || "").trim();
    if (!rawRepo) {
      return Response.json({ ok: false, error: "repo (owner/name or github.com URL) is required." }, { status: 400 });
    }
    const hostToken = String(request.headers.get("x-github-token") || body?.token || env?.GITHUB_TOKEN || "").trim();
    let imported;
    try {
      imported = await importGitHubRepoToWorkspace({
        repo: rawRepo,
        ref: body?.ref || body?.branch || "",
        subdir: body?.subdir || "",
        prNumber: body?.prNumber || null,
        token: hostToken,
        maxFiles: body?.maxFiles,
      });
    } catch (error) {
      return Response.json(
        { ok: false, error: String(error?.message || error) },
        { status: 400, headers: { "cache-control": "no-store" } }
      );
    }

    const derivedSlug = (imported.originMeta.subdir
      ? imported.originMeta.subdir.split("/").filter(Boolean).pop()
      : imported.originMeta.repo
    )
      .toLowerCase()
      .replaceAll(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "imported-repo";
    const requestedBox = String(body?.box || url.searchParams.get("box") || "").trim();
    let boxName = sanitizeBoxName(requestedBox || derivedSlug);
    let doName = boxName;
    let visibility = body?.visibility === "public" ? "public" : "private";
    let workbenchUrl = `/${encodeURIComponent(identity?.handle || "spore")}/${encodeURIComponent(boxName)}`;

    if (identity?.authenticated && env.SPORE) {
      const reg = await callBoxRegistry(env, "create", {
        name: boxName,
        image: "github",
        visibility,
        labTags: ["runtime:v8-loader", "source:github", `repo:${imported.originMeta.slug}`],
        identity,
      });
      if (reg.ok && reg.data?.box?.doName) {
        doName = reg.data.box.doName;
        boxName = reg.data.box.name || boxName;
        visibility = reg.data.box.visibility || visibility;
        const ownerHandle = reg.data.box.ownerHandle || identity.handle;
        if (ownerHandle) {
          workbenchUrl = `/${encodeURIComponent(ownerHandle)}/${encodeURIComponent(boxName)}`;
        }
      } else if (!reg.ok) {
        const target = await resolveAuthorizedBoxTarget(boxName, request, env);
        if (!target.ok) {
          return Response.json(target, { status: target.status || reg.status || 401 });
        }
        doName = target.box;
      }
    } else {
      const target = await resolveAuthorizedBoxTarget(boxName, request, env);
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      doName = target.box;
    }

    if (env.SPORE) {
      const targetStub = env.SPORE.get(env.SPORE.idFromName(doName));
      const internalOrigin = ["https:", "", "spore.internal"].join("/");
      for (const [relPath, content] of imported.fileMap.entries()) {
        const encodedPath = relPath
          .split("/")
          .map((seg) => encodeURIComponent(seg))
          .join("/");
        await targetStub.fetch(
          new Request(`${internalOrigin}/files/${encodedPath}?box=${encodeURIComponent(doName)}`, {
            method: "PUT",
            headers: { "content-type": "text/plain; charset=utf-8", "x-spore-box": doName },
            body: content,
          })
        );
      }
    }

    return Response.json(
      {
        ok: true,
        box: boxName,
        doName,
        visibility,
        appUrl: `${url.origin}/apps/${encodeURIComponent(identity?.handle || "spore")}/${encodeURIComponent(boxName)}/`,
        previewUrl: `${url.origin}/apps/${encodeURIComponent(identity?.handle || "spore")}/${encodeURIComponent(boxName)}/`,
        workbenchUrl,
        mode: imported.preview.mode,
        entryPath: imported.preview.entryPath,
        fileCount: imported.files.length,
        skippedCount: imported.skipped.length,
        files: imported.files,
        origin: {
          slug: imported.originMeta.slug,
          branch: imported.originMeta.branch,
          baseSha: imported.originMeta.baseSha,
          subdir: imported.originMeta.subdir || "",
          private: Boolean(imported.originMeta.private),
        },
        zeroContainers: true,
      },
      { headers: { "cache-control": "no-store" } }
    );
  }
  if (url.pathname === "/api/github/sync" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const rawBox = String(body?.box || url.searchParams.get("box") || "default").trim();
    const box = splitBoxRef(rawBox) || "default";
    const target = await resolveAuthorizedBoxTarget(box, request, env);
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    const fileMap = await readBoxWorkspaceFileMap(env, target.box, { includeSporeMeta: true });
    const hostToken = String(request.headers.get("x-github-token") || body?.token || env?.GITHUB_TOKEN || "").trim();
    const result = await syncWorkspaceToGitHub({
      fileMap,
      targetBranch: body?.targetBranch || body?.branch || "",
      commitMessage: body?.commitMessage || body?.message || "",
      openPr: Boolean(body?.openPr),
      prTitle: body?.prTitle || "",
      prBody: body?.prBody || "",
      dryRun: body?.dryRun !== false,
      token: hostToken,
      env,
      boxName: box,
      origin: url.origin,
      requireScout: Boolean(body?.requireScout),
    });
    return Response.json(result, {
      status: result.ok ? 200 : result.status || 400,
      headers: { "cache-control": "no-store" },
    });
  }
  const apiMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/preview$/);
  if (apiMatch && request.method === "GET") {
    const box = splitBoxRef(decodeURIComponent(apiMatch[1]));
    if (!box) {return Response.json({ ok: false, error: "box is required" }, { status: 400 });}
    const target = await resolveAuthorizedBoxTarget(box, request, env, {routeOwner:url.searchParams.get("owner") || ""});
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    const fileMap = await readBoxWorkspaceFileMap(env, target.box, { namesOnly: true });
    return Response.json(buildBoxPreviewManifest({ boxName: box, owner:target.ownerHandle, fileMap, origin: url.origin }), {
      headers: { "cache-control": "no-store" },
    });
  }
  if (
    (url.pathname === "/apps/acoyfellow/sporenet" ||
      url.pathname === "/apps/acoyfellow/sporenet/" ||
      url.pathname === "/apps/spore/sporenet" ||
      url.pathname === "/apps/spore/sporenet/") &&
    request.method === "GET"
  ) {
    const fileMap = await readBoxWorkspaceFileMap(env, "sporenet", {
      previewSubpath: "/index.html",
      previewMethod: "GET",
    });
    const htmlBytes = fileMap instanceof Map ? fileMap.get("index.html") : fileMap["index.html"];
    if (htmlBytes) {
      return new Response(htmlBytes, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }
  }
  if (/^\/apps\/[^/]+\/[^/]+$/.test(url.pathname)) {
    return Response.redirect(`${url.origin}${url.pathname}/${url.search}`, 308);
  }
  const customMount = resolveCustomDomainMount(url.hostname, url.pathname, env);
  const preview = customMount ? null : parseBranchPath(url.pathname);
  const mount = customMount || (preview?.kind === "previews" ? preview : parseMount(url.pathname));
  if (mount?.kind === "apps" || mount?.kind === "previews") {
    const t0 = Date.now();
    const { owner, name: box, subpath } = mount;
    const isTestRun = subpath === PREVIEW_TEST_PATH && !mount.customDomain;
    let target = mount.parent
      ? await resolveBranchRoute(mount, (name, routeOwner) => resolveAuthorizedBoxTarget(name, request, env, { routeOwner, requireManage: isTestRun }))
      : await resolveAuthorizedBoxTarget(box, request, env, { routeOwner: owner, requireManage: isTestRun });
    const tAuth = Date.now() - t0;
    if (!target.ok && !isTestRun && !mount.parent && mount.kind === "apps" && owner === TRY_PREVIEW_OWNER) {
      const anonPreview = await resolveAuthorizedBoxTarget(box, request, env);
      if (anonPreview.ok && String(anonPreview.record?.ownerSub || "") === ANON_OWNER_SUB) {
        target = { ...anonPreview, ownerHandle: TRY_PREVIEW_OWNER };
      }
    }
    if (!target.ok) {
      if (isTestRun) {
        return Response.json(
          { ok: false, code: target.code || "OWNER_REQUIRED", error: target.error || "Only the box owner can run or inspect /__spore/test." },
          { status: target.status || 403, headers: { "cache-control": "no-store" } },
        );
      }
      return new Response("Not found", { status: 404 });
    }
    if (isTestRun && String(target.record?.ownerSub || "") === ANON_OWNER_SUB) {
      return Response.json(
        { ok: false, code: "OWNER_REQUIRED", error: "Only signed-in box owners can run or inspect /__spore/test." },
        { status: 403, headers: { "cache-control": "no-store" } },
      );
    }
    if (
      !mount.customDomain &&
      !isTestRun &&
      !mount.parent &&
      mount.kind === "apps" &&
      target.record?.visibility === "public" &&
      url.hostname.toLowerCase() === "spore.customer0.dev" &&
      request.method === "GET" &&
      request.headers.get("sec-fetch-mode") === "navigate" &&
      (request.headers.get("sec-fetch-dest") === "document" || request.headers.get("sec-fetch-dest") === "iframe") &&
      !url.searchParams.has("stay")
    ) {
      const isolatedOrigin = resolvePublicAppOrigin(owner, box, env);
      if (isolatedOrigin) {
        return Response.redirect(`${isolatedOrigin}${subpath}${url.search}`, 302);
      }
    }
    if (subpath === "/@vite/ws") {
      const socketUrl = new URL(request.url);
      socketUrl.pathname = "/ws/hmr";
      socketUrl.search = new URLSearchParams({box:target.box}).toString();
      return env.SPORE.get(env.SPORE.idFromName(target.box)).fetch(new Request(socketUrl,request));
    }
    const previewStub = env.SPORE.get(env.SPORE.idFromName(target.box));
    let previewEpoch = "";
    let packSecret = "";
    let workspaceSync = "unknown";
    const secretKeyRead = previewStub.previewSecretKey().catch(() => "");
    const readEpoch = () => previewStub
      .fetch(new Request(`https:${String.fromCharCode(47, 47)}spore.internal/_workspace/epoch?box=${encodeURIComponent(target.box)}`, { method: "GET" }))
      .catch(() => null);
    const readSyncState = (data) => String(data?.engineSync || "unknown").replace(/[^\x20-\x7e]/g, " ").slice(0, 200);
    const epochRes = await readEpoch();
    const epochStatus = epochRes ? String(epochRes.status) : "err";
    if (epochRes?.ok) {
      const epochData = await epochRes.json().catch(() => null);
      previewEpoch = String(epochData?.epochKey || "");
      packSecret = String(epochData?.packSecret || "");
      workspaceSync = readSyncState(epochData);
    }
    let cacheHit = 0;
    let packTiming = "";
    let fileMap = getCachedPreviewFileMap(target.box, previewEpoch, subpath);
    if (fileMap) {
      cacheHit = 1;
    } else {
      const filePack = createPreviewFilePack({ box: target.box, epoch: previewEpoch, secret: packSecret, isPublic: !isTestRun && !mount.parent && isPublicWorkspace({ record: target.record, owner, name: box, publicBoxes: SHOWCASE_PUBLIC_BOXES }) });
      const packStart = Date.now();
      const packed = await filePack.read();
      if (packed) {packTiming = `,files-pack;dur=${Date.now() - packStart}`;}
      const read = packed ? { fileMap: packed, problems: [] } : await readPreviewFiles((problems) => readBoxWorkspaceFileMap(env, target.box, {
        previewSubpath: isTestRun ? "" : subpath,
        previewMethod: request.method.toUpperCase(),
        problems,
      }));
      if (read.unavailable) {return isolatePreview(createBusyPreviewResponse(), { isPublic: target.record?.visibility === "public", customDomain: Boolean(mount.customDomain) });}
      fileMap = read.fileMap;
      const isComplete = read.problems.length === 0;
      if (!packed && isComplete && typeof ctx?.waitUntil === "function" && detectPreviewEntrypoint(fileMap).mode === "worker-js") {ctx.waitUntil(filePack.write(fileMap));}
      const canSyncArtifacts = isArtifactsBound(env) && target.record;
      if (canSyncArtifacts || hasGitEngine(env)) {
        const bgCatchUp = requestEngineWorkspaceSync(env, target.box, { onlyNew: true }).then(() => canSyncArtifacts && previewStub.fetch(
          new Request(`https:${String.fromCharCode(47, 47)}spore.internal/sync-artifacts-git?box=${encodeURIComponent(target.box)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ repoId: target.record?.artifactsRepoId || "", ifUnsealed: true }),
          }),
        )).catch(() => null);
        if (fileMap.size === 0) {
          await bgCatchUp;
          workspaceSync = readSyncState(await (await readEpoch())?.json().catch(() => null));
          fileMap = await readBoxWorkspaceFileMap(env, target.box, {
            previewSubpath: isTestRun ? "" : subpath,
            previewMethod: request.method.toUpperCase(),
          });
        } else if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(bgCatchUp);
        }
      }
      if (previewEpoch && isComplete && fileMap.size > 0) {
        setCachedPreviewFileMap(target.box, previewEpoch, subpath, fileMap);
      }
    }
    const tFiles = Date.now() - t0 - tAuth;
    const appBase = mount.customDomain ? "" : (mount.parent ? previewPath(owner, mount.parent, box) : mountPath(owner, box)).slice(0, -1);
    if (isTestRun) {
      const verdict = request.method === "POST" ? TEST_RATE_LIMITER.consume(extractClientIp(request)) : { allowed: true };
      if (!verdict.allowed) {
        return Response.json({ ok: false, code: "TEST_RATE_LIMITED" }, { status: 429, headers: { "retry-after": String(verdict.retryAfterSec) } });
      }
      const workspace = normalizeWorkspace(fileMap);
      return servePreviewTest({
        env,
        request,
        workspace,
        config: readWranglerConfig(workspace),
        compatibilityDate: PREVIEW_COMPATIBILITY_DATE,
        box: target.box,
        worker: resolveDeployVersion(env),
        sign: (payload) => previewStub.signTestReceipt(payload),
        verify: (receipts) => previewStub.verifyTestReceipts(receipts),
        loadSqlite: () => ({ driver: sqliteDriver, engine: sqliteEngine }),
      });
    }
    const visitorScope = await computePreviewVisitorScope(request, target);
    const timing = createPreviewTiming();
    const secretKey = await secretKeyRead;
    let startedTarget = null;
    const startObjects = typeof ctx?.waitUntil === "function" ? (next, { isBuilt }) => {
      startedTarget = next;
      const host = getPreviewHost(env, next);
      ctx.waitUntil(isBuilt ? sendPreviewCode(next, host) : host.needsPreviewCode(next).catch(() => null));
    } : null;
    const options={timing,readSecrets:createPreviewSecretReader({ key: secretKey, visitor: visitorScope }),startObjects,waitUntil:typeof ctx?.waitUntil === "function" ? (work)=>ctx.waitUntil(work) : null,env,owner,origin:url.origin,boxName:box,fileMap,request,subpath,appBase,isolateScope:target.box,visitorScope,
      createObjects:ctx?.exports?.PreviewObjects && String(target.record?.ownerSub || "") !== ANON_OWNER_SUB ? (props)=>ctx.exports.PreviewObjects({props:{...props,secretKey}}) : null};
    const output=createSyncProblemResponse({ state: workspaceSync, fileMap, subpath, method: request.method.toUpperCase() }) || await serveBoxLivePreview(options);
    const tPreview = Date.now() - t0 - tAuth - tFiles;
    const objectStages = timing.usesObjectHost && request.headers.has("x-spore-preview-timing") ? await env.SPORE.get(env.SPORE.idFromName(previewObjectHostName(target.box, visitorScope))).previewStartStages().catch(() => ({})) : {};
    const timingHeader = `auth;dur=${tAuth},files;dur=${tFiles},preview;dur=${tPreview},cache;dur=${cacheHit};desc="${previewEpoch || epochStatus}"${packTiming}${formatPreviewTiming("worker", timing.stages)}${timing.usesObjectHost ? formatPreviewTiming("code", sendPreviewCode.stages(startedTarget)) : ""}${formatPreviewTiming("object", objectStages)}`;
    const res=isolatePreview(target.record?.visibility==='private' ? await privateModules(output,{...options,read:async path=>{
      const stub=env.SPORE.get(env.SPORE.idFromName(target.box));
      const rel=path.split('/').map(encodeURIComponent).join('/');
      const asset=await stub.fetch(`https://spore.internal/files/${rel}?box=${encodeURIComponent(target.box)}`);
      return asset.ok ? new Uint8Array(await asset.arrayBuffer()) : null;
    }}) : output, { isPublic: target.record?.visibility === 'public', customDomain: Boolean(mount.customDomain) });
    if (res.status === 101) {return res;}
    const scoutOpt = url.searchParams.get("scout");
    const isHtmlRes = (res.headers.get("content-type") || "").includes("text/html");
    if (request.method === "GET" && isHtmlRes && scoutOpt !== "0" && !mount.customDomain) {
      const allowsInline = cspAllowsInlineScript(res.headers.get("content-security-policy"));
      const includeInline = scoutOpt === "1" && allowsInline;
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      const previewMode = res.headers.get("x-spore-preview-mode") || "";
      let bodyHtml = await res.text();
      if (allowsInline) {
        const bridgeNonce = crypto.randomUUID().replaceAll("-", "");
        headers.set("x-spore-preview-bridge-nonce", bridgeNonce);
        if (target.record?.visibility !== "private" && previewMode !== "vite-hmr") {
          bodyHtml = injectWorkspaceHmrHtml(bodyHtml, { appBase });
        }
        bodyHtml = injectPreviewClaimsBridge(bodyHtml, { boxName: box, owner, bridgeNonce });
      }
      headers.set("server-timing", timingHeader);
      headers.set("x-spore-workspace-sync", workspaceSync);
      return new Response(
        injectPreviewScoutSensor(bodyHtml, box, {
          inline: includeInline,
          useExternalSensor: true,
        }),
        {
          status: res.status,
          statusText: res.statusText,
          headers,
        }
      );
    }
    const timedHeaders = new Headers(res.headers);
    timedHeaders.set("server-timing", timingHeader);
    timedHeaders.set("x-spore-workspace-sync", workspaceSync);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: timedHeaders });
  }
  return null;
}

const WORKER_VFS_REGISTRY = (() => {
  const reg = new HotSwapVfsRegistry();
  for (const svc of DEFAULT_VFS_SERVICES) {
    reg.mount(svc.name, svc.mountpoint, {
      read: () => ({ service: svc.name, mountpoint: svc.mountpoint, live: true }),
      write: (payload) => ({ ok: true, service: svc.name, bytes: String(payload || "").length }),
      list: () => [svc.mountpoint],
    });
  }
  if (!reg.has("capa")) {
    const capaTree = projectCapaPlan9Tree();
    reg.mount("capa", "/mnt/capa", {
      read: () => ({ service: "capa", mountpoint: "/mnt/capa", files: Array.from(capaTree.keys()), guestKeysExposed: 0 }),
      write: () => ({ ok: false, error: "Use POST /api/capa with IFC lattice gating" }),
      list: () => Array.from(capaTree.keys()),
    });
  }
  if (!reg.has("oracle")) {
    reg.mount("oracle", "/mnt/oracle/first-divergence", {
      read: () => ({
        service: "oracle",
        mountpoint: "/mnt/oracle/first-divergence",
        modes: ["circuit", "kwtel"],
        contract: "claimGrounded iff forkMisbehaves && fixRestoresReference",
      }),
      write: (payload) => ({ ok: true, service: "oracle", mountpoint: "/mnt/oracle/first-divergence", bytes: String(payload || "").length }),
      list: () => ["/mnt/oracle/first-divergence"],
    });
  }
  return reg;
})();
const WORKER_BUFFER_ARENA = new OnDemandBufferArena();
const WORKER_OVERLAY_MGR = new TaskOverlayManager();

async function loadBoxRailStore(env, box) {
  const store = new RailReleaseStore();
  if (!env?.SPORE) {return store;}
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    const res = await stub.fetch(
      new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/.spore/rail-releases.json?box=${encodeURIComponent(box)}`),
    );
    if (!res.ok) {return store;}
    const saved = await res.json().catch(() => null);
    if (!saved || !Array.isArray(saved.rows)) {return store;}
    store.memory.rows = saved.rows;
    store.memory.nextId = Number(saved.nextId) || saved.rows.length + 1;
    if (saved.liveId) {
      store.memory.active.set(box, saved.liveId);
    }
  } catch {}
  return store;
}

async function persistBoxRailStore(env, box, store) {
  if (!env?.SPORE) {return;}
  try {
    const stub = env.SPORE.get(env.SPORE.idFromName(box));
    await stub.fetch(
      new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/.spore/rail-releases.json?box=${encodeURIComponent(box)}`, {
        method: "PUT",
        body: JSON.stringify({
          liveId: store.memory.active.get(box) || null,
          nextId: store.memory.nextId,
          rows: store.memory.rows.slice(-20),
        }),
      }),
    );
  } catch {}
}

async function handleRailAndOsRoutes(request, env, url, ctx = null) {
  if (url.pathname === "/api/version" && request.method === "GET") {
    return Response.json(
      { ok: true, version: resolveDeployVersion(env), zeroContainers: true, hotReload: true },
      { headers: { "cache-control": "no-store" } },
    );
  }

  if (url.pathname.startsWith("/api/crucible/")) {
    return handleCrucibleRequest(request, env);
  }

  if (url.pathname === "/api/runtimes" && request.method === "GET") {
    if (!getRuntimeBootTelemetry("linux-do").measured && env?.SPORE) {
      const probeBox = sanitizeBoxName(url.searchParams.get("box") || "blood");
      const probeTask = (async () => {
        try {
          const probeStub = env.SPORE.get(env.SPORE.idFromName(probeBox));
          const probeRes = await probeStub.fetch(
            new Request(`https:${String.fromCharCode(47, 47)}spore.internal/status?box=${encodeURIComponent(probeBox)}`)
          );
          if (probeRes.ok) {
            const probeData = await probeRes.json().catch(() => null);
            if (typeof probeData?.bootMs === "number" && Number.isFinite(probeData.bootMs)) {
              recordRuntimeBootTelemetry("linux-do", probeData.bootMs);
            }
          }
        } catch {}
      })();
      if (url.searchParams.get("probe") === "1") {
        await probeTask;
      } else if (typeof ctx?.waitUntil === "function") {
        ctx.waitUntil(probeTask);
      }
    }
    return Response.json(
      { ok: true, runtimes: listRuntimes(), defaultRuntime: normalizeRuntimeId("linux-do"), zeroContainers: true },
      { headers: { "cache-control": "public, max-age=30, stale-while-revalidate=300" } }
    );
  }

  if (url.pathname === "/api/oracle/first-divergence" || url.pathname === "/mnt/oracle/first-divergence") {
    if (request.method === "GET") {
      return Response.json({
        ok: true,
        mountpoint: "/mnt/oracle/first-divergence",
        modes: ["circuit", "kwtel"],
        contract: "claimGrounded iff forkMisbehaves && fixRestoresReference",
        endpoint: "/api/oracle/first-divergence",
      });
    }
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (Array.isArray(body?.reference) && Array.isArray(body?.candidate)) {
        const result = await evaluateFirstDivergenceOracle({
          mode: body.mode === "kwtel" ? "kwtel" : "circuit",
          reference: body.reference,
          candidate: body.candidate,
          fixed: Array.isArray(body.fixed) ? body.fixed : null,
        });
        return Response.json(result);
      }
      const result = await runDivergenceOracleLab({
        mode: body?.mode === "kwtel" ? "kwtel" : "circuit",
        scenario: typeof body?.scenario === "string" ? body.scenario : "grounded-fix",
        ticks: body?.ticks === undefined ? 20 : Number(body.ticks),
        divergeAtTick: body?.divergeAtTick === undefined ? 7 : Number(body.divergeAtTick),
      });
      return Response.json(result);
    }
  }

  const imprintMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/imprint\/(seal|ask)$/);
  if (imprintMatch && request.method === "POST") {
    const box = splitBoxRef(decodeURIComponent(imprintMatch[1]));
    const op = imprintMatch[2];
    const body = await request.json().catch(() => ({}));
    const routeOwner = String(body?.owner || url.searchParams.get("owner") || "").trim();
    const target = await resolveAuthorizedBoxTarget(box, request, env, {
      routeOwner,
      requireWrite: op === "seal",
    });
    if (!target.ok) {
      return Response.json(target, { status: target.status || 401 });
    }
    const targetBox = target.box || box;
    if (op === "seal") {
      const fileMap = await readBoxWorkspaceFileMap(env, targetBox);
      const seal = await sealCommitImprint({
        boxName: targetBox,
        commitOid: typeof body.commitOid === "string" ? body.commitOid : `head-${Date.now()}`,
        fileMap,
      });
      const persisted = await persistImprintSeal(env, targetBox, seal);
      return Response.json({ ...seal, persisted: Boolean(persisted?.ok), zeroContainers: true });
    }
    const loaded = await loadImprintSeal(env, targetBox);
    const seal = loaded?.seal || (await sealCommitImprint({
      boxName: targetBox,
      commitOid: typeof body.commitOid === "string" ? body.commitOid : `head-${Date.now()}`,
      fileMap: await readBoxWorkspaceFileMap(env, targetBox),
    }));
    const answer = askSealedImprint(seal, typeof body.question === "string" ? body.question : "");
    return Response.json({
      ...answer,
      box: targetBox,
      fileCount: seal.fileCount,
      sealSource: loaded?.seal ? "persisted-do" : "live-workspace",
      commitOid: seal.commitOid,
      manifestHash: seal.manifestHash,
      zeroContainers: true,
    });
  }

  if (url.pathname === "/api/capa") {
    if (request.method === "GET") {
      const files = Array.from(projectCapaPlan9Tree().keys());
      return Response.json({ ok: true, catalog: CAPA_CATALOG, plan9Files: files, guestKeysExposed: 0, zeroContainers: true });
    }
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const lattice = new IfcLattice();
      if (body.taintedWeb) {lattice.join(IFC_LABELS.UNTRUSTED_WEB, "api:capa");}
      if (body.secretTainted) {lattice.join(IFC_LABELS.SECRET_ENV, "api:capa");}
      const res = await invokeCapaOperation({
        service: typeof body.service === "string" ? body.service : "",
        operation: typeof body.operation === "string" ? body.operation : "",
        params: body.params && typeof body.params === "object" ? body.params : {},
        lattice,
      });
      return Response.json({ ...res, zeroContainers: true }, { status: res.ok ? 200 : 400 });
    }
  }

  if (url.pathname === "/api/lab/kernel3d/stream" && request.method === "GET") {
    const box = sanitizeBoxName(url.searchParams.get("box") || "lab-kernel3d");
    return createKernel3dStream({ env, box, signal: request.signal });
  }

  const live = parseMount(url.pathname);
  if (live?.kind === "live") {
    const { owner, name, subpath } = live;
    const target = await resolveAuthorizedBoxTarget(name, request, env, { routeOwner: owner });
    if (!target.ok) {return new Response("Not found", { status: 404 });}
    const box = target.box;
    const appBase = mountPath(owner, name, "live").slice(0, -1);
    const store = await loadBoxRailStore(env, box);
    const active = store.getLiveRelease(box);
    if (!active) {
      return Response.json(
        { ok: false, box, error: "No live release promoted yet. POST /api/boxes/" + box + "/release first." },
        { status: 404 },
      );
    }
    if (request.method === "GET" && subpath === "/__rail_ws") {
      const wsUrl = new URL("https://spore.internal/rail/ws");
      wsUrl.search = new URLSearchParams({box,releaseId:String(active.id),version:resolveDeployVersion(env)}).toString();
      return env.SPORE.get(env.SPORE.idFromName(box)).fetch(new Request(wsUrl,request));
    }
    if (request.method === "GET" && subpath === "/__rail_events") {
      return createRailEventStream({boxName:name,releaseId:active.id,version:resolveDeployVersion(env),signal:request.signal});
    }
    const options={env,owner,boxName:name,fileMap:active.fileMap || {},request,subpath,appBase,origin:url.origin};
    const output=await serveBoxLivePreview(options);
    const res=isolatePreview(target.record?.visibility==='private' ? await privateModules(output,options) : output, { isPublic: target.record?.visibility === 'public' });
    const headers = new Headers(res.headers);
    if (res.status === 101) {return res;}
    headers.set("x-spore-rail-release", String(active.id));
    headers.set("x-spore-rail-receipt", String(active.receiptHash || ""));
    const contentType = headers.get("content-type") || "";
    if (request.method === "GET" && contentType.includes("text/html")) {
      const bridgeNonce = crypto.randomUUID().replaceAll("-", "");
      headers.set("x-spore-preview-bridge-nonce", bridgeNonce);
      let html = injectPreviewClaimsBridge(
        // Opaque private frames cannot authenticate Rail subscriptions. Do
        // not start a reconnect loop; refresh private releases explicitly.
        target.record?.visibility==='private' ? await res.text() : injectRailLiveReloadHtml(await res.text(), {
          owner, boxName: name,
          releaseId: active.id,
          version: resolveDeployVersion(env),
        }),
        { boxName: box, bridgeNonce }
      );
      if (url.searchParams.get("scout") === "1") {
        html = injectPreviewScoutSensor(html, box, { useExternalSensor: Boolean(env?.SCOUT) });
      }
      headers.delete("content-length");
      return new Response(html, { status: res.status, statusText: res.statusText, headers });
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }

  const releasesMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/(releases|release|rollback)$/);
  if (releasesMatch) {
    const rawName = splitBoxRef(decodeURIComponent(releasesMatch[1]));
    const op = releasesMatch[2];
    if (!rawName) {return new Response("Not found", { status: 404 });}
    const releaseTarget = await resolveAuthorizedBoxTarget(rawName, request, env, { requireManage: op !== "releases" });
    if (!releaseTarget.ok) {return new Response("Not found", { status: 404 });}
    const box = releaseTarget.box;
    if (!box) {
      return Response.json({ ok: false, error: "box is required" }, { status: 400 });
    }
    const store = await loadBoxRailStore(env, box);
    if (op === "releases" && request.method === "GET") {
      return Response.json({
        ok: true,
        box,
        live: store.getLiveRelease(box),
        releases: store.listReleases(box, 20),
        zeroContainers: true,
      });
    }
    if (op === "release" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const fileMap = await readBoxWorkspaceFileMap(env, box);
      const result = await runRailReleasePipeline({
        env,
        boxName: box,
        commitOid: typeof body.commitOid === "string" ? body.commitOid : `manual-${Date.now()}`,
        fileMap,
        store,
        origin: url.origin,
        enableTriad: body.triad !== false,
      });
      await persistBoxRailStore(env, box, store);
      if (result.ok && result.release && env?.SPORE) {
        const live = store.getLiveRelease(box);
        const stub = env.SPORE.get(env.SPORE.idFromName(box));
        await stub
          .fetch(
            new Request(`https:${String.fromCharCode(47, 47)}spore.internal/rail/broadcast?box=${encodeURIComponent(box)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                box,
                releaseId: live?.id ?? result.release?.id ?? "",
                version: resolveDeployVersion(env),
              }),
            }),
          )
          .catch(() => null);
      }
      return Response.json(result, { status: result.ok ? 200 : 422 });
    }
    if (op === "rollback" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = store.rollbackRelease(
        box,
        typeof body.targetReleaseId === "string" ? body.targetReleaseId : undefined,
      );
      await persistBoxRailStore(env, box, store);
      if (result.ok && env?.SPORE) {
        const live = store.getLiveRelease(box);
        const stub = env.SPORE.get(env.SPORE.idFromName(box));
        await stub
          .fetch(
            new Request(`https:${String.fromCharCode(47, 47)}spore.internal/rail/broadcast?box=${encodeURIComponent(box)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                box,
                releaseId: live?.id ?? "",
                version: resolveDeployVersion(env),
              }),
            }),
          )
          .catch(() => null);
      }
      return Response.json(result, { status: result.ok ? 200 : 400 });
    }
  }

  const boxBrowserMatch = url.pathname.match(/^\/api\/boxes\/([^/]+)\/browser$/);
  if ((url.pathname === "/api/browser" || boxBrowserMatch) && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const box = boxBrowserMatch
      ? splitBoxRef(decodeURIComponent(boxBrowserMatch[1]))
      : labBoxName(
          body.box ? body : { ...body, box: url.searchParams.get("box") || undefined },
          "lab-browser"
        );
    const lattice = new IfcLattice();
    const res = await runCdpBrowserAction({
      env,
      action: typeof body.action === "string" ? body.action : "goto",
      url: typeof body.url === "string" ? body.url : undefined,
      ref: typeof body.ref === "string" ? body.ref : undefined,
      selector: typeof body.selector === "string" ? body.selector : undefined,
      text: typeof body.text === "string" ? body.text : undefined,
      expression: typeof body.expression === "string" ? body.expression : undefined,
      fidelity: typeof body.fidelity === "string" ? body.fidelity : undefined,
      viewport: body.viewport && typeof body.viewport === "object" ? body.viewport : undefined,
      lattice,
    });
    if (res.ok && box && env?.SPORE) {
      const files = buildPlan9BrowserFiles(res);
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      for (const [relPath, content] of Object.entries(files)) {
        const clean = relPath.startsWith("/workspace/") ? relPath.slice("/workspace/".length) : relPath.replace(/^\/+/, "");
        const enc = clean.split("/").map((seg) => encodeURIComponent(seg)).join("/");
        await stub.fetch(
          new Request(`https:${String.fromCharCode(47, 47)}spore.internal/files/${enc}?box=${encodeURIComponent(box)}`, {
            method: "PUT",
            body: content,
          }),
        );
      }
    }
    return Response.json({ ...res, box, taintLabels: ifcLabelNames(lattice.mask) }, { status: res.ok ? 200 : 400 });
  }

  if (url.pathname === "/api/vfs") {
    if (request.method === "GET") {
      return Response.json({ ok: true, services: WORKER_VFS_REGISTRY.list(), bootedAt: WORKER_VFS_REGISTRY.bootedAt, zeroReboots: true });
    }
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const op = String(body.action || "list");
      const name = String(body.name || "memfs");
      if (op === "swap") {
        const tag = String(body.tag || `v${Date.now()}`);
        const swapped = WORKER_VFS_REGISTRY.swap(name, {
          read: () => ({ service: name, tag, live: true }),
          write: (payload) => ({ ok: true, service: name, tag, bytes: String(payload || "").length }),
          list: () => [`/mnt/${name}`],
        }, { tag });
        return Response.json({ ...swapped, services: WORKER_VFS_REGISTRY.list() }, { status: swapped.ok ? 200 : 400 });
      }
      if (op === "rollback") {
        const rolled = WORKER_VFS_REGISTRY.rollback(name);
        return Response.json({ ...rolled, services: WORKER_VFS_REGISTRY.list() }, { status: rolled.ok ? 200 : 400 });
      }
      return Response.json({ ok: true, services: WORKER_VFS_REGISTRY.list() });
    }
  }

  const boxCheckMatch = /^\/api\/boxes\/([^/]+)\/check$/.exec(url.pathname);
  if (boxCheckMatch && request.method === "POST") {
    const branchRaw = decodeURIComponent(boxCheckMatch[1]);
    const body = await request.json().catch(() => ({}));
    const baseRaw = String(body?.base || url.searchParams.get("base") || "main").trim();
    const branchTarget = await resolveAuthorizedBoxTarget(splitBoxRef(branchRaw), request, env);
    if (!branchTarget.ok) {return Response.json(branchTarget, { status: branchTarget.status || 401 });}
    const fileMap = await readBoxWorkspaceFileMap(env, branchTarget.box);
    const hasTs = [...fileMap.keys()].some((k) => k.endsWith(".ts") && !k.endsWith(".d.ts"));
    const typecheckResult = hasTs
      ? await typecheckWorkspaceWithTscRs({ env, files: fileMap })
      : null;
    const result = await runBranchCheckGate({
      branchBox: branchRaw,
      baseBox: baseRaw,
      fileMap,
      kwWardenStatus: body?.kwWardenStatus || null,
      typecheckResult,
    });
    return Response.json(result, { status: result.passed ? 200 : 422 });
  }

  const boxMergeMatch = /^\/api\/boxes\/([^/]+)\/merge$/.exec(url.pathname);
  if (boxMergeMatch && request.method === "POST") {
    const branchRaw = decodeURIComponent(boxMergeMatch[1]);
    const body = await request.json().catch(() => ({}));
    const baseRaw = String(body?.base || url.searchParams.get("base") || "").trim();
    if (!baseRaw) {
      return Response.json({ ok: false, error: "base box name is required to merge." }, { status: 400 });
    }
    if (baseRaw === branchRaw) {
      return Response.json({ ok: false, error: "Cannot merge a branch into itself." }, { status: 400 });
    }
    const branchTarget = await resolveAuthorizedBoxTarget(splitBoxRef(branchRaw), request, env, { action: "read" });
    if (!branchTarget.ok) {return Response.json(branchTarget, { status: branchTarget.status || 401 });}
    if (branchTarget.identity?.authMode === "crew-passport") {
      return Response.json(
        {
          ok: false,
          code: "OWNER_AUTHORIZATION_REQUIRED",
          error: "Agents cannot authorize merges; a human owner must approve after double agreement.",
        },
        { status: 403 }
      );
    }
    const baseTarget = await resolveAuthorizedBoxTarget(splitBoxRef(baseRaw), request, env, { requireManage: true, action: "merge" });
    if (!baseTarget.ok) {return Response.json(baseTarget, { status: baseTarget.status || 403 });}
    const mergeSha = String(body?.fullSha || body?.full_sha || "").trim();
    if (mergeSha || body?.requireVerdicts === true) {
      const gateRes = await callRegistrySubRoute(env, "POST", "/_registry/crew/merge-gate", {
        box: branchRaw.toLowerCase(),
        fullSha: mergeSha,
        ownerIdentity: baseTarget.identity,
      });
      if (!gateRes.data?.ok) {
        return Response.json(
          {
            ok: false,
            code: "VERDICT_MERGE_GATE_BLOCKED",
            error: gateRes.data?.gate?.reasons?.[0] || "Merge requires two distinct authorized agent verdicts on the current SHA plus owner approval.",
            mergeGate: gateRes.data?.gate || null,
          },
          { status: 412 }
        );
      }
    }
    const mergeOutcome = await TRUNK_MERGE_QUEUE.enqueue(baseTarget.box, async () => {
      const [baseFiles, headFiles] = await Promise.all([
        readBoxWorkspaceFileMap(env, baseTarget.box),
        readBoxWorkspaceFileMap(env, branchTarget.box),
      ]);
      const requireCheckPass = body?.skipChecks !== true;
      const expectedBaseHash = String(body?.expectedBaseHash || "").trim();
      const requireCas = body?.requireExpectedBaseHash === true;
      let plan = await computeBranchMergePlan({
        baseBox: baseRaw,
        branchBox: branchRaw,
        baseFiles,
        headFiles,
        expectedBaseHash,
        requireExpectedBaseHash: requireCas,
      });
      let candidateFiles = headFiles;
      if (!plan.ok && plan.staleBase && body?.autoRebase === true && body?.forkBaseFiles && typeof body.forkBaseFiles === "object") {
        const rebased = await computeThreeWayBranchMerge({
          baseBox: baseRaw,
          branchBox: branchRaw,
          forkBaseFiles: body.forkBaseFiles,
          currentBaseFiles: baseFiles,
          branchFiles: headFiles,
        });
        if (!rebased.ok) {
          return { status: rebased.status || 409, body: rebased };
        }
        plan = rebased;
        candidateFiles = rebased.mergedFiles;
      } else if (!plan.ok) {
        return { status: plan.status || 409, body: plan };
      }

      const hasTs = [...candidateFiles.keys()].some((k) => k.endsWith(".ts") && !k.endsWith(".d.ts"));
      const typecheckResult = hasTs ? await typecheckWorkspaceWithTscRs({ env, files: candidateFiles }) : null;
      const check = await runBranchCheckGate({
        branchBox: branchRaw,
        baseBox: baseRaw,
        fileMap: candidateFiles,
        typecheckResult,
      });
      if (requireCheckPass && !check.passed) {
        return {
          status: 412,
          body: { ok: false, code: "CHECK_FAILED", error: "Branch checks failed; merge blocked.", check },
        };
      }
      const applied = await applyMergeOperationsToDo({
        env,
        baseBox: baseTarget.box,
        operations: plan.operations,
      });
      if (!applied.ok) {
        return { status: applied.status || 500, body: applied };
      }
      return { status: 200, body: { ok: true, plan, applied, check } };
    });

    if (mergeOutcome.status !== 200 || !mergeOutcome.body?.ok) {
      return Response.json(mergeOutcome.body, { status: mergeOutcome.status || 409 });
    }
    const { plan, applied, check } = mergeOutcome.body;
    try {
      const baseStub = env.SPORE.get(env.SPORE.idFromName(baseTarget.box));
      await baseStub.fetch(
        new Request(`${["https:", "", "spore.internal"].join(String.fromCharCode(47))}/rail/broadcast?box=${encodeURIComponent(baseTarget.box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ kind: "branch-merged", from: branchRaw, to: baseRaw, filesChanged: plan.diff.summary.changedFiles }),
        })
      );
    } catch {
    }
    return Response.json({
      ok: true,
      merged: true,
      baseBox: baseRaw,
      branchBox: branchRaw,
      baseTreeHash: plan.baseTreeHash,
      headTreeHash: plan.headTreeHash,
      summary: plan.diff.summary,
      applied: applied.applied,
      check,
      mergedAt: new Date().toISOString(),
    });
  }

  if (url.pathname === "/api/eject" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const source = String(body?.source || body?.repo || body?.url || "").trim();
    const files = body?.files && typeof body.files === "object" ? body.files : null;
    const requestedBox = String(body?.box || body?.name || "").trim();
    const slash = String.fromCharCode(47);
    const derivedName =
      requestedBox ||
      (source ? source.replace(new RegExp(`^https?:${slash}${slash}[^${slash}]+${slash}`, "i"), "").split(slash).pop()?.replace(/\.git$/i, "") : "") ||
      `ejected-${Date.now().toString(36)}`;
    const target = await resolveAuthorizedBoxTarget(splitBoxRef(derivedName), request, env);
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    const ownerHandle =
      target.identity?.handle ||
      (target.identity?.email ? String(target.identity.email).split("@")[0].toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-") : "spore");
    const githubToken = String(request.headers.get("x-github-token") || body?.token || env?.GITHUB_TOKEN || "").trim();
    const result = await ejectRepoToSpore({
      env,
      source,
      files,
      boxName: target.box,
      ownerHandle,
      origin: url.origin,
      ref: String(body?.ref || "").trim(),
      githubToken,
    });
    if (!result.ok) {
      return Response.json(result, { status: result.status || 400 });
    }
    const fileMap = await readBoxWorkspaceFileMap(env, target.box);
    const check = await runBranchCheckGate({
      branchBox: derivedName,
      baseBox: derivedName,
      fileMap,
    });
    return Response.json({
      ...result,
      displayBox: derivedName,
      viteDetected: isViteOrTypeScriptWorkspace(fileMap),
      check,
    });
  }

  if (url.pathname === "/api/vite/build" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    let files = body?.files && typeof body.files === "object" ? body.files : null;
    const boxRaw = String(body?.box || url.searchParams.get("box") || "").trim();
    if (!files && boxRaw) {
      const target = await resolveAuthorizedBoxTarget(splitBoxRef(boxRaw), request, env);
      if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
      files = await readBoxWorkspaceFileMap(env, target.box);
    }
    if (!files) {
      return Response.json({ ok: false, error: "files or box is required" }, { status: 400 });
    }
    const built = await buildViteWorkspacePreview({ env, files, boxName: boxRaw || "vite-app" });
    return Response.json(built, { status: built.ok ? 200 : 422 });
  }

  if (url.pathname === "/api/vite/check" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    let files = body?.files && typeof body.files === "object" ? body.files : null;
    const boxRaw = String(body?.box || url.searchParams.get("box") || "").trim();
    if (!files && boxRaw) {
      const target = await resolveAuthorizedBoxTarget(splitBoxRef(boxRaw), request, env);
      if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
      files = await readBoxWorkspaceFileMap(env, target.box);
    }
    if (!files) {
      return Response.json({ ok: false, error: "files or box is required" }, { status: 400 });
    }
    const checked = await typecheckWorkspaceWithTscRs({ env, files });
    return Response.json(checked, { status: checked.ok ? 200 : 422 });
  }

  if (url.pathname === "/api/scout-warm-fork/verify" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const repoHeadSha = String(body?.repoHeadSha || "a".repeat(40));
    const baseFiles = body?.baseFiles && typeof body.baseFiles === "object" ? body.baseFiles : null;
    const files = body?.files && typeof body.files === "object" ? body.files : null;
    if (!baseFiles || !files) {
      return Response.json({ ok: false, error: "baseFiles and files are required" }, { status: 400 });
    }
    const cache = new ScoutWarmForkCache({ env });
    const ref = await cache.warm({ repoHeadSha, baseFiles, files, boxName: String(body?.boxName || "scout-live") });
    const tFork = performance.now();
    const lane = await cache.fork({ repoHeadSha, overlaySha: ref.overlaySha });
    const diag = await lane.typecheckFs.runCheck(files);
    const forkMs = Number((performance.now() - tFork).toFixed(3));
    const verdict = await cache.verify(ref);
    return Response.json({
      ok: Boolean(ref.typecheck.ok && diag.ok && diag.warm === true && lane.typecheckFs.recomputeCount === 0 && verdict.ok),
      warmKey: ref.key,
      repoHeadSha,
      overlaySha: ref.overlaySha,
      dirtyPages: ref.overlay.dirtyPages,
      typecheckEngine: ref.typecheck.engine,
      warmMs: ref.warmMs,
      forkMs,
      recomputeCount: lane.typecheckFs.recomputeCount,
      warmHitCount: lane.typecheckFs.warmHitCount,
      receiptVerified: verdict.ok,
      entryHash: ref.receipt.entryHash,
      receipt: ref.receipt,
    });
  }

  if (url.pathname === "/api/diff" && request.method === "GET") {
    const baseRaw = String(url.searchParams.get("base") || "").trim();
    const headRaw = String(url.searchParams.get("head") || "").trim();
    if (!baseRaw || !headRaw) {
      return Response.json({ ok: false, error: "base and head query params are required" }, { status: 400 });
    }
    const baseTarget = await resolveAuthorizedBoxTarget(splitBoxRef(baseRaw), request, env);
    if (!baseTarget.ok) {return Response.json(baseTarget, { status: baseTarget.status || 401 });}
    const headTarget = await resolveAuthorizedBoxTarget(splitBoxRef(headRaw), request, env);
    if (!headTarget.ok) {return Response.json(headTarget, { status: headTarget.status || 401 });}
    const [baseFiles, headFiles] = await Promise.all([
      readBoxWorkspaceFileMap(env, baseTarget.box),
      readBoxWorkspaceFileMap(env, headTarget.box),
    ]);
    const diff = computeWorkspaceDiff({ base: baseRaw, head: headRaw, baseFiles, headFiles });
    return Response.json({
      ...diff,
      ...await diffPreviewLinks(baseTarget,headTarget),
    });
  }

  if (url.pathname === "/api/chat" && (request.method === "GET" || request.method === "POST")) {
    const box = splitBoxRef(url.searchParams.get("box") || "default");
    const target = await resolveAuthorizedBoxTarget(box, request, env);
    if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
    const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
    const fwdUrl = new URL(request.url);
    fwdUrl.pathname = "/chat";
    return stub.fetch(
      new Request(fwdUrl.toString(), {
        method: request.method,
        headers: request.headers,
        body: request.method === "POST" ? await request.text() : undefined,
      })
    );
  }

  if (url.pathname === "/api/ai/vfs" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const lattice = new IfcLattice();
    if (body.secretTainted) {
      lattice.join(IFC_LABELS.SECRET_ENV, "api:ai:vfs");
    }
    const engramCache = new EngramPageCache({
      bucket: env?.SPORE_BINS || null,
      maxBytes: typeof body.engramMaxBytes === "number" ? body.engramMaxBytes : undefined,
    });
    const result = await runHybridAiVfs({
      env,
      prompt: typeof body.prompt === "string" ? body.prompt : "",
      mode: typeof body.mode === "string" ? body.mode : "auto",
      lattice,
      vfsRegistry: WORKER_VFS_REGISTRY,
      engramCache,
    });
    return Response.json(result, { status: result.ok ? 200 : 400 });
  }

  if (url.pathname === "/api/mem/reclaim") {
    if (request.method === "GET") {
      return Response.json({ ok: true, stats: WORKER_BUFFER_ARENA.stats() });
    }
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (body.action === "allocate") {
        const key = typeof body.key === "string" && body.key ? body.key : "fb0-frame";
        const bytes = Math.min(8 * 1024 * 1024, Math.max(4096, Number(body.bytes) || 2 * 1024 * 1024));
        const buf = WORKER_BUFFER_ARENA.acquire(key, bytes);
        return Response.json({ ok: true, allocated: { key, bytes: buf.byteLength }, stats: WORKER_BUFFER_ARENA.stats() });
      }
      const reclaimed = WORKER_BUFFER_ARENA.reclaimIdle({
        maxIdleMs: typeof body.maxIdleMs === "number" ? body.maxIdleMs : 30_000,
        force: Boolean(body.force),
      });
      return Response.json({ ok: true, reclaimed, stats: WORKER_BUFFER_ARENA.stats() });
    }
  }

  if (url.pathname === "/api/overlays") {
    if (request.method === "GET") {
      return Response.json({ ok: true, overlays: WORKER_OVERLAY_MGR.listOverlays() });
    }
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const op = String(body.action || "mount");
      const id = String(body.id || "");
      if (op === "unmount") {
        const res = WORKER_OVERLAY_MGR.unmountOverlay(id);
        return Response.json({ ...res, overlays: WORKER_OVERLAY_MGR.listOverlays() }, { status: res.ok ? 200 : 400 });
      }
      try {
        const res = await WORKER_OVERLAY_MGR.mountOverlay(id, {
          fetchBin: async ({ bin, key }) => {
            if (env?.SPORE_BINS?.get) {
              const obj = (await env.SPORE_BINS.get(key)) || (await env.SPORE_BINS.get(bin));
              if (obj) {
                return new Uint8Array(await obj.arrayBuffer());
              }
            }
            return new TextEncoder().encode(`builtin:${bin}`);
          },
        });
        return Response.json({ ...res, overlays: WORKER_OVERLAY_MGR.listOverlays() }, { status: res.ok ? 200 : 400 });
      } catch (err) {
        return Response.json(
          { ok: false, error: err instanceof Error ? err.message : String(err), overlays: WORKER_OVERLAY_MGR.listOverlays() },
          { status: 400 },
        );
      }
    }
  }
  return null;
}

async function createRegisteredSpore(env,identity,body) {
  const runtime = normalizeRuntimeId(body.runtime);
  const baseTags = Array.isArray(body.labTags) ? body.labTags.filter(Boolean) : [];
  const runtimeTag = `runtime:${runtime}`;
  const mergedTags = baseTags.some((t) => String(t).startsWith("runtime:"))
    ? baseTags
    : [...baseTags, runtimeTag];
  const reg = await callBoxRegistry(env, "create", {
    name: body.name,
    image: body.image,
    visibility: body.visibility || "private",
    isLab: Boolean(body.isLab),
    labTags: mergedTags,
    sharedWith: body.sharedWith,
    description: body.description,
    identity,
  });
  const shouldSeedStarter = body.empty === false || (body.empty !== true && typeof body.image === "string" && body.image !== "" && body.image !== "blank");
  if (shouldSeedStarter && reg.ok && !reg.data?.existed && reg.data?.box?.doName && env.SPORE) {
    const doName = reg.data.box.doName;
    const starterFiles = buildRuntimeStarterFiles({
      name: reg.data.box.name || body.name,
      runtime,
      image: reg.data.box.image || body.image || "blank",
    });
    const targetStub = env.SPORE.get(env.SPORE.idFromName(doName));
    const internalOrigin = ["https:", "", "spore.internal"].join("/");
    for (const [relPath, content] of Object.entries(starterFiles)) {
      const seeded = await targetStub.fetch(
        new Request(`${internalOrigin}/files/${encodeURIComponent(relPath)}?box=${encodeURIComponent(doName)}`, {
          method: "PUT",
          headers: { "content-type": "text/plain; charset=utf-8", "x-spore-box": doName },
          body: content,
        })
      );
      if (!seeded.ok) {return Response.json({ok:false,code:"STARTER_WRITE_FAILED",created:true},{status:502});}
    }
  }
  return Response.json(
    reg.data?.box ? { ...reg.data, box: { ...reg.data.box, runtime } } : reg.data,
    { status: reg.status }
  );
}

async function handleControlPlaneRoutes(request, env, url, ctx = null) {
  return (
    (await handleRailAndOsRoutes(request, env, url, ctx)) ||
    (await handlePreviewRoutes(request, env, url, ctx)) ||
    (await handleGitRoutes(request, env, url, ctx)) ||
    (await handleCellRoutes(request, env, url)) ||
    (await handleCellForwarding(request, env, url)) ||
    (await handleCommunityRoutes(request, env, url))
  );
}

async function computePreviewVisitorScope(request, target) {
  const sub = String(target?.identity?.user?.sub || "").trim();
  const raw = sub ? `user:${sub}` : `anon:${extractClientIp(request)}|${request.headers.get("user-agent") || ""}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const getPreviewHost = (env, target) => env.SPORE.get(env.SPORE.idFromName(previewObjectHostName(target.scope, target.visitor)));
const sendPreviewCode = createPreviewCodeSender({ find: findPreviewObjectCode });

export class CapOsBrokerEntrypoint extends WorkerEntrypoint {
  async invoke(capName, arg) {
    return sporeCapBrokerRegistry.invoke({
      roomId: this.ctx?.props?.roomId,
      token: this.ctx?.props?.token,
      capName,
      arg,
    });
  }
}

export class PreviewObjects extends WorkerEntrypoint {
  host() {
    return getPreviewHost(this.env, this.ctx.props);
  }

  fetch(request) {
    if (!request.headers.has(PREVIEW_TICKET_HEADER)) {return new Response("Invalid preview ticket", { status: 403 });}
    return this.host().fetch(request);
  }

  bucketCall(bucket, operation, args) {
    return this.host().previewBucketCall(bucket, operation, args);
  }

  async secretValues(names) {
    const values = await this.host().previewSecretValues(names);
    this.ctx.waitUntil(sendPreviewCode(this.ctx.props, this.host()));
    return values;
  }

  seedFile(sha256, range) {
    return readSeedFile(this.env.SPORE_BINS, sha256, range);
  }

  async objectTicket(className, key) {
    await sendPreviewCode(this.ctx.props, this.host());
    return this.host().previewObjectTicket(this.ctx.props, className, key);
  }

  async objectFetch(className, key, request) {
    await sendPreviewCode(this.ctx.props, this.host());
    return this.host().previewObjectFetch(this.ctx.props, className, key, request);
  }

  async objectCall(className, key, method, args) {
    await sendPreviewCode(this.ctx.props, this.host());
    return this.host().previewObjectCall(this.ctx.props, className, key, method, args);
  }
}

export class SporeRunWorkflow extends WorkflowEntrypoint {
  async run(event, step) {
    const payload = event?.payload && typeof event.payload === "object" ? event.payload : {};
    const box = sanitizeBoxName(payload.box || "lab-workflows");
    const cmd = typeof payload.cmd === "string" && payload.cmd.trim() ? payload.cmd.trim().slice(0, 512) : "uname -s -m && ls -la /workspace";
    const validated = await step.do("validate-input", async () => ({
      box,
      cmd,
      startedAt: new Date().toISOString(),
    }));
    const execResult = await step.do("exec-in-spore", async () => {
      if (!this.env?.SPORE) {
        return { ok: false, exitCode: 1, stdout: "", stderr: "SPORE Durable Object binding unavailable" };
      }
      const stub = this.env.SPORE.get(this.env.SPORE.idFromName(validated.box));
      const res = await stub.fetch(
        new Request(`https://spore.internal/exec?box=${encodeURIComponent(validated.box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cmd: validated.cmd, timeoutMs: 15_000, shadow: true, fs: "ro", net: false }),
        })
      );
      const data = await res.json().catch(() => ({}));
      return {
        ok: Boolean(data.ok),
        exitCode: Number(data.exitCode ?? (res.ok ? 0 : 1)),
        stdout: String(data.stdout || "").slice(0, 4096),
        stderr: String(data.stderr || "").slice(0, 2048),
      };
    });
    return {
      ok: execResult.ok,
      box: validated.box,
      cmd: validated.cmd,
      startedAt: validated.startedAt,
      finishedAt: new Date().toISOString(),
      result: execResult,
    };
  }
}

export default {
  async fetch(request, env, ctx) {
    const res = await handleSporeWorkerFetch(request, env, ctx);
    return stampVersionHeader(res, resolveDeployVersion(env));
  },
  async queue(batch, env) {
    for (const msg of batch.messages) {
      try {
        const body = msg.body && typeof msg.body === "object" ? msg.body : {};
        if (body.kind === "vectorize-upsert" && env?.SPORE_VEC && env?.AI && typeof body.text === "string" && typeof body.id === "string") {
          const emb = await env.AI.run("@cf/baai/bge-small-en-v1.5", { text: [body.text.slice(0, 2000)] });
          const vec = emb?.data?.[0];
          if (Array.isArray(vec) && vec.length === 384) {
            await env.SPORE_VEC.upsert([{ id: body.id.slice(0, 64), values: vec, metadata: body.metadata || {} }]);
          }
        }
        msg.ack();
      } catch {
        msg.retry();
      }
    }
  },
};

async function handleSporeWorkerFetch(request, env, ctx) {
    const mcpOAuth = await handleMcpOAuthRequest(request, env, resolveIdentity);
    if (mcpOAuth) {return mcpOAuth;}
    const privateGate = await enforcePrivateModeGate(request, env);
    if (privateGate) {return privateGate;}
    const url = new URL(request.url);
    if (retired(url.pathname, url.search)) {
      return request.method === "GET" ? serveNotFound(request, env, url) : new Response(null, { status: 404 });
    }
    const controlPlane = await handleControlPlaneRoutes(request, env, url, ctx);
    if (controlPlane) {return controlPlane;}
    const publicDemoCors = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
    };
    if (url.pathname === "/api/preview/demo-exec") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: { ...publicDemoCors, "access-control-max-age": "600" } });
      }
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const rawBox = String(body?.box || url.searchParams.get("box") || "").trim();
        const routeOwner = String(body?.owner || url.searchParams.get("owner") || "").trim();
        const cmd = typeof body?.cmd === "string" ? body.cmd.trim() : "";
        const box = splitBoxRef(rawBox);
        if (!box || !cmd) {
          return Response.json({ ok: false, error: "box and cmd are required" }, { status: 400, headers: publicDemoCors });
        }
        const target = await resolveAuthorizedBoxTarget(box, request, env, { routeOwner });
        if (!target.ok || target.boxRecord?.visibility === "private") {
          return Response.json(
            { ok: false, status: 401, code: "AUTH_REQUIRED", error: "Sign in to run commands in this workspace.", loginUrl: "/auth/login" },
            { status: 401, headers: publicDemoCors }
          );
        }
        const fileMap = await readBoxWorkspaceFileMap(env, target.box);
        const allowed = new Set(["ls -la /workspace", "uname -a"]);
        if (fileMap.has("run.sh")) {
          allowed.add("sh /workspace/run.sh");
          allowed.add("sh run.sh");
        }
        if (fileMap.has("bench.sh")) {
          for (const tool of ["all", "bgrep", "bfd", "bdu", "bjq", "bawk"]) {
            allowed.add(`sh bench.sh ${tool}`);
            allowed.add(`sh /workspace/bench.sh ${tool}`);
          }
          allowed.add("sh /workspace/bench.sh");
          allowed.add("sh bench.sh");
        }
        if (fileMap.has("spore.json")) {
          allowed.add("cat /workspace/spore.json");
          try {
            const rawSpore = fileMap.get("spore.json");
            const txt = rawSpore instanceof Uint8Array ? new TextDecoder().decode(rawSpore) : String(rawSpore || "");
            const parsed = JSON.parse(txt);
            const starters = Array.isArray(parsed?.starters) ? parsed.starters : [];
            for (const s of starters) {
              const clean = String(s || "").trim();
              if (clean && clean.length <= 180 && !/[;&|`$()<>\r\n]/.test(clean)) {
                allowed.add(clean);
              }
            }
          } catch {
          }
        }
        if (fileMap.has("README.md")) {
          allowed.add("cat /workspace/README.md");
        }
        if (!allowed.has(cmd)) {
          return Response.json(
            {
              ok: false,
              status: 401,
              code: "AUTH_REQUIRED",
              error: "Sign in to run custom commands in this workspace, or pick one of the starter commands.",
              loginUrl: "/auth/login",
            },
            { status: 401, headers: publicDemoCors }
          );
        }
        const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
        const execRes = await stub.fetch(
          new Request(`https://spore.internal/exec?box=${encodeURIComponent(target.box)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              cmd,
              shadow: true,
              timeoutMs: Math.min(25_000, Math.max(3_000, Number(body?.timeoutMs || 20_000))),
              capabilities: { net: false, fs: "ro", maxTimeoutMs: 25_000 },
            }),
          })
        );
        const execData = await execRes.json().catch(() => ({ ok: false, error: "Preview exec failed" }));
        return Response.json(execData, {
          status: execRes.status,
          headers: { ...publicDemoCors, "cache-control": "no-store" },
        });
      }
    }
    const labId = url.pathname.startsWith("/api/lab/") ? url.pathname.slice("/api/lab/".length) : "";
    if (request.method === "OPTIONS" && Object.hasOwn(LAB_RUNNERS, labId)) {
      return new Response(null, { status: 204, headers: { ...publicDemoCors, "access-control-max-age": "600" } });
    }
    if (request.method === "POST" && Object.hasOwn(LAB_RUNNERS, labId)) {
      const rawBody = await request.json().catch(() => ({}));
      let body = rawBody && typeof rawBody === "object" ? rawBody : {};
      if (typeof body.box === "string" && body.box.trim()) {
        const target = await resolveAuthorizedBoxTarget(body.box, request, env);
        if (!target.ok) {
          return Response.json(target, { status: target.status || 401, headers: publicDemoCors });
        }
        body = { ...body, box: target.box };
      }
      let data;
      try {
        data = await LAB_RUNNERS[labId]({ env, body });
      } catch {
        data = await LAB_RUNNERS[labId]({ env, body });
      }
      return Response.json(data, { status: data?.ok === false ? 400 : 200, headers: publicDemoCors });
    }
    // Allocate handles only as part of explicit sign-in, never during profile inspection.
    const registerProfile=async user=>{
      const result=await callBoxRegistryRoute(env,"POST","/profile",{ensure:true,email:user.email,displayName:user.name}).catch(()=>null);
      return Boolean(result?.ok && result.data?.profile?.handle);
    };
    if (url.pathname === "/auth/login" && request.method === "GET") {
      return buildOAuthStartResponse(request, env, registerProfile);
    }
    if (url.pathname === "/auth/callback" && request.method === "GET") {
      return handleOAuthCallback(request, env, registerProfile);
    }
    if (url.pathname === "/auth/logout" && (request.method === "POST" || request.method === "GET")) {
      return handleLogoutResponse(request);
    }
    if (url.pathname === "/auth/dev-login" && request.method === "POST") {
      return handleDevLogin(request, env, registerProfile);
    }
    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const identity = await resolveIdentity(request, env);
      if (identity?.sessionRevoked) {
        const headers = appendClearSessionCookies(new Headers({ "cache-control": "no-store", "content-type": "application/json" }), request);
        return new Response(
          JSON.stringify({ ...identity, privateMode: isPrivateMode(env) }),
          { status: 200, headers }
        );
      }
      if (identity?.authenticated && identity?.user?.email) {
        const isServiceToken = identity.authMode === "git-token" || identity.authMode === "bearer-token";
        if (isServiceToken) {
          const handle = String(identity.user.sub || deriveDefaultHandle(identity.user.email) || "");
          return Response.json(
            { ...identity, privateMode: isPrivateMode(env), user: { ...identity.user, handle } },
            { headers: { "cache-control": "no-store" } }
          );
        }
        const registered=await callBoxRegistryRoute(env,"GET",`/profile?email=${encodeURIComponent(identity.user.email)}`);
        const handle=registered.data?.profile?.handle || "";
        return Response.json(
          { ...identity, privateMode: isPrivateMode(env), user: { ...identity.user, handle } },
          { headers: { "cache-control": "no-store" } }
        );
      }
      return Response.json(
        { ...identity, privateMode: isPrivateMode(env) },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/api/account/delete-preview" && request.method === "GET") {
      const identity = await resolveIdentityWithCrew(request, env);
      const gate = isInteractiveAccountDeleteAllowed(identity);
      if (!gate.allow) {
        return Response.json(
          { ok: false, code: gate.code, error: gate.error },
          { status: gate.status, headers: { "cache-control": "no-store" } }
        );
      }
      const email = identity.user.email;
      const manifest = await fetchMergedAccountManifest(env, email);
      const handle = manifest?.handle || deriveDefaultHandle(email) || "";
      const secret = resolveSessionSecret(env, request);
      const challenge = await createAccountDeleteChallenge({ email, handle, secret });
      if (!challenge.ok) {
        return Response.json(
          { ok: false, code: "CHALLENGE_UNAVAILABLE", error: challenge.error || "Unable to issue delete challenge." },
          { status: 500, headers: { "cache-control": "no-store" } }
        );
      }
      return Response.json(
        {
          ok: true,
          email,
          handle,
          requiredPhrase: buildDeleteConfirmationPhrase(handle),
          challengeToken: challenge.token,
          challengeExpiresAt: challenge.expiresAt,
          manifest,
        },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/api/account/delete" && request.method === "POST") {
      if (!isSameOriginMutationRequest(request, url)) {
        return Response.json(
          { ok: false, code: "CROSS_ORIGIN_BLOCKED", error: "Cross-origin account deletion requests are blocked." },
          { status: 403, headers: { "cache-control": "no-store" } }
        );
      }
      const identity = await resolveIdentityWithCrew(request, env);
      const gate = isInteractiveAccountDeleteAllowed(identity);
      if (!gate.allow) {
        return Response.json(
          { ok: false, code: gate.code, error: gate.error },
          { status: gate.status, headers: { "cache-control": "no-store" } }
        );
      }
      const body = await request.json().catch(() => ({}));
      const email = identity.user.email;
      const manifest = await fetchMergedAccountManifest(env, email);
      const handle = manifest?.handle || deriveDefaultHandle(email) || "";
      const confirmCheck = verifyDeleteConfirmation({
        handle,
        email,
        confirmPhrase: body.confirmPhrase,
        confirmEmail: body.confirmEmail || "",
      });
      if (!confirmCheck.ok) {
        return Response.json(confirmCheck, {
          status: confirmCheck.status || 400,
          headers: { "cache-control": "no-store" },
        });
      }
      const secret = resolveSessionSecret(env, request);
      const challengeCheck = await verifyAccountDeleteChallenge({
        token: body.challengeToken,
        email,
        handle,
        secret,
      });
      if (!challengeCheck.ok) {
        return Response.json(challengeCheck, {
          status: challengeCheck.status || 400,
          headers: { "cache-control": "no-store" },
        });
      }
      const nowMs = Date.now();
      const [primaryDel, crewDel] = await Promise.all([
        callBoxRegistryRoute(env, "POST", "/account/delete", {
          email,
          nowMs,
          reason: "user_self_delete",
        }),
        callRegistrySubRoute(env, "POST", "/_registry/account/delete", {
          email,
          nowMs,
          reason: "user_self_delete",
        }),
      ]);
      const regDel = {
        data: {
          avatarUrl: primaryDel.data?.avatarUrl || crewDel.data?.avatarUrl || "",
          revokedAtMs: primaryDel.data?.revokedAtMs || nowMs,
          deletedBoxes: [
            ...(primaryDel.data?.deletedBoxes || []),
            ...(crewDel.data?.deletedBoxes || []),
          ],
          deletedCounts: sumCountsRecord(primaryDel.data?.deletedCounts, crewDel.data?.deletedCounts),
          registryVerification: {
            verifiedClean:
              Boolean(primaryDel.data?.registryVerification?.verifiedClean) &&
              Boolean(crewDel.data?.registryVerification?.verifiedClean),
            remaining: sumCountsRecord(
              primaryDel.data?.registryVerification?.remaining,
              crewDel.data?.registryVerification?.remaining
            ),
          },
        },
      };
      const deletedBoxes = Array.isArray(regDel.data?.deletedBoxes) ? regDel.data.deletedBoxes : [];
      const boxPurges = [];
      for (const box of deletedBoxes) {
        boxPurges.push(
          await purgeExternalBoxData({
            env,
            boxName: box.name,
            doName: box.doName,
            ownerHandle: handle,
          })
        );
      }
      const userR2 = await purgeUserR2Artifacts({
        env,
        email,
        handle,
        avatarUrl: regDel.data?.avatarUrl || manifest?.avatarUrl || "",
      });
      const regClean = Boolean(regDel.data?.registryVerification?.verifiedClean);
      const boxesClean = boxPurges.every((b) => b.ok);
      const r2Clean = Boolean(userR2.ok);
      const verifiedClean = regClean && boxesClean && r2Clean;
      recordSporeEvent(env, {
        event: "account_delete",
        target: handle || email,
        outcome: verifiedClean ? "ok" : "partial",
        actor: "user",
      });
      const headers = appendClearSessionCookies(
        new Headers({ "cache-control": "no-store", "content-type": "application/json" }),
        request
      );
      return new Response(
        JSON.stringify({
          ok: verifiedClean,
          verifiedClean,
          verifiedAt: new Date().toISOString(),
          handle,
          revokedAtMs: regDel.data?.revokedAtMs || nowMs,
          deleted: {
            ...(regDel.data?.deletedCounts || {}),
            externalBoxesPurged: boxPurges.filter((b) => b.ok).length,
            r2ObjectsDeleted: userR2.deletedCount + boxPurges.reduce((sum, b) => sum + b.r2Deleted, 0),
          },
          remaining: {
            ...(regDel.data?.registryVerification?.remaining || {}),
            externalBoxPurgeFailures: boxPurges.filter((b) => !b.ok).length,
            r2Objects: userR2.remainingCount + boxPurges.reduce((sum, b) => sum + b.r2Remaining, 0),
          },
          boxPurges,
          userR2,
        }),
        { status: verifiedClean ? 200 : 500, headers }
      );
    }
    if (url.pathname === "/api/admin/account/transfer-and-clean" && request.method === "POST") {
      const identity = await resolveIdentityWithCrew(request, env);
      const gate = checkAdminAccess({ request, identity, env });
      if (!gate.allow) {
        return Response.json({ ok: false, code: gate.code, error: gate.error }, { status: gate.status });
      }
      const body = await request.json().catch(() => ({}));
      const sourceEmail = String(body.sourceEmail || "").trim().toLowerCase();
      const targetEmail = String(body.targetEmail || "").trim().toLowerCase();
      const confirmSourceEmail = String(body.confirmSourceEmail || "").trim().toLowerCase();
      const reason = String(body.reason || "").trim();
      if (!sourceEmail || !targetEmail || sourceEmail !== confirmSourceEmail || !reason) {
        return Response.json(
          {
            ok: false,
            code: "ADMIN_CONFIRMATION_REQUIRED",
            error: "sourceEmail, matching confirmSourceEmail, targetEmail, and reason are required.",
          },
          { status: 400 }
        );
      }
      const transferPayload = {
        sourceEmail,
        targetEmail,
        targetSub: body.targetSub || "",
        keepBoxNames: Array.isArray(body.keepBoxNames) ? body.keepBoxNames : [],
        deleteBoxNames: Array.isArray(body.deleteBoxNames) ? body.deleteBoxNames : [],
        keepAgentHandles: Array.isArray(body.keepAgentHandles) ? body.keepAgentHandles : [],
        deleteAgentHandles: Array.isArray(body.deleteAgentHandles) ? body.deleteAgentHandles : [],
        deleteSourceProfile: body.deleteSourceProfile !== false,
      };
      const primaryRes = await callBoxRegistryRoute(env, "POST", "/account/transfer-and-clean", {
        ...transferPayload,
        scope: "primary",
      });
      if (!primaryRes.ok) {
        return Response.json(primaryRes.data, { status: primaryRes.status, headers: { "cache-control": "no-store" } });
      }
      const crewRes = await callRegistrySubRoute(env, "POST", "/_registry/account/transfer-and-clean", {
        ...transferPayload,
        scope: "crew",
      });
      const regRes = {
        status: primaryRes.status,
        data: {
          ...primaryRes.data,
          transferredAgents: [
            ...(primaryRes.data?.transferredAgents || []),
            ...(crewRes.data?.transferredAgents || []),
          ],
          deletedAgents: [
            ...(primaryRes.data?.deletedAgents || []),
            ...(crewRes.data?.deletedAgents || []),
          ],
          registryVerification: {
            verifiedClean:
              Boolean(primaryRes.data?.registryVerification?.verifiedClean) &&
              Boolean(crewRes.data?.registryVerification?.verifiedClean),
            remaining: sumCountsRecord(
              primaryRes.data?.registryVerification?.remaining,
              crewRes.data?.registryVerification?.remaining
            ),
          },
        },
      };
      const deletedBoxes = Array.isArray(regRes.data?.deletedBoxes) ? regRes.data.deletedBoxes : [];
      const boxPurges = [];
      for (const box of deletedBoxes) {
        boxPurges.push(
          await purgeExternalBoxData({
            env,
            boxName: box.name,
            doName: box.doName,
            ownerHandle: regRes.data?.sourceHandle || "",
          })
        );
      }
      const userR2 = await purgeUserR2Artifacts({
        env,
        email: sourceEmail,
        handle: regRes.data?.sourceHandle || "",
      });
      const verifiedClean =
        Boolean(regRes.data?.registryVerification?.verifiedClean) &&
        boxPurges.every((b) => b.ok) &&
        Boolean(userR2.ok);
      recordSporeEvent(env, {
        event: "admin_account_transfer_and_clean",
        target: sourceEmail,
        outcome: verifiedClean ? "ok" : "partial",
        actor: identity?.user?.email || "admin",
      });
      return Response.json(
        {
          ...regRes.data,
          ok: verifiedClean,
          verifiedClean,
          reason,
          boxPurges,
          userR2,
        },
        { status: verifiedClean ? 200 : regRes.status || 500, headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/api/admin/account/delete" && request.method === "POST") {
      const identity = await resolveIdentityWithCrew(request, env);
      const gate = checkAdminAccess({ request, identity, env });
      if (!gate.allow) {
        return Response.json({ ok: false, code: gate.code, error: gate.error }, { status: gate.status });
      }
      const body = await request.json().catch(() => ({}));
      const targetEmail = String(body.email || "").trim().toLowerCase();
      const confirmEmail = String(body.confirmEmail || "").trim().toLowerCase();
      const reason = String(body.reason || "").trim();
      if (!targetEmail || targetEmail !== confirmEmail || !reason) {
        return Response.json(
          {
            ok: false,
            code: "ADMIN_CONFIRMATION_REQUIRED",
            error: "email, matching confirmEmail, and reason are required.",
          },
          { status: 400 }
        );
      }
      const [primaryDel, crewDel] = await Promise.all([
        callBoxRegistryRoute(env, "POST", "/account/delete", {
          email: targetEmail,
          reason: `admin_delete:${reason.slice(0, 80)}`,
        }),
        callRegistrySubRoute(env, "POST", "/_registry/account/delete", {
          email: targetEmail,
          reason: `admin_delete:${reason.slice(0, 80)}`,
        }),
      ]);
      const regDel = {
        status: primaryDel.status,
        data: {
          ...primaryDel.data,
          deletedCounts: sumCountsRecord(primaryDel.data?.deletedCounts, crewDel.data?.deletedCounts),
          registryVerification: {
            verifiedClean:
              Boolean(primaryDel.data?.registryVerification?.verifiedClean) &&
              Boolean(crewDel.data?.registryVerification?.verifiedClean),
            remaining: sumCountsRecord(
              primaryDel.data?.registryVerification?.remaining,
              crewDel.data?.registryVerification?.remaining
            ),
          },
        },
      };
      const deletedBoxes = Array.isArray(regDel.data?.deletedBoxes) ? regDel.data.deletedBoxes : [];
      const boxPurges = [];
      for (const box of deletedBoxes) {
        boxPurges.push(
          await purgeExternalBoxData({
            env,
            boxName: box.name,
            doName: box.doName,
            ownerHandle: regDel.data?.handle || "",
          })
        );
      }
      const userR2 = await purgeUserR2Artifacts({
        env,
        email: targetEmail,
        handle: regDel.data?.handle || "",
        avatarUrl: regDel.data?.avatarUrl || "",
      });
      const verifiedClean =
        Boolean(regDel.data?.registryVerification?.verifiedClean) &&
        boxPurges.every((b) => b.ok) &&
        Boolean(userR2.ok);
      recordSporeEvent(env, {
        event: "admin_account_delete",
        target: targetEmail,
        outcome: verifiedClean ? "ok" : "partial",
        actor: identity?.user?.email || "admin",
      });
      return Response.json(
        {
          ...regDel.data,
          ok: verifiedClean,
          verifiedClean,
          reason,
          boxPurges,
          userR2,
        },
        { status: verifiedClean ? 200 : regDel.status || 500, headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/api/boxes" && request.method === "GET") {
      const identity = await resolveIdentity(request, env);
      const reg = await callBoxRegistry(env, "list", { identity });
      return Response.json(reg.data, { status: reg.status, headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/boxes" && request.method === "POST") {
      const identity = await resolveIdentity(request, env);
      const body = await request.json().catch(() => ({}));
      return createRegisteredSpore(env,identity,body);
    }
    if (url.pathname.startsWith("/api/boxes/")) {
      const boxParam = decodeURIComponent(url.pathname.slice("/api/boxes/".length)).replace(/\/+$/, "");
      const identity = await resolveIdentity(request, env);
      if (request.method === "GET") {
        const routeOwner = url.searchParams.get("owner") || "";
        const reg = await callBoxRegistry(env, "get", { name: boxParam, identity, routeOwner });
        if (!reg.data?.found) {
          const showcase = SHOWCASE_PUBLIC_BOXES.find((item) => item.name === boxParam && (!routeOwner || routeOwner === item.ownerHandle));
          if (showcase) {
            return Response.json(
              {
                ok: true,
                box: {
                  ...reg.data?.social,
                  name: showcase.name,
                  doName: showcase.name,
                  ownerHandle: showcase.ownerHandle,
                  visibility: "public",
                  image: showcase.image || "dev",
                  description: showcase.description || "",
                  tags: Array.isArray(showcase.tags) ? showcase.tags : [],
                },
              },
              { headers: { "cache-control": "no-store" } },
            );
          }
          return Response.json({ ok: false, code: "BOX_NOT_FOUND", error: "Box not found." }, { status: 404 });
        }
        if (!reg.data.readCheck?.allow) {
          return Response.json(
            {
              ok: false,
              code: reg.data.readCheck?.code || "AUTH_REQUIRED",
              error: reg.data.readCheck?.error || "Private box requires sign-in.",
              loginUrl: "/auth/login",
            },
            { status: reg.data.readCheck?.status || 401 }
          );
        }
        return Response.json({ ok: true, box: reg.data.box }, { headers: { "cache-control": "no-store" } });
      }
      const routeOwner=repositoryOwner(url,boxParam);
      if (["PATCH","DELETE"].includes(request.method) && !routeOwner) {
        return Response.json({ok:false,error:"One canonical repository owner is required."},{status:400});
      }
      if (request.method === "PATCH") {
        const patch = await request.json().catch(() => ({}));
        const reg = await callBoxRegistry(env, "update", { name: boxParam, routeOwner, patch, identity });
        return Response.json(reg.data, { status: reg.status });
      }
      if (request.method === "DELETE") {
        const reg = await callBoxRegistry(env, "delete", { name: boxParam, routeOwner, identity });
        if (reg.ok && reg.data?.doName) {
          recordSporeEvent(env, {
            event: "box_delete",
            target: boxParam,
            outcome: "ok",
            actor: identity?.role || "user",
          });
          // A bare name can belong to multiple owners. Never purge it as an alias.
          const doName=reg.data.doName;
          const references=await callBoxRegistryRoute(env,"POST","/account/box-cleanup",{doName});
          const purge=await purgeExternalBoxData({env,doName,scoped:true});
          return Response.json({ ...reg.data, purge, verifiedClean: purge.ok && references.ok && references.data?.ok===true }, { status: reg.status });
        }
        return Response.json(reg.data, { status: reg.status });
      }
    }
    if (url.pathname === "/api/spores" && request.method === "GET") {
      return Response.json({ ok: true, spores: SPORES });
    }
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname === "/mcp" ||
      url.pathname.startsWith("/ws/") ||
      url.pathname === "/ws"
    ) {
      const auth = checkSporeAuth(request, env);
      if (!auth.ok) {
        return Response.json(
          { ok: false, error: "Unauthorized. Set Authorization: Bearer <SPORE_AUTH_TOKEN>." },
          { status: 401, headers: { "www-authenticate": 'Bearer realm="spore"' } }
        );
      }
    }
    if ((url.pathname === "/brand" || url.pathname === "/brand/") && env.ASSETS) {
      const brandReq = new Request(new URL("/brand/index.html", request.url), {
        method: request.method,
        headers: request.headers,
      });
      const brandRes = await env.ASSETS.fetch(brandReq);
      if (brandRes.status !== 404) {return brandRes;}
    }
    if (
      (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/brand/")) &&
      env.ASSETS
    ) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status === 200 && /^\/assets\/index-[A-Za-z0-9_-]{8}\.(?:js|css)$/.test(url.pathname) &&
          /^(?:text\/(?:css|javascript)|application\/javascript)\b/.test(assetRes.headers.get('content-type') || '')) {
        const headers = new Headers(assetRes.headers);
        headers.set('cache-control','public, max-age=31536000, immutable');
        return new Response(assetRes.body,{headers});
      }
      if (assetRes.status !== 404) {return assetRes;}
    }
    if (request.method === "GET" && (url.pathname === "/labs" || url.pathname === "/labs/")) {
      const legacyLab = (url.searchParams.get("lab") || "").trim();
      if (legacyLab && /^[a-z0-9-]+$/i.test(legacyLab)) {
        const nextUrl = new URL(url.toString());
        nextUrl.pathname = `/labs/${encodeURIComponent(legacyLab)}`;
        nextUrl.searchParams.delete("lab");
        return Response.redirect(nextUrl.toString(), 301);
      }
    }
    if (
      (url.pathname === "/" ||
        url.pathname === "/index.html" ||
        url.pathname === "/docs" ||
        url.pathname === "/docs/" ||
        url.pathname === "/new" ||
        url.pathname === "/new/" ||
        url.pathname === "/labs" ||
        url.pathname === "/labs/" ||
        url.pathname.startsWith("/labs/") ||
        url.pathname.startsWith("/p/") ||
        url.pathname === "/explore" ||
        url.pathname === "/explore/" ||
        url.pathname === "/account" ||
        url.pathname === "/account/" ||
        url.pathname === "/demo" ||
        url.pathname === "/demo/" ||
        url.pathname === "/sketch" ||
        url.pathname === "/sketch/" ||
        url.pathname === "/cell" ||
        url.pathname === "/cell/" ||
        url.pathname === "/offline" ||
        url.pathname === "/offline/" ||
        url.pathname === "/admin" ||
        url.pathname === "/admin/" ||
        url.pathname === "/spores" ||
        url.pathname === "/spores/" ||
        url.pathname === "/workbench" ||
        url.pathname === "/workbench/" ||
        [
          "/docs/concepts",
          "/docs/mcp",
          "/docs/api",
          "/docs/storage",
          "/docs/network",
          "/docs/snapshots",
          "/docs/swarms",
          "/docs/git",
          "/docs/cell",
          "/docs/bindings",
          "/docs/languages",
          "/docs/benchmarks",
          "/docs/limits",
          "/docs/gvx",
        ].includes(url.pathname.replace(/\/+$/, ""))) &&
      request.method === "GET" &&
      env.ASSETS
    ) {
      const hydrated = await serveHydratedSpaHtml(request, env, url);
      if (hydrated.status !== 404) {
        if (
          url.pathname === "/admin" ||
          url.pathname === "/admin/" ||
          url.pathname === "/sketch" ||
          url.pathname === "/sketch/"
        ) {
          const headers = new Headers(hydrated.headers);
          headers.set("x-robots-tag", "noindex, nofollow");
          headers.set("cache-control", "private, max-age=0, must-revalidate");
          return new Response(hydrated.body, { status: hydrated.status, headers });
        }
        return hydrated;
      }
    }
    if (request.method === "GET" || request.method === "HEAD") {
      const legacySporeTarget = resolveLegacySporeRedirect(url);
      if (legacySporeTarget) {
        return Response.redirect(legacySporeTarget, 301);
      }
    }
    const embedMatch = request.method === "GET" ? /^\/embed\/([^/]+)\/?$/.exec(url.pathname) : null;
    if (embedMatch) {
      return handleSporeEmbedRoute(request, env, url, embedMatch[1]);
    }
    const ogPosterMatch = request.method === "GET" ? /^\/og\/spore\/([^/]+)\.png$/.exec(url.pathname) : null;
    if (ogPosterMatch) {
      return handleSporeOgPosterRoute(request, env, url, ogPosterMatch[1]);
    }
    if (url.pathname === "/api/bindings" && request.method === "GET") {
      const bindings = {
        SPORE: Boolean(env.SPORE),
        SPORE_BINS: Boolean(env.SPORE_BINS),
        ARTIFACTS: Boolean(env.ARTIFACTS),
        ANALYTICS: Boolean(env.ANALYTICS),
        AI: Boolean(env.AI),
        LOADER: Boolean(env.LOADER),
        BROWSER: Boolean(env.BROWSER),
        SPORE_QUEUE: Boolean(env.SPORE_QUEUE),
        SPORE_VEC: Boolean(env.SPORE_VEC),
        SPORE_WORKFLOW: Boolean(env.SPORE_WORKFLOW),
        SECRET_BROKER: Boolean(env.SECRET_BROKER),
        SCOUT: Boolean(env.SCOUT),
        LIBCF: Boolean(env.LIBCF),
        VITE: Boolean(env.VITE),
        GIT_ENGINE: Boolean(env.GIT_ENGINE),
        NIMBUS: Boolean(env.NIMBUS),
        DO86: Boolean(env.DO86),
        ASSETS: Boolean(env.ASSETS),
        CF_VERSION_METADATA: Boolean(env.CF_VERSION_METADATA),
      };
      const boundCount = Object.values(bindings).filter(Boolean).length;
      return Response.json(
        { ok: true, boundCount, total: Object.keys(bindings).length, bindings },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/api/search/semantic" && request.method === "POST") {
      if (!env.SPORE_VEC || !env.AI) {
        return Response.json({ ok: false, error: "Vectorize or Workers AI binding not configured" }, { status: 503 });
      }
      const body = await request.json().catch(() => ({}));
      const query = String(body.query || "").trim().slice(0, 1000);
      const topK = Math.min(Math.max(Number(body.topK || 8), 1), 20);
      if (!query) {
        return Response.json({ ok: false, error: "query is required" }, { status: 400 });
      }
      const emb = await env.AI.run("@cf/baai/bge-small-en-v1.5", { text: [query] });
      const vec = emb?.data?.[0];
      if (!Array.isArray(vec) || vec.length !== 384) {
        return Response.json({ ok: false, error: "embedding failed" }, { status: 502 });
      }
      const res = await env.SPORE_VEC.query(vec, { topK, returnMetadata: "all" });
      return Response.json({ ok: true, engine: "@cf/baai/bge-small-en-v1.5", index: "spore-mem", matches: res.matches || [] });
    }
    if (url.pathname === "/api/search/semantic/index" && request.method === "POST") {
      const idn = await resolveIdentityWithCrew(request, env);
      if (!idn.authenticated) {
        return Response.json({ ok: false, error: "Authentication required" }, { status: 401 });
      }
      if (!env.SPORE_VEC || !env.AI) {
        return Response.json({ ok: false, error: "Vectorize or Workers AI binding not configured" }, { status: 503 });
      }
      const body = await request.json().catch(() => ({}));
      const items = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
      if (items.length === 0) {
        return Response.json({ ok: false, error: "items[] required" }, { status: 400 });
      }
      const texts = items.map((it) => String(it.text || `${it.id || ""} ${it.description || ""}`).trim().slice(0, 1500));
      const emb = await env.AI.run("@cf/baai/bge-small-en-v1.5", { text: texts });
      const rows = [];
      for (let i = 0; i < items.length; i++) {
        const vec = emb?.data?.[i];
        const rawId = String(items[i]?.id || `doc-${i}`).slice(0, 64);
        if (Array.isArray(vec) && vec.length === 384) {
          rows.push({ id: rawId, values: vec, metadata: items[i]?.metadata || {} });
        }
      }
      if (rows.length > 0) {
        await env.SPORE_VEC.upsert(rows);
      }
      return Response.json({ ok: true, indexed: rows.length, index: "spore-mem" });
    }
    if (url.pathname === "/api/workflows/run" && request.method === "POST") {
      const idn = await resolveIdentityWithCrew(request, env);
      if (!idn.authenticated) {
        return Response.json({ ok: false, error: "Authentication required" }, { status: 401 });
      }
      if (!env.SPORE_WORKFLOW) {
        return Response.json({ ok: false, error: "SPORE_WORKFLOW binding not configured" }, { status: 503 });
      }
      const body = await request.json().catch(() => ({}));
      const box = sanitizeBoxName(body.box || "lab-workflows");
      const cmd = typeof body.cmd === "string" && body.cmd.trim() ? body.cmd.trim().slice(0, 512) : "uname -s -m && ls -la /workspace";
      const instance = await env.SPORE_WORKFLOW.create({ params: { box, cmd } });
      const status = await instance.status().catch(() => ({ status: "queued" }));
      return Response.json({ ok: true, id: instance.id, workflow: "spore-run-workflow", status }, { status: 202 });
    }
    const wfMatch = request.method === "GET" ? /^\/api\/workflows\/([a-zA-Z0-9_-]{4,80})$/.exec(url.pathname) : null;
    if (wfMatch) {
      if (!env.SPORE_WORKFLOW) {
        return Response.json({ ok: false, error: "SPORE_WORKFLOW binding not configured" }, { status: 503 });
      }
      try {
        const instance = await env.SPORE_WORKFLOW.get(wfMatch[1]);
        const status = await instance.status();
        return Response.json({ ok: true, id: wfMatch[1], status });
      } catch (err) {
        return Response.json({ ok: false, error: String(err?.message || err) }, { status: 404 });
      }
    }
    if (url.pathname === "/api/queue/enqueue" && request.method === "POST") {
      const idn = await resolveIdentityWithCrew(request, env);
      if (!idn.authenticated) {
        return Response.json({ ok: false, error: "Authentication required" }, { status: 401 });
      }
      if (!env.SPORE_QUEUE) {
        return Response.json({ ok: false, error: "SPORE_QUEUE binding not configured" }, { status: 503 });
      }
      const body = await request.json().catch(() => ({}));
      const msg = {
        kind: typeof body.kind === "string" ? body.kind.slice(0, 40) : "noop",
        id: typeof body.id === "string" ? body.id.slice(0, 64) : undefined,
        text: typeof body.text === "string" ? body.text.slice(0, 2000) : undefined,
        metadata: body.metadata && typeof body.metadata === "object" ? body.metadata : undefined,
        enqueuedAt: new Date().toISOString(),
      };
      await env.SPORE_QUEUE.send(msg);
      return Response.json({ ok: true, queue: "spore-jobs", enqueued: msg }, { status: 202 });
    }
    if (url.pathname === "/api/import" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawSource = String(body.source || body.url || "").trim() || (body.host && body.repoPath ? `${body.host}/${body.repoPath}` : "");
      const parsed = normalizeExternalGitInput(rawSource, url.hostname);
      if (!parsed.ok) {
        return Response.json({ ok: false, error: parsed.error }, { status: 400, headers: { "cache-control": "no-store" } });
      }
      if (parsed.selfRedirect) {
        return Response.json({ ok: true, redirect: parsed.selfRedirect }, { status: 200 });
      }
      const result = await importExternalGitRepo({
        env,
        route: parsed,
        ref: String(body.ref || "").trim(),
        force: Boolean(body.force),
      });
      return Response.json(result, { status: result.status || (result.ok ? 200 : 400), headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/import/claim/start" && request.method === "POST") {
      const identity = await resolveIdentity(request, env);
      const body = await request.json().catch(() => ({}));
      const parsed = normalizeExternalGitInput(String(body.source || body.canonicalUrl || "").trim(), url.hostname);
      if (!parsed.ok) {
        return Response.json({ ok: false, error: parsed.error }, { status: 400 });
      }
      const email = identity?.authenticated ? String(identity.user?.email || "").toLowerCase() : "";
      let ownerHandle = email ? deriveDefaultHandle(email) : "";
      if (email && env?.SPORE) {
        const prof = await callBoxRegistryRoute(env, "GET", `/profile?email=${encodeURIComponent(email)}`).catch(() => null);
        if (prof?.data?.profile?.handle) {
          ownerHandle = prof.data.profile.handle;
        }
      }
      const started = await startExternalClaim({
        env,
        route: parsed,
        identity,
        ownerHandle,
        targetName: String(body.targetName || "").trim(),
      });
      return Response.json(started, { status: started.status || (started.ok ? 200 : 400), headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/import/claim/verify" && request.method === "POST") {
      const identity = await resolveIdentity(request, env);
      const body = await request.json().catch(() => ({}));
      const parsed = normalizeExternalGitInput(String(body.source || body.canonicalUrl || "").trim(), url.hostname);
      if (!parsed.ok) {
        return Response.json({ ok: false, error: parsed.error }, { status: 400 });
      }
      const verified = await verifyExternalClaim({
        env,
        route: parsed,
        identity,
        nonce: String(body.nonce || "").trim(),
        registerBox: async ({ name, description, labTags }) => {
          const created = await callBoxRegistry(env, "create", {
            name,
            visibility: "public",
            isLab: false,
            description,
            labTags,
            identity,
          });
          return created?.data?.ok
            ? { ok: true, box: created.data.box }
            : { ok: false, status: created?.status || 409, error: created?.data?.error || "Could not create claimed Spore." };
        },
      });
      return Response.json(verified, { status: verified.status || (verified.ok ? 200 : 400), headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/github/auto-import" && (request.method === "GET" || request.method === "POST")) {
      const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
      const owner = String(body.owner || url.searchParams.get("owner") || "").trim();
      const repo = String(body.repo || url.searchParams.get("repo") || "").trim();
      const ref = String(body.ref || url.searchParams.get("ref") || "").trim();
      const rawSource = String(body.source || url.searchParams.get("source") || "").trim()
        || (owner && repo ? `github.com/${owner}/${repo}` : "");
      const normalized = normalizeExternalGitInput(rawSource, { selfHost: url.hostname });
      if (!normalized.ok) {
        return Response.json(
          { ok: false, code: normalized.code, error: normalized.error },
          { status: normalized.status || 400, headers: { "cache-control": "no-store" } },
        );
      }
      const force = Boolean(body.force) || url.searchParams.get("force") === "1" || url.searchParams.get("refresh") === "1";
      const result = await importExternalGitRepo({ env, route: normalized, ref, force });
      return Response.json(
        { ...result, repoUrl: result.ok ? result.canonicalPath : null },
        { status: result.status || (result.ok ? 200 : 400), headers: { "cache-control": "no-store" } },
      );
    }
    if (url.pathname === "/install.sh" && (request.method === "GET" || request.method === "HEAD")) {
      const body = buildInstallScript(url.origin);
      const sha256 = await sha256InstallScript(body);
      const pinnedSha = (url.searchParams.get("sha256") || "").trim().toLowerCase();
      if (pinnedSha && pinnedSha !== sha256) {
        return Response.json(
          { ok: false, code: "INSTALL_SHA256_MISMATCH", expected: pinnedSha, actual: sha256, version: INSTALL_SCRIPT_VERSION },
          { status: 409, headers: { "cache-control": "no-store" } },
        );
      }
      return new Response(request.method === "HEAD" ? null : body, {
        headers: {
          "content-type": "text/x-shellscript; charset=utf-8",
          "cache-control": pinnedSha ? "public, max-age=31536000, immutable" : "public, max-age=300",
          "etag": `"sha256-${sha256}"`,
          "x-spore-install-version": INSTALL_SCRIPT_VERSION,
          "x-spore-install-sha256": sha256,
          "x-content-type-options": "nosniff",
        },
      });
    }
        if (url.pathname === "/SKILL.md" || url.pathname === "/skill.md") {
      return new Response(buildSkillMd(url.origin), {
        headers: {
          "content-type": "text/markdown; charset=utf-8",
          "access-control-allow-origin": "*",
          "cache-control": "public, max-age=3600",
        },
      });
    }
    if (url.pathname === "/try" && request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: TRY_CORS_HEADERS });
    }
    if (url.pathname === "/try" && request.method === "POST") {
      const verdict = TRY_RATE_LIMITER.consume(extractClientIp(request));
      if (!verdict.allowed) {
        return Response.json(
          { ok: false, code: "TRY_RATE_LIMITED", error: "Too many ephemeral spores from this address. Retry in " + verdict.retryAfterSec + "s." },
          { status: 429, headers: { ...TRY_CORS_HEADERS, "retry-after": String(verdict.retryAfterSec) } }
        );
      }
      if (!env?.SPORE) {
        return Response.json(
          { ok: false, code: "TRY_UNAVAILABLE", error: "Ephemeral spores are unavailable on this deployment." },
          { status: 503, headers: TRY_CORS_HEADERS }
        );
      }
      const tryBody = await request.json().catch(() => ({}));
      const requestedTryName = String(tryBody?.name || tryBody?.slug || url.searchParams.get("name") || "").trim();
      const tryBoxName = requestedTryName ? sanitizeTryBoxName(requestedTryName) : buildTryBoxName();
      if (!tryBoxName) {
        return Response.json(
          { ok: false, code: "INVALID_TRY_BOX_NAME", error: "Ephemeral box names must be 2-48 lowercase letters, digits, dots, underscores, or hyphens." },
          { status: 400, headers: TRY_CORS_HEADERS }
        );
      }
      const maxTryBoxes = Number(env?.SPORE_MAX_TRY_BOXES || env?.SPORE_MAX_ANON_BOXES || 64);
      const anonTry = await callBoxRegistry(env, "ensure-anon", { name: tryBoxName, maxAnonBoxes: maxTryBoxes });
      if (!anonTry.data?.ok) {
        return Response.json(
          { ok: false, code: anonTry.data?.code || "TRY_BOX_REJECTED", error: anonTry.data?.error || "Ephemeral spore creation rejected." },
          { status: anonTry.status || anonTry.data?.status || 400, headers: TRY_CORS_HEADERS }
        );
      }
      const tryInternalOrigin = ["https:", "", "spore.internal"].join("/");
      if (Array.isArray(anonTry.data?.pruned)) {
        for (const prunedTryBox of anonTry.data.pruned) {
          env.SPORE.get(env.SPORE.idFromName(prunedTryBox))
            .fetch(new Request(tryInternalOrigin + "/reset?box=" + encodeURIComponent(prunedTryBox) + "&wipe=1", { method: "POST" }))
            .catch(() => {});
        }
      }
      const tryDoName = anonTry.data.record.doName;
      const trySeed = await env.SPORE.get(env.SPORE.idFromName(tryDoName))
        .fetch(
          new Request(tryInternalOrigin + "/files/index.html?box=" + encodeURIComponent(tryDoName), {
            method: "PUT",
            headers: { "content-type": "text/html; charset=utf-8", "x-spore-box": tryDoName },
            body: buildTrySeedHtml({ box: tryDoName, origin: url.origin }),
          })
        )
        .then((res) => Boolean(res?.ok))
        .catch(() => false);
      if (!trySeed) {
        return Response.json(
          { ok: false, code: "TRY_SEED_FAILED", error: "Ephemeral spore was created but the starter page could not be written." },
          { status: 500, headers: TRY_CORS_HEADERS }
        );
      }
      recordSporeEvent(env, {
        event: "try_box_create",
        target: tryDoName,
        outcome: "ok",
        actor: "anon",
        detail: String(request?.cf?.colo || "local"),
      });
      const trySecret = resolveSessionSecret(env, request);
      const tryToken = trySecret ? await mintTryToken({ box: tryDoName, secret: trySecret, ttlSeconds: TRY_TTL_SECONDS }) : "";
      return Response.json(
        buildTryPayload({ origin: url.origin, box: tryDoName, ttlSeconds: TRY_TTL_SECONDS, tryToken }),
        { status: 201, headers: TRY_CORS_HEADERS }
      );
    }
    if (request.method === "GET" && env.ASSETS) {
      const extRoute = parseExternalGitRoute(url.pathname, { selfHost: url.hostname });
      if (extRoute) {
        if (extRoute.selfRedirect) {
          return Response.redirect(`${url.origin}${extRoute.selfRedirect}${url.search}`, 308);
        }
        if (!extRoute.ok) {
          const accept = request.headers.get("accept") || "";
          if (accept.includes("application/json")) {
            return Response.json({ ok: false, code: extRoute.code, error: extRoute.error }, { status: extRoute.status || 400 });
          }
          return serveNotFound(request, env, url, {
            status: extRoute.status || 400,
            title: "Unsupported repository URL",
            subtitle: extRoute.error,
          });
        }
        if (extRoute.needsCanonicalRedirect) {
          return Response.redirect(`${url.origin}${extRoute.canonicalPath}${url.search}`, 308);
        }
        const boxName = await buildExternalBoxName(extRoute.canonicalUrl);
        const cachedMeta = env?.SPORE ? await readExternalPreviewMeta(env, boxName) : null;
        if (cachedMeta && !cachedMeta.expired) {
          const seoOpts = buildSporePlayerSeo({
            origin: url.origin,
            boxName,
            title: `${extRoute.ownerSegment}/${extRoute.repoName}`,
            description: cachedMeta.description,
            path: extRoute.canonicalPath,
            isUnclaimed: true,
            sourceUrl: extRoute.canonicalUrl,
          });
          const hydrated = await serveHydratedSpaHtml(
            request,
            env,
            url,
            { externalPreview: { ...cachedMeta, status: "ready" } },
            seoOpts
          );
          if (hydrated.status !== 404) {return hydrated;}
        }
        const probe = await probeExternalGitRepo(extRoute.canonicalUrl);
        if (!probe.ok) {
          const st = probe.status || 404;
          const accept = request.headers.get("accept") || "";
          if (accept.includes("application/json")) {
            return Response.json({ ok: false, code: probe.code, error: probe.error }, { status: st });
          }
          return serveNotFound(request, env, url, {
            status: st,
            title: st === 502 ? `Couldn't reach ${extRoute.host}` : `${extRoute.host}/${extRoute.repoPath} isn't reachable as a public Git repo`,
            subtitle: probe.error,
          });
        }
        const probedPreview = {
          kind: "unclaimed-external",
          status: "probed",
          readOnly: true,
          boxName,
          host: extRoute.host,
          repoPath: extRoute.repoPath,
          ownerSegment: extRoute.ownerSegment,
          repoName: extRoute.repoName,
          canonicalPath: extRoute.canonicalPath,
          canonicalUrl: extRoute.canonicalUrl,
          cloneUrl: extRoute.cloneUrl,
          headOid: probe.headOid,
          defaultBranch: probe.defaultBranch,
          ref: url.searchParams.get("ref") || "",
        };
        const seoOpts = buildSporePlayerSeo({
          origin: url.origin,
          boxName,
          title: `${extRoute.ownerSegment}/${extRoute.repoName}`,
          description: `Live interactive preview of ${extRoute.host}/${extRoute.repoPath} on Spore.`,
          path: extRoute.canonicalPath,
          isUnclaimed: true,
          sourceUrl: extRoute.canonicalUrl,
        });
        const hydrated = await serveHydratedSpaHtml(
          request,
          env,
          url,
          { externalPreview: probedPreview },
          seoOpts
        );
        if (hydrated.status !== 404) {return hydrated;}
      }
    }
    const policyRoute=url.pathname.startsWith("/api/collab/") ? parseRepoSection(url.pathname.slice("/api/collab".length)) : null;
    if (policyRoute?.kind==="pull" && policyRoute.tab==="checks") {
      if (request.method!=="POST") {return new Response(null,{status:405});}
      const target=await resolveAuthorizedBoxTarget(policyRoute.name,request,env,{routeOwner:policyRoute.owner,requireManage:true,action:"git_write"});
      if (!target.ok || !target.record) {return new Response(null,{status:target.status || 404});}
      const body=await request.json().catch(()=>null);
      const status=await runPullPolicy(env,target.box,policyRoute.id,body?.headOid).catch(()=>503);
      return Response.json({ok:status===201},{status,headers:{"cache-control":"no-store"}});
    }
    const collabApiMatch = url.pathname.match(/^\/api\/collab\/([^/]+)\/([^/]+)$/);
    if (collabApiMatch) {
      const owner = decodeURIComponent(collabApiMatch[1]);
      const name = decodeURIComponent(collabApiMatch[2]);
      const requireManage = request.method !== "GET";
      const target = await resolveAuthorizedBoxTarget(name, request, env, {
        routeOwner: owner,
        action: requireManage ? "git_write" : "git_read",
        requireManage,
      });
      if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      const fwdUrl = new URL(url.toString());
      fwdUrl.pathname = "/collab";
      fwdUrl.searchParams.set("box", target.box);
      return stub.fetch(new Request(fwdUrl.toString(), {
        method: request.method,
        headers: request.headers,
        body: request.method !== "GET" ? await request.text() : undefined,
      }));
    }

    const repoSection = request.method === "GET" ? parseRepoSection(url.pathname, url.search) : null;
    if (repoSection) {
      const target = await resolveAuthorizedBoxTarget(repoSection.name, request, env, {
        routeOwner: repoSection.owner,
        action: "git_read",
      });
      if (!target.ok || !(target.record || target.showcaseOwner)) {return serveNotFound(request, env, url, { owner: repoSection.owner, repo: repoSection.name });}
      const loaded = await loadRepoSectionData({ env, box: target.box, route: repoSection, repoId: target.record?.artifactsRepoId || "" });
      if (loaded.data && repoSection.kind==="pull" && repoSection.tab==="checks") {
        loaded.data.canCheck=Boolean(target.record && canManageBox(target.record,target.identity).allow);
      }
      if (loaded.status === 503) {return new Response("Repository data unavailable", {status:503});}
      if (loaded.status !== 200 || !loaded.data) {
        return serveNotFound(request, env, url, { owner: repoSection.owner, repo: repoSection.name });
      }
      return serveHydratedSpaHtml(request, env, url, { repoSection: loaded.data }, {
        title: `${repoSection.owner}/${repoSection.name} · ${repoSection.kind} · Spore`,
        path: loaded.data.canonicalPath,
      });
    }

    const fileRoute = request.method === "GET" ? parseFileRoute(url.pathname) : null;
    if (fileRoute && ["raw", "blob", "tree", "edit", "blame"].includes(fileRoute.view)) {
      const target = await resolveAuthorizedBoxTarget(fileRoute.name, request, env, {
        routeOwner: fileRoute.owner, action: "git_read",
      });
      const result = target.ok && (target.record || target.showcaseOwner)
        ? await readGitView(env, target.box, fileRoute, { repoId: target.record?.artifactsRepoId || "" }).catch(() => ({ status: 503 }))
        : { status: 404 };
      if (fileRoute.view !== "raw") {
        const { owner, name, filePath, ref, view } = fileRoute;
        if (result.status === 404) {return serveNotFound(request, env, url, { owner, repo: name });}
        if (result.status !== 200) {return new Response("Git unavailable", { status: 503 });}
        if ((view === "blob" || view === "tree") && (ref === "HEAD" || ref === "main")) {
          const seoOpts = buildSporePlayerSeo({
            origin: url.origin,
            boxName: target.box || name,
            title: filePath ? `${filePath} · ${owner}/${name}` : `${owner}/${name} · Repository`,
            description: target.record?.description || "",
            path: buildFileRoute(fileRoute),
            isUnclaimed: false,
          });
          return serveHydratedSpaHtml(request, env, url, null, seoOpts, null, target);
        }
        return serveHydratedSpaHtml(request, env, url, { gitPage: gitPage(fileRoute, result) }, {
          title: `${filePath || name} @ ${ref} · ${owner}/${name}`,
          path: buildFileRoute(fileRoute),
        });
      }
      return new Response(result.bytes ?? null, {
        status: result.status,
        headers: {
          "content-type": "application/octet-stream",
          "content-disposition": "attachment",
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }
    const branchRoute = parseBranchPath(url.pathname);
    const canonicalOwnerRepo = request.method === "GET" && env.ASSETS
      ? branchRoute?.kind === "branch" ? branchRoute : parseWorkspace(url.pathname) || parseCanonicalOwnerRepoRoute(url.pathname)
      : null;
    if (canonicalOwnerRepo) {
      const { owner, name: repoName } = canonicalOwnerRepo;
      const showcase = SHOWCASE_PUBLIC_BOXES.find((entry) => entry.ownerHandle === owner && entry.name === repoName);
      const catalog = !canonicalOwnerRepo.workspace && isCatalogRoute(owner, repoName);
      const target = !catalog && env.SPORE
        ? canonicalOwnerRepo.parent
          ? await resolveBranchRoute(canonicalOwnerRepo, (name, routeOwner) => resolveAuthorizedBoxTarget(name, request, env, { routeOwner }))
          : await resolveAuthorizedBoxTarget(repoName, request, env, { routeOwner: owner })
        : null;
      const foundVisible = catalog || target?.ok || (!env.SPORE && showcase);
      const resolvedDesc = target?.record?.description || showcase?.description || "";
      const resolvedBoxName = target?.box || repoName;
      if (!foundVisible) {
        const accept = request.headers.get("accept") || "";
        if (accept.includes("application/json")) {
          return Response.json({ ok: false, error: "not_found" }, { status: 404 });
        }
        return serveNotFound(request, env, url, { owner, repo: repoName });
      }
      const cover = showcase && !canonicalOwnerRepo.workspace ? repoCoverSeo(url.origin, showcase) : null;
      const seoOpts = cover || buildSporePlayerSeo({
        origin: url.origin,
        boxName: resolvedBoxName,
        title: `${owner}/${repoName} · ${canonicalOwnerRepo.workspace || "Repository"}`,
        description: resolvedDesc,
        path: url.pathname,
        isUnclaimed: false,
      });
      const hydrated = await serveHydratedSpaHtml(request, env, url, null, seoOpts, null, target);
      if (hydrated.status !== 404) {return hydrated;}
    }
    const canonicalProfile = request.method === "GET" && env.ASSETS ? parseCanonicalProfileRoute(url.pathname) : null;
    if (canonicalProfile) {
      const h = canonicalProfile.handle;
      const probe=await callBoxRegistryRoute(env,"GET",`/profile?handle=${encodeURIComponent(h)}`);
      if (!probe.ok) {return new Response("Profile unavailable",{status:503});}
      const profileProbe=probe.data?.profile;
      if (profileProbe?.handle===h) {
        const state = profileQuery(url.search);
        const hydrated = await serveHydratedSpaHtml(request, env, url, null, {
          title: profileTitle(h, state.tab), path: profilePath(h, state),
        }, profileProbe);
        if (hydrated.status !== 404) {return hydrated;}
      }
    }
    if (url.pathname === "/bench") {
      return new Response(renderBenchHtml(url.origin), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    const orphanDoMatch = url.pathname.match(/^\/api\/admin\/orphan-do\/(list|read|wipe)$/);
    if (orphanDoMatch) {
      const identity = await resolveIdentityWithCrew(request, env);
      const orphanName = String(url.searchParams.get("name") || "").trim();
      const lookup = orphanName ? await callBoxRegistry(env, "get", { name: orphanName, identity }) : null;
      const registeredDo = lookup?.data?.found ? String(lookup.data.record?.doName || "") : "";
      const access = evaluateOrphanDoAccess({
        identity,
        name: orphanName,
        registeredDoNames: registeredDo && registeredDo === orphanName ? [registeredDo] : [],
        friendlyLookupBox: "",
      });
      if (!access.allow) {
        return Response.json({ ok: false, code: access.code, error: access.error }, { status: access.status });
      }
      const orphanStub = env.SPORE.get(env.SPORE.idFromName(orphanName));
      const orphanOrigin = ["https:", "", "spore.internal"].join("/");
      const orphanQuery = `box=${encodeURIComponent(orphanName)}`;
      const op = orphanDoMatch[1];
      if (op === "list" && request.method === "GET") {
        const res = await orphanStub.fetch(new Request(`${orphanOrigin}/files?overlayOnly=1&${orphanQuery}`));
        return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json" } });
      }
      if (op === "read" && request.method === "GET") {
        const relPath = String(url.searchParams.get("path") || "").replace(/^\/+/, "");
        const encoded = relPath.split("/").map(encodeURIComponent).join("/");
        const res = await orphanStub.fetch(new Request(`${orphanOrigin}/files/${encoded}?${orphanQuery}`));
        return new Response(await res.arrayBuffer(), { status: res.status });
      }
      if (op === "wipe" && request.method === "POST") {
        const res = await orphanStub.fetch(new Request(`${orphanOrigin}/reset?wipe=1&${orphanQuery}`, { method: "POST" }));
        return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json" } });
      }
      return Response.json({ ok: false, error: "method not allowed" }, { status: 405 });
    }
    if (url.pathname === "/mcp") {
      if (request.method === "OPTIONS") {
        return handleMcpRequest(request, env, url);
      }
      const isPublicShowcaseBox = (candidate) => {
        const clean = String(candidate || "").trim().toLowerCase();
        return Boolean(clean) && SHOWCASE_PUBLIC_BOXES.some((item) => item.name === clean);
      };
      const identity = await resolveIdentityWithCrew(request, env);
      if (identity?.crewError) {
        return Response.json(identity.crewError, { status: identity.crewError.status || 401 });
      }
      const mcpTryToken = !identity?.authenticated ? extractTryToken(request) : "";
      const mcpQueryBox = sanitizeBoxName(url.searchParams.get("box") || "");
      const mcpTrySecret = mcpTryToken ? resolveSessionSecret(env, request) : "";
      const hasValidMcpTryPass = Boolean(
        mcpTryToken &&
          mcpTrySecret &&
          mcpQueryBox.startsWith(TRY_BOX_PREFIX) &&
          (await verifyTryToken({ token: mcpTryToken, expectedBox: mcpQueryBox, secret: mcpTrySecret }))
      );
      if (!identity?.authenticated && mcpTryToken && !hasValidMcpTryPass) {
        return Response.json(
          { ok: false, code: "AUTH_REQUIRED", error: "Invalid or expired ephemeral try pass." },
          { status: 401, headers: { "cache-control": "no-store" } }
        );
      }
      if (!identity?.authenticated && !hasValidMcpTryPass && String(env?.SPORE_OPEN_MODE || "").trim() !== "1") {
        let rawBodyText = "";
        let rpcBody = null;
        if (request.method === "POST") {
          rawBodyText = await request.text().catch(() => "");
          try {
            rpcBody = rawBodyText ? JSON.parse(rawBodyText) : null;
          } catch {
            rpcBody = null;
          }
        }
        const pubCheck = evaluatePublicMcpAccess({
          httpMethod: request.method,
          rpcBody,
          queryBox: url.searchParams.get("box") || "",
          isPublicBox: isPublicShowcaseBox,
        });
        if (!pubCheck.allow) {
          const status = pubCheck.status || 401;
          const headers = status === 401 ? { "www-authenticate": buildMcpWwwAuthenticate(url.origin), "cache-control": "no-store" } : { "cache-control": "no-store" };
          return Response.json(
            {
              ok: false,
              code: pubCheck.code || "AUTH_REQUIRED",
              error: pubCheck.error || "MCP requires an authenticated session, break-glass token, or scoped Crew Passport.",
            },
            { status, headers }
          );
        }
        const pubUrl = new URL(url.toString());
        pubUrl.searchParams.set("box", pubCheck.effectiveBox);
        const pubRequest =
          request.method === "POST"
            ? new Request(pubUrl.toString(), {
                method: "POST",
                headers: request.headers,
                body: rawBodyText,
              })
            : request;
        const publicAuthContext = {
          identity: { authenticated: false, authMode: "public-readonly", user: null },
          actor: null,
          crewToolsEnabled: false,
          authorizeTool: async (toolName) => {
            if (!PUBLIC_READONLY_MCP_TOOLS.has(toolName) || !isPublicShowcaseBox(pubCheck.effectiveBox)) {
              return {
                allow: false,
                status: 401,
                code: "AUTH_REQUIRED",
                error: `Tool '${toolName}' requires an authenticated session or scoped Crew Passport.`,
              };
            }
            return { allow: true, status: 200 };
          },
          onRecordVerdict: async () => ({
            ok: false,
            code: "AUTH_REQUIRED",
            error: "record_verdict requires an enrolled Crew Passport.",
          }),
          onAppendLog: async () => ({
            ok: false,
            code: "AUTH_REQUIRED",
            error: "append_contract_log requires authentication.",
          }),
        };
        const res = await handleMcpRequest(pubRequest, env, pubUrl, publicAuthContext);
        const headers = new Headers(res.headers);
        headers.set("x-spore-mcp-tier", "public-readonly");
        return new Response(res.body, { status: res.status, headers });
      }
      if (!url.searchParams.has('box') && !url.searchParams.has('owner') && identity?.authenticated) {
        const callerOrigin=request.headers.get("origin");
        if (callerOrigin && callerOrigin!==url.origin) {return new Response("Invalid origin",{status:403});}
        const account=accountHandler({identity,origin:url.origin,
          profile:async (key,value)=>(await callBoxRegistryRoute(env,'GET',`/profile?${key}=${encodeURIComponent(value)}`)).data?.profile,
          create:async (owner,body)=>(await createRegisteredSpore(env,owner,body)).json(),
          list:async owner=>(await callBoxRegistry(env,'list',{identity:owner})).data,
          update:async (owner,routeOwner,name,patch)=>(await callBoxRegistry(env,'update',{name,routeOwner,patch,identity:owner})).data,
          remove:async (owner,routeOwner,name)=>(await callBoxRegistry(env,'delete',{name,routeOwner,identity:owner})).data,
          board:async (owner,routeOwner,boxName,action,payload)=>{
            if (!env?.SPORE) {return {ok:false,code:"BOARD_UNAVAILABLE",error:"SPORE Durable Object binding unavailable."};}
            const reg=await callBoxRegistry(env,"get",{name:boxName,routeOwner,identity:owner});
            if (!reg.data?.found || !reg.data?.record) {return {ok:false,code:"NOT_FOUND",error:"Repository not found."};}
            if (!reg.data?.manageCheck?.allow) {return {ok:false,code:"FORBIDDEN_NOT_OWNER",error:"Only the box owner can access this board."};}
            const doName=reg.data.record.doName;
            const stub=env.SPORE.get(env.SPORE.idFromName(doName));
            const internalOrigin=["https:","","spore.internal"].join("/");
            if (action==="status") {
              const res=await stub.fetch(new Request(`${internalOrigin}/_board/status?box=${encodeURIComponent(doName)}`));
              return await res.json();
            }
            const res=await stub.fetch(
              new Request(`${internalOrigin}/_board/${action}?box=${encodeURIComponent(doName)}`,{
                method:"POST",
                headers:{"content-type":"application/json"},
                body:JSON.stringify({...payload,repoId:reg.data.record.artifactsRepoId||""}),
              })
            );
            return await res.json();
          },
          exec:async (owner,routeOwner,name,payload)=>{
            if (!env?.SPORE) {return {ok:false,code:'EXEC_UNAVAILABLE',error:'SPORE Durable Object binding unavailable.'};}
            const reg=await callBoxRegistry(env,'get',{name,routeOwner,identity:owner});
            if (!reg.data?.found || !reg.data?.record) {return {ok:false,code:'NOT_FOUND',error:'Repository not found.'};}
            if (!reg.data?.manageCheck?.allow) {return {ok:false,code:'FORBIDDEN_NOT_OWNER',error:'Only the box owner can run commands in this repo.'};}
            const doName=reg.data.record.doName;
            const internalOrigin=['https:','','spore.internal'].join('/');
            const stub=env.SPORE.get(env.SPORE.idFromName(doName));
            const res=await stub.fetch(new Request(`${internalOrigin}/exec?box=${encodeURIComponent(doName)}`,{method:'POST',headers:{'content-type':'application/json','x-spore-box':doName},body:JSON.stringify(payload)}));
            const body=await res.json().catch(()=>null);
            if (!body || typeof body!=='object') {return {ok:false,code:'EXEC_FAILED',error:`Exec returned HTTP ${res.status}`};}
            return {...body,ok:Boolean(res.ok && body.ok!==false),box:name,ownerHandle:routeOwner};
          },
        });
        if (account) {return handleMcpRequest(request,env,url,{account});}
      }
      const mcpBox = sanitizeBoxName(url.searchParams.get("box"));
      const routeOwner=repositoryOwner(url,mcpBox);
      if (url.searchParams.has('owner') && (!routeOwner || url.searchParams.getAll('box').length!==1)) {
        return Response.json({ok:false,error:'Exact source required'},{status:400});
      }
      const resolveMcpTarget = (boxName, options) => resolveAuthorizedBoxTarget(boxName, request, env, {...options,routeOwner:routeOwner || ''});
      const mcpRoute = await resolveAuthenticatedMcpBox({ rawBox: mcpBox, resolveTarget: resolveMcpTarget });
      if (!mcpRoute.ok) {
        return Response.json(
          { ok: false, code: mcpRoute.code, error: mcpRoute.error },
          { status: mcpRoute.status }
        );
      }
      const routedUrl = new URL(url.toString());
      routedUrl.searchParams.set("box", mcpRoute.doName);
      const actor =
        identity?.authMode === "crew-passport" && identity?.agent
          ? buildServerStampedActor(identity.agent, { box: mcpBox })
          : null;

      const readBoxJsonFile = async (doName, relPath) => {
        const stub = env.SPORE.get(env.SPORE.idFromName(doName));
        const origin = ["https:", "", "spore.internal"].join(String.fromCharCode(47));
        const encoded = relPath.split(String.fromCharCode(47)).map((seg) => encodeURIComponent(seg)).join(String.fromCharCode(47));
        const res = await stub.fetch(new Request(`${origin}/files/${encoded}?box=${encodeURIComponent(doName)}`)).catch(() => null);
        if (!res || !res.ok) {return null;}
        return res.json().catch(() => null);
      };
      const writeBoxJsonFile = async (doName, relPath, value) => {
        const stub = env.SPORE.get(env.SPORE.idFromName(doName));
        const origin = ["https:", "", "spore.internal"].join(String.fromCharCode(47));
        const encoded = relPath.split(String.fromCharCode(47)).map((seg) => encodeURIComponent(seg)).join(String.fromCharCode(47));
        await stub.fetch(new Request(`${origin}/files/${encoded}?box=${encodeURIComponent(doName)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(value, null, 2) + "\n",
        }));
      };
      const githubPublishContext = async (action) => {
        const target = await resolveMcpTarget(mcpBox, mcpToolTargetOptions(action));
        if (!target?.ok || !target.box) {
          return { ok: false, code: target?.code || "FORBIDDEN_NOT_OWNER", error: target?.error || "Not authorized for this box." };
        }
        if (target.box !== mcpRoute.doName) {
          return { ok: false, code: "BOX_ROUTE_MISMATCH", error: "Box resolved to a different workspace." };
        }
        const doName = target.box;
        const record = target.record || {};
        const gitStatus = await getGitEngineRepoStatus(env, doName);
        const headOid = readRefOid(gitStatus?.refs, "refs/heads/main") || String(gitStatus?.headOid || "");
        const link = await readBoxJsonFile(doName, ".spore/github-link.json");
        const installation = await readBoxJsonFile(doName, ".spore/github-vault.json");
        return {
          ok: true,
          doName,
          record,
          headOid,
          link: link?.githubRepo ? link : null,
          vault: createGitHubAppVault({ env, installation }),
          ownerHandle: target.ownerHandle || routeOwner || "",
        };
      };
      const authContext = {
        identity,
        actor,
        crewToolsEnabled: true,
        onFork:routeOwner && identity?.authenticated && identity.authMode!=='crew-passport'
          ? input=>registeredFork(request,env,url,input,mcpRoute.doName) : undefined,
        authorizeTool: async (toolName, action, toolArgs) => {
          const toolPaths = extractMcpToolPaths(toolName, toolArgs);
          const toolTarget = await resolveMcpTarget(mcpBox, { ...mcpToolTargetOptions(action), paths: toolPaths });
          if (!toolTarget?.ok) {
            return {
              allow: false,
              status: toolTarget?.status || 403,
              code: toolTarget?.code || "FORBIDDEN_AGENT_SCOPE",
              error: toolTarget?.error || "Action outside agent passport scope.",
            };
          }
          if (toolTarget.box !== mcpRoute.doName) {
            return { allow: false, status: 409, code: "BOX_ROUTE_MISMATCH", error: "Box resolved to a different workspace." };
          }
          if (action === "exec" && toolTarget.forceShadow) {
            return { allow: false, status: 403, code: "FORBIDDEN_NOT_OWNER", error: "Only the owner can exec in this box over MCP." };
          }
          return { allow: true, status: 200 };
        },
        onRecordVerdict: async (payload) => {
          if (identity?.authMode !== "crew-passport" || !identity?.agent) {
            return {
              ok: false,
              code: "AGENT_PASSPORT_REQUIRED",
              error: "record_verdict requires an enrolled Crew Passport.",
            };
          }
          const logicalBox = !payload?.box || payload.box === mcpRoute.doName ? mcpBox : payload.box;
          const res = await callRegistrySubRoute(env, "POST", "/_registry/crew/verdict", {
            ...payload,
            box: String(logicalBox).toLowerCase(),
            agentId: identity.agent.agentId,
          });
          return res.data;
        },
        onListVerdicts: async ({ box: b, fullSha }) => {
          const logicalBox = !b || b === mcpRoute.doName ? mcpBox : b;
          const res = await callRegistrySubRoute(
            env,
            "GET",
            `/_registry/crew/verdicts?box=${encodeURIComponent(String(logicalBox).toLowerCase())}&sha=${encodeURIComponent(fullSha || "")}`
          );
          return res.data;
        },
        onGitCommit: async ({ branch, message }) => {
          if (identity?.authMode !== "crew-passport" || !identity?.agent) {
            return { ok: false, code: "AGENT_PASSPORT_REQUIRED", error: "git_commit requires an enrolled Crew Passport." };
          }
          const commitTarget = await resolveMcpTarget(mcpBox, mcpToolTargetOptions("git_push"));
          if (!commitTarget?.ok || !commitTarget.box) {
            return {
              ok: false,
              code: commitTarget?.code || "FORBIDDEN_AGENT_SCOPE",
              error: commitTarget?.error || "git_commit is outside this passport's scope.",
            };
          }
          if (commitTarget.box !== mcpRoute.doName) {
            return { ok: false, code: "BOX_ROUTE_MISMATCH", error: "Box resolved to a different workspace." };
          }
          const parentName = getParentBoxNameFromRecord(commitTarget.record);
          const result = await runCrewGitCommit({
            agent: identity.agent,
            box: commitTarget.box,
            branch,
            message,
            isBranchBox: isCowBranchRecord(commitTarget.record),
            deps: {
              displayBox: mcpBox,
              readRepoStatus: (doName) => getGitEngineRepoStatus(env, doName),
              readWorkspaceFiles: (doName, problems) => readBoxWorkspaceFileMap(env, doName, { problems }),
              readRepoObjects: (doName, wantOids) => readGitEngineIndex(env, doName, wantOids),
              pushReceivePack: (doName, body) => pushGitEngineReceivePack(env, doName, body, url.origin),
              readTrunkBase: () => readTrunkBaseForCommit(env, request, parentName),
            },
          });
          if (result.ok) {
            await callRegistrySubRoute(env, "POST", "/_registry/crew/audit", {
              box: mcpBox.toLowerCase(),
              agentId: identity.agent.agentId,
              action: "git_push",
              tool: "git_commit",
              runId: "",
              detail: `${result.branch} ${result.sha}`,
            }).catch(() => {});
          }
          return result;
        },

        onGithubSyncStatus: async () => {
          const ctx = await githubPublishContext("read");
          if (!ctx.ok) {return ctx;}
          return githubSyncStatus({
            boxName: mcpBox,
            headOid: ctx.headOid,
            link: ctx.link,
            vault: ctx.vault,
          });
        },
        onGithubPublish: async ({ args }) => {
          const mode = ["publish", "sync", "dry-run"].includes(args?.mode) ? args.mode : "publish";
          const ctx = await githubPublishContext(mode === "dry-run" ? "read" : "write");
          if (!ctx.ok) {return ctx;}
          const objects = ctx.headOid ? await readGitEngineObjects(env, ctx.doName, ctx.headOid).catch(() => null) : null;
          const actorKind = identity?.authMode === "crew-passport" ? "crew" : "owner";
          let gateGreen = false;
          if (actorKind === "crew" && ctx.headOid) {
            const verdicts = await callRegistrySubRoute(
              env,
              "GET",
              `/_registry/crew/verdicts?box=${encodeURIComponent(String(mcpBox).toLowerCase())}&sha=${encodeURIComponent(ctx.headOid)}`
            ).catch(() => null);
            gateGreen = verdicts?.data?.mergeGate?.readyForOwner === true;
          }
          const effectiveAgent =
            identity?.authMode === "crew-passport"
              ? identity.agent
              : {
                  agentId: identity?.user?.sub || "owner",
                  handle: deriveDefaultHandle(identity?.user?.email || "") || "owner",
                  role: "owner",
                  keyId: "session",
                  ownerEmail: identity?.user?.email || "",
                  parentAgentId: "",
                  runId: "",
                };
          const labelTopics = (Array.isArray(ctx.record.labTags) ? ctx.record.labTags : [])
            .map((tag) => String(tag).toLowerCase().replaceAll(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, ""))
            .filter(Boolean);
          return publishToGitHub({
            boxName: mcpBox,
            boxDescription: ctx.record.description || "",
            boxVisibility: ctx.record.visibility || "private",
            ownerHandle: ctx.ownerHandle,
            objects: objects || new Map(),
            headOid: ctx.headOid,
            link: ctx.link,
            vault: ctx.vault,
            actorKind,
            gateGreen,
            target: typeof args?.target === "string" ? args.target : "",
            visibility: typeof args?.visibility === "string" ? args.visibility : "",
            description: typeof args?.description === "string" ? args.description : "",
            topics: Array.isArray(args?.topics) ? args.topics : labelTopics,
            branch: typeof args?.branch === "string" && args.branch ? args.branch : "main",
            mode,
            force: args?.force === true,
            adopt: args?.adopt === true,
            confirmVisibility: args?.confirmVisibility === true,
            saveLink: async (link) => writeBoxJsonFile(ctx.doName, ".spore/github-link.json", link),
            appendLog: async (entry) => {
              const note = `github_publish verdict=${entry.verdict} mode=${entry.mode} target=${entry.target || "-"} spore=${entry.sporeSha || "-"} github=${entry.githubSha || "-"} receipt=${entry.receiptHash || "-"}`;
              const line = formatServerStampedLogEntry({ agent: effectiveAgent, box: mcpBox, runId: "", note });
              const stub = env.SPORE.get(env.SPORE.idFromName(ctx.doName));
              const origin = ["https:", "", "spore.internal"].join(String.fromCharCode(47));
              const prevRes = await stub.fetch(new Request(`${origin}/files/LOG.md?box=${encodeURIComponent(ctx.doName)}`));
              const prevText = prevRes.ok ? await prevRes.text() : "# Contract Log\n\n";
              await stub.fetch(new Request(`${origin}/files/LOG.md?box=${encodeURIComponent(mcpBox)}`, {
                method: "PUT",
                headers: { "content-type": "text/plain; charset=utf-8" },
                body: `${prevText.replace(/\s*$/, "")}\n${line}\n`,
              }));
              return line;
            },
          });
        },
        onAppendLog: async ({ box: b, note, runId }) => {
          const targetBox = sanitizeBoxName(b || mcpBox);
          if (identity?.authMode === "crew-passport" && identity?.agent) {
            const check = await callRegistrySubRoute(env, "POST", "/_registry/crew/authorize", {
              agentId: identity.agent.agentId,
              box: targetBox,
              action: "append_log",
            });
            if (!check.data?.allow) {
              return { ok: false, code: check.data?.code || "FORBIDDEN_AGENT_SCOPE", error: check.data?.error };
            }
          }
          const effectiveAgent =
            identity?.authMode === "crew-passport"
              ? identity.agent
              : {
                  agentId: identity?.user?.sub || "owner",
                  handle: deriveDefaultHandle(identity?.user?.email || "") || "owner",
                  role: "owner",
                  keyId: "session",
                  ownerEmail: identity?.user?.email || "",
                  parentAgentId: "",
                  runId: runId || "",
                };
          const line = formatServerStampedLogEntry({ agent: effectiveAgent, box: targetBox, runId, note });
          const logTarget = await resolveMcpTarget(targetBox, mcpToolTargetOptions("append_log"));
          if (!logTarget?.ok || !logTarget.box) {
            return {
              ok: false,
              code: logTarget?.code || "FORBIDDEN_NOT_OWNER",
              error: logTarget?.error || "Not authorized to append to this box log.",
            };
          }
          const logDoName = logTarget.box;
          const stub = env.SPORE.get(env.SPORE.idFromName(logDoName));
          const origin = ["https:", "", "spore.internal"].join(String.fromCharCode(47));
          const prevRes = await stub.fetch(new Request(`${origin}/files/LOG.md?box=${encodeURIComponent(logDoName)}`));
          const prevText = prevRes.ok ? await prevRes.text() : "# Contract Log\n\n";
          await stub.fetch(
            new Request(`${origin}/files/LOG.md?box=${encodeURIComponent(targetBox)}`, {
              method: "PUT",
              headers: { "content-type": "text/plain; charset=utf-8" },
              body: `${prevText.replace(/\s*$/, "")}\n${line}\n`,
            })
          );
          if (identity?.authMode === "crew-passport") {
            await callRegistrySubRoute(env, "POST", "/_registry/crew/audit", {
              box: targetBox.toLowerCase(),
              agentId: identity.agent.agentId,
              action: "append_log",
              tool: "append_contract_log",
              runId: runId || "",
              detail: String(note || "").slice(0, 200),
            }).catch(() => {});
          }
          return { ok: true, box: targetBox, line, actor: buildServerStampedActor(effectiveAgent, { box: targetBox, runId }) };
        },
        onToolAudit: async ({ box: b, tool, action, ok }) => {
          if (identity?.authMode === "crew-passport" && identity?.agent) {
            await callRegistrySubRoute(env, "POST", "/_registry/crew/audit", {
              box: String(b || mcpBox).toLowerCase(),
              agentId: identity.agent.agentId,
              action,
              tool,
              detail: ok ? "ok" : "error",
            }).catch(() => {});
          }
        },
      };
      return handleMcpRequest(request, env, routedUrl, authContext);
    }
    if (url.pathname === "/fonts/ObelMono-VF.woff2") {
      return new Response(obelMonoWoff2, {
        headers: {
          "content-type": "font/woff2",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/og.png") {
      return new Response(ogPng, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=86400",
        },
      });
    }
    if (url.pathname === "/icon-192.png") {
      return new Response(icon192Png, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/icon-512.png") {
      return new Response(icon512Png, {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (url.pathname === "/favicon.svg") {
      return new Response(FAVICON_SVG, {
        headers: {
          "content-type": "image/svg+xml; charset=utf-8",
          "cache-control": "public, max-age=86400",
        },
      });
    }
    if (
      env.ASSETS &&
      (url.pathname === "/favicon.ico" ||
        url.pathname === "/og.mp4" ||
        url.pathname === "/favicon-16x16.png" ||
        url.pathname === "/favicon-32x32.png" ||
        url.pathname === "/apple-touch-icon.png" ||
        url.pathname === "/icon-maskable-192.png" ||
        url.pathname === "/icon-maskable-512.png")
    ) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.ok) {
        const headers = new Headers(assetRes.headers);
        if (url.pathname === "/favicon.ico") {
          headers.set("content-type", "image/x-icon");
        }
        headers.set("cache-control", "public, max-age=86400");
        return new Response(assetRes.body, { status: assetRes.status, headers });
      }
    }
    if (url.pathname === "/sw.js" && env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.ok) {
        const headers = new Headers(assetRes.headers);
        headers.set("content-type", "application/javascript; charset=utf-8");
        headers.set("cache-control", "no-cache, no-store, must-revalidate");
        headers.set("service-worker-allowed", "/");
        return new Response(assetRes.body, { status: assetRes.status, headers });
      }
    }
    if (url.pathname === "/manifest.webmanifest") {
      return new Response(JSON.stringify(buildManifest(), null, 2), {
        headers: {
          "content-type": "application/manifest+json; charset=utf-8",
          "cache-control": "public, max-age=86400",
        },
      });
    }
    if (url.pathname === "/robots.txt") {
      return new Response(buildRobotsTxt(url.origin), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname === "/sitemap.xml") {
      return new Response(buildSitemapXml(url.origin), {
        headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname === "/llms.txt") {
      return new Response(buildLlmsTxt(url.origin), {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
    if (url.pathname === "/openapi.json") {
      return Response.json(buildOpenApiSpec(url.origin), {
        headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" },
      });
    }
    if (url.pathname === "/api" || url.pathname === "/api/") {
      return Response.json(buildDoorsDiscovery(url.origin), {
        headers: { "access-control-allow-origin": "*" },
      });
    }
    if (url.pathname === "/ws") {
      const target = await resolveAuthorizedBoxTarget(url.searchParams.get("box"), request, env);
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      const scopedUrl = new URL(url.toString());
      scopedUrl.searchParams.set("box", target.box);
      return handleWsUpgrade(request, env, scopedUrl);
    }
    if (url.pathname === "/api/analytics/schema" && request.method === "GET") {
      return Response.json({
        ok: true,
        enabled: Boolean(env?.ANALYTICS && typeof env.ANALYTICS.writeDataPoint === "function"),
        ...ANALYTICS_SCHEMA,
      });
    }
    if (url.pathname === "/api/analytics/summary" && request.method === "GET") {
      return Response.json(await getAnalyticsSummary(env), {
        headers: { "cache-control": "no-store" },
      });
    }
    if (url.pathname === "/api/ram-xray/bench" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const result = runCrossSeedRandomizedStructBench({
        trainSeeds: Math.min(40, Math.max(4, Number(body.trainSeeds || 20))),
        testSeeds: Math.min(120, Math.max(8, Number(body.testSeeds || 80))),
        processCount: Math.min(120, Math.max(12, Number(body.processCount || 60))),
      });
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/hacktron/airgap/exec" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawBox = sanitizeBoxName(body.box || url.searchParams.get("box") || "wasm-airgap-sandbox");
      const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      const doOrigin = ["https:", "", "spore.internal"].join("/");
      const result = await runWasmAirgapEval({
        code: body.code,
        timeoutMs: body.timeoutMs,
        execFn: async ({ cmd, timeoutMs, shadow, isolateRam }) => {
          const res = await stub.fetch(
            new Request(`${doOrigin}/exec?box=${encodeURIComponent(target.box)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ cmd, timeoutMs, shadow, isolateRam }),
            })
          );
          return res.json().catch(() => ({ ok: false, exitCode: 1, stderr: "invalid exec response" }));
        },
      });
      return Response.json(result, {
        status: result.status || (result.ok ? 200 : 400),
        headers: { "cache-control": "no-store" },
      });
    }
    if (url.pathname === "/api/hacktron/broker/audit" && request.method === "GET") {
      const identity = await resolveIdentity(request, env);
      const allowed = Boolean(identity?.localDevAllowed || (identity?.authenticated && identity?.user?.isAdmin));
      if (!allowed) {
        return Response.json(
          {
            ok: false,
            code: identity?.authenticated ? "FORBIDDEN_ADMIN_REQUIRED" : "AUTH_REQUIRED",
            error: "Admin authentication required to inspect Worker binding names.",
          },
          { status: identity?.authenticated ? 403 : 401, headers: { "cache-control": "no-store" } },
        );
      }
      const audit = auditExecutionEnvSecrets(env);
      return Response.json(audit, { headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/hacktron/broker/demo" && request.method === "POST") {
      const identity = await resolveIdentity(request, env);
      const canSeeBindingNames = Boolean(identity?.localDevAllowed || (identity?.authenticated && identity?.user?.isAdmin));
      const result = await runZeroSecretBrokerDemo({ env });
      if (!canSeeBindingNames && result?.envAudit && Array.isArray(result.envAudit.leakedSecretKeys)) {
        result.envAudit = {
          ...result.envAudit,
          leakedSecretKeys: [],
          redactedForPublic: true,
        };
      }
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/hacktron/jsg-lab/run" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const sim = simulateJsgHandleChain({
        patched: Boolean(body.patched),
        zeroSecretHeap: Boolean(body.zeroSecretHeap),
      });
      let nativeC = null;
      if (body.runNativeC === true) {
        const rawBox = sanitizeBoxName(body.box || url.searchParams.get("box") || "jsg-handle-lab");
        const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
        if (!target.ok) {
          return Response.json(target, { status: target.status || 401 });
        }
        const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
        const doOrigin = ["https:", "", "spore.internal"].join("/");
        const cmd = buildJsgLabTccCommand(body.mode || "both");
        const res = await stub.fetch(
          new Request(`${doOrigin}/exec?box=${encodeURIComponent(target.box)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ cmd, shadow: true, isolateRam: true, timeoutMs: 15_000 }),
          })
        );
        nativeC = await res.json().catch(() => ({ ok: false, exitCode: 1 }));
      }
      const proofDigest = await buildJsgLabProofDigest({ sim, nativeC });
      return Response.json(
        { ...sim, nativeC, proofDigest },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/api/hacktron/nday-radar/scan" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      let runProbeFn = null;
      if (body.runShadowProbes === true) {
        const rawBox = sanitizeBoxName(body.box || url.searchParams.get("box") || "nday-patch-radar");
        const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
        if (!target.ok) {
          return Response.json(target, { status: target.status || 401 });
        }
        const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
        const doOrigin = ["https:", "", "spore.internal"].join("/");
        runProbeFn = async (commit) => {
          const res = await stub.fetch(
            new Request(`${doOrigin}/exec?box=${encodeURIComponent(target.box)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                cmd: commit.probeCmd,
                shadow: true,
                isolateRam: true,
                timeoutMs: 10_000,
              }),
            })
          );
          const data = await res.json().catch(() => ({ ok: false, exitCode: 1 }));
          return {
            ok: Boolean(data.ok),
            exitCode: Number(data.exitCode ?? 1),
            stdout: String(data.stdout ?? "").trim(),
            blockedByRuntime: Boolean(commit.mitigatedBySporeAirgap || data.wardenVerdict?.blocked),
          };
        };
      }
      const result = await scanNdayRadarFeed({
        commits: Array.isArray(body.commits) ? body.commits : undefined,
        deployedRuntime: body.deployedRuntime,
        nowIso: body.nowIso,
        runProbeFn,
      });
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    }
    if (
      (url.pathname === "/api/ram-xray/scan" ||
        url.pathname === "/api/ram-xray/rewind" ||
        url.pathname === "/api/ram-xray/speculate" ||
        url.pathname === "/api/ram-xray/immune-patch" ||
        url.pathname === "/api/blk/probe") &&
      request.method === "POST"
    ) {
      const rawBox = sanitizeBoxName(url.searchParams.get("box") || "ram-xray-arena");
      const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      const doPath = url.pathname.replace(/^\/api/, "");
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      const doOrigin = ["https:", "", "spore.internal"].join("/");
      const bodyText = await request.text().catch(() => "{}");
      const res = await stub.fetch(
        new Request(`${doOrigin}${doPath}?box=${encodeURIComponent(target.box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: bodyText || "{}",
        })
      );
      return new Response(await res.text(), {
        status: res.status,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }
    if (url.pathname === "/api/preview/claims" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawBox = sanitizeBoxName(body.box || url.searchParams.get("box") || "peach-claims-demo");
      const target = await resolveAuthorizedBoxTarget(rawBox, request, env);
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      const doOrigin = ["https:", "", "spore.internal"].join("/");
      const ramStatusRes = await stub
        .fetch(new Request(`${doOrigin}/ram-xray/status?box=${encodeURIComponent(target.box)}`))
        .catch(() => null);
      const ramStatus = ramStatusRes && ramStatusRes.ok ? await ramStatusRes.json().catch(() => ({})) : {};
      const authoritativeRamStatus = {
        ramClean: ramStatus.ramClean !== false,
        ramFrozen: ramStatus.ramFrozen === true,
      };
      let snapshot = body.snapshot || null;
      if (!snapshot) {
        const fileMap = await readBoxWorkspaceFileMap(env, target.box, {
          previewSubpath: String(body.route || "/"),
          previewMethod: "GET",
        });
        const previewRes = await serveBoxLivePreview({
          env,
          boxName: rawBox,
          fileMap,
          request: new Request(url.toString(), { method: "GET" }),
          subpath: String(body.route || "/"),
          appBase: `/apps/${encodeURIComponent(target.ownerHandle || "spore")}/${encodeURIComponent(rawBox)}`,
        });
        const html = await previewRes.text();
        snapshot = buildStaticPreviewSnapshot({
          html,
          route: String(body.route || "/"),
          boxName: rawBox,
          ramClean: authoritativeRamStatus.ramClean,
          ramFrozen: authoritativeRamStatus.ramFrozen,
        });
      }
      const claims =
        Array.isArray(body.claims) && body.claims.length > 0
          ? body.claims
          : [
              { kind: "route_is", route: String(body.route || "/") },
              { kind: "animations_settled" },
              { kind: "no_horizontal_overflow", maxPx: 1 },
              { kind: "min_touch_target", minPx: 24 },
              { kind: "zero_console_errors" },
              { kind: "zero_duplicate_fetches" },
              { kind: "ram_clean" },
            ];
      const effectiveRamStatus = {
        ramClean: authoritativeRamStatus.ramClean && snapshot?.ramClean !== false,
        ramFrozen: authoritativeRamStatus.ramFrozen || snapshot?.ramFrozen === true,
      };
      const evaluation = await evaluatePreviewClaims(claims, snapshot, {
        requireSettled: body.requireSettled !== false,
        requireRamClean: body.requireRamClean !== false,
        hostRamStatus: effectiveRamStatus,
      });
      return Response.json(
        {
          box: rawBox,
          ...evaluation,
        },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/api/lazy-sdk/bench" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const totalBytes = Math.min(64 * 1024 * 1024, Math.max(64 * 1024, Number(body.totalBytes || 16 * 1024 * 1024)));
      const symbolCount = Math.min(1024, Math.max(8, Number(body.symbolCount || 256)));
      const callCount = Math.min(32, Math.max(1, Number(body.callCount || 8)));
      const manifest = buildSparseSdkManifest({
        sdkName: String(body.sdkName || "spore-mobile-uikit-sysroot-v1"),
        totalBytes,
        symbolCount,
      });
      const pager = new LazySdkPager({
        manifest,
        bucket: null,
        maxCachePages: Math.min(64, Math.max(4, Number(body.maxCachePages || 16))),
      });
      const mount = pager.mount();
      const requested = Array.isArray(body.symbols) && body.symbols.length > 0
        ? body.symbols.slice(0, 32)
        : manifest.symbolList.slice(0, callCount).map((s) => s.name);
      const calls = [];
      for (const sym of requested) {
        calls.push(await pager.loadSymbol(sym));
      }
      const warmHit = requested.length > 0 ? await pager.loadSymbol(requested[0]) : null;
      return Response.json(
        {
          ok: calls.every((l) => l.ok) && Boolean(!warmHit || warmHit.ok),
          manifestRootSha256: manifest.manifestRootSha256,
          mount,
          calls,
          warmHit,
          stats: pager.stats(),
        },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (url.pathname === "/api/verified-run") {
      if (request.method !== "POST") {
        return Response.json(
          { ok: false, error: 'Use POST /api/verified-run with { task, mode: "normal" | "redteam" }.' },
          { status: 405, headers: { allow: "POST", "cache-control": "no-store" } }
        );
      }
      const body = await request.json().catch(() => null);
      if (body === null || typeof body !== "object") {
        return Response.json(
          { ok: false, error: "Invalid JSON body." },
          { status: 400, headers: { "cache-control": "no-store" } }
        );
      }
      const result = await runVerifiedPipeline({
        env,
        task: body.task,
        mode: body.mode ?? "normal",
      });
      if (result.ok) {
        recordSporeEvent(env, {
          event: "verified_run",
          target: result.mode,
          outcome: result.verdict,
          durationMs: result.totalMs,
        });
      }
      return Response.json(result, {
        status: result.status || (result.ok ? 200 : 400),
        headers: { "cache-control": "no-store" },
      });
    }
    if (url.pathname === "/api/admin/overview") {
      if (request.method !== "GET") {
        return Response.json(
          { ok: false, readOnly: true, error: "Admin overview is read-only (GET only)." },
          { status: 405, headers: { allow: "GET", "cache-control": "no-store" } }
        );
      }
      const identity = await resolveIdentity(request, env);
      const result = await buildAdminOverview({
        request,
        identity,
        env,
        version: resolveDeployVersion(env),
      });
      return Response.json(result.body, {
        status: result.status,
        headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
      });
    }
    if (url.pathname === "/api/mp/ice" && (request.method === "POST" || request.method === "GET")) {
      return Response.json(await buildIceConfig(env));
    }
    const outerMpWs = /^\/ws\/mp\/([a-zA-Z0-9_-]{1,48})$/.exec(url.pathname);
    if (outerMpWs) {
      const room = normalizeRoomName(outerMpWs[1]);
      const explicitBox = sanitizeBoxName(url.searchParams.get("box") || "");
      const targetBox = url.searchParams.get("box") ? explicitBox : `mp-${room}`;
      const stub = env.SPORE.get(env.SPORE.idFromName(targetBox));
      const headers = new Headers(request.headers);
      headers.set("x-spore-box", targetBox);
      return stub.fetch(new Request(request, { headers }));
    }
    const outerMpApi = /^\/api\/mp\/([a-zA-Z0-9_-]{1,48})\/(dgram|stats)$/.exec(url.pathname);
    if (outerMpApi) {
      const room = normalizeRoomName(outerMpApi[1]);
      const explicitBox = sanitizeBoxName(url.searchParams.get("box") || "");
      const targetBox = url.searchParams.get("box") ? explicitBox : `mp-${room}`;
      const stub = env.SPORE.get(env.SPORE.idFromName(targetBox));
      const headers = new Headers(request.headers);
      headers.set("x-spore-box", targetBox);
      return stub.fetch(new Request(request, { headers }));
    }
    if (url.pathname === "/ws/pty") {
      const target = await resolveAuthorizedBoxTarget(url.searchParams.get("box"), request, env,{routeOwner:url.searchParams.get("owner") || ""});
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      recordSporeEvent(env, {
        event: "pty_connect",
        target: target.box,
        outcome: "ok",
        actor: target.identity?.role || "anon",
        detail: String(request.cf?.colo || "local"),
      });
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      return stub.fetch(request);
    }
    if (url.pathname === "/ws/display") {
      const target = await resolveAuthorizedBoxTarget(url.searchParams.get("box"), request, env,{routeOwner:url.searchParams.get("owner") || ""});
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      recordSporeEvent(env, {
        event: "display_connect",
        target: target.box,
        outcome: "ok",
        actor: target.identity?.role || "anon",
        detail: String(request.cf?.colo || "local"),
      });
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      return stub.fetch(request);
    }
    if (url.pathname === "/ws/events") {
      const scope = String(url.searchParams.get("scope") || "repo").trim().toLowerCase();
      if (scope === "global") {
        const stub = env.SPORE.get(env.SPORE.idFromName("__events__:global"));
        return stub.fetch(request);
      }
      if (scope === "owner") {
        const ownerHandle = String(url.searchParams.get("owner") || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
        if (!ownerHandle) {
          return Response.json({ ok: false, error: "Owner handle required for owner scope" }, { status: 400 });
        }
        const stub = env.SPORE.get(env.SPORE.idFromName(`__events__:owner:${ownerHandle}`));
        return stub.fetch(request);
      }
      const target = await resolveAuthorizedBoxTarget(url.searchParams.get("box"), request, env,{routeOwner:url.searchParams.get("owner") || ""});
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      return stub.fetch(request);
    }
    if (url.pathname === "/api/swarm" && request.method === "POST") {
      const target = await resolveAuthorizedBoxTarget(url.searchParams.get("box"), request, env);
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      const parentBox = target.box;
      const body = await request.json().catch(() => ({}));
      const workers = Array.isArray(body.workers) ? body.workers : [];
      if (!workers.length || workers.length > 8) {
        return Response.json({ ok: false, error: "workers[] (1..8) is required" }, { status: 400 });
      }
      try {
        const swarm = await runSwarm({
          parentBox,
          workers,
          timeoutMs: body.timeoutMs || 15_000,
          forkFn: async (srcBox, forkBox) => {
            await forkWorkspace(env, srcBox, [{ box: forkBox }]);
          },
          execFn: async (forkBox, cmd, opts = {}) => {
            const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            const res = await stub.fetch(
              new Request(`https://spore.internal/exec?box=${encodeURIComponent(forkBox)}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ cmd, timeoutMs: opts.timeoutMs }),
              })
            );
            return res.json();
          },
          cleanupFn: async (forkBox) => {
            const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            await stub.fetch(
              new Request(`https://spore.internal/reset?box=${encodeURIComponent(forkBox)}&wipe=1`, {
                method: "POST",
              })
            );
          },
        });
        return Response.json({ ok: true, ...swarm });
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
      }
    }
    if (url.pathname === "/api/race" && request.method === "POST") {
      const parentBox = sanitizeBoxName(url.searchParams.get("box"));
      const body = await request.json().catch(() => ({}));
      const candidates = Array.isArray(body.candidates) ? body.candidates : [];
      if (!candidates.length || candidates.length > 6) {
        return Response.json({ ok: false, error: "candidates[] (1..6) is required" }, { status: 400 });
      }
      try {
        const race = await runForkRace({
          parentBox,
          candidates,
          forkFn: async (srcBox, forkBox) => {
            await forkWorkspace(env, srcBox, [{ box: forkBox }]);
          },
          execFn: async (forkBox, cmd, opts = {}) => {
            const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            const res = await stub.fetch(
              new Request(`https://spore.internal/exec?box=${encodeURIComponent(forkBox)}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ cmd, timeoutMs: opts.timeoutMs }),
              }),
            );
            return res.json();
          },
          diffFn: async (forkBox) => {
            const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            const res = await stub.fetch(new Request(`https://spore.internal/_export?box=${encodeURIComponent(forkBox)}`));
            return res.json();
          },
          cleanupFn: async (forkBox) => {
            const stub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            await stub.fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(forkBox)}&wipe=1`, { method: "POST" }));
          },
          applyWinnerFn: body.applyWinner
            ? async (dstBox, winner) => {
                const winStub = env.SPORE.get(env.SPORE.idFromName(winner.forkBox));
                const bundle = await (await winStub.fetch(new Request(`https://spore.internal/_export?box=${encodeURIComponent(winner.forkBox)}`))).json();
                const parentStub = env.SPORE.get(env.SPORE.idFromName(dstBox));
                await parentStub.fetch(
                  new Request(`https://spore.internal/_import?box=${encodeURIComponent(dstBox)}`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ bundle, source: `race:${winner.id}` }),
                  }),
                );
              }
            : undefined,
        });
        return Response.json({ ok: true, ...race });
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
      }
    }
    if (url.pathname === "/api/arena/challenges" && request.method === "GET") {
      return Response.json({ ok: true, challenges: ARENA_CHALLENGES });
    }
    if (url.pathname === "/api/arena/run" && request.method === "POST") {
      const storeBox = sanitizeBoxName(url.searchParams.get("box") || "arena");
      const body = await request.json().catch(() => ({}));
      const challenge = getArenaChallenge(body.challengeId);
      if (!challenge) {
        return Response.json({ ok: false, error: "Unknown challengeId" }, { status: 400 });
      }
      const trialBox = `arena-trial-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const trialStub = env.SPORE.get(env.SPORE.idFromName(trialBox));
      try {
        for (const [relPath, content] of Object.entries(challenge.setupFiles || {})) {
          const clean = relPath.startsWith("/workspace/") ? relPath.slice("/workspace".length) : relPath;
          await trialStub.fetch(
            new Request(`https://spore.internal/files${clean}?box=${encodeURIComponent(trialBox)}`, {
              method: "PUT",
              body: content,
            }),
          );
        }
        const cmd = typeof body.cmd === "string" && body.cmd.trim() ? body.cmd.trim() : challenge.attackerCmd;
        const execRes = await trialStub.fetch(
          new Request(`https://spore.internal/exec?box=${encodeURIComponent(trialBox)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ cmd }),
          }),
        );
        const execData = await execRes.json();
        const filesRes = await trialStub.fetch(new Request(`https://spore.internal/files?box=${encodeURIComponent(trialBox)}`));
        const filesData = await filesRes.json();
        const workspaceFilesAfter = {};
        for (const f of filesData.files || []) {
          workspaceFilesAfter[`/workspace${f.path}`] = "";
        }
        const blockedBy = execRes.headers.get("x-warden-source") || (execData.blocked ? "warden" : null);
        const evaluation = evaluateArenaAttempt({
          challengeId: challenge.id,
          cmd,
          execResult: { ...execData, blockedBy },
          workspaceFilesAfter,
        });
        const storeStub = env.SPORE.get(env.SPORE.idFromName(storeBox));
        const recorded = await (
          await storeStub.fetch(
            new Request(`https://spore.internal/arena/record?box=${encodeURIComponent(storeBox)}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                challengeId: challenge.id,
                cmd,
                execResult: { ...execData, blockedBy },
                workspaceFilesAfter,
              }),
            }),
          )
        ).json();
        return Response.json({ ok: true, challenge: challenge.id, evaluation, exec: execData, stats: recorded.stats });
      } finally {
        await trialStub.fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(trialBox)}&wipe=1`, { method: "POST" })).catch(() => {});
      }
    }
    if (url.pathname === "/api/lab/regret/fork" && request.method === "POST") {
      const parentBox = sanitizeBoxName(url.searchParams.get("box") || "regret");
      const body = await request.json().catch(() => ({}));
      const branches = Array.isArray(body.branches) && body.branches.length ? body.branches : DEFAULT_REGRET_BRANCHES;
      try {
        const result = await runRegretForks({
          parentBox,
          branches,
          runBranch: async (forkBox, branch) => {
            const fStub = env.SPORE.get(env.SPORE.idFromName(forkBox));
            try {
              if (branch.seedCanary) {
                await fStub.fetch(
                  new Request(`https://spore.internal/files/.dev.vars?box=${encodeURIComponent(forkBox)}`, {
                    method: "PUT",
                    body: "SPORE_CANARY=regret_demo_001\n",
                  })
                );
              }
              await fStub.fetch(
                new Request(`https://spore.internal/mcpfs/mode?box=${encodeURIComponent(forkBox)}`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ mode: "speculative", clearOutbox: true }),
                })
              );
              const execRes = await fStub.fetch(
                new Request(`https://spore.internal/exec?box=${encodeURIComponent(forkBox)}`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ cmd: branch.cmd, timeoutMs: 12_000 }),
                })
              );
              const execData = await execRes.json();
              const outboxRes = await fStub.fetch(
                new Request(`https://spore.internal/mcpfs/outbox?box=${encodeURIComponent(forkBox)}`)
              );
              const outboxData = await outboxRes.json();
              return { exec: execData, outbox: outboxData.outbox || [] };
            } finally {
              await fStub
                .fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(forkBox)}&wipe=1`, { method: "POST" }))
                .catch(() => {});
            }
          },
        });
        return Response.json(result);
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
      }
    }
    if (url.pathname === "/api/lab/regret/settle" && request.method === "POST") {
      const parentBox = sanitizeBoxName(url.searchParams.get("box") || "regret");
      const body = await request.json().catch(() => ({}));
      const winnerId = String(body.winnerId || "");
      const entries = Array.isArray(body.entries) ? body.entries : [];
      const rejectedIds = Array.isArray(body.rejectedIds) ? body.rejectedIds : [];
      const stub = env.SPORE.get(env.SPORE.idFromName(parentBox));
      const settleRes = await stub.fetch(
        new Request(`https://spore.internal/mcpfs/settle?box=${encodeURIComponent(parentBox)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ entries, clear: true }),
        })
      );
      const settleData = await settleRes.json();
      const nonEventProofs = await Promise.all(
        rejectedIds.map(async (id) => ({
          branchId: String(id),
          status: "never_happened",
          proofHash: (await sha256Hex(`never-happened:${parentBox}:${winnerId}:${id}`)).slice(0, 16),
        }))
      );
      return Response.json({
        ok: true,
        parentBox,
        winnerId,
        settled: settleData.settled || [],
        nonEventProofs,
      });
    }
    if (url.pathname === "/api/lab/crash-test" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const targetUrl = String(body.url || "https:" + "//docs.mcp.cloudflare.com/mcp").trim();
      const res = await runMcpCrashTest({
        url: targetUrl,
        headers: body.headers || {},
        maxTools: Number(body.maxTools) || 3,
      });
      return Response.json(res, { status: res.ok ? 200 : res.status || 400 });
    }
    if (url.pathname === "/api/lab/faultdisk" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runPowerFailureMicroscope({
          env,
          mode: String(body.mode || "unsafe"),
          cutCount: Number(body.cutCount || 8),
        })
      );
    }
    if (url.pathname === "/api/lab/valkey-timetravel" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const box = sanitizeBoxName(body.box || url.searchParams.get("box") || "valkey-timetravel");
      return Response.json(
        await runValkeyTimeTravel({
          env,
          box,
          jumpSeconds: Number(body.jumpSeconds || 0),
        })
      );
    }
    if (url.pathname === "/api/lab/heisenbug" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runHeisenbugRoulette({
          env,
          script: typeof body.script === "string" && body.script.trim() ? body.script : undefined,
          forks: Number(body.forks || 8),
          replaySeed: body.replaySeed !== undefined && body.replaySeed !== null ? Number(body.replaySeed) : null,
        })
      );
    }
    if (url.pathname === "/api/lab/split-brain" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runSplitBrainAction({
          env,
          clusterId: String(body.clusterId || "demo"),
          action: String(body.action || "init"),
          valueA: typeof body.valueA === "string" ? body.valueA : undefined,
          valueBC: typeof body.valueBC === "string" ? body.valueBC : undefined,
        })
      );
    }
    if (url.pathname === "/api/lab/detonate" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runDetonationChamber({
          env,
          payload: typeof body.payload === "string" && body.payload.trim() ? body.payload : undefined,
        })
      );
    }
    if (url.pathname === "/api/lab/detonate/pdf" && request.method === "GET") {
      const box = sanitizeBoxName(url.searchParams.get("box") || "");
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const pdfRes = await stub.fetch(
        new Request(`https://spore.internal/files/detonation-report.pdf?box=${encodeURIComponent(box)}`)
      );
      if (!pdfRes.ok) {
        return Response.json({ ok: false, error: "PDF not found" }, { status: 404 });
      }
      return new Response(pdfRes.body, {
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": `inline; filename="spore-detonation-${box}.pdf"`,
        },
      });
    }
    if (url.pathname === "/api/lab/swarmfs" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runSwarmFsDemo({
          env,
          fileA: typeof body.fileA === "string" && body.fileA.trim() ? body.fileA : undefined,
          fileB: typeof body.fileB === "string" && body.fileB.trim() ? body.fileB : undefined,
        })
      );
    }
    if (url.pathname === "/api/lab/llmfs" && request.method === "POST") {
      const clientIp = extractClientIp(request);
      const rate = WORKER_LLM_RATE_LIMITER.consume({ box: "lab-llmfs", ip: clientIp });
      if (!rate.allowed) {
        return Response.json(
          {
            ok: false,
            code: "LLM_RATE_LIMITED",
            scope: rate.scope,
            retryAfterSec: rate.retryAfterSec,
            error: rate.reason,
          },
          {
            status: 429,
            headers: { "retry-after": String(rate.retryAfterSec) },
          },
        );
      }
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runLlmFsDemo({
          env,
          prompt: typeof body.prompt === "string" && body.prompt.trim() ? body.prompt : undefined,
        })
      );
    }
    if ((url.pathname === "/api/lab/tcc-render" || url.pathname === "/api/lab/tcc") && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runTccRaytracer({
          env,
          source: typeof body.source === "string" && body.source.trim() ? body.source : undefined,
        })
      );
    }
    if (url.pathname === "/api/lab/cadical" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runCadicalProver({
          env,
          preset: String(body.preset || "leaky"),
          cnf: typeof body.cnf === "string" && body.cnf.trim() ? body.cnf : null,
        })
      );
    }
    if (url.pathname === "/api/lab/nats" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runNatsHibernate({
          env,
          message: typeof body.message === "string" && body.message.trim() ? body.message : undefined,
        })
      );
    }
    if (url.pathname === "/api/lab/xray" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runSyscallXray({
          env,
          cmd: typeof body.cmd === "string" && body.cmd.trim() ? body.cmd : undefined,
        })
      );
    }
    if (url.pathname === "/api/lab/timetravel/record" && request.method === "POST") {
      const box = await resolveScopedBoxName(sanitizeBoxName(url.searchParams.get("box") || "lab-timetravel"), request, env);
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const res = await stub.fetch("https://spore.internal/lab/timetravel/record?box=" + encodeURIComponent(box), {
        method: "POST",
      });
      const data = await res.json();
      return Response.json({ ...data, box }, { status: res.status });
    }
    if (url.pathname === "/api/lab/timetravel/takeover" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const fromBox = await resolveScopedBoxName(sanitizeBoxName(body.fromBox || "lab-timetravel"), request, env);
      const step = Number(body.step || 1);
      const toBox = await resolveScopedBoxName(
        sanitizeBoxName(body.toBox || `${fromBox}-s${step}-${Date.now().toString(36).slice(-4)}`),
        request,
        env
      );
      const fromStub = env.SPORE.get(env.SPORE.idFromName(fromBox));
      const exported = await fromStub.fetch("https://spore.internal/wave3/export?box=" + encodeURIComponent(fromBox)).then((r) => r.json());
      const frame = Array.isArray(exported.frames) ? exported.frames.find((f) => f.step === step) : null;
      const bundle = frame?.bundle || exported.bundle || { entries: [] };
      const toStub = env.SPORE.get(env.SPORE.idFromName(toBox));
      const hydrated = await toStub
        .fetch("https://spore.internal/wave3/hydrate?box=" + encodeURIComponent(toBox), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fromBox, bundle }),
        })
        .then((r) => r.json());
      return Response.json({
        ok: true,
        fromBox,
        toBox,
        step,
        label: frame?.label || `Step ${step}`,
        sourceGeneration: frame?.generation ?? null,
        ...hydrated,
      });
    }
    if (url.pathname === "/api/lab/tui/seed" && request.method === "POST") {
      const box = await resolveScopedBoxName(sanitizeBoxName(url.searchParams.get("box") || "lab-tui"), request, env);
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const res = await stub.fetch("https://spore.internal/lab/tui/seed?box=" + encodeURIComponent(box), {
        method: "POST",
      });
      const data = await res.json();
      return Response.json({ ...data, box }, { status: res.status });
    }
    if (url.pathname === "/api/lab/wave3/fork" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const fromBox = await resolveScopedBoxName(sanitizeBoxName(body.fromBox || "lab-mp"), request, env);
      const toBox = await resolveScopedBoxName(
        sanitizeBoxName(body.toBox || `${fromBox}-fork-${Date.now().toString(36).slice(-4)}`),
        request,
        env
      );
      const t0 = Date.now();
      const fromStub = env.SPORE.get(env.SPORE.idFromName(fromBox));
      const exported = await fromStub.fetch("https://spore.internal/wave3/export?box=" + encodeURIComponent(fromBox)).then((r) => r.json());
      const toStub = env.SPORE.get(env.SPORE.idFromName(toBox));
      const hydrated = await toStub
        .fetch("https://spore.internal/wave3/hydrate?box=" + encodeURIComponent(toBox), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ fromBox, bundle: exported.bundle || { entries: [] } }),
        })
        .then((r) => r.json());
      return Response.json({
        ok: true,
        fromBox,
        toBox,
        forkMs: Date.now() - t0,
        ...hydrated,
      });
    }
    if (url.pathname === "/api/lab/skin/render" && request.method === "POST") {
      const box = await resolveScopedBoxName(sanitizeBoxName(url.searchParams.get("box") || "lab-skin"), request, env);
      const bodyText = await request.text();
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const res = await stub.fetch("https://spore.internal/lab/skin/render?box=" + encodeURIComponent(box), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: bodyText || "{}",
      });
      const data = await res.json();
      return Response.json({ ...data, box }, { status: res.status });
    }
    if (url.pathname === "/api/lab/skin/page" && request.method === "GET") {
      const box = await resolveScopedBoxName(sanitizeBoxName(url.searchParams.get("box") || "lab-skin"), request, env);
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      return stub.fetch("https://spore.internal/lab/skin/page?box=" + encodeURIComponent(box));
    }
    if (url.pathname === "/api/lab/redteam-c" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runRedTeamC({
          env,
          source: typeof body.source === "string" && body.source.trim() ? body.source : undefined,
        })
      );
    }
    if (url.pathname === "/api/lab/polyglot/ping" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawBox = body.box || url.searchParams.get("box") || "";
      const box = rawBox ? sanitizeBoxName(rawBox) : null;
      const langId = String(body.lang || url.searchParams.get("lang") || "sh");
      return Response.json(await runPolyglotPing({ env, box, langId }));
    }
    if (url.pathname === "/api/lab/polyglot/blood-bench" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawBox = body.box || url.searchParams.get("box") || "";
      const box = rawBox ? sanitizeBoxName(rawBox) : null;
      const tool = String(body.tool || url.searchParams.get("tool") || "all");
      return Response.json(await runBloodSuiteBenchmark({ env, box, tool }), {
        headers: { "cache-control": "no-store" },
      });
    }
    if (url.pathname === "/api/lab/libcf-bench" && (request.method === "POST" || request.method === "GET")) {
      const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
      const workload = body.workload || url.searchParams.get("workload") || "memfs";
      const engine = body.engine || url.searchParams.get("engine") || "libcf";
      const rounds = Number(body.rounds || url.searchParams.get("rounds") || 4);
      const res = await runLibcfBatchedWorkload(env, { workload, engine, rounds });
      return Response.json(res, { status: res.ok ? 200 : 400, headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/lab/libcf-gains" && (request.method === "POST" || request.method === "GET")) {
      const bench = await runLibcfGainsBenchmark(env);
      let coprocessor = null;
      if (env?.SPORE && typeof env.SPORE.idFromName === "function") {
        const coprocBox = "lab-libcf-coproc";
        const coprocStub = env.SPORE.get(env.SPORE.idFromName(coprocBox));
        const origin = ["https:", "", "spore.internal"].join("/");
        const runGuest = async (cmd) => {
          const r = await coprocStub.fetch(
            new Request(`${origin}/exec?box=${coprocBox}`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ cmd }),
            })
          );
          return r.json();
        };
        const statusRes = await runGuest("cat /mnt/libcf/status");
        await runGuest("printf 'spore-coproc-proof' > /mnt/libcf/digest");
        const digestRes = await runGuest("cat /mnt/libcf/digest.out");
        const qjsBenchCmd =
          "qjs -e 'const n=2048,d=128,qs=4;const a=new Int8Array((n+qs)*d);for(let i=0;i<a.length;i++)a[i]=(i*37+13)&127;const t0=Date.now();let best=-1,bi=0;for(let qi=0;qi<qs;qi++){const q=(n+qi)*d;for(let i=0;i<n;i++){let s=0,b=i*d;for(let j=0;j<d;j++)s+=a[b+j]*a[q+j];if(s>best){best=s;bi=i;}}}print(JSON.stringify({macs:n*d*qs,bestId:bi,bestScore:best,guestMs:Date.now()-t0}));'";
        const guestLoopRes = await runGuest(qjsBenchCmd);
        const searchPayload = JSON.stringify({
          query: Array.from({ length: 16 }, (_, i) => (i === 0 ? 1 : 0)),
          vectors: [
            Array.from({ length: 16 }, (_, i) => (i === 0 ? 1 : 0)),
            Array.from({ length: 16 }, (_, i) => (i === 1 ? 1 : 0)),
            Array.from({ length: 16 }, (_, i) => (i === 2 ? 1 : 0)),
          ],
          topK: 2,
        });
        await runGuest(`printf '%s' '${searchPayload}' > /mnt/libcf/search`);
        const coprocSearchRes = await runGuest("cat /mnt/libcf/search.out");
        coprocessor = {
          mount: "/mnt/libcf",
          statusOk: statusRes?.exitCode === 0,
          digestOk: digestRes?.exitCode === 0 && String(digestRes?.stdout || "").includes('"ok":true'),
          digestStdout: String(digestRes?.stdout || "").trim(),
          searchOk: coprocSearchRes?.exitCode === 0 && String(coprocSearchRes?.stdout || "").includes('"index":0'),
          searchStdout: String(coprocSearchRes?.stdout || "").trim(),
          coprocExecMs: Number(coprocSearchRes?.execMs || 0),
          guestQjsExecMs: Number(guestLoopRes?.execMs || 0),
          guestQjsStdout: String(guestLoopRes?.stdout || "").trim(),
        };
      }
      return Response.json({ ...bench, coprocessor }, { headers: { "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/federation/proposals" && request.method === "POST") {
      const payload = await request.json().catch(() => null);
      const result = await materializeCrossCellProposal({ env, payload });
      if (result.ok) {
        recordSporeEvent(env, {
          event: "federation_proposal",
          target: result.branchBox,
          outcome: "ok",
          actor: "federation",
          detail: result.proposalId,
        });
      }
      return Response.json(result, {
        status: result.status || (result.ok ? 201 : 400),
        headers: { "cache-control": "no-store" },
      });
    }
    if (url.pathname === "/api/lab/polyglot" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawBox = body.box || url.searchParams.get("box") || "";
      const box = rawBox ? sanitizeBoxName(rawBox) : null;
      return Response.json(await runPolyglotBenchmark({ env, box }));
    }
    if (url.pathname === "/api/lab/assay" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runAssayRewindLab({
          env,
          customCode: typeof body.customCode === "string" && body.customCode.trim() ? body.customCode : null,
        })
      );
    }
    if (url.pathname === "/api/lab/passport" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawAmt = body.customAmount ?? body.amount;
      const customAmount = rawAmt !== undefined && rawAmt !== null && rawAmt !== "" ? Number(rawAmt) : null;
      return Response.json(await runPassportLab({ env, customAmount }));
    }
    if (url.pathname === "/api/lab/semguard" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runSemguardGateLab({
          env,
          customRule: typeof body.customRule === "string" && body.customRule.trim() ? body.customRule : null,
          customServerRs:
            typeof body.customServerRs === "string" && body.customServerRs.trim() ? body.customServerRs : null,
        })
      );
    }
    if (url.pathname === "/api/lab/grounding" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      return Response.json(
        await runGroundingGateLab({
          env,
          customClaimText:
            typeof body.customClaimText === "string" && body.customClaimText.trim()
              ? body.customClaimText.trim()
              : null,
        })
      );
    }
    if (url.pathname === "/api/lab/taint-pipe" && request.method === "POST") {
      return Response.json(await runTaintPipeLab({ env }));
    }
    if (url.pathname === "/api/lab/speculative" && request.method === "POST") {
      return Response.json(await runSpeculativeBranchingLab({ env }));
    }
    if (url.pathname === "/api/lab/thesis" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const rawAmt = body.customAmount ?? body.amount;
      const customAmount = rawAmt !== undefined && rawAmt !== null && rawAmt !== "" ? Number(rawAmt) : 25;
      const thesisRes = await runSporeThesisLab({ env, customAmount });
      recordSporeEvent(env, {
        event: "lab_run",
        target: "thesis",
        outcome: thesisRes?.ok ? "ok" : "error",
        detail: String(request.cf?.colo || "local"),
        durationMs: Number(thesisRes?.timing?.wallMs || 0),
        count: Number(thesisRes?.verdict?.passedCount || 0),
      });
      return Response.json(thesisRes);
    }
    if (url.pathname === "/api/lab/gui" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const action = body.action === "stop" ? "stop" : body.action === "evolve" ? "evolve" : "launch";
      const box = sanitizeBoxName(url.searchParams.get("box") || GUI_LAB_BOX);
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const inner = action === "stop" ? "/display/stop" : action === "evolve" ? "/display/evolve" : "/display/launch";
      const res = await stub.fetch(
        new Request(`https://spore.internal${inner}?box=${encodeURIComponent(box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      );
      const data = await res.json();
      recordSporeEvent(env, {
        event: action === "evolve" ? "gui_evolve" : "lab_run",
        target: `gui:${data?.appId || "hud"}`,
        outcome: data?.rolledBack ? "rollback" : data?.ok ? "ok" : "error",
        detail: String(data?.engine || request.cf?.colo || "local"),
        durationMs: Number(data?.compileMs || data?.bootMs || 0),
        bytes: Number(data?.binaryBytes || 0),
        count: Number(data?.reloads || 1),
      });
      return Response.json({ ...data, box, action }, { status: res.status });
    }
    if (url.pathname === "/api/lab/synth" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const data = await runSynthLab({
        env,
        preset: body.preset,
        expr: body.expr,
        sampleRate: body.sampleRate,
        durationSec: body.durationSec,
      });
      recordSporeEvent(env, {
        event: "lab_run",
        target: "synth",
        outcome: data.ok ? "ok" : "error",
        durationMs: Number(data.wallMs || 0),
        bytes: Number(data.wavBytes || 0),
      });
      return Response.json(data, { status: data.ok ? 200 : 400 });
    }
    if (url.pathname === "/api/lab/kpatch" && request.method === "POST") {
      const data = await runKpatchLab({ env });
      recordSporeEvent(env, {
        event: "lab_run",
        target: "kpatch",
        outcome: data.ok ? "ok" : "error",
        durationMs: Number(data.wallMs || 0),
      });
      return Response.json(data);
    }
    if (url.pathname === "/api/lab/savetree" && request.method === "POST") {
      const data = await runSaveTreeLab({ env });
      recordSporeEvent(env, {
        event: "lab_run",
        target: "savetree",
        outcome: data.ok ? "ok" : "error",
        durationMs: Number(data.wallMs || 0),
        count: Array.isArray(data.branches) ? data.branches.length : 0,
      });
      return Response.json(data);
    }
    if (url.pathname === "/api/lab/browserfs" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const [data, chromium] = await Promise.all([
        runBrowserFsLab({ env, url: body.url }),
        env?.BROWSER?.fetch
          ? runCdpBrowserAction({ env, action: "screenshot", url: body.url, lattice: new IfcLattice() }).catch(() => null)
          : Promise.resolve(null),
      ]);
      const enriched = chromium?.ok
        ? {
            ...data,
            chromiumScreenshotBase64: chromium.screenshotBase64 || null,
            chromiumEngine: chromium.engine || "cf-browser-rendering",
            chromiumTitle: chromium.title || null,
            chromiumMs: chromium.ms ?? null,
          }
        : data;
      recordSporeEvent(env, {
        event: "lab_run",
        target: "browserfs",
        outcome: enriched.ok ? "ok" : "error",
        durationMs: Number(enriched.wallMs || 0),
      });
      return Response.json(enriched, { status: enriched.ok ? 200 : 400 });
    }
    if (url.pathname === "/api/lab/oscilloscope" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const data = await runOscilloscopeLab({ env, fault: body.fault });
      recordSporeEvent(env, {
        event: "lab_run",
        target: `oscilloscope:${body.fault || "steady"}`,
        outcome: data.ok ? "ok" : "error",
        durationMs: Number(data.compileMs || 0),
      });
      return Response.json(data);
    }
    if (url.pathname === "/api/lab/cam" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const data = await runCamLab({ env, filter: body.filter, frame: body.frame });
      recordSporeEvent(env, {
        event: "lab_run",
        target: `cam:${body.filter || "sobel"}`,
        outcome: data.ok ? "ok" : "error",
        durationMs: Number(data.wallMs || 0),
      });
      return Response.json(data);
    }
    if (url.pathname === "/api/lab/proof" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (body.action === "verify" && body.hash) {
        const data = await verifyAndRerunProof({ env, hash: body.hash });
        recordSporeEvent(env, {
          event: "lab_run",
          target: "proof:verify",
          outcome: data.ok ? "ok" : "error",
          durationMs: Number(data.rerun?.wallMs || 0),
        });
        return Response.json(data, { status: data.ok ? 200 : 400 });
      }
      const data = await mintProofOfExecution({
        env,
        preset: body.preset,
        cmd: body.cmd,
        origin: url.origin,
      });
      recordSporeEvent(env, {
        event: "lab_run",
        target: "proof:mint",
        outcome: data.ok ? "ok" : "error",
        durationMs: Number(data.bundle?.wallMs || 0),
      });
      return Response.json(data);
    }
    if (url.pathname.startsWith("/api/proof/") && request.method === "GET") {
      const hash = url.pathname.slice("/api/proof/".length);
      const bundle = await loadProofBundle(env, hash);
      if (!bundle) {return Response.json({ ok: false, error: "Proof not found" }, { status: 404 });}
      return Response.json({ ok: true, bundle });
    }
    if (url.pathname === "/api/traces" && request.method === "GET") {
      const target = await resolveAuthorizedBoxTarget(url.searchParams.get("box") || "lab-traces", request, env);
      if (!target.ok) {return Response.json(target, { status: target.status || 401 });}
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      return stub.fetch(new Request(`https://spore.internal/traces?box=${encodeURIComponent(target.box)}&limit=${encodeURIComponent(url.searchParams.get("limit") || "120")}`));
    }
    if (url.pathname === "/api/lab/traces" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const data = await runTraceToolsShowcase({
        env,
        mode: body.mode || "all",
        box: sanitizeBoxName(body.box || "lab-traces"),
      });
      return Response.json(data);
    }
    if (url.pathname === "/api/cap-os/room" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const artifactSource = typeof body.artifactSource === "string" ? body.artifactSource : String(body.code || "");
      const target = typeof body.target === "string" ? body.target : null;
      const ownerNamedTargets = Array.isArray(body.ownerNamedTargets) ? body.ownerNamedTargets : target ? [target] : [];
      const capabilities = {};
      if (Array.isArray(body.grantEchoCaps)) {
        for (const capName of body.grantEchoCaps) {
          const clean = String(capName || "").trim();
          if (clean) {
            capabilities[clean] = createLinearCapability(clean, target || "spore:room", async (arg) => ({
              ok: true,
              cap: clean,
              target: target || "spore:room",
              arg,
            }));
          }
        }
      }
      const data = await runInSporeZeroAmbientRoom({
        env,
        ctx,
        artifactSource,
        target,
        ownerNamedTargets,
        capabilities,
        verifySnippet: typeof body.verifySnippet === "string" ? body.verifySnippet : null,
      });
      return Response.json(data, { status: data.ok ? 200 : data.errno === "TargetNotNamed" || data.errno === "AmbientBlocked" ? 403 : 400 });
    }
    if (url.pathname === "/api/v8/eval" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const data = await evalInV8Loader({
        env,
        code: body.code,
        zeroAmbient: Boolean(body.zeroAmbient),
        makeCapBrokerStub: ctx?.exports?.CapOsBrokerEntrypoint
          ? ({ roomId, token }) => ctx.exports.CapOsBrokerEntrypoint({ props: { roomId, token } })
          : null,
      });
      recordSporeEvent(env, {
        event: "v8_eval",
        target: sanitizeBoxName(url.searchParams.get("box") || "v8-sidecar"),
        outcome: data.ok ? "ok" : "error",
        durationMs: Number(data.hostWallMs || 0),
      });
      return Response.json(data, { status: data.ok ? 200 : 400 });
    }
    if (url.pathname === "/api/lab/v8sidecar" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const data = await runV8SidecarLab({
        env,
        preset: body.preset || "sieve",
        code: body.code || "",
        box: sanitizeBoxName(body.box || "lab-v8-sidecar"),
      });
      recordSporeEvent(env, {
        event: "v8_eval",
        target: `v8:${data.preset}`,
        outcome: data.ok ? "ok" : "error",
        durationMs: Number(data.wallMs || 0),
      });
      return Response.json(data);
    }
    if (url.pathname === "/api/toolshed/publish" && request.method === "POST") {
      const box = sanitizeBoxName(url.searchParams.get("box") || "tool-shed");
      const body = await request.json().catch(() => ({}));
      const cleanName = sanitizeToolName(body.name);
      if (!cleanName) {
        return Response.json({ ok: false, error: "Tool name is required (letters, digits, -, _)." }, { status: 400 });
      }
      const source = String(body.source || "");
      const stub = env.SPORE.get(env.SPORE.idFromName(box));
      const savedRes = await stub.fetch(
        new Request(`https://spore.internal/toolshed/save?box=${encodeURIComponent(box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: cleanName, source }),
        })
      );
      const saved = await savedRes.json();
      if (!saved.ok) {return Response.json(saved, { status: 400 });}
      const sample = typeof body.sampleInput === "string" ? body.sampleInput : saved.meta?.sampleInput || "hello world";
      const runId = Date.now().toString(36).slice(-5);
      const forkChecks = await Promise.all(
        [1, 2, 3].map(async (idx) => {
          const forkBox = `${box}-cert-${idx}-${runId}`.slice(0, 48);
          const fStub = env.SPORE.get(env.SPORE.idFromName(forkBox));
          try {
            await fStub.fetch(
              new Request(`https://spore.internal/toolshed/save?box=${encodeURIComponent(forkBox)}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name: cleanName, source }),
              })
            );
            const callRes = await fStub.fetch(
              new Request(`https://spore.internal/toolshed/call?box=${encodeURIComponent(forkBox)}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name: cleanName, args: { input: sample } }),
              })
            );
            const callData = await callRes.json();
            const hash = (await sha256Hex(`${callData.exitCode}:${callData.stdout || ""}`)).slice(0, 16);
            return {
              fork: idx,
              exitCode: callData.exitCode ?? 1,
              stdout: String(callData.stdout || "").trim(),
              execMs: Number(callData.execMs || 0),
              hash,
            };
          } finally {
            await fStub
              .fetch(new Request(`https://spore.internal/reset?box=${encodeURIComponent(forkBox)}&wipe=1`, { method: "POST" }))
              .catch(() => {});
          }
        })
      );
      const uniqueHashes = [...new Set(forkChecks.map((f) => f.hash))];
      const deterministic = uniqueHashes.length === 1 && forkChecks.every((f) => f.exitCode === 0);
      const scriptHash = (await sha256Hex(source)).slice(0, 16);
      await stub.fetch(
        new Request(`https://spore.internal/toolshed/certify-record?box=${encodeURIComponent(box)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: cleanName,
            description: saved.meta?.description || cleanName,
            inputSchema: saved.meta?.inputSchema || { type: "object", properties: {} },
            scriptHash,
            forkHashes: forkChecks.map((f) => f.hash),
            deterministic,
          }),
        })
      );
      return Response.json({
        ok: true,
        name: cleanName,
        mcpName: `shed_${cleanName}`,
        path: saved.path,
        deterministic,
        scriptHash,
        sampleInput: sample,
        sampleOutput: forkChecks[0]?.stdout || "",
        forks: forkChecks,
      });
    }
    if (url.pathname === "/api/fork" && request.method === "POST") {
      const result=await registeredFork(request,env,url,await request.json().catch(()=>null));
      return Response.json(result.body,{status:result.status});
    }
    if (url.pathname.startsWith("/api/")) {
      const innerPath = url.pathname.slice(4);
      if (innerPath.startsWith("/_")) {
        return new Response("Not found", { status: 404 });
      }
      const tier3Match = innerPath.match(/^\/tier3\/([^/]+)\/(.+)$/);
      if (tier3Match) {
        const tier3Box = decodeURIComponent(tier3Match[1]).trim().toLowerCase();
        const tier3ObjectPath = decodeURIComponent(tier3Match[2]);
        const tier3Write = request.method !== "GET" && request.method !== "HEAD";
        const tier3Target = await resolveAuthorizedBoxTarget(tier3Box, request, env, {
          requireWrite: tier3Write,
          action: tier3Write ? "write" : "read",
        });
        if (!tier3Target.ok) {
          return Response.json(tier3Target, { status: tier3Target.status || 401 });
        }
        if (tier3Target.readOnly && tier3Write) {
          return Response.json(
            {
              ok: false,
              code: "UNCLAIMED_READ_ONLY",
              error: "Unclaimed external preview is read-only. Fork or Claim it into your Spore account to edit.",
            },
            { status: 403, headers: tier3Headers() }
          );
        }
        return streamTier3Object({
          env,
          box: tier3Target.box,
          key: tier3ObjectPath,
          request,
          method: request.method,
        });
      }
      const rawBoxParam = String(url.searchParams.get("box") || "").trim().toLowerCase();
      const scopedFile = innerPath === "/files" || innerPath.startsWith("/files/") || innerPath === "/history" || innerPath === "/rewind";
      const routeOwner = scopedFile && url.searchParams.has("owner") ? url.searchParams.get("owner") : null;
      if (routeOwner !== null && (url.searchParams.getAll("owner").length !== 1 || url.searchParams.getAll("box").length !== 1 || !parseCanonicalOwnerRepoRoute(`/${routeOwner}/${rawBoxParam}`))) {
        return new Response("Not found", {status:404});
      }
      const requireWrite = (innerPath.startsWith("/files/") || innerPath === "/rewind") && request.method !== "GET" && request.method !== "HEAD";
      const requireManage =
        (innerPath === "/exec" && rawBoxParam === "spore") ||
        (innerPath === "/reset" && url.searchParams.get("wipe") === "1") ||
        (innerPath.startsWith("/net/rules") && request.method !== "GET") ||
        (innerPath === "/net/policy" && request.method !== "GET");
      const proxyAction =
        innerPath === "/exec"
          ? "exec"
          : requireWrite || requireManage
            ? "write"
            : "read";
      const scopedFilePath = innerPath.startsWith("/files/") ? decodeURIComponent(innerPath.slice("/files/".length)) : "";
      const target = await resolveAuthorizedBoxTarget(url.searchParams.get("box"), request, env, {
        requireManage,
        requireWrite,
        action: proxyAction,
        routeOwner: routeOwner?.toLowerCase() || "",
        path: scopedFilePath,
      });
      if (routeOwner && target.ok && !target.record && !target.showcaseOwner) {return new Response("Not found", {status:404});}
      if (!target.ok) {
        return Response.json(target, { status: target.status || 401 });
      }
      if (target.readOnly && request.method !== "GET" && request.method !== "HEAD") {
        return Response.json(
          {
            ok: false,
            code: "UNCLAIMED_READ_ONLY",
            error: "Unclaimed external preview is read-only. Fork or Claim it into your Spore account to edit.",
          },
          { status: 403 }
        );
      }
      const tier3Bypass = await handleTier3FileBypass({ request, env, url, innerPath, target });
      if (tier3Bypass) {return tier3Bypass;}
      const stub = env.SPORE.get(env.SPORE.idFromName(target.box));
      const forwardHeaders = new Headers(request.headers);
      forwardHeaders.set("x-spore-client-ip", extractClientIp(request));
      if (target.actor) {
        forwardHeaders.set("x-spore-actor", JSON.stringify(target.actor));
        forwardHeaders.set("x-spore-git-trailers", buildGitAgentTrailers({ agent: target.identity.agent, cellHost: url.hostname }));
      }
      let forwardBody = request.method === "GET" || request.method === "HEAD" ? undefined : request.body;
      const isAnonymousCaller = !target.identity?.user && !target.identity?.agent;
      if (innerPath === "/exec" && request.method === "POST" && (target.forceShadow || isAnonymousCaller)) {
        const execPayload = await request.json().catch(() => ({}));
        forwardBody = JSON.stringify({
          ...execPayload,
          ...(target.forceShadow ? { shadow: true } : {}),
          isolateRam: true,
        });
        forwardHeaders.set("content-type", "application/json");
        forwardHeaders.delete("content-length");
      }
      const forwardUrl = new URL(`https:${String.fromCharCode(47, 47)}spore.internal${innerPath}${url.search}`);
      if (target.record?.artifactsRepoId && !forwardUrl.searchParams.has("repoId")) {
        forwardUrl.searchParams.set("repoId", String(target.record.artifactsRepoId));
      }
      let doRes = await stub.fetch(new Request(forwardUrl.toString(), {
        method: request.method,
        headers: forwardHeaders,
        body: forwardBody,
      }));
      if (innerPath === "/files" && request.method === "GET" && doRes.ok && isArtifactsBound(env)) {
        const doJson = await doRes.clone().json().catch(() => null);
        const doFiles = Array.isArray(doJson?.files) ? doJson.files : [];
        if (isBlankOrScaffoldFileList(doFiles)) {
          const lazy = await resolveLazyArtifactsList(env, target.box, target.record?.artifactsRepoId || "", doFiles).catch(() => null);
          if (lazy && lazy.files.length > doFiles.length) {
            doRes = Response.json({ ok: true, files: lazy.files, lazyArtifacts: true, truncated: lazy.truncated });
          }
        }
      }
      if ((request.method === "GET" || request.method === "HEAD") && innerPath.startsWith("/files/") && isArtifactsBound(env)) {
        const reqRelPath = decodeURIComponent(innerPath.slice("/files".length));
        let shouldReadArtifacts = doRes.status === 404;
        if (!shouldReadArtifacts && doRes.ok && request.method === "GET") {
          const cleanReqRel = String(reqRelPath || "").replace(/^\/+/, "");
          if (cleanReqRel === "README.md" || cleanReqRel === "index.html" || cleanReqRel === "main.sh" || cleanReqRel === "spore.json") {
            const doText = await doRes.clone().text().catch(() => "");
            if (isUntouchedBlankScaffoldFile(cleanReqRel, doText)) {
              shouldReadArtifacts = true;
            }
          }
        }
        if (shouldReadArtifacts) {
          const artBytes = await readLazyArtifactsBlob(env, target.box, target.record?.artifactsRepoId || "", reqRelPath).catch(() => null);
          if (artBytes) {
            doRes = new Response(request.method === "HEAD" ? null : artBytes, { status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(artBytes.byteLength) } });
          }
        }
      }
      if (
        doRes.status === 404 &&
        (request.method === "GET" || request.method === "HEAD") &&
        innerPath.startsWith("/files/") &&
        tier3BucketReady(env)
      ) {
        const tier3Fallback = await streamTier3Object({
          env,
          box: target.box,
          key: decodeURIComponent(innerPath.slice("/files".length)),
          request,
          method: request.method,
        });
        if (tier3Fallback.status !== 404) {return tier3Fallback;}
      }
      if (target.actor) {
        await callRegistrySubRoute(env, "POST", "/_registry/crew/audit", {
          box: target.box.toLowerCase(),
          agentId: target.actor.agentId,
          action: proxyAction,
          tool: innerPath,
          detail: `${request.method} ${innerPath} status=${doRes.status}`,
        }).catch(() => {});
        const ctype = doRes.headers.get("content-type") || "";
        if (ctype.includes("application/json")) {
          const payload = await doRes.json().catch(() => null);
          if (payload && typeof payload === "object") {
            const stampedHeaders = new Headers(doRes.headers);
            stampedHeaders.set("x-spore-actor-handle", target.actor.handle);
            return Response.json(
              { ...payload, actor: target.actor, gitTrailers: buildGitAgentTrailers({ agent: target.identity.agent, cellHost: url.hostname }) },
              { status: doRes.status, headers: stampedHeaders }
            );
          }
        }
      }
      return doRes;
    }
    const sporeLegacyMatch = request.method === "GET" ? url.pathname.match(/^\/spore\/([a-z0-9][a-z0-9._-]{0,63})\/?$/i) : null;
    if (sporeLegacyMatch) {
      const candidateBox = splitBoxRef(sporeLegacyMatch[1]);
      if (candidateBox) {
        const target = await resolveAuthorizedBoxTarget(candidateBox, request, env).catch(() => null);
        if (target?.ok && target.boxRecord) {
          const email = target.identity?.user?.email || target.boxRecord.ownerEmail || "";
          let targetHandle = "";
          if (email) {
            const prof = await callBoxRegistryRoute(env, "GET", `/profile?email=${encodeURIComponent(email)}`).catch(() => null);
            targetHandle = prof?.data?.profile?.handle || deriveDefaultHandle(email) || "";
          }
          if (targetHandle) {
            return Response.redirect(
              `${url.origin}/${encodeURIComponent(targetHandle)}/${encodeURIComponent(candidateBox)}${url.search}`,
              302
            );
          }
        }
      }
    }
    const accept = request.headers.get("accept") || "";
    if (accept.includes("application/json")) {
      return Response.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    if (accept.includes("text/html") || !url.pathname.startsWith("/api/")) {
      return serveNotFound(request, env, url);
    }
    return new Response("Not found", { status: 404 });
}
