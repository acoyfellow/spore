# Cross-Cell Branch-PR Federation (v1)

Spore treats every **Issue, PR, and Branch** as the same primitive: a Copy-on-Write child box nested under a parent box.
Cross-Cell Federation v1 extends that model across independent Spore cells without requiring a central server.

## Flow

1. A source cell sends `POST /api/federation/proposals` to a target Spore cell with:
   - `sourceCellUrl` (public HTTPS cell origin; private/loopback hosts are rejected fail-closed)
   - `sourceBox` and `targetBox`
   - `title`, optional `branch`, `author`, `baseSha`
   - `files` map of relative workspace paths to UTF-8 contents (up to 64 files / 512 KiB)
2. The target cell validates paths (no traversal), computes a deterministic `proposalId` and Imprint seal (accelerated by `env.LIBCF` when bound), and runs the target cell's proof gate (`zero_containers`, `secret_hygiene`, `rail`, `imprint_seal`).
3. If any check fails, the target cell rejects fail-closed with HTTP `422` and returns the signed proof receipt.
4. If every check passes, the target cell materializes an isolated CoW child branch `<targetBox>--fed-<slug>-<hash>`, writes the overlay files plus `FEDERATION_PROPOSAL.json`, and returns `previewUrl` and `workbenchUrl`.
