import {
  buildDamSeedFiles,
  buildPipeSeedFiles,
  buildAmnesiaSeedFiles,
  buildCrucibleAppSeedFiles,
  buildZswapSeedFiles,
} from "../../src/spores/crucible-spores.mjs";
import { buildLabSeedFiles } from "../../src/spores/lab-seed-files.mjs";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/crucible/dam") return Response.json(buildDamSeedFiles());
    if (url.pathname === "/crucible/pipe") return Response.json(buildPipeSeedFiles());
    if (url.pathname === "/crucible/amnesia") return Response.json(buildAmnesiaSeedFiles());
    if (url.pathname === "/crucible/zswap") return Response.json(buildZswapSeedFiles());
    if (url.pathname === "/crucible/app") return Response.json(buildCrucibleAppSeedFiles());
    if (url.pathname === "/lab") {
      const boxName = url.searchParams.get("box") || "";
      return Response.json(buildLabSeedFiles(boxName));
    }
    return new Response("seed-packs worker ready", { status: 200 });
  },
};
