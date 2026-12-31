// Zen Consumption Flag • Sine user script
(() => {
  "use strict";

  const interval = 5000;
  const limits = {
    yellow: { tab: 50, total: 150, duration: 15000, ram: 20 },
    red: { tab: 95, total: 300, duration: 30000, ram: 35 },
  };

  // Zen's tab view weights a root frame twice as heavily as a subframe.
  // Divide each PID only once, including cross-process frames in their owning tab.
  function attribute(tabs, usage) {
    const totals = new Map();
    const rows = tabs.map(({ key, root }) => {
      const weights = new Map();
      const stack = [root];
      while (stack.length) {
        const frame = stack.pop();
        stack.push(...frame.children);
        const pid = frame.currentWindowGlobal?.osPid;
        if (pid == null || pid < 0 || !usage.has(pid)) continue;
        const weight = frame === root ? 2 : 1;
        weights.set(pid, (weights.get(pid) || 0) + weight);
        totals.set(pid, (totals.get(pid) || 0) + weight);
      }
      return { key, weights };
    });

    const estimates = [];
    for (const { key, weights } of rows) {
      if (!weights.size) continue;
      let cpu = 0, memory = 0;
      for (const [pid, weight] of weights) {
        const share = weight / totals.get(pid);
        cpu += usage.get(pid).cpu * share;
        memory += usage.get(pid).memory * share;
      }
      estimates.push({ key, cpu, memory });
    }
    return estimates;
  }

  function createMonitor() {
    let previous;
    let streaks = new Map();
    const allZen = Symbol("Zen");

    return function measure(main, tabs, now, physicalMemory) {
      const elapsed = now - previous?.time;
      const ready = elapsed > 0 && elapsed <= interval * 3;
      const counters = new Map(), usage = new Map();
      let cpu = 0, memory = 0;
      for (const proc of [main, ...main.children]) {
        const { pid, cpuTime } = proc;
        if (!Number.isFinite(cpuTime) || !Number.isFinite(proc.memory)) {
          throw new Error("Invalid Zen process counters");
        }
        counters.set(pid, cpuTime);
        // cpuTime is cumulative nanoseconds. 100% is one logical core.
        const before = ready ? previous.counters.get(pid) : undefined;
        const delta = Math.max(0, cpuTime - (before ?? cpuTime));
        const load = ready ? delta / (elapsed * 10000) : 0;
        usage.set(pid, { cpu: load, memory: proc.memory });
        memory += proc.memory;
        cpu += load;
      }
      previous = { time: now, counters };
      const estimates = attribute(tabs, usage);
      const ram = physicalMemory > 0 ? (100 * memory) / physicalMemory : null;
      const next = new Map();
      let level = ready ? "green" : "pending";

      // Require consecutive hot intervals for the same tab. Forget closed tabs.
      function check(key, load, kind) {
        const durations = {};
        for (const [color, limit] of Object.entries(limits)) {
          if (!ready || load < limit[kind]) continue;
          durations[color] = (streaks.get(key)?.[color] || 0) + elapsed;
          if (durations[color] >= limit.duration && level !== "red") level = color;
        }
        if (durations.yellow) next.set(key, durations);
      }
      check(allZen, cpu, "total");
      for (const tab of estimates) check(tab.key, tab.cpu, "tab");
      streaks = next;
      if (ram >= limits.red.ram) level = "red";
      else if (ram >= limits.yellow.ram && level !== "red") level = "yellow";
      return { level, cpu: ready ? cpu : null, memory, ram, estimates };
    };
  }

  // Allow deterministic tests without shipping a separate module or a build step.
  if (typeof window === "undefined") {
    module.exports = { createMonitor };
    return;
  }

  const { PrivateBrowsingUtils } = ChromeUtils.importESModule(
    "resource://gre/modules/PrivateBrowsingUtils.sys.mjs"
  );
  const name = "zenConsumptionFlag";
  const id = "zen-consumption-flag";
  window[name]?.stop();
  const es = Services.locale.appLocaleAsBCP47.startsWith("es");
  const labels = es
    ? { pending: "Midiendo", green: "Normal", yellow: "Consumo elevado", red: "Consumo alto",
        error: "Sin datos", tabs: "Pestañas cargadas", detail: "Mayor consumo estimado",
        open: "Clic para ver procesos · Mayús + clic para ver pestañas", tab: "Pestaña" }
    : { pending: "Measuring", green: "Normal", yellow: "Elevated usage", red: "High usage",
        error: "Unavailable", tabs: "Loaded tabs", detail: "Highest estimated usage",
        open: "Click for processes · Shift + click for tabs", tab: "Tab" };

  const icons = {};
  for (const [level, [fill, path]] of Object.entries({
    pending: ["#939ba7", "M6 10h8"],
    error: ["#939ba7", "M7 7l6 6m0-6-6 6"],
    green: ["#36d18a", "M6 10l3 3 5-6"],
    yellow: ["#ffca42", "M8 7v6m4-6v6"],
    red: ["#ff625d", "M10 5.5v5m0 3v.2"],
  })) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8.5" fill="${fill}" stroke="#172231" stroke-opacity=".3"/><path d="${path}" fill="none" stroke="#151c28" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    icons[level] = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }

  const button = document.createXULElement("toolbarbutton");
  button.id = id;
  button.className = "toolbarbutton-1 zen-sidebar-action-button";
  button.setAttribute("skipintoolbarset", "true");
  button.setAttribute("label", "Zen Consumption Flag");
  button.addEventListener("command", event => {
    const target = event.shiftKey ? "about:processes?groupby=tab" : "about:processes";
    window.switchToTabHavingURI(target, true);
  });

  const size = bytes => bytes >= 2 ** 30
    ? (bytes / 2 ** 30).toFixed(1) + " GiB"
    : Math.round(bytes / 2 ** 20) + " MiB";
  const percent = n => n == null ? "…" : n > 0 && n < 1 ? "<1%" : Math.round(n) + "%";

  function render(sample, tabs = []) {
    const { level, cpu, memory, ram, estimates } = sample;
    const lines = [`Zen · ${labels[level]}`];
    if (estimates) {
      lines.push(`CPU  ${percent(cpu)}    RAM  ${size(memory)}${ram == null ? "" : " (" + percent(ram) + ")"}`);
      lines.push(`${labels.tabs}  ${tabs.length}`);
      const visible = new Set(tabs);
      const leaders = {};
      for (const row of estimates) {
        if (!visible.has(row.key)) continue;
        for (const metric of ["cpu", "memory"]) {
          if (row[metric] > (leaders[metric]?.[metric] ?? 0)) leaders[metric] = row;
        }
      }
      if (leaders.memory || leaders.cpu) lines.push("", labels.detail);
      for (const metric of ["cpu", "memory"]) {
        const row = leaders[metric];
        if (!row) continue;
        const uri = row.key.linkedBrowser.currentURI;
        const host = uri?.schemeIs("http") || uri?.schemeIs("https") ? uri.asciiHost : uri?.scheme;
        const value = metric === "cpu" ? "CPU  " + percent(row.cpu) : "RAM  " + size(row.memory);
        lines.push(`${value}  ·  ${host || labels.tab}`);
      }
    }
    lines.push("", labels.open);
    button.style.setProperty("list-style-image", icons[level], "important");
    button.setAttribute("data-level", level);
    button.setAttribute("tooltiptext", lines.join("\n"));
    button.setAttribute("aria-label", lines.join(", "));
  }

  const windows = () => Array.from(Services.wm.getEnumerator("navigator:browser"))
    .filter(win => !win.closed && win[name]?.active);
  let measure = createMonitor();
  let timer, busy = false;
  async function tick() {
    // The oldest live window samples for all windows. On close the next takes over.
    if (busy || windows()[0] !== window) return;
    busy = true;
    try {
      const main = await ChromeUtils.requestProcInfo();
      if (!controller.active) return;
      const now = ChromeUtils.now();
      const groups = [[], []];
      const frames = [];
      for (const win of windows()) {
        for (const tab of win.gBrowser.tabs) {
          const browser = tab.linkedBrowser;
          if (tab.closing || !browser?.isConnected || !browser.browsingContext) continue;
          groups[Number(PrivateBrowsingUtils.isBrowserPrivate(browser))].push(tab);
          frames.push({ key: tab, root: browser.browsingContext });
        }
      }
      const total = Services.sysinfo.hasKey("memsize")
        ? Number(Services.sysinfo.getProperty("memsize")) : null;
      const sample = measure(main, frames, now, total);
      for (const win of windows()) {
        const group = Number(PrivateBrowsingUtils.isWindowPrivate(win));
        win[name].render(sample, groups[group]);
      }
    } catch (error) {
      measure = createMonitor();
      if (controller.active) {
        console.warn("[Zen Consumption Flag]", error);
        for (const win of windows()) win[name].render({ level: "error" });
      }
    } finally {
      busy = false;
    }
  }

  function start() {
    if (!controller.active || controller !== window[name]) return;
    const bar = document.getElementById("zen-sidebar-foot-buttons")
      || document.getElementById("nav-bar-customization-target");
    bar.append(button);
    render({ level: "pending" });
    timer = window.setInterval(tick, interval);
    tick();
  }

  function stop() {
    controller.active = false;
    window.clearInterval(timer);
    window.removeEventListener("unload", stop);
    button.remove();
    if (window[name] === controller) delete window[name];
  }

  const controller = { active: true, render, stop };
  window[name] = controller;
  window.addEventListener("unload", stop, { once: true });
  window.addUnloadListener?.(stop);
  window.delayedStartupPromise.then(start);
})();
