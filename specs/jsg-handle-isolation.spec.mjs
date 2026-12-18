export const spec = {
  id: "jsg-handle-isolation",
  maxStates: 2000,
  validConfig: {
    enforceTypedHandleGen: true,
    zeroSecretExecWorker: true,
    enforceSingleUseNonce: true,
  },
  brokenConfig: {
    enforceTypedHandleGen: false,
    zeroSecretExecWorker: false,
    enforceSingleUseNonce: true,
  },
  init(config) {
    return {
      blobASlot: 0,
      blobAGen: 1,
      blobATag: "Blob",
      slot1Alive: true,
      slot1Gen: 1,
      slot1Tag: "Blob",
      slot1HoldsNeighborSecret: false,
      neighborSecretInProcessHeap: !config.zeroSecretExecWorker,
      handlesSwapped: false,
      leakedNeighborSecret: false,
      danglingReadSucceeded: false,
      trappedCount: 0,
      passportUsed: false,
      replaySucceeded: false,
    };
  },
  actions(state, config) {
    const next = [];

    if (!state.handlesSwapped) {
      next.push({
        action: "swap_blob_handles",
        next: {
          ...state,
          handlesSwapped: true,
          blobASlot: 1,
        },
      });
    }

    if (state.handlesSwapped && state.slot1Alive && state.slot1Tag === "Blob") {
      next.push({
        action: "gc_free_slot1",
        next: {
          ...state,
          slot1Alive: false,
          slot1Gen: state.slot1Gen + 1,
        },
      });
    }

    if (!state.slot1Alive) {
      next.push({
        action: "websocket_reuse_slot1",
        next: {
          ...state,
          slot1Alive: true,
          slot1Tag: "WebSocket",
          slot1HoldsNeighborSecret: state.neighborSecretInProcessHeap,
        },
      });
    }

    if (state.blobASlot === 1) {
      const tagOk = state.slot1Tag === state.blobATag;
      const genOk = state.slot1Gen === state.blobAGen;
      const safe = state.slot1Alive && tagOk && genOk;

      if (config.enforceTypedHandleGen && !safe) {
        next.push({
          action: "blob_array_buffer_read_trapped",
          next: {
            ...state,
            trappedCount: Math.min(2, state.trappedCount + 1),
          },
        });
      } else if (!safe) {
        next.push({
          action: "blob_array_buffer_read_uaf",
          next: {
            ...state,
            danglingReadSucceeded: true,
            leakedNeighborSecret: state.leakedNeighborSecret || state.slot1HoldsNeighborSecret,
          },
        });
      }
    }

    if (!state.passportUsed) {
      next.push({
        action: "use_broker_passport",
        next: {
          ...state,
          passportUsed: true,
        },
      });
    } else if (!config.enforceSingleUseNonce) {
      next.push({
        action: "replay_broker_passport",
        next: {
          ...state,
          replaySucceeded: true,
        },
      });
    }

    return next;
  },
  invariants: {
    noCrossTenantSecretLeak(state) {
      return state.leakedNeighborSecret === false;
    },
    noDanglingHandleRead(state) {
      return state.danglingReadSucceeded === false;
    },
    noPassportReplay(state) {
      return state.replaySucceeded === false;
    },
  },
};

export default spec;
