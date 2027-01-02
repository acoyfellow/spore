import assert from "node:assert/strict";
import test from "node:test";
import { createPreviewCodeSender } from "../src/preview-code-sender.mjs";

const target = { isolateId: "one" };

function setup({ code = "code", needs = true, limits } = {}) {
  const state = { at: 0, asked: 0, received: [], release: null, fails: false };
  const host = {
    needsPreviewCode: async () => {state.asked += 1; if (state.fails) {throw new Error("host gone");} return needs;},
    receivePreviewCode: (next, value) => new Promise((resolve) => {state.release = () => {state.received.push([next.isolateId, value]); resolve();};}),
  };
  const wait = async (ms) => {state.at += ms; await new Promise(setImmediate);};
  return { state, host, send: createPreviewCodeSender({ find: () => code, now: () => state.at, wait, ...(limits && { limits }) }) };
}

test("parallel calls send a build once and continue only when it has arrived", async () => {
  const { state, host, send } = setup();
  const first = send(target, host);
  let done = false;
  const second = send(target, host).then(() => {done = true;});
  await new Promise(setImmediate);
  assert.equal(done, false);
  state.release();
  await Promise.all([first, second]);
  await send(target, host);
  assert.deepEqual([state.asked, state.received], [1, [["one", "code"]]]);
});

test("nothing is sent without a build or when the host already has it", async () => {
  const empty = setup({ code: null });
  await empty.send(target, empty.host);
  assert.equal(empty.state.asked, 0);
  const ready = setup({ needs: false });
  await ready.send(target, ready.host);
  assert.deepEqual(ready.state.received, []);
});

test("a failed send is ignored, and later calls stop waiting for a stuck one and send again", async () => {
  const { state, host, send } = setup({ limits: { isolates: 1, sendMs: 50, pollMs: 20 } });
  state.fails = true;
  await send(target, host);
  state.fails = false;
  send(target, host);
  await new Promise(setImmediate);
  const retry = send(target, host);
  while (state.asked < 3) {await new Promise(setImmediate);}
  await new Promise(setImmediate);
  state.release();
  await retry;
  assert.equal(state.received.length, 1);
});

test("opening the object and sending the code are timed apart", async () => {
  let at = 0;
  const host = { needsPreviewCode: async () => {at += 400; return true;}, receivePreviewCode: async () => {at += 90;} };
  const send = createPreviewCodeSender({ find: () => ({}), now: () => at, wait: () => new Promise(() => {}) });
  const target = { isolateId: "timed" };
  assert.deepEqual(send.stages(target), {});
  await send(target, host);
  assert.deepEqual([send.stages(target), send.stages(null)], [{ open: 400, send: 90 }, {}]);
});

function setupSlow() {
  const state = { sent: 0, answer: null, arrive: null, timeUp: null };
  const host = {
    needsPreviewCode: () => new Promise((resolve, reject) => {state.answer = resolve; state.fail = reject;}),
    receivePreviewCode: () => {state.sent += 1; return new Promise((resolve) => {state.arrive = resolve;});},
  };
  const send = createPreviewCodeSender({ find: () => "code", wait: () => new Promise((resolve) => {state.timeUp = resolve;}) });
  const result = { done: false };
  result.promise = send(target, host).then(() => {result.done = true;});
  return { state, send, result };
}
const settle = () => new Promise(setImmediate);

test("an object that is still starting gets the code without being waited for", async () => {
  const { state, result } = setupSlow();
  await settle();
  assert.equal(state.sent, 0);
  state.timeUp();
  await settle();
  assert.equal(state.sent, 1);
  state.answer(true);
  await settle();
  assert.equal(result.done, false);
  state.arrive();
  await result.promise;
  assert.equal(state.sent, 1);
});

test("a slow object that turns out to have the code is not held up by the transfer", async () => {
  const { state, result } = setupSlow();
  state.timeUp();
  await settle();
  state.answer(false);
  await result.promise;
  assert.equal(result.done, true);
});

test("an object that fails while starting leaves the code to be sent again", async () => {
  const { state, send, result } = setupSlow();
  state.timeUp();
  await settle();
  state.fail(new Error("object gone"));
  await result.promise;
  assert.deepEqual(send.stages(target), {});
});
