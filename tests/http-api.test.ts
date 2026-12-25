import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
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

test("connects a Gmail Mailbox after Google sign-in", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const keychain = memoryKeychain();
  const app = await startApp({
    dataDir,
    port: 0,
    openBrowser: false,
    keychain,
    googleAuth: fakeGoogleAuth({
      "code-a": {
        address: "owner@gmail.com",
        accessToken: "access-a",
        refreshToken: "refresh-a",
      },
    }),
  });

  try {
    const start = await fetch(`${app.url}/api/mailboxes/gmail/connect`, {
      method: "POST",
    });
    assert.equal(start.status, 200);
    const { authorizationUrl } = (await start.json()) as {
      authorizationUrl: string;
    };
    const state = new URL(authorizationUrl).searchParams.get("state");
    assert.ok(state);

    const callback = await fetch(
      `${app.url}/oauth/google/callback?code=code-a&state=${state}`,
      { redirect: "manual" },
    );
    assert.equal(callback.status, 302);

    const listed = await fetch(`${app.url}/api/mailboxes`);
    const body = await listed.json();
    assert.deepEqual(body, {
      mailboxes: [
        {
          id: body.mailboxes[0].id,
          provider: "gmail",
          address: "owner@gmail.com",
        },
      ],
    });
    assert.equal(JSON.stringify(body).includes("access-a"), false);
    assert.equal(JSON.stringify(body).includes("refresh-a"), false);
    assert.equal(await keychain.get(body.mailboxes[0].id), JSON.stringify({
      accessToken: "access-a",
      refreshToken: "refresh-a",
    }));
    const sqlite = await readFile(join(dataDir, "unsubscriber.sqlite"));
    assert.equal(sqlite.includes("access-a"), false);
    assert.equal(sqlite.includes("refresh-a"), false);
  } finally {
    await app.close();
  }
});

test("lists two Gmail Mailboxes separately and keeps them after restart", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const keychain = memoryKeychain();
  const googleAuth = fakeGoogleAuth({
    "code-a": {
      address: "one@gmail.com",
      accessToken: "access-one",
      refreshToken: "refresh-one",
    },
    "code-b": {
      address: "two@gmail.com",
      accessToken: "access-two",
      refreshToken: "refresh-two",
    },
  });

  const first = await startApp({
    dataDir,
    port: 0,
    openBrowser: false,
    keychain,
    googleAuth,
  });

  try {
    await connectGmail(first.url, "code-a");
    await connectGmail(first.url, "code-b");
    const listed = await (await fetch(`${first.url}/api/mailboxes`)).json();
    assert.deepEqual(
      listed.mailboxes.map((mailbox: { address: string }) => mailbox.address),
      ["one@gmail.com", "two@gmail.com"],
    );
    const html = await (await fetch(`${first.url}/`)).text();
    assert.match(html, /one@gmail.com/);
    assert.match(html, /two@gmail.com/);
    assert.match(html, /Sign in with Google/);
  } finally {
    await first.close();
  }

  const second = await startApp({
    dataDir,
    port: 0,
    openBrowser: false,
    keychain,
    googleAuth,
  });
  try {
    const listed = await (await fetch(`${second.url}/api/mailboxes`)).json();
    assert.equal(listed.mailboxes.length, 2);
  } finally {
    await second.close();
  }
});

