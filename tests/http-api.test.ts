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
          reconnectNeeded: false,
          disconnected: false,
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
    gmailMail: fakeGmailMail([]),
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
          reconnectNeeded: false,
          disconnected: false,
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

test("scans a Gmail Mailbox into the Subscription inventory", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const now = new Date("2026-12-25T12:00:00Z");
  const gmailMail = fakeGmailMail([
    {
      receivedAt: "2026-12-20T12:00:00Z",
      labels: ["INBOX"],
      from: "News Weekly <news@example.com>",
      subject: "This week",
      listId: "news.example.com",
      listUnsubscribe: "<https://example.com/leave>",
      listUnsubscribePost: "List-Unsubscribe=One-Click",
      body: "hello",
    },
    {
      receivedAt: "2026-08-01T12:00:00Z",
      labels: ["INBOX"],
      from: "Old List <old@example.com>",
      subject: "Old issue",
      listUnsubscribe: "<mailto:leave@example.com>",
      body: "old",
    },
    {
      receivedAt: "2026-12-21T12:00:00Z",
      labels: ["SPAM"],
      from: "Spam List <spam@example.com>",
      subject: "Spam",
      listId: "spam.example.com",
      body: "spam",
    },
    {
      receivedAt: "2026-12-22T12:00:00Z",
      labels: ["INBOX"],
      from: "Receipts <receipts@example.com>",
      subject: "Your receipt",
      body: "Click here to unsubscribe",
    },
  ]);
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
    gmailMail,
    now: () => now,
  });

  try {
    await connectGmail(app.url, "code-a");
    const mailboxes = await (await fetch(`${app.url}/api/mailboxes`)).json();
    const scan = await fetch(
      `${app.url}/api/mailboxes/${mailboxes.mailboxes[0].id}/scan`,
      { method: "POST" },
    );
    assert.equal(scan.status, 200);
    assert.equal(gmailMail.lastSince, "2025-12-25T12:00:00.000Z");

    const inventory = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(inventory.rows.length, 2);
    assert.deepEqual(
      inventory.rows.map((row: { label: string }) => row.label),
      ["News Weekly", "Old List"],
    );
    assert.equal(inventory.rows[0].mailboxAddress, "owner@gmail.com");
    assert.equal(inventory.rows[0].lastSubject, "This week");
    assert.equal(inventory.rows[0].active, true);
    assert.equal(inventory.rows[0].leaveSignalFound, true);
    assert.equal(inventory.rows[1].active, false);
    assert.equal(JSON.stringify(inventory).includes("hello"), false);

    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, /News Weekly/);
    assert.match(html, /This week/);
  } finally {
    await app.close();
  }
});

test("shows none found after a scan with no Subscriptions", async () => {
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
    gmailMail: fakeGmailMail([]),
    now: () => new Date("2026-12-25T12:00:00Z"),
  });

  try {
    await connectGmail(app.url, "code-a");
    const before = await (await fetch(`${app.url}/`)).text();
    assert.match(before, /not scanned yet/i);
    const mailboxes = await (await fetch(`${app.url}/api/mailboxes`)).json();
    await fetch(`${app.url}/api/mailboxes/${mailboxes.mailboxes[0].id}/scan`, {
      method: "POST",
    });
    const after = await (await fetch(`${app.url}/`)).text();
    assert.match(after, /none found/i);
  } finally {
    await app.close();
  }
});

