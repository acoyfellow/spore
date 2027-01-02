import { WorkerEntrypoint } from "cloudflare:workers";
import {
  createLinearCapability,
  runInSporeZeroAmbientRoom,
  sporeCapBrokerRegistry,
} from "../../src/cap-os-runtime.mjs";

export class CapOsBrokerEntrypoint extends WorkerEntrypoint {
  async invoke(capName, arg) {
    return sporeCapBrokerRegistry.invoke({
      roomId: this.ctx?.props?.roomId,
      token: this.ctx?.props?.token,
      capName,
      arg,
    });
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") {
      return Response.json({ ok: true, activeRooms: sporeCapBrokerRegistry.activeRoomCount() });
    }
    const body = await request.json();
    const charges = [];
    const capabilities = body.withChargeCap
      ? {
          chargeCustomer: createLinearCapability(
            "charge",
            body.target || "stripe:acct_1",
            async (amt) => {
              charges.push(amt);
              return { charged: amt };
            }
          ),
        }
      : {};
    const res = await runInSporeZeroAmbientRoom({
      env,
      ctx,
      artifactSource: body.artifactSource,
      target: body.target || null,
      ownerNamedTargets: body.ownerNamedTargets || [],
      capabilities,
      verifySnippet: body.verifySnippet || null,
    });
    return Response.json({
      ...res,
      charges,
      activeRoomsAfter: sporeCapBrokerRegistry.activeRoomCount(),
    });
  },
};
