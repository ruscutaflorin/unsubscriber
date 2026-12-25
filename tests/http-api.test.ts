import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { startApp } from "../src/app.ts";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

test("lists no Mailboxes when none are connected", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const app = await startApp({ dataDir, port: 0, openBrowser: false });

  try {
    const response = await fetch(`${app.url}/api/mailboxes`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { mailboxes: [] });
  } finally {
    await app.close();
  }
});

test("serves the UI on port 3847", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const app = await startApp({ dataDir, port: 3847, openBrowser: false });

  try {
    assert.equal(app.url, "http://127.0.0.1:3847");
    const response = await fetch("http://127.0.0.1:3847/");
    assert.equal(response.status, 200);
  } finally {
    await app.close();
  }
});

test("starts from the terminal command and serves the empty UI", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const child = spawn(process.execPath, ["src/cli.ts"], {
    cwd: projectRoot,
    env: {
      ...process.env,
      UNSUBSCRIBER_DATA_DIR: dataDir,
      UNSUBSCRIBER_OPEN_BROWSER: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    const html = await waitForHtml("http://127.0.0.1:3847/");
    assert.match(html, /No Mailboxes connected/);
    assert.match(html, /Add Mailbox/);
  } finally {
    child.kill("SIGTERM");
    await onceExit(child);
  }
});

test("shows an empty state that makes Add Mailbox the next step", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const app = await startApp({ dataDir, port: 0, openBrowser: false });

  try {
    const response = await fetch(`${app.url}/`);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /No Mailboxes connected/);
    assert.match(html, /Add Mailbox/);
  } finally {
    await app.close();
  }
});

async function waitForHtml(url: string): Promise<string> {
  const deadline = Date.now() + 5000;
  let lastError: unknown;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return await response.text();
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw lastError ?? new Error(`Timed out waiting for ${url}`);
}

function onceExit(child: ReturnType<typeof spawn>): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null) {
      resolve();
      return;
    }
    child.once("exit", () => resolve());
  });
}
