import { DurableObject } from "cloudflare:workers";
import { MemoryFs } from "../../vendor/web.mjs";
import { createEngineWorkspaceSync } from "../../src/engine-workspace-sync.mjs";
import { hashGitObject } from "../../src/git-smart-http.mjs";
import { encodeWorkspaceBundle, readWorkspaceFiles, WORKSPACE_BUNDLE_CONTENT_TYPE, WORKSPACE_BUNDLE_ROUTE } from "../../src/workspace-bundle.mjs";
import { WorkspaceStore } from "../../src/workspace-store.mjs";

export class WorkspaceBox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = new WorkspaceStore(ctx.storage.sql, new MemoryFs());
    this.engineSync = createEngineWorkspaceSync({ env, boxName: "large", store: this.store, enqueue: (task) => task(), onChanged: () => {} });
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/sync") {
      const result = await this.engineSync.sync().catch((error) => ({ error: error.message }));
      return Response.json({ ...result, state: this.engineSync.describe() });
    }
    if (pathname === "/files") {return Response.json({ files: this.store.listFiles() });}
    if (pathname === WORKSPACE_BUNDLE_ROUTE) {
      const { paths } = await request.json();
      return new Response(encodeWorkspaceBundle(paths.map((path) => ({ path, status: 200, bytes: this.store.readFile(path) }))), { headers: { "content-type": WORKSPACE_BUNDLE_CONTENT_TYPE } });
    }
    return new Response(null, { status: 404 });
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const stub = env.SPORE.get(env.SPORE.idFromName("large"));
    if (pathname !== "/read") {return stub.fetch(request);}
    const { files } = await (await stub.fetch("https://spore.internal/files")).json();
    const wanted = files.filter(({ path, kind }) => kind === "file" && !path.startsWith("/.spore/"));
    const workspace = await readWorkspaceFiles({ stub, box: "large", files: wanted, strict: true });
    const blobs = [];
    for (const [path, bytes] of workspace) {blobs.push([path, (await hashGitObject("blob", bytes)).hash]);}
    return Response.json(blobs);
  },
};
