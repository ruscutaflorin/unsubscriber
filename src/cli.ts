import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { startApp } from "./app.ts";

const dataDir =
  process.env.UNSUBSCRIBER_DATA_DIR ??
  join(homedir(), "Library", "Application Support", "unsubscriber");
const openBrowser = process.env.UNSUBSCRIBER_OPEN_BROWSER !== "0";

await mkdir(dataDir, { recursive: true });

const app = await startApp({
  dataDir,
  port: 3847,
  openBrowser,
});

if (openBrowser) {
  spawn("open", [app.url], { stdio: "ignore", detached: true }).unref();
}

const shutdown = async () => {
  await app.close();
  process.exit(0);
};

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