test("keeps the same Subscription on Gmail and Yahoo as two inventory rows", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const now = new Date("2026-12-25T12:00:00Z");
  const message = {
    receivedAt: "2026-12-20T12:00:00Z",
    labels: ["INBOX"],
    from: "News Weekly <news@example.com>",
    subject: "This week",
    listId: "news.example.com",
    listUnsubscribe: "<https://example.com/leave>",
  };
  const yahooMail = {
    lastSince: "",
    async listMessages(input: { since: string }) {
      this.lastSince = input.since;
      return [
        message,
        { ...message, folder: "Bulk", subject: "Bulk copy" },
        { ...message, folder: "Junk", subject: "Junk copy" },
        { ...message, folder: "Trash", subject: "Trash copy" },
      ];
    },
  };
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
    yahooAuth: fakeYahooAuth({ "owner@yahoo.com": "app-pass-ok" }),
    gmailMail: fakeGmailMail([message]),
    yahooMail,
    now: () => now,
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
    const mailboxes = await (await fetch(`${app.url}/api/mailboxes`)).json();
    for (const mailbox of mailboxes.mailboxes) {
      const scan = await fetch(`${app.url}/api/mailboxes/${mailbox.id}/scan`, {
        method: "POST",
      });
      assert.equal(scan.status, 200);
    }
    assert.equal(yahooMail.lastSince, "2025-12-25T12:00:00.000Z");
    const inventory = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(inventory.rows.length, 2);
    assert.deepEqual(
      inventory.rows.map((row: { mailboxAddress: string }) => row.mailboxAddress).sort(),
      ["owner@gmail.com", "owner@yahoo.com"],
    );
    assert.equal(
      inventory.rows.every((row: { lastSubject: string }) => row.lastSubject === "This week"),
      true,
    );
  } finally {
    await app.close();
  }
});

test("reads mail since the last successful scan on a later scan", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  let now = new Date("2026-12-25T12:00:00Z");
  const gmailMail = fakeGmailMail([
    {
      receivedAt: "2026-12-20T12:00:00Z",
      labels: ["INBOX"],
      from: "News Weekly <news@example.com>",
      subject: "This week",
      listId: "news.example.com",
      listUnsubscribe: "<https://example.com/leave>",
    },
  ]);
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
    gmailMail,
    now: () => now,
  });

  try {
    await connectGmail(app.url, "code-a");
    const mailboxes = await (await fetch(`${app.url}/api/mailboxes`)).json();
    await fetch(`${app.url}/api/mailboxes/${mailboxes.mailboxes[0].id}/scan`, {
      method: "POST",
    });
    now = new Date("2026-12-26T12:00:00Z");
    gmailMail.messages = [
      {
        receivedAt: "2026-12-26T08:00:00Z",
        labels: ["INBOX"],
        from: "News Weekly <news@example.com>",
        subject: "Next week",
        listId: "news.example.com",
        listUnsubscribe: "<https://example.com/leave>",
      },
    ];
    await fetch(`${app.url}/api/mailboxes/${mailboxes.mailboxes[0].id}/scan`, {
      method: "POST",
    });
    assert.equal(gmailMail.lastSince, "2026-12-25T12:00:00.000Z");
    const inventory = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(inventory.rows[0].firstSeen, "2026-12-20T12:00:00Z");
    assert.equal(inventory.rows[0].lastSeen, "2026-12-26T08:00:00Z");
    assert.equal(inventory.rows[0].lastSubject, "Next week");
  } finally {
    await app.close();
  }
});

test("scans every Mailbox from Scan all and leaves others alone when scanning one", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const gmailMail = fakeGmailMail([]);
  const yahooMail = fakeGmailMail([]);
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
    yahooAuth: fakeYahooAuth({ "owner@yahoo.com": "app-pass-ok" }),
    gmailMail,
    yahooMail,
    now: () => new Date("2026-12-25T12:00:00Z"),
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
    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, />Scan</);
    const mailboxes = await (await fetch(`${app.url}/api/mailboxes`)).json();
    const gmail = mailboxes.mailboxes.find(
      (mailbox: { provider: string }) => mailbox.provider === "gmail",
    );
    await fetch(`${app.url}/api/mailboxes/${gmail.id}/scan`, { method: "POST" });
    assert.equal(gmailMail.calls, 1);
    assert.equal(yahooMail.calls, 0);
    const scanAll = await fetch(`${app.url}/api/scan`, { method: "POST" });
    assert.equal(scanAll.status, 200);
    assert.equal(gmailMail.calls, 2);
    assert.equal(yahooMail.calls, 1);
  } finally {
    await app.close();
  }
});

