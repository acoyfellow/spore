import { renderSporeSsr } from "../../vendor/site-ssr.mjs";

export default {
  async fetch(request) {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }
    try {
      const payload = await request.json();
      const result = await renderSporeSsr(payload);
      return Response.json(result);
    } catch (err) {
      return Response.json(
        { ok: false, html: "", serializedState: "", failures: 1, error: String(err?.message || err) },
        { status: 500 },
      );
    }
  },
};
