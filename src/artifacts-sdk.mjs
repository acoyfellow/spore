import { Effect, Layer } from "effect";
import { ArtifactsService, makeArtifactsLayer, makeTransportLayer } from "@cloudflare/artifacts/effect";
import { createBindingTransport } from "@cloudflare/artifacts/server";

export function makeSporeArtifactsLayer(binding, namespace = "spore") {
  const transport = createBindingTransport({
    namespaces: { [namespace]: binding },
  });
  return makeArtifactsLayer({ concurrency: 8, maxRetries: 2 }).pipe(
    Layer.provide(makeTransportLayer(transport)),
  );
}

export async function readArtifactsBranchSnapshot({
  binding,
  repoName,
  branch,
  limit = 20,
  namespace = "spore",
}) {
  if (!binding || !repoName) {
    return { ok: false, error: "ARTIFACTS binding and repoName are required." };
  }
  const clampedLimit = Math.max(1, Math.min(50, Number(limit || 20)));
  const program = Effect.gen(function* () {
    const sdk = yield* ArtifactsService;
    const refs = yield* sdk.listRefs(namespace, repoName);
    const targetBranch = branch ?? refs.defaultBranch;
    const tip = targetBranch ? refs.branches.find((b) => b.name === targetBranch) : null;
    if (!tip) {
      const isEmpty = refs.defaultBranch === null && refs.branches.length === 0 && refs.tags.length === 0;
      return {
        ok: true,
        state: isEmpty ? "empty" : "missing_ref",
        defaultBranch: refs.defaultBranch,
        branch: targetBranch ?? null,
        headOid: "",
        branches: refs.branches,
        tags: refs.tags,
        commits: [],
        tree: [],
      };
    }
    const commits = yield* sdk.listCommits(namespace, repoName, { ref: tip.hash, limit: clampedLimit });
    const tree = yield* sdk.getTree(namespace, repoName, { ref: tip.hash, path: "" });
    return {
      ok: true,
      state: "snapshot",
      defaultBranch: refs.defaultBranch,
      branch: targetBranch,
      headOid: tip.hash,
      branches: refs.branches,
      tags: refs.tags,
      commits: commits.items,
      tree,
    };
  }).pipe(
    Effect.catch((err) =>
      Effect.succeed({
        ok: false,
        notFound: Boolean(err?.isNotFound),
        error: String(err?.message || err || "Artifacts SDK read failed"),
      }),
    ),
    Effect.provide(makeSporeArtifactsLayer(binding, namespace)),
  );

  return Effect.runPromise(program);
}