test("keeps the previous inventory and marks the Mailbox failed when a scan fails", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const gmailMail = fakeGmailMail([
    {
      receivedAt: "2026-12-20T12:00:00Z",
      labels: ["INBOX"],
      from: "News Weekly <news@example.com>",
      subject: "This week",
      listId: "news.example.com",
      listUnsubscribe: "<https://example.com/leave>",
    },
  ]);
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
    gmailMail,
    now: () => new Date("2026-12-25T12:00:00Z"),
  });

  try {
    await connectGmail(app.url, "code-a");
    const mailboxes = await (await fetch(`${app.url}/api/mailboxes`)).json();
    await fetch(`${app.url}/api/mailboxes/${mailboxes.mailboxes[0].id}/scan`, {
      method: "POST",
    });
    gmailMail.fail = true;
    const failed = await fetch(
      `${app.url}/api/mailboxes/${mailboxes.mailboxes[0].id}/scan`,
      { method: "POST" },
    );
    assert.equal(failed.status, 500);
    const inventory = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(inventory.rows.length, 1);
    assert.equal(inventory.rows[0].lastSubject, "This week");
    const status = await (await fetch(`${app.url}/api/scan`)).json();
    assert.equal(status.mailboxes[0].status, "failed");
    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, /News Weekly/);
    assert.match(html, /failed/i);
  } finally {
    await app.close();
  }
});

test("shows per-Mailbox progress and keeps the previous inventory while a scan runs", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const gmailMail = fakeGmailMail([
    {
      receivedAt: "2026-12-20T12:00:00Z",
      labels: ["INBOX"],
      from: "News Weekly <news@example.com>",
      subject: "This week",
      listId: "news.example.com",
      listUnsubscribe: "<https://example.com/leave>",
    },
  ]);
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
    gmailMail,
    now: () => new Date("2026-12-25T12:00:00Z"),
  });

  try {
    await connectGmail(app.url, "code-a");
    const mailboxes = await (await fetch(`${app.url}/api/mailboxes`)).json();
    await fetch(`${app.url}/api/mailboxes/${mailboxes.mailboxes[0].id}/scan`, {
      method: "POST",
    });
    gmailMail.wait = gate;
    const scanning = fetch(
      `${app.url}/api/mailboxes/${mailboxes.mailboxes[0].id}/scan`,
      { method: "POST" },
    );
    let status = await (await fetch(`${app.url}/api/scan`)).json();
    const deadline = Date.now() + 2000;
    while (status.mailboxes[0].status !== "scanning" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      status = await (await fetch(`${app.url}/api/scan`)).json();
    }
    assert.equal(status.mailboxes[0].status, "scanning");
    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, /News Weekly/);
    assert.match(html, /scanning/i);
    release();
    assert.equal((await scanning).status, 200);
  } finally {
    release();
    await app.close();
  }
});

test("refreshes every connected Mailbox when the app opens", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const keychain = memoryKeychain();
  const googleAuth = fakeGoogleAuth({
    "code-a": {
      address: "owner@gmail.com",
      accessToken: "access-a",
      refreshToken: "refresh-a",
    },
  });
  const first = await startApp({
    dataDir,
    port: 0,
    openBrowser: false,
    keychain,
    googleAuth,
    gmailMail: fakeGmailMail([]),
    now: () => new Date("2026-12-25T12:00:00Z"),
  });
  try {
    await connectGmail(first.url, "code-a");
  } finally {
    await first.close();
  }

  const gmailMail = fakeGmailMail([
    {
      receivedAt: "2026-12-20T12:00:00Z",
      labels: ["INBOX"],
      from: "News Weekly <news@example.com>",
      subject: "This week",
      listId: "news.example.com",
      listUnsubscribe: "<https://example.com/leave>",
    },
  ]);
  const second = await startApp({
    dataDir,
    port: 0,
    openBrowser: false,
    keychain,
    googleAuth,
    gmailMail,
    now: () => new Date("2026-12-25T12:00:00Z"),
  });
  try {
    const deadline = Date.now() + 2000;
    let inventory = await (await fetch(`${second.url}/api/inventory`)).json();
    while (inventory.rows.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      inventory = await (await fetch(`${second.url}/api/inventory`)).json();
    }
    assert.equal(inventory.rows[0].label, "News Weekly");
    assert.equal(gmailMail.calls, 1);
  } finally {
    await second.close();
  }
});

