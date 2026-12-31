# Zen Consumption Flag

A small CPU and memory monitor for [Zen Browser](https://zen-browser.app/). It sits at the bottom of the sidebar and checks resource usage every five seconds.

<img src="docs/normal.png" width="232" alt="Zen sidebar with a green check when usage is normal"> <img src="docs/high.png" width="232" alt="Zen sidebar with a red exclamation mark under sustained load">

- **Hover** to see CPU, memory, loaded tab count and the sites with the highest estimated CPU and memory use.
- **Click** to open or focus `about:processes` and investigate the spike.
- **Shift + click** for `about:processes?groupby=tab` on Zen versions with the grouped tab view.

The mod never closes, suspends or reloads tabs. The tooltip follows Zen's language for Spanish and defaults to English otherwise.

## Install with Sine

1. Install [Sine](https://github.com/CosmoCreeper/Sine#readme) for your Zen profile and restart Zen.
2. In **Settings → Sine Mods**, review the option **Enable installing JS from unofficial sources**. This is a browser-wide trust decision for unofficial Sine mods in that profile. Only enable it if you trust the scripts you install. Review [the full script](flag.uc.js) first.
3. Paste the following repository URL into Sine's custom mod installer and install **Zen Consumption Flag**.

   ```text
   https://github.com/pablofmorales/zen-browser-consumption-flag
   ```

Look for the check mark in the sidebar footer after the first pair of samples. To remove it, disable or uninstall the mod in Sine. This is a privileged JavaScript mod and relies on internal Zen APIs that can change across releases.

## Reading the flag

| State | Estimated CPU for one tab | CPU across Zen | Zen memory / physical RAM |
| --- | --- | --- | --- |
| 🟢 Normal | No sustained alert | No sustained alert | Below 20% |
| 🟡 Elevated | ≥ 50% for 15 s | ≥ 150% for 15 s | ≥ 20% |
| 🔴 High | ≥ 95% for 30 s | ≥ 300% for 30 s | ≥ 35% |

Any single condition triggers its level. Red takes priority. CPU must stay elevated across consecutive samples for the same tab or for Zen overall. Memory alerts apply immediately. A gray dash means the monitor is collecting its baseline. A gray cross indicates a failed reading.

**100% CPU is one logical core.** The aggregate can exceed 100%. Zen's grouped tab view may express CPU as a fraction of the entire machine instead. Memory is the sum of Zen's process counters, which can differ from the OS memory footprint. The thresholds are heuristics. A video call or a large build can trigger an alert during normal work.

## How it works

One window requests process counters for the whole browser through `ChromeUtils.requestProcInfo()`. CPU is computed from changes in process CPU time. For shared processes the mod estimates each tab's share using Zen's weighting scheme, with two units for the top-level frame and one for each subframe. Some work, such as GPU and browser UI activity, contributes only to the overall totals. Use the process view to investigate before closing a tab.

The monitor makes no network requests and writes no browsing history or measurements to disk. Totals and the flag include all windows. Loaded tab counts and site labels are separated between private and ordinary windows. Only hostnames or URI schemes appear in the tooltip.

## Development

No build step or npm install is required. Run `node --test` with Node.js 22 or later. Edit `limits` at the top of [flag.uc.js](flag.uc.js) to experiment with thresholds in a local copy.

Tested on macOS with Zen 1.28b and Sine 2.3.3. For a manual check, open a fresh profile, verify both click targets, run a CPU-bound task in a single test tab for over 35 seconds and check that the flag returns to green when the task stops. Disable the mod and confirm that the button disappears.
