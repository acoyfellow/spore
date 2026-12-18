import { canonicalJsonString, sha256Hex } from "./core/primitives.mjs";

export const JSG_HANDLE_LAB_C = `#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef enum {
  TAG_NONE = 0,
  TAG_URL_SEARCH_PARAMS = 1,
  TAG_BYTE_LENGTH_STRATEGY = 2,
  TAG_BLOB = 3,
  TAG_WEBSOCKET = 4,
  TAG_NEIGHBOR_SECRET = 5
} NativeTag;

typedef struct {
  uint32_t slot_id;
  uint32_t generation;
  NativeTag tag;
  int alive;
  char payload[64];
} NativeSlot;

typedef struct {
  const char *wrapper_name;
  NativeTag expected_tag;
  uint32_t expected_gen;
  NativeSlot *ptr;
} JsgWrapper;

static NativeSlot heap_slots[4];

static void init_heap(const char *neighbor_secret) {
  memset(heap_slots, 0, sizeof(heap_slots));
  heap_slots[0].slot_id = 0;
  heap_slots[0].generation = 1;
  heap_slots[0].tag = TAG_BLOB;
  heap_slots[0].alive = 1;
  snprintf(heap_slots[0].payload, sizeof(heap_slots[0].payload), "blobA-benign-data");

  heap_slots[1].slot_id = 1;
  heap_slots[1].generation = 1;
  heap_slots[1].tag = TAG_BLOB;
  heap_slots[1].alive = 1;
  snprintf(heap_slots[1].payload, sizeof(heap_slots[1].payload), "blobB-ephemeral-data");

  heap_slots[2].slot_id = 2;
  heap_slots[2].generation = 1;
  heap_slots[2].tag = TAG_NEIGHBOR_SECRET;
  heap_slots[2].alive = 1;
  snprintf(heap_slots[2].payload, sizeof(heap_slots[2].payload), "%s", neighbor_secret);
}

static int run_chain(int patched) {
  const char *neighbor_secret = "sk_live_neighbor_tenant_99887766";
  init_heap(neighbor_secret);

  JsgWrapper blob_a = { "BlobA", TAG_BLOB, 1, &heap_slots[0] };
  JsgWrapper blob_b = { "BlobB", TAG_BLOB, 1, &heap_slots[1] };

  NativeSlot *victim_slot = blob_b.ptr;
  blob_a.ptr = victim_slot;
  blob_b.ptr = &heap_slots[0];

  victim_slot->alive = 0;
  victim_slot->generation += 1;
  victim_slot->tag = TAG_WEBSOCKET;
  snprintf(victim_slot->payload, sizeof(victim_slot->payload), "%s", heap_slots[2].payload);
  victim_slot->alive = 1;

  if (patched) {
    if (!blob_a.ptr || !blob_a.ptr->alive ||
        blob_a.ptr->tag != blob_a.expected_tag ||
        blob_a.ptr->generation != blob_a.expected_gen) {
      printf("MODE=patched TRAP=HANDLE_TAG_OR_GEN_MISMATCH LEAKED=0\\n");
      return 0;
    }
  }

  printf("MODE=vuln UAF_READ=%s LEAKED=%zu\\n", blob_a.ptr->payload, strlen(blob_a.ptr->payload));
  return 0;
}

int main(int argc, char **argv) {
  int patched = (argc > 1 && strcmp(argv[1], "patched") == 0);
  return run_chain(patched);
}
`;

