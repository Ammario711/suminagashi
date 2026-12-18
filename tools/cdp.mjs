// Minimal Chrome DevTools Protocol driver (Node 22+, no dependencies).
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function launch({ width = 390, height = 844, dpr = 3, mobile = true } = {}) {
  const port = 9300 + Math.floor(Math.random() * 500);
  const dir = mkdtempSync(join(tmpdir(), "chrome-"));
  const proc = spawn("/usr/bin/google-chrome", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
    "--remote-debugging-port=" + port, "--user-data-dir=" + dir, "about:blank",
  ], { stdio: "ignore" });
  let targets;
  for (let i = 0; i < 60; i++) {
    try { targets = await (await fetch("http://127.0.0.1:" + port + "/json")).json(); break; } catch { await sleep(150); }
  }
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else if (msg.method === "Runtime.consoleAPICalled") logs.push(msg.params.type + ": " + msg.params.args.map((a) => a.value ?? a.description).join(" "));
    else if (msg.method === "Runtime.exceptionThrown") logs.push("exception: " + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    else if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") logs.push("log: " + msg.params.entry.text + " " + (msg.params.entry.url || ""));
  };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");
  const setViewport = (w, h, d = dpr) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: d, mobile });
  await setViewport(width, height);
  if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const evaluate = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };
  const goto = async (url) => { await send("Page.navigate", { url }); await sleep(700); };
  const screenshot = async (path) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path, Buffer.from(r.result.data, "base64"));
  };
  const touch = (type, x, y) => send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x, y }],
  });
  const tap = async (x, y) => { await touch("touchStart", x, y); await sleep(40); await touch("touchEnd", x, y); await sleep(60); };
  const drag = async (pts, stepMs = 16) => {
    await touch("touchStart", pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) { await touch("touchMove", pts[i][0], pts[i][1]); await sleep(stepMs); }
    await touch("touchEnd", pts[pts.length - 1][0], pts[pts.length - 1][1]);
    await sleep(60);
  };
  const close = () => { ws.close(); proc.kill(); };
  return { send, evaluate, goto, screenshot, tap, drag, setViewport, logs, close };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
