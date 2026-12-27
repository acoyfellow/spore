import assert from "node:assert/strict";
import test from "node:test";
import { buildRepoCosm2Wire, renderCosm2StatusElement } from "../site/src/spores/cosm2.ts";

function installMiniDom() {
  class MiniEl {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.className = "";
      this.textContent = "";
      this.title = "";
      this.id = "";
      this.type = "";
      this.href = "";
      this.target = "";
      this.rel = "";
      this.hidden = false;
      this.attrs = new Map();
      this.children = [];
      this.listeners = new Map();
      this.focused = false;
    }
    setAttribute(k, v) {
      this.attrs.set(String(k), String(v));
    }
    getAttribute(k) {
      return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n !== undefined && n !== null) {
          this.children.push(n);
        }
      }
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) {
        this.listeners.set(type, []);
      }
      this.listeners.get(type).push(fn);
    }
    dispatch(type, ev = {}) {
      for (const fn of this.listeners.get(type) || []) {
        fn({ stopPropagation() {}, ...ev });
      }
    }
    focus() {
      this.focused = true;
    }
    findAll(pred) {
      const out = [];
      if (pred(this)) {
        out.push(this);
      }
      for (const ch of this.children) {
        if (ch instanceof MiniEl) {
          out.push(...ch.findAll(pred));
        }
      }
      return out;
    }
  }
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: (tag) => new MiniEl(tag) };
  return () => {
    globalThis.document = prevDoc;
  };
}

test("COSM/2 badge trigger, collapsible panel, raw wire, links, and Escape handling", () => {
  const restore = installMiniDom();
  try {
    const wire = buildRepoCosm2Wire({
      visibility: "public",
      branch: "main",
      headSha: "2400b1b",
      lastPush: "3m",
      verifyStatus: "PASS",
    });

    const cardNoProve = renderCosm2StatusElement(wire, { hasProveReceipt: false });
    const trigger = cardNoProve.findAll((el) => el.getAttribute("data-cosm2-trigger") === "1")[0];
    const panel = cardNoProve.findAll((el) => el.getAttribute("data-cosm2-panel") === "1")[0];
    const wirePre = cardNoProve.findAll((el) => el.getAttribute("data-cosm2-wire") === "1")[0];
    const copyBtn = cardNoProve.findAll((el) => el.getAttribute("data-cosm2-copy") === "1")[0];

    assert.ok(trigger, "trigger button should exist");
    assert.equal(trigger.tagName, "BUTTON");
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(trigger.getAttribute("aria-controls"), panel.id);
    assert.match(trigger.title, /~200 B text wire/);

    assert.ok(panel, "info panel should exist");
    assert.equal(panel.hidden, true);
    assert.equal(wirePre.textContent, wire);
    assert.ok(copyBtn, "copy button should exist");

    const hrefsNoProve = cardNoProve.findAll((el) => el.tagName === "A").map((a) => a.href);
    assert.deepEqual(hrefsNoProve, [
      "https://cosmic.customer0.dev/cosm",
      "https://coey.dev/cosm",
    ]);

    trigger.dispatch("click");
    assert.equal(panel.hidden, false);
    assert.equal(trigger.getAttribute("aria-expanded"), "true");

    cardNoProve.dispatch("keydown", { key: "Escape" });
    assert.equal(panel.hidden, true);
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(trigger.focused, true);

    const cardWithProve = renderCosm2StatusElement(wire, { hasProveReceipt: true });
    const hrefsWithProve = cardWithProve.findAll((el) => el.tagName === "A").map((a) => a.href);
    assert.deepEqual(hrefsWithProve, [
      "https://cosmic.customer0.dev/cosm",
      "https://coey.dev/cosm",
      "https://prove.customer0.dev",
    ]);
  } finally {
    restore();
  }
});