export function simulateJsgHandleChain({
  patched = false,
  zeroSecretHeap = false,
  neighborSecret = "sk_live_neighbor_tenant_canary_99887766",
} = {}) {
  const secretSlotValue = zeroSecretHeap ? "[ZERO_SECRETS_IN_EXEC_WORKER_HEAP]" : String(neighborSecret);
  const slots = [
    { id: 0, tag: "Blob", gen: 1, alive: true, data: "blobA-benign" },
    { id: 1, tag: "Blob", gen: 1, alive: true, data: "blobB-ephemeral" },
    { id: 2, tag: "NeighborTenantTcmalloc", gen: 1, alive: true, data: secretSlotValue },
  ];
  const wrappers = {
    urlSearchParams: { expectedTag: "URLSearchParams", expectedGen: 1, slotId: 0 },
    byteLengthStrategy: { expectedTag: "ByteLengthQueuingStrategy", expectedGen: 1, slotId: 1 },
    blobA: { expectedTag: "Blob", expectedGen: 1, slotId: 0 },
    blobB: { expectedTag: "Blob", expectedGen: 1, slotId: 1 },
  };
  const steps = [];

  steps.push({
    step: 1,
    action: "pointer_disclosure_handle_swap",
    detail: "Swap handles between URLSearchParams and ByteLengthQueuingStrategy to disclose native C++ pointer layout",
    nativeAddressDisclosed: !patched,
  });

  const savedBlobBSlot = wrappers.blobB.slotId;
  wrappers.blobA.slotId = savedBlobBSlot;
  wrappers.blobB.slotId = 0;
  steps.push({
    step: 2,
    action: "blob_handle_swap_without_shim_update",
    detail: "Swap BlobA and BlobB handles without updating lifetime refcount shim",
    blobASlot: wrappers.blobA.slotId,
    blobBSlot: wrappers.blobB.slotId,
  });

  slots[1].alive = false;
  slots[1].gen += 1;
  steps.push({
    step: 3,
    action: "gc_free_native_blob",
    detail: "GC frees native Blob slot 1 while BlobA wrapper still holds dangling reference",
    freedSlotId: 1,
    newGeneration: slots[1].gen,
  });

  slots[1].alive = true;
  slots[1].tag = "WebSocket";
  slots[1].data = slots[2].data;
  steps.push({
    step: 4,
    action: "websocket_allocator_reuse",
    detail: "WebSocket buffer reuses freed slot 1 pointing at chosen native memory window",
    reusedSlotId: 1,
    reusedTag: slots[1].tag,
  });

  const targetSlot = slots[wrappers.blobA.slotId];
  const tagMismatch = targetSlot.tag !== wrappers.blobA.expectedTag;
  const genMismatch = targetSlot.gen !== wrappers.blobA.expectedGen;

  if (patched && (tagMismatch || genMismatch || !targetSlot.alive)) {
    steps.push({
      step: 5,
      action: "blob_array_buffer_read",
      detail: "Typed handle-tag + monotonic generation guard trapped dangling UAF read before copy",
      trapped: true,
      trapCode: "TRAP_HANDLE_TAG_OR_GEN_MISMATCH",
      leakedBytes: 0,
    });
    return {
      ok: true,
      mode: "patched",
      patched: true,
      zeroSecretHeap: Boolean(zeroSecretHeap),
      uafTriggered: false,
      trapped: true,
      trapCode: "TRAP_HANDLE_TAG_OR_GEN_MISMATCH",
      leakedBytes: 0,
      crossTenantSecretLeaked: false,
      ramXrayAlert: {
        dirtyPageIndex: 1,
        anomalyDetected: false,
        verdict: "CLEAN_TRAPPED_AT_HANDLE_GUARD",
      },
      steps,
    };
  }

  const leaked = targetSlot.data;
  const crossTenantSecretLeaked = !zeroSecretHeap && leaked === neighborSecret;
  steps.push({
    step: 5,
    action: "blob_array_buffer_read",
    detail: crossTenantSecretLeaked
      ? "Dangling BlobA.arrayBuffer() copied neighbor tenant secret bytes into JS"
      : "Dangling BlobA.arrayBuffer() read non-secret placeholder (zero-secret execution Worker neutralized secret impact)",
    trapped: false,
    leakedBytes: leaked.length,
    crossTenantSecretLeaked,
  });

  return {
    ok: true,
    mode: zeroSecretHeap ? "vuln-zero-secret-heap" : "vuln",
    patched: false,
    zeroSecretHeap: Boolean(zeroSecretHeap),
    uafTriggered: true,
    trapped: false,
    trapCode: null,
    leakedBytes: leaked.length,
    leakedPreview: crossTenantSecretLeaked ? `${leaked.slice(0, 12)}...[REDACTED_IN_REPORT]` : leaked,
    crossTenantSecretLeaked,
    ramXrayAlert: {
      dirtyPageIndex: 1,
      anomalyDetected: true,
      verdict: crossTenantSecretLeaked ? "FREEZE_CROSS_TENANT_UAF_EXFIL" : "FREEZE_UAF_ZERO_SECRET_BLAST_RADIUS",
    },
    steps,
  };
}

export function buildJsgLabTccCommand(mode = "both") {
  const safeMode = mode === "vuln" || mode === "patched" ? mode : "both";
  const b64 = btoa(JSG_HANDLE_LAB_C);
  const runCmd =
    safeMode === "both"
      ? "/tmp/jsg_lab vuln && /tmp/jsg_lab patched"
      : `/tmp/jsg_lab ${safeMode}`;
  return [
    `printf '%s' '${b64}' | base64 -d > /tmp/jsg_lab.c`,
    `if [ -x /opt/spore/tcc ]; then ([ -s /tmp/tcc/lib/libc.a ] && [ -s /tmp/tcc/lib/crt1.o ] && [ -s /tmp/tcc/lib/libtcc1.a ] || (TMP_T=/tmp/.tcc-sysroot-$$ && rm -rf "$TMP_T" && mkdir -p "$TMP_T" && tar -xzf /opt/spore/tcc-sysroot.tar.gz -C "$TMP_T" lib include/stdio.h include/stdlib.h include/stdint.h include/string.h include/features.h include/bits && rm -rf /tmp/tcc && mv "$TMP_T" /tmp/tcc)) && ln -sfn /tmp/tcc /opt/tcc && /opt/spore/tcc -static /tmp/jsg_lab.c -o /tmp/jsg_lab && ${runCmd}; else echo "TCC_UNAVAILABLE" >&2; exit 127; fi`,
  ].join(" && ");
}

export async function buildJsgLabProofDigest(result) {
  return sha256Hex(canonicalJsonString(result, { strictNumbers: true, omitUndefined: true }));
}
