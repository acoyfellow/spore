import {
  GUARD_LABELS,
  ROUTE_LABELS,
  parseWardenPack,
  loadWardenPack,
  stepFixedPoint,
  stepMaskFixedPoint,
  canonicalizeSporeStep,
  WardenStore,
} from "./core.mjs";

if (typeof WardenStore.prototype.peek !== "function") {
  WardenStore.prototype.peek = function peek(stepText) {
    const { h, stepCount, blockedCount } = this.loadState();
    const res = stepFixedPoint(this.pack, stepText, h.slice());
    return { ...res, stepText, stepCount, blockedCount };
  };
}

export {
  GUARD_LABELS,
  ROUTE_LABELS,
  parseWardenPack,
  loadWardenPack,
  stepFixedPoint,
  stepMaskFixedPoint,
  canonicalizeSporeStep,
  WardenStore,
};