test("filters, searches, hides, and unhides Subscription inventory rows", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const gmailMail = fakeGmailMail([
    {
      receivedAt: "2026-12-20T12:00:00Z",
      labels: ["INBOX"],
      from: "News Weekly <news@example.com>",
      subject: "This week",
      listId: "news.example.com",
      listUnsubscribe: "<https://example.com/leave>",
    },
    {
      receivedAt: "2026-08-01T12:00:00Z",
      labels: ["INBOX"],
      from: "Old List <old@example.com>",
      subject: "Old issue",
      listUnsubscribe: "<mailto:leave@example.com>",
    },
  ]);
  const yahooMail = fakeGmailMail([
    {
      receivedAt: "2026-12-18T12:00:00Z",
      labels: ["INBOX"],
      from: "Yahoo Digest <digest@example.com>",
      subject: "Digest",
      listId: "digest.example.com",
      listUnsubscribe: "<https://example.com/digest>",
    },
  ]);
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
    yahooAuth: fakeYahooAuth({ "owner@yahoo.com": "app-pass-ok" }),
    gmailMail,
    yahooMail,
    now: () => new Date("2026-12-25T12:00:00Z"),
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
    await fetch(`${app.url}/api/scan`, { method: "POST" });

    const all = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(all.rows.length, 3);

    const gmailOnly = await (
      await fetch(`${app.url}/api/inventory?mailbox=owner@gmail.com`)
    ).json();
    assert.deepEqual(
      gmailOnly.rows.map((row: { label: string }) => row.label),
      ["News Weekly", "Old List"],
    );

    const active = await (
      await fetch(`${app.url}/api/inventory?active=true`)
    ).json();
    assert.equal(
      active.rows.every((row: { active: boolean }) => row.active),
      true,
    );
    const inactive = await (
      await fetch(`${app.url}/api/inventory?active=false`)
    ).json();
    assert.deepEqual(
      inactive.rows.map((row: { label: string }) => row.label),
      ["Old List"],
    );

    const search = await (
      await fetch(`${app.url}/api/inventory?q=digest`)
    ).json();
    assert.deepEqual(
      search.rows.map((row: { label: string }) => row.label),
      ["Yahoo Digest"],
    );

    const hide = await fetch(`${app.url}/api/inventory/hide`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mailboxAddress: "owner@gmail.com",
        identity: "news.example.com",
      }),
    });
    assert.equal(hide.status, 200);
    const visible = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(
      visible.rows.some((row: { label: string }) => row.label === "News Weekly"),
      false,
    );
    const hidden = await (
      await fetch(`${app.url}/api/inventory?hidden=true`)
    ).json();
    assert.deepEqual(
      hidden.rows.map((row: { label: string }) => row.label),
      ["News Weekly"],
    );
    const htmlHidden = await (await fetch(`${app.url}/?hidden=true`)).text();
    assert.match(htmlHidden, /News Weekly/);
    assert.match(htmlHidden, /Unhide/);

    const unhide = await fetch(`${app.url}/api/inventory/unhide`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mailboxAddress: "owner@gmail.com",
        identity: "news.example.com",
      }),
    });
    assert.equal(unhide.status, 200);
    const restored = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(
      restored.rows.some((row: { label: string }) => row.label === "News Weekly"),
      true,
    );

    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, /Filter/);
    assert.match(html, /Search/);
    assert.match(html, /Hide/);
  } finally {
    await app.close();
  }
});

