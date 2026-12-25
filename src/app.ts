import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { gmailMailForMailbox } from "./gmail-mail.ts";
import { googleAuthFromEnv, type GoogleAuth } from "./google-auth.ts";
import { macOsKeychain, type Keychain } from "./keychain.ts";
import {
  classifyMessages,
  firstScanSince,
  withoutSkippedYahooFolders,
  type GmailMail,
  type YahooMail,
} from "./scan.ts";
import { openStore } from "./store.ts";
import type { InventoryRow } from "./scan.ts";
import { yahooImapAuth, type YahooAuth } from "./yahoo-auth.ts";
import { yahooMailForMailbox } from "./yahoo-mail.ts";

export type AppHandle = {
  url: string;
  close: () => Promise<void>;
};

export async function startApp(options: {
  dataDir: string;
  port: number;
  openBrowser: boolean;
  keychain?: Keychain;
  googleAuth?: GoogleAuth;
  yahooAuth?: YahooAuth;
  gmailMail?: GmailMail;
  yahooMail?: YahooMail;
  now?: () => Date;
}): Promise<AppHandle> {
  await mkdir(options.dataDir, { recursive: true });
  const store = openStore(options.dataDir);
  const keychain = options.keychain ?? macOsKeychain();
  const googleAuth = options.googleAuth ?? googleAuthFromEnv();
  const yahooAuth = options.yahooAuth ?? yahooImapAuth();
  const now = options.now ?? (() => new Date());
  const pendingStates = new Set<string>();

  const server = createServer((request, response) => {
    void handleRequest(request, response).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Request failed";
      send(response, 500, "text/plain; charset=utf-8", message);
    });
  });

  async function scanMailbox(mailboxId: string) {
    const mailbox = store.listMailboxes().find((item) => item.id === mailboxId);
    if (!mailbox) {
      throw new Error("Mailbox not found");
    }
    store.setScanStatus(mailbox.id, "scanning");
    try {
      const current = now();
      const since = mailbox.lastSuccessfulScan ?? firstScanSince(current);
      const messages =
        mailbox.provider === "yahoo"
          ? withoutSkippedYahooFolders(
              await (
                options.yahooMail ?? yahooMailForMailbox(keychain, mailbox)
              ).listMessages({
                since,
              }),
            )
          : await (options.gmailMail ?? gmailMailForMailbox(keychain, mailbox.id)).listMessages({
              since,
            });
      const rows = classifyMessages(mailbox.address, messages, current);
      store.saveInventory(mailbox.id, rows, current.toISOString());
      return rows;
    } catch (error) {
      store.setScanStatus(mailbox.id, "failed");
      throw error;
    }
  }

  async function handleRequest(
    request: IncomingMessage,
    response: ServerResponse,
  ) {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");

    if (request.method === "GET" && url.pathname === "/api/mailboxes") {
      send(
        response,
        200,
        "application/json",
        JSON.stringify({
          mailboxes: store.listMailboxes().map(({ id, provider, address }) => ({
            id,
            provider,
            address,
          })),
        }),
      );
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/mailboxes/gmail/connect") {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Server did not bind to a TCP port");
      }
      const state = randomUUID();
      pendingStates.add(state);
      const redirectUri = `http://127.0.0.1:${address.port}/oauth/google/callback`;
      send(
        response,
        200,
        "application/json",
        JSON.stringify({
          authorizationUrl: googleAuth.createAuthorizationUrl(state, redirectUri),
        }),
      );
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/scan") {
      send(
        response,
        200,
        "application/json",
        JSON.stringify({
          mailboxes: store.listMailboxes().map((mailbox) => ({
            id: mailbox.id,
            address: mailbox.address,
            status: mailbox.scanStatus,
          })),
        }),
      );
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/scan") {
      const results = [];
      for (const mailbox of store.listMailboxes()) {
        results.push(await scanMailbox(mailbox.id));
      }
      send(response, 200, "application/json", JSON.stringify({ results }));
      return;
    }

    const scanMatch = url.pathname.match(/^\/api\/mailboxes\/([^/]+)\/scan$/);
    if (request.method === "POST" && scanMatch) {
      const mailbox = store
        .listMailboxes()
        .find((item) => item.id === scanMatch[1]);
      if (!mailbox) {
        send(response, 404, "application/json", JSON.stringify({ error: "Mailbox not found" }));
        return;
      }
      try {
        const rows = await scanMailbox(mailbox.id);
        send(response, 200, "application/json", JSON.stringify({ rows }));
      } catch {
        send(response, 500, "application/json", JSON.stringify({ error: "Scan failed" }));
      }
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/inventory") {
      send(
        response,
        200,
        "application/json",
        JSON.stringify({
          rows: filterInventory(store.listInventory(now()), url.searchParams),
        }),
      );
      return;
    }

    if (
      request.method === "POST" &&
      (url.pathname === "/api/inventory/hide" ||
        url.pathname === "/api/inventory/unhide")
    ) {
      const payload = (await readJson(request)) as {
        mailboxAddress?: string;
        identity?: string;
      };
      if (!payload.mailboxAddress || !payload.identity) {
        send(
          response,
          400,
          "application/json",
          JSON.stringify({ error: "Mailbox and Subscription identity are required" }),
        );
        return;
      }
      store.setHidden(
        payload.mailboxAddress,
        payload.identity,
        url.pathname.endsWith("/hide"),
      );
      send(response, 200, "application/json", JSON.stringify({ ok: true }));
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/mailboxes/yahoo/connect") {
      const payload = (await readJson(request)) as {
        address?: string;
        appPassword?: string;
      };
      if (!payload.address || !payload.appPassword) {
        send(
          response,
          400,
          "application/json",
          JSON.stringify({ error: "Yahoo email and app password are required" }),
        );
        return;
      }
      try {
        await yahooAuth.verify(payload.address, payload.appPassword);
      } catch {
        send(
          response,
          400,
          "application/json",
          JSON.stringify({
            error: "Yahoo app password could not be used for this Mailbox",
          }),
        );
        return;
      }
      const mailbox = {
        id: randomUUID(),
        provider: "yahoo" as const,
        address: payload.address,
      };
      store.saveMailbox(mailbox);
      await keychain.set(mailbox.id, payload.appPassword);
      send(response, 200, "application/json", JSON.stringify({ mailbox }));
      return;
    }

    if (request.method === "GET" && url.pathname === "/oauth/google/callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state || !pendingStates.has(state)) {
        send(response, 400, "text/plain; charset=utf-8", "Google sign-in failed");
        return;
      }
      pendingStates.delete(state);
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Server did not bind to a TCP port");
      }
      const redirectUri = `http://127.0.0.1:${address.port}/oauth/google/callback`;
      const tokens = await googleAuth.exchangeCode(code, redirectUri);
      const mailbox = {
        id: randomUUID(),
        provider: "gmail" as const,
        address: tokens.address,
      };
      store.saveMailbox(mailbox);
      await keychain.set(
        mailbox.id,
        JSON.stringify({
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
        }),
      );
      response.writeHead(302, { location: "/" });
      response.end();
      return;
    }

    if (
      request.method === "GET" &&
      (url.pathname === "/" || url.pathname === "/index.html")
    ) {
      send(
        response,
        200,
        "text/html; charset=utf-8",
        appPage(
          store.listMailboxes(),
          filterInventory(store.listInventory(now()), url.searchParams),
          store.anyMailboxScanned(),
          url.searchParams,
        ),
      );
      return;
    }

    send(response, 404, "text/plain; charset=utf-8", "Not found");
  }

  await listen(server, options.port);
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Server did not bind to a TCP port");
  }

  const openScan = (async () => {
    for (const mailbox of store.listMailboxes()) {
      try {
        await scanMailbox(mailbox.id);
      } catch {
        // Failed scans keep the previous inventory.
      }
    }
  })();

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await openScan;
      await close(server);
      store.close();
    },
  };
}

