const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createMonitor } = require("../flag.uc.js");

const frame = (osPid, ...children) => ({ currentWindowGlobal: { osPid }, children });
const tab = (key, root = frame(2)) => ({ key, root });
const proc = (pid, ms, memory = 0) => ({ pid, cpuTime: ms * 1e6, memory });
const tree = (...children) => ({ ...proc(1, 0), children });

test("initial sample, aggregate CPU and RAM include the parent and non-tab processes", () => {
  const measure = createMonitor();
  const initial = measure(tree(proc(2, 500), proc(3, 0)), [], 0, 1000);
  assert.equal(initial.level, "pending");
  assert.equal(initial.cpu, null);
  const result = measure({
    ...proc(1, 500, 20), children: [proc(2, 5500, 40), proc(3, 1000, 60)]
  }, [tab("a")], 5000, 1000);
  assert.equal(result.cpu, 130);
  assert.equal(result.memory, 120);
  assert.equal(result.ram, 12);
  assert.equal(result.level, "green");
  assert.deepEqual(result.estimates, [{ key: "a", cpu: 100, memory: 40 }]);
});

test("shared processes, nested frames and unassigned frames are accounted for once", () => {
  const measure = createMonitor();
  const tabs = [tab("a", frame(2, frame(3, frame(-1)))), tab("b", frame(3)), tab("c", frame(9))];
  measure(tree(proc(2, 0), proc(3, 0)), tabs, 0, 1000);
  const result = measure(tree(proc(2, 500, 5), proc(3, 3000, 90)), tabs, 5000, 1000);
  assert.deepEqual(result.estimates, [
    { key: "a", cpu: 30, memory: 35 }, { key: "b", cpu: 40, memory: 60 }
  ]);
});

test("a single hot tab needs 15s for yellow and 30s for red, then recovers", () => {
  const measure = createMonitor();
  const levels = Array.from({ length: 8 }, (_, i) =>
    measure(tree(proc(2, Math.min(i, 6) * 4750)), [tab("a")], i * 5000, 1000).level
  );
  assert.deepEqual(levels, ["pending", "green", "green", "yellow", "yellow", "yellow", "red", "green"]);
});

test("alternating tabs cannot build a joint hot streak", () => {
  const measure = createMonitor();
  for (let i = 0; i < 8; i++) {
    const result = measure(tree(proc(2, i * 5000)), [tab(i % 2)], i * 5000, 1000);
    assert.equal(result.level, i ? "green" : "pending");
  }
});

test("aggregate CPU can trigger even without tabs", () => {
  const measure = createMonitor();
  for (let i = 0; i <= 6; i++) {
    const result = measure(tree(proc(7, i * 15000)), [], i * 5000, 1000);
    if (i === 3) assert.equal(result.level, "yellow");
    if (i === 6) assert.equal(result.level, "red");
  }
});

test("memory thresholds are immediate and independent of CPU", () => {
  const measure = createMonitor();
  for (const [i, value] of [20, 35, 34, 19].entries()) {
    const result = measure(tree(proc(2, 0, value)), [], i * 5000, 100);
    assert.equal(result.level, ["yellow", "red", "yellow", "green"][i]);
  }
});

test("a long pause resets streaks, counter resets and new PIDs do not create spikes", () => {
  const measure = createMonitor();
  for (const now of [0, 5000, 10000]) measure(tree(proc(2, now)), [tab("a")], now, 100);
  assert.equal(measure(tree(proc(2, 90000)), [tab("a")], 90000, 100).level, "pending");
  assert.equal(measure(tree(proc(2, 95000)), [tab("a")], 95000, 100).level, "green");
  assert.equal(measure(tree(proc(2, 1), proc(3, 99999)), [], 100000, 100).cpu, 0);
});

test("invalid process data is rejected instead of displaying a healthy state", () => {
  assert.throws(() => createMonitor()(tree({ pid: 2 }), [], 0, 100), /Invalid Zen/);
});

test("the Sine package targets only the browser window and loads the tested file", () => {
  const theme = require("../theme.json");
  assert.deepEqual(Object.keys(theme.scripts), ["flag.uc.js"]);
  assert.deepEqual(theme.scripts["flag.uc.js"].include, ["chrome://browser/content/browser.xhtml"]);
});
