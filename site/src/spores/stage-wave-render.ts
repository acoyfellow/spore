import type { Html } from "effect/ui/html";
import type { WaveHubState } from "./stage-wave-interactive";
import { renderCellStage } from "./stage-cell";
import { renderWorkflowsStage } from "./stage-workflows";
import { renderMemFsStage } from "./stage-memfs";
import { renderQueuesStage } from "./stage-queues";
import { renderIcebergStage } from "./stage-iceberg";
import { renderMailFsStage } from "./stage-mailfs";
import { renderAiGwStage } from "./stage-aigw";
import { renderGroveStage } from "./stage-grove";
import { renderIfcVerifyStage } from "./stage-ifc-verify";
import { renderOfflineStage } from "./stage-offline";
import { renderCfFsStage } from "./stage-cffs";
import { renderMarioVmStage } from "./stage-mariovm";
import { renderTier10Stage } from "./stage-tier10";
import { renderThreeLabStage } from "./stage-three-labs";
import { renderMarionetteStage } from "./stage-marionette";

export function renderWaveLabStage<M>(
  h: Html.H<M>,
  lab: string,
  st: WaveHubState,
  onAction: (action: string, arg?: string) => M,
  onField: (field: string, value: string) => M
) {
  switch (lab) {
    case "cell":
      return renderCellStage(h, st.cell, {
        onWorkerName: (v) => onField("cell.workerName", v),
        onAccountId: (v) => onField("cell.accountId", v),
        onCellUrl: (v) => onField("cell.cellUrl", v),
        onToggleBinding: (id) => onField("cell.toggleBinding", id),
        onGeneratePlan: () => onAction("cell.plan"),
        onConnectCell: () => onAction("cell.connect"),
        onDisconnectCell: () => onAction("cell.disconnect"),
      });
    case "cffs":
      return renderCfFsStage(h, st.cffs, {
        onQueryChange: (v) => onField("cffs.query", v),
        onRun: () => onAction("cffs.run"),
      });
    case "mariovm":
      return renderMarioVmStage(h, st.mariovm, {
        onDslChange: (v) => onField("mariovm.dsl", v),
        onGasChange: (v) => onField("mariovm.gas", v),
        onRun: () => onAction("mariovm.run"),
        onPreset: (id) => onField("mariovm.preset", id),
      });
    case "xnu-edge":
    case "killjoy":
    case "heist-os":
    case "cast-mario":
    case "talkto":
    case "train-do":
      return renderTier10Stage(h, lab, st.tier10, {
        onRun: (id) => onAction("tier10.run", id),
        onField,
      });
    case "kernel3d":
    case "universes":
    case "splat":
    case "world3d":
    case "swarm3d":
      return renderThreeLabStage(h, lab, st.three, {
        onRun: (id, extra) => onAction("three.run", extra !== undefined ? `${id}::${extra}` : id),
        onField,
      });
    case "circuit":
    case "policy-circuit":
    case "divergence":
      return renderMarionetteStage(h, lab, st.marionette, {
        onRun: (id, extra) => onAction("marionette.run", extra !== undefined ? `${id}::${extra}` : id),
        onField,
      });
    case "workflows":
      return renderWorkflowsStage(h, st.workflows, {
        onStart: () => onAction("workflows.start"),
        onApprove: () => onAction("workflows.approve"),
        onReject: () => onAction("workflows.reject"),
      });
    case "memfs":
      return renderMemFsStage(h, st.memfs, {
        onQueryChange: (v) => onField("memfs.query", v),
        onSearch: () => onAction("memfs.search"),
        onDocTitle: (v) => onField("memfs.docTitle", v),
        onDocBody: (v) => onField("memfs.docBody", v),
        onUpsert: () => onAction("memfs.upsert"),
      });
    case "queues":
      return renderQueuesStage(h, st.queues, {
        onRunDemo: () => onAction("queues.demo"),
        onReplayDlq: () => onAction("queues.replay"),
      });
    case "iceberg":
      return renderIcebergStage(h, st.iceberg, {
        onRun: () => onAction("iceberg.run"),
      });
    case "mailfs":
      return renderMailFsStage(h, st.mailfs, {
        onRun: () => onAction("mailfs.run"),
      });
    case "aigw":
      return renderAiGwStage(h, st.aigw, {
        onRun: () => onAction("aigw.run"),
      });
    case "grove":
      return renderGroveStage(h, st.grove, {
        onRunGrove: () => onAction("grove.run"),
        onRunDet: () => onAction("grove.det"),
        onRunQjsSnap: () => onAction("grove.qjs"),
      });
    case "ifcverify":
      return renderIfcVerifyStage(h, st.ifcverify, {
        onRunDual: () => onAction("ifc.dual"),
        onRunApk: () => onAction("ifc.apk", "rg"),
      });
    case "offline":
      return renderOfflineStage(h, st.offline, {
        onCmdChange: (v) => onField("offline.cmd", v),
        onRunLocal: () => onAction("offline.run"),
        onSyncToCell: () => onAction("offline.sync"),
      });
    default:
      return h.div.class("p-4 text-xs text-[#4e6154]").children("Select a lab to run.");
  }
}