function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string,
) {
  response.writeHead(status, { "content-type": contentType });
  response.end(body);
}

function appPage(
  mailboxes: {
    id: string;
    address: string;
    scanned: boolean;
    scanStatus: string;
  }[],
  inventory: {
    label: string;
    lastSubject: string;
    mailboxAddress: string;
    identity: string;
    active: boolean;
    hidden?: boolean;
  }[],
  anyScanned: boolean,
  filters: URLSearchParams,
): string {
  const hiddenView = filters.get("hidden") === "true";
  const inventoryHtml = !anyScanned
    ? `<p>Not scanned yet.</p>`
    : inventory.length === 0
      ? `<p>None found.</p>`
      : `<table>
          <thead><tr><th>Subscription</th><th>Mailbox</th><th>Last subject</th><th>Active</th><th></th></tr></thead>
          <tbody>${inventory
            .map(
              (row) =>
                `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(row.mailboxAddress)}</td><td>${escapeHtml(row.lastSubject)}</td><td>${row.active ? "Active" : "Inactive"}</td><td><button type="button" data-hide="${hiddenView ? "unhide" : "hide"}" data-mailbox="${escapeHtml(row.mailboxAddress)}" data-identity="${escapeHtml(row.identity)}">${hiddenView ? "Unhide" : "Hide"}</button></td></tr>`,
            )
            .join("")}</tbody>
        </table>`;
  const scanButtons = mailboxes
    .map((mailbox) => {
      const status =
        mailbox.scanStatus === "idle" ? "" : ` (${escapeHtml(mailbox.scanStatus)})`;
      return `<button type="button" data-scan="${escapeHtml(mailbox.id)}">Scan ${escapeHtml(mailbox.address)}</button>${status}`;
    })
    .join("");
  const body =
    mailboxes.length === 0
      ? `<main class="empty">
      <h1>No Mailboxes connected</h1>
      <p>Connect a Gmail or Yahoo Mailbox to build your Subscription inventory.</p>
      <button type="button" id="add">Add Mailbox</button>
      <p><button type="button" id="google">Sign in with Google</button></p>
      ${yahooForm()}
    </main>`
      : `<main>
      <h1>Mailboxes</h1>
      <ul>${mailboxes.map((mailbox) => `<li>${escapeHtml(mailbox.address)}</li>`).join("")}</ul>
      <button type="button" id="scan-all">Scan</button>
      ${scanButtons}
      <h2>Subscription inventory</h2>
      <form method="get" action="/">
        <p>Filter</p>
        <p><input name="mailbox" placeholder="Mailbox" value="${escapeHtml(filters.get("mailbox") ?? "")}"></p>
        <p>
          <select name="active">
            <option value="">Active and inactive</option>
            <option value="true"${filters.get("active") === "true" ? " selected" : ""}>Active</option>
            <option value="false"${filters.get("active") === "false" ? " selected" : ""}>Inactive</option>
          </select>
        </p>
        <p>Search <input name="q" value="${escapeHtml(filters.get("q") ?? "")}"></p>
        <p><label><input type="checkbox" name="hidden" value="true"${hiddenView ? " checked" : ""}> Hidden</label></p>
        <button type="submit">Apply</button>
      </form>
      ${inventoryHtml}
      <button type="button" id="add">Add Mailbox</button>
      <p><button type="button" id="google">Sign in with Google</button></p>
      ${yahooForm()}
    </main>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Mailbox subscriptions</title>
    <style>
      :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; }
      main { max-width: 36rem; padding: 2rem; }
      h1 { font-size: 1.5rem; margin: 0 0 0.75rem; }
      p { margin: 0 0 1.5rem; line-height: 1.5; }
      button { font: inherit; padding: 0.7rem 1.1rem; }
      ul { padding-left: 1.2rem; }
      .empty { text-align: center; }
    </style>
  </head>
  <body>
    ${body}
    <script>
      async function addMailbox() {
        const response = await fetch("/api/mailboxes/gmail/connect", { method: "POST" });
        const data = await response.json();
        window.location.href = data.authorizationUrl;
      }
      document.getElementById("add").addEventListener("click", addMailbox);
      document.getElementById("google").addEventListener("click", addMailbox);
      const scanAll = document.getElementById("scan-all");
      if (scanAll) {
        scanAll.addEventListener("click", async () => {
          await fetch("/api/scan", { method: "POST" });
          window.location.reload();
        });
      }
      for (const button of document.querySelectorAll("[data-hide]")) {
        button.addEventListener("click", async () => {
          await fetch("/api/inventory/" + button.getAttribute("data-hide"), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              mailboxAddress: button.getAttribute("data-mailbox"),
              identity: button.getAttribute("data-identity"),
            }),
          });
          window.location.reload();
        });
      }
      for (const button of document.querySelectorAll("[data-scan]")) {
        button.addEventListener("click", async () => {
          await fetch("/api/mailboxes/" + button.getAttribute("data-scan") + "/scan", { method: "POST" });
          window.location.reload();
        });
      }
      document.getElementById("yahoo").addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.target;
        const response = await fetch("/api/mailboxes/yahoo/connect", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            address: form.address.value,
            appPassword: form.appPassword.value,
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          document.getElementById("yahoo-error").textContent = data.error;
          return;
        }
        window.location.reload();
      });
    </script>
  </body>
</html>`;
}

function filterInventory(rows: InventoryRow[], filters: URLSearchParams) {
  const mailbox = filters.get("mailbox");
  const active = filters.get("active");
  const query = (filters.get("q") ?? "").toLowerCase();
  const hidden = filters.get("hidden") === "true";
  return rows.filter((row) => {
    if (Boolean(row.hidden) !== hidden) {
      return false;
    }
    if (mailbox && row.mailboxAddress !== mailbox) {
      return false;
    }
    if (active === "true" && !row.active) {
      return false;
    }
    if (active === "false" && row.active) {
      return false;
    }
    if (
      query &&
      !row.label.toLowerCase().includes(query) &&
      !row.identity.toLowerCase().includes(query)
    ) {
      return false;
    }
    return true;
  });
}

function yahooForm(): string {
  return `<form id="yahoo">
        <p>Yahoo Mailbox</p>
        <p><input name="address" type="email" placeholder="Yahoo email" required></p>
        <p><input name="appPassword" type="password" placeholder="App password" required></p>
        <p id="yahoo-error"></p>
        <button type="submit">Connect Yahoo Mailbox</button>
      </form>`;
}

function readJson(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(chunk as Buffer));
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
