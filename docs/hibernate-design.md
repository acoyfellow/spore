# Track F: hibernate-forever Linux processes

Can a Spore Durable Object (DO) put a running Linux machine to sleep, let the
platform evict it, and later bring back the same processes? This report answers
that from the unkernel source, then describes the delta page store in
`src/hibernate-snapshot.mjs`.

Source examined: `ivarvong/unkernel@kotel`, unpacked at
`.cache/unkernel-f96a75b6b47e3fbaf9b184f32e960801c2b1c91f`. In this report `U/`
means that directory. Line numbers refer to that tree.

## Verdict: CONDITIONAL-GO

Live RAM and CPU state cannot survive a DO eviction in place. A DO can still
snapshot its machine before it is evicted and restore it on the next request,
and the guest continues where it stopped. That only works if Spore keeps to
five conditions. They are listed in [Conditions for GO](#conditions-for-go).

## 1. What unkernel already does

### 1.1 Park-based snapshots, not swap

- No swap device exists in `U/js/core/`. It has no `swap.ts`, and
  `grep swap` finds only unrelated hits in `9p.ts` and `camera.ts`.
- Snapshots rest on *parking*:
  - `U/js/core/snapshot.ts:6-7`: "The kernel parks every task at a point where
    all of its state is in memory (arch/wasm/kernel/park.c), so a snapshot is
    the memory plus a few host values."
  - `U/.agents/kernel/parking.md:6-7` and `:71-73`: park.c calls the
    `wasm_snapshot_point(result, blocker, freeMap, freeBits)` import. The host
    copies memory at that point, before anything resumes.
- The host raises the request with `IRQ_SNAPSHOT`
  (`U/js/core/kernel.ts:71`, `:991`). The JSPI `Suspending` import
  `wasm_snapshot_point` (`U/js/core/kernel.ts:1236-1237`) keeps the kernel at
  its consistent point while a `commit` promise runs.

### 1.2 CPU state lives in linear memory

- Every task is suspended in park.c, so register and stack state are already
  in guest memory. The Wasm/JSPI host stack holds nothing that needs saving.
- On restore the CPUs start with `resume: !!this.opts.restore`
  (`U/js/core/kernel.ts:649-650`). `U/js/core/cpu.ts:33-38` documents that
  they enter `kw_secondary_resume`.
- `snapshotCpuMismatch` (`U/js/core/snapshot.ts:264`) requires the same CPU
  count on restore, because each task resumes on the CPU it parked on.

### 1.3 The snapshot format

- `KernelSnapshot` (`U/js/core/snapshot.ts:82-123`) holds:
  - `fingerprint`, which must match the kernel build;
  - `memory`, which is all of RAM with free pages zeroed;
  - `monotonicMs`, `input`, `disks`, `devices` and `ttys`.
- Granularity:
  - `PAGE = 4096` and `CHUNK = 65536` (`snapshot.ts:300-301`).
  - The `KWSNAP1\n` encoding (`snapshot.ts:391`, `:456-484`) writes only
    non-zero 64 KiB chunks.
- Free pages are dropped before they are written:
  - `copySnapshotMemory` uses the kernel's free bitmap (`snapshot.ts:356-388`).
  - The `dropCaches` option empties the page cache first
    (`snapshot.ts:176-180`).
- Streaming without a copy:
  - `liveMemory: true` (`snapshot.ts:181-189`) uses the live memory directly.
  - `encodeSnapshotParts(s, partBytes = 1 << 20)` (`snapshot.ts:579`) emits
    parts of at most 1 MiB from one reused buffer.
  - `streamedSnapshot()` (`snapshot.ts:671`) restores straight into the new
    instance's memory.
  - Together they cap host overhead at about one part. This matters inside a
    128 MB isolate.
- The commit and hold protocol (`snapshot.ts:126-160`, `:162-190`) supports
  "store, then stop". A failed store therefore never loses the machine:
  "a failed store then loses the machine" is the `stop: true` risk that
  `commit` avoids.

### 1.4 Disks, devices and entropy

- Disks are recorded, not copied:
  - A snapshot stores each disk's identity and write generation
    (`snapshot.ts:8-10`, `U/js/core/block.ts:43-46`, `:102-113`).
  - `snapshotSeal()` is at `block.ts:937` (persistent disk) and `block.ts:1534`
    (memory disk).
  - A restore refuses a disk that changed since (`snapshotDiskMismatch`,
    `snapshot.ts:278`).
- Connections do not survive (`snapshot.ts:13-15`):
  - the kernel resets vsock connections;
  - TCP flows the guest does not know are answered with RST.
- 9p host-filesystem sessions and detachable ttys do survive
  (`snapshot.ts:15-17`, `U/js/core/instance.ts:62-83`, `:764-779`).
- Resumed clones do not share CRNG output:
  - `random-let-arch-wasm-reseed-when-it-resumes-a-snapsh.patch` builds
    `add_vmfork_randomness()` when `CONFIG_KW_PARK` is set
    (`drivers/char/random.c:970`, `include/linux/random.h:30`).
  - arch/wasm calls it on resume.
- Clocks:
  - A restore continues the monotonic clock from the saved value and steps the
    wall clock (`snapshot.ts:155-160`).
  - Guest timers see the sleep the way a VM sees a paused hypervisor.

### 1.5 Unrelated modules

- `kremap.ts` renumbers wasm indices for kernel patch diffs
  (`U/js/core/kremap.ts:3-9`). It has nothing to do with memory.
- `kwsparse.ts` is a sparse 4 KiB block disk format (`U/js/core/kwsparse.ts:3-16`).
  It skips zero blocks and is gzip-compressed. Its idea is the same as the page
  store in this track, but it applies to disks, not RAM.

## 2. Can workerd or a DO resume live RAM and CPU across hibernation?

**Not in place.**

- DO hibernation (the WebSocket Hibernation API) and plain eviction both throw
  away the isolate. That discards all JS heap and every
  `WebAssembly.Memory`.
- unkernel's own `dispose()` (`U/js/core/kernel.ts:863-884`) shows the guest
  RAM is an ordinary `WebAssembly.Memory` owned by the isolate. It is replaced
  with a zero-page memory on dispose.
- workerd has no API to persist a Wasm memory or a JSPI stack.

**By snapshot and restore, yes.**

- Because of parking (§1.1, §1.2), RAM plus about 1 KB of host JSON fully
  describes the machine.
- A DO can do the following before it goes idle:
  1. `vm.snapshot({ commit, liveMemory: true })`
  2. write the pages to durable storage inside `commit`
  3. let the isolate be evicted
- On the next request it runs `createKernelOn(..., { restore })`.
- The current Spore boot (`src/index.mjs:73-93`, `MEMORY_MIB = 64` at
  `src/index.mjs:20`) passes no `restore` yet.

## 3. Memory and storage budget

| Resource | Limit | Effect |
| --- | --- | --- |
| Isolate memory | 128 MB per DO isolate | 64 MiB of guest RAM plus a full `copySnapshotMemory` copy is about 128 MiB, which is over budget. Use `liveMemory: true` with streaming, so the only overhead is the part buffer (1 MiB) or one store chunk. |
| DO SQLite BLOB or row | 2 MB per value | The store caps `chunkBytes` at 2 MiB (`DO_SQLITE_MAX_VALUE_BYTES`) and defaults to 1 MiB. |
| DO SQLite database | 10 GB per object (paid plan) | 64 MiB of RAM is at most 64 chunks per full generation. In practice it is far fewer, because zero pages are skipped and pages compress. |
| DO request CPU | 30 s by default, configurable | A full hash plus deflate of 64 MiB is well under that. A delta hashes all pages but deflates only the dirty ones. |
| R2 object | 5 TiB (5 GiB per single PUT) | Optional cold tier: when needed, push a compacted base generation to R2 as one `KWSNAP1` blob and keep deltas in SQLite. |

Estimated working set:

- 64 MiB of RAM is 16,384 pages.
- After `dropCaches`, a shell session typically has 15-30 MiB of non-zero
  pages, and these compress about 2-4x.
- Expected size: a base generation of roughly 5-15 MiB, then deltas of tens to
  hundreds of KiB for each idle-to-sleep cycle.

## 4. The delta page store (`src/hibernate-snapshot.mjs`)

- `capturePageDelta(prevPages, nextMemoryBytes, opts)`:
  - hashes every 4 KiB page with SHA-256;
  - emits only pages whose hash differs from `prevPages`. `prevPages` can be a
    `Map<index, sha256>` or the previous delta;
  - elides zero pages. A page that was non-zero and became zero is stored as a
    `ZERO` tombstone;
  - deflates a page with `CompressionStream("deflate-raw")` only when that
    makes it smaller;
  - records the SHA-256 of the whole memory.
- `restoreMemoryFromDeltas(snapshots, totalBytes)`:
  - applies generations in order;
  - checks each page's SHA-256, then the final whole-memory SHA-256;
  - throws `SnapshotIntegrityError` on a mismatch.
- `HibernateSnapshotStore(ctx.storage.sql)` uses three tables:
  - `hibernate_generations`, one row per generation;
  - `hibernate_chunks`, payloads packed into BLOBs of 2 MiB or less, each with
    its own SHA-256;
  - `hibernate_pages`, mapping each page index to a chunk offset.
- Store operations:
  - `captureNext` makes the next generation from the stored hash map;
  - `restore(gen)` rebuilds the memory at that generation byte for byte.
- Writes run inside `options.transaction`. Pass
  `(fn) => ctx.storage.transactionSync(fn)` so that a generation is stored
  completely or not at all.

Integration sketch for `commit`:

```js
await vm.snapshot({
  commit: async (snap) => {
    await store.captureNext(snap.memory, {
      meta: header(snap),
    });
  },
  liveMemory: true,
});
```

On wake, put the restored memory into `restore.memory` together with the saved
header.

## Conditions for GO

1. **Use streaming snapshots.** Use `commit` with `liveMemory: true`, and hash
   or stream from the live view. Never make a second full copy of RAM in a
   128 MB isolate.
2. **Make disks durable.** Every mounted disk must support `snapshotSeal`
   (`block.ts:102-113`). `/workspace` is a 9p `MemoryFs`. It must be saved by
   the existing workspace store before commit, so that it matches the
   snapshot.
3. **Pin the kernel build.** Store `fingerprint` with each generation. After a
   kernel bump, drop all generations and cold-boot.
4. **Accept that connections reset.** Clients must reconnect. Only ttys and
   9p sessions persist (`snapshot.ts:13-17`).
5. **Compact periodically.** Fold old generations into a new base, for example
   every N generations or when more than 50% of pages have been rewritten. This
   keeps restore time and the 10 GB SQLite budget under control.

Requirements that need proof on real hardware before full GO:

- A real kernel `snapshot()` followed by `restore` round trip inside a deployed
  DO.
- A measured wake latency under 1 s for a 64 MiB guest.