test("connects a Yahoo Mailbox with an app password", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const keychain = memoryKeychain();
  const app = await startApp({
    dataDir,
    port: 0,
    openBrowser: false,
    keychain,
    yahooAuth: fakeYahooAuth({
      "owner@yahoo.com": "app-pass-ok",
    }),
  });

  try {
    const response = await fetch(`${app.url}/api/mailboxes/yahoo/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        address: "owner@yahoo.com",
        appPassword: "app-pass-ok",
      }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(JSON.stringify(body).includes("app-pass-ok"), false);

    const listed = await (await fetch(`${app.url}/api/mailboxes`)).json();
    assert.deepEqual(listed, {
      mailboxes: [
        {
          id: listed.mailboxes[0].id,
          provider: "yahoo",
          address: "owner@yahoo.com",
        },
      ],
    });
    assert.equal(await keychain.get(listed.mailboxes[0].id), "app-pass-ok");
    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, /owner@yahoo.com/);
    assert.doesNotMatch(html, /Sign in with Yahoo/);
  } finally {
    await app.close();
  }
});

test("rejects a Yahoo Mailbox when an app password cannot be used", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const app = await startApp({
    dataDir,
    port: 0,
    openBrowser: false,
    keychain: memoryKeychain(),
    yahooAuth: fakeYahooAuth({}),
  });

  try {
    const response = await fetch(`${app.url}/api/mailboxes/yahoo/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        address: "owner@yahoo.com",
        appPassword: "wrong",
      }),
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.match(body.error, /app password/i);
    const listed = await (await fetch(`${app.url}/api/mailboxes`)).json();
    assert.deepEqual(listed, { mailboxes: [] });
  } finally {
    await app.close();
  }
});

test("lists Gmail and Yahoo Mailboxes together", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const app = await startApp({
    dataDir,
    port: 0,
    openBrowser: false,
    keychain: memoryKeychain(),
    googleAuth: fakeGoogleAuth({
      "code-a": {
        address: "owner@gmail.com",
        accessToken: "access-a",
        refreshToken: "refresh-a",
      },
    }),
    yahooAuth: fakeYahooAuth({
      "owner@yahoo.com": "app-pass-ok",
    }),
  });

  try {
    await connectGmail(app.url, "code-a");
    await fetch(`${app.url}/api/mailboxes/yahoo/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        address: "owner@yahoo.com",
        appPassword: "app-pass-ok",
      }),
    });
    const listed = await (await fetch(`${app.url}/api/mailboxes`)).json();
    assert.deepEqual(
      listed.mailboxes.map((mailbox: { address: string }) => mailbox.address),
      ["owner@gmail.com", "owner@yahoo.com"],
    );
  } finally {
    await app.close();
  }
});

test("offers a Yahoo email and app password form", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const app = await startApp({ dataDir, port: 0, openBrowser: false });
  try {
    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, /Yahoo/);
    assert.match(html, /app password/i);
    assert.doesNotMatch(html, /Sign in with Yahoo/);
  } finally {
    await app.close();
  }
});

test("offers Sign in with Google from Add Mailbox", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const app = await startApp({ dataDir, port: 0, openBrowser: false });
  try {
    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, /Add Mailbox/);
    assert.match(html, /Sign in with Google/);
  } finally {
    await app.close();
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

async function connectGmail(appUrl: string, code: string) {
  const start = await fetch(`${appUrl}/api/mailboxes/gmail/connect`, {
    method: "POST",
  });
  const { authorizationUrl } = (await start.json()) as {
    authorizationUrl: string;
  };
  const state = new URL(authorizationUrl).searchParams.get("state");
  await fetch(`${appUrl}/oauth/google/callback?code=${code}&state=${state}`, {
    redirect: "manual",
  });
}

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

function memoryKeychain() {
  const secrets = new Map<string, string>();
  return {
    async set(account: string, secret: string) {
      secrets.set(account, secret);
    },
    async get(account: string) {
      return secrets.get(account) ?? null;
    },
  };
}

function fakeYahooAuth(accounts: Record<string, string>) {
  return {
    async verify(address: string, appPassword: string) {
      if (accounts[address] !== appPassword) {
        throw new Error("Yahoo app password could not be used");
      }
    },
  };
}

function fakeGoogleAuth(
  codes: Record<
    string,
    { address: string; accessToken: string; refreshToken: string }
  >,
) {
  return {
    createAuthorizationUrl(state: string, redirectUri: string) {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.searchParams.set("state", state);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set(
        "scope",
        "https://www.googleapis.com/auth/gmail.readonly",
      );
      return url.toString();
    },
    async exchangeCode(code: string) {
      const result = codes[code];
      if (!result) {
        throw new Error("Unknown Google sign-in code");
      }
      return result;
    },
  };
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