test("marks reconnect, skips scans, disconnects, and deletes Mailboxes", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "unsubscriber-"));
  const keychain = memoryKeychain();
  const gmailMail = fakeGmailMail([
    {
      receivedAt: "2026-12-20T12:00:00Z",
      labels: ["INBOX"],
      from: "News Weekly <news@example.com>",
      subject: "This week",
      listId: "news.example.com",
      listUnsubscribe: "<https://example.com/leave>",
    },
  ]);
  const yahooMail = fakeGmailMail([
    {
      receivedAt: "2026-12-18T12:00:00Z",
      labels: ["INBOX"],
      from: "Yahoo Digest <digest@example.com>",
      subject: "Digest",
      listId: "digest.example.com",
      listUnsubscribe: "<https://example.com/digest>",
    },
  ]);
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
      "code-b": {
        address: "owner@gmail.com",
        accessToken: "access-b",
        refreshToken: "refresh-b",
      },
    }),
    yahooAuth: fakeYahooAuth({
      "owner@yahoo.com": "app-pass-ok",
      "owner@yahoo.com#new": "app-pass-new",
    }),
    gmailMail,
    yahooMail,
    now: () => new Date("2026-12-25T12:00:00Z"),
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
    await fetch(`${app.url}/api/scan`, { method: "POST" });
    const listed = await (await fetch(`${app.url}/api/mailboxes`)).json();
    const gmail = listed.mailboxes.find(
      (mailbox: { provider: string }) => mailbox.provider === "gmail",
    );
    const yahoo = listed.mailboxes.find(
      (mailbox: { provider: string }) => mailbox.provider === "yahoo",
    );

    await keychain.delete(gmail.id);
    const expired = await fetch(`${app.url}/api/mailboxes/${gmail.id}/scan`, {
      method: "POST",
    });
    assert.equal(expired.status, 409);
    const afterExpire = await (await fetch(`${app.url}/api/mailboxes`)).json();
    assert.equal(
      afterExpire.mailboxes.find((mailbox: { id: string }) => mailbox.id === gmail.id)
        .reconnectNeeded,
      true,
    );
    const inventory = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(
      inventory.rows.some((row: { mailboxAddress: string }) => row.mailboxAddress === "owner@gmail.com"),
      true,
    );
    const callsBeforeSkip = gmailMail.calls;
    await fetch(`${app.url}/api/scan`, { method: "POST" });
    assert.equal(gmailMail.calls, callsBeforeSkip);

    const reconnect = await fetch(
      `${app.url}/api/mailboxes/${gmail.id}/reconnect`,
      { method: "POST" },
    );
    const { authorizationUrl } = (await reconnect.json()) as {
      authorizationUrl: string;
    };
    const state = new URL(authorizationUrl).searchParams.get("state");
    await fetch(`${app.url}/oauth/google/callback?code=code-b&state=${state}`, {
      redirect: "manual",
    });
    const afterReconnect = await (await fetch(`${app.url}/api/mailboxes`)).json();
    assert.equal(
      afterReconnect.mailboxes.find((mailbox: { id: string }) => mailbox.id === gmail.id)
        .reconnectNeeded,
      false,
    );

    const yahooReconnect = await fetch(
      `${app.url}/api/mailboxes/${yahoo.id}/reconnect`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ appPassword: "app-pass-new" }),
      },
    );
    assert.equal(yahooReconnect.status, 200);

    const html = await (await fetch(`${app.url}/`)).text();
    assert.match(html, /Disconnect/);
    assert.match(html, /Delete/);

    const disconnect = await fetch(
      `${app.url}/api/mailboxes/${gmail.id}/disconnect`,
      { method: "POST" },
    );
    assert.equal(disconnect.status, 200);
    assert.equal(await keychain.get(gmail.id), null);
    const afterDisconnect = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(
      afterDisconnect.rows.some(
        (row: { mailboxAddress: string }) => row.mailboxAddress === "owner@gmail.com",
      ),
      true,
    );

    const remove = await fetch(`${app.url}/api/mailboxes/${yahoo.id}`, {
      method: "DELETE",
    });
    assert.equal(remove.status, 200);
    assert.equal(await keychain.get(yahoo.id), null);
    const afterDelete = await (await fetch(`${app.url}/api/mailboxes`)).json();
    assert.equal(
      afterDelete.mailboxes.some((mailbox: { id: string }) => mailbox.id === yahoo.id),
      false,
    );
    const remaining = await (await fetch(`${app.url}/api/inventory`)).json();
    assert.equal(
      remaining.rows.some(
        (row: { mailboxAddress: string }) => row.mailboxAddress === "owner@yahoo.com",
      ),
      false,
    );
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
    async delete(account: string) {
      secrets.delete(account);
    },
  };
}

function fakeGmailMail(
  messages: Array<{
    receivedAt: string;
    labels: string[];
    from: string;
    subject: string;
    listId?: string;
    listUnsubscribe?: string;
    listUnsubscribePost?: string;
    body?: string;
  }>,
) {
  return {
    messages,
    lastSince: "",
    calls: 0,
    fail: false,
    wait: Promise.resolve(),
    async listMessages(input: { since: string }) {
      this.calls += 1;
      this.lastSince = input.since;
      await this.wait;
      if (this.fail) {
        throw new Error("scan failed");
      }
      return this.messages;
    },
  };
}

function fakeYahooAuth(accounts: Record<string, string>) {
  return {
    async verify(address: string, appPassword: string) {
      if (
        accounts[address] !== appPassword &&
        accounts[`${address}#new`] !== appPassword
      ) {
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
