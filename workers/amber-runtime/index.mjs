import { AmberSporeBridge, DEFAULT_AMBER_CODE, DEFAULT_AMBER_FILES } from "../../src/amber-bridge.mjs";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/defaults") {
      return Response.json({ code: DEFAULT_AMBER_CODE, files: DEFAULT_AMBER_FILES });
    }
    return new Response("amber-runtime worker ready", { status: 200 });
  },
};
export { AmberSporeBridge };
