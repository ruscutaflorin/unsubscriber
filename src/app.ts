import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { gmailMailForMailbox } from "./gmail-mail.ts";
import { googleAuthFromEnv, type GoogleAuth } from "./google-auth.ts";
import { macOsKeychain, type Keychain } from "./keychain.ts";
import {
  classifyMessages,
  firstScanSince,
  senderAddress,
  type GmailMail,
} from "./scan.ts";
import { openStore } from "./store.ts";
import type { InventoryRow } from "./scan.ts";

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
  gmailMail?: GmailMail;
  now?: () => Date;
}): Promise<AppHandle> {
  await mkdir(options.dataDir, { recursive: true });
  const store = openStore(options.dataDir);
  const keychain = options.keychain ?? macOsKeychain();
  const googleAuth = options.googleAuth ?? googleAuthFromEnv();
  const now = options.now ?? (() => new Date());
  const pendingStates = new Map<string, string | null>();
  const scansInFlight = new Map<string, Promise<unknown>>();
  const scanProgress = new Map<string, { scanned: number; total: number }>();
  const liveInventory = new Map<string, InventoryRow[]>();

  function visibleInventory() {
    const rows = new Map<string, InventoryRow>();
    for (const row of store.listInventory(now())) {
      rows.set(`${row.mailboxAddress}\n${row.identity}`, row);
    }
    for (const row of [...liveInventory.values()].flat()) {
      rows.set(`${row.mailboxAddress}\n${row.identity}`, row);
    }
    return [...rows.values()].sort((left, right) =>
      right.lastSeen.localeCompare(left.lastSeen),
    );
  }

  const server = createServer((request, response) => {
    void handleRequest(request, response).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Request failed";
      send(response, 500, "text/plain; charset=utf-8", message);
    });
  });

  async function scanMailbox(mailboxId: string) {
    const existing = scansInFlight.get(mailboxId);
    if (existing) {
      return existing;
    }
    const run = scanMailboxNow(mailboxId).finally(() => {
      scansInFlight.delete(mailboxId);
    });
    scansInFlight.set(mailboxId, run);
    return run;
  }

  async function scanMailboxNow(mailboxId: string) {
    const mailbox = store.listMailboxes().find((item) => item.id === mailboxId);
    if (!mailbox) {
      throw new Error("Mailbox not found");
    }
    if (mailbox.disconnected || mailbox.reconnectNeeded) {
      return [];
    }
    const secret = await keychain.get(mailbox.id);
    if (!secret) {
      store.setReconnectNeeded(mailbox.id, true);
      throw new Error("Mailbox needs reconnect");
    }
    store.setScanStatus(mailbox.id, "scanning");
    scanProgress.set(mailbox.id, { scanned: 0, total: 0 });
    try {
      const current = now();
      const since = mailbox.lastSuccessfulScan ?? firstScanSince(current);
      const messages = await (
        options.gmailMail ?? gmailMailForMailbox(keychain, mailbox.id)
      ).listMessages({
        since,
        onProgress(progress) {
          scanProgress.set(mailbox.id, progress);
        },
        onMessages(found) {
          liveInventory.set(
            mailbox.id,
            classifyMessages(mailbox.address, found, current),
          );
        },
      });
      const rows = classifyMessages(mailbox.address, messages, current);
      store.saveInventory(mailbox.id, rows, current.toISOString());
      scanProgress.delete(mailbox.id);
      liveInventory.delete(mailbox.id);
      return rows;
    } catch (error) {
      scanProgress.delete(mailbox.id);
      liveInventory.delete(mailbox.id);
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
          mailboxes: store.listMailboxes().map(
            ({ id, provider, address, reconnectNeeded, disconnected }) => ({
              id,
              provider,
              address,
              reconnectNeeded,
              disconnected,
            }),
          ),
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
      pendingStates.set(state, null);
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
            scanned: scanProgress.get(mailbox.id)?.scanned ?? 0,
            total: scanProgress.get(mailbox.id)?.total ?? 0,
          })),
        }),
      );
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/scan") {
      const results = [];
      for (const mailbox of store.listMailboxes()) {
        try {
          results.push(await scanMailbox(mailbox.id));
        } catch {
          results.push([]);
        }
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
        const updated = store.listMailboxes().find((item) => item.id === mailbox.id);
        if (updated?.reconnectNeeded) {
          send(
            response,
            409,
            "application/json",
            JSON.stringify({ error: "Mailbox needs reconnect" }),
          );
          return;
        }
        send(response, 200, "application/json", JSON.stringify({ rows }));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Scan failed";
        send(
          response,
          message.includes("reconnect") ? 409 : 500,
          "application/json",
          JSON.stringify({ error: message }),
        );
      }
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/inventory") {
      send(
        response,
        200,
        "application/json",
        JSON.stringify({
          rows: filterInventory(visibleInventory(), url.searchParams),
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

    if (request.method === "POST" && url.pathname === "/api/inventory/delete-sender") {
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
      const mailbox = store
        .listMailboxes()
        .find((item) => item.address === payload.mailboxAddress);
      const row = visibleInventory().find(
        (item) =>
          item.mailboxAddress === payload.mailboxAddress &&
          item.identity === payload.identity,
      );
      if (!mailbox || !row) {
        send(
          response,
          404,
          "application/json",
          JSON.stringify({ error: "Subscription not found" }),
        );
        return;
      }
      if (mailbox.disconnected || mailbox.reconnectNeeded) {
        send(
          response,
          409,
          "application/json",
          JSON.stringify({ error: "Mailbox needs reconnect" }),
        );
        return;
      }
      const mail = options.gmailMail ?? gmailMailForMailbox(keychain, mailbox.id);
      try {
        const from =
          senderAddress(row) || (await mail.fromAddressForIdentity(row.identity));
        if (!from) {
          send(
            response,
            409,
            "application/json",
            JSON.stringify({
              error: "Could not find the sender for that Subscription",
            }),
          );
          return;
        }
        const result = await mail.deleteFromSender(from);
        store.deleteSubscription(payload.mailboxAddress, payload.identity);
        send(response, 200, "application/json", JSON.stringify(result));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Delete failed";
        if (/403|insufficient|reconnect/i.test(message)) {
          store.setReconnectNeeded(mailbox.id, true);
          send(
            response,
            409,
            "application/json",
            JSON.stringify({
              error: "Mailbox needs reconnect to delete emails",
            }),
          );
          return;
        }
        send(response, 500, "application/json", JSON.stringify({ error: message }));
      }
      return;
    }

    const mailboxAction = url.pathname.match(
      /^\/api\/mailboxes\/([^/]+)\/(reconnect|disconnect)$/,
    );
    if (request.method === "POST" && mailboxAction) {
      const mailbox = store
        .listMailboxes()
        .find((item) => item.id === mailboxAction[1]);
      if (!mailbox) {
        send(response, 404, "application/json", JSON.stringify({ error: "Mailbox not found" }));
        return;
      }
      if (mailboxAction[2] === "disconnect") {
        await keychain.delete(mailbox.id);
        store.setDisconnected(mailbox.id, true);
        send(response, 200, "application/json", JSON.stringify({ ok: true }));
        return;
      }
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Server did not bind to a TCP port");
      }
      const state = randomUUID();
      pendingStates.set(state, mailbox.id);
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

    const deleteMatch = url.pathname.match(/^\/api\/mailboxes\/([^/]+)$/);
    if (request.method === "DELETE" && deleteMatch) {
      const mailbox = store
        .listMailboxes()
        .find((item) => item.id === deleteMatch[1]);
      if (!mailbox) {
        send(response, 404, "application/json", JSON.stringify({ error: "Mailbox not found" }));
        return;
      }
      await keychain.delete(mailbox.id);
      store.deleteMailbox(mailbox.id);
      send(response, 200, "application/json", JSON.stringify({ ok: true }));
      return;
    }

    if (request.method === "GET" && url.pathname === "/oauth/google/callback") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code || !state || !pendingStates.has(state)) {
        send(response, 400, "text/plain; charset=utf-8", "Google sign-in failed");
        return;
      }
      const reconnectId = pendingStates.get(state) ?? null;
      pendingStates.delete(state);
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Server did not bind to a TCP port");
      }
      const redirectUri = `http://127.0.0.1:${address.port}/oauth/google/callback`;
      const tokens = await googleAuth.exchangeCode(code, redirectUri);
      const existing = reconnectId
        ? store.listMailboxes().find((item) => item.id === reconnectId)
        : undefined;
      const mailbox = existing ?? {
        id: randomUUID(),
        provider: "gmail" as const,
        address: tokens.address,
      };
      if (!existing) {
        store.saveMailbox(mailbox);
      }
      store.setReconnectNeeded(mailbox.id, false);
      store.setDisconnected(mailbox.id, false);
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
          filterInventory(visibleInventory(), url.searchParams),
          store.anyMailboxScanned() ||
            store.listMailboxes().some((mailbox) => mailbox.scanStatus === "scanning"),
          url.searchParams,
          scanProgress,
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

  for (const mailbox of store.listMailboxes()) {
    if (mailbox.scanStatus === "scanning") {
      store.setScanStatus(mailbox.id, "failed");
    }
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
    provider: "gmail";
    address: string;
    scanned: boolean;
    scanStatus: string;
    reconnectNeeded: boolean;
    disconnected: boolean;
  }[],
  inventory: {
    label: string;
    lastSubject: string;
    mailboxAddress: string;
    identity: string;
    fromAddress: string;
    firstSeen: string;
    lastSeen: string;
    active: boolean;
    leaveSignalFound: boolean;
    listUnsubscribe: string | null;
    hidden?: boolean;
  }[],
  anyScanned: boolean,
  filters: URLSearchParams,
  scanProgress: Map<string, { scanned: number; total: number }>,
): string {
  const hiddenView = filters.get("hidden") === "true";
  const scanningNow = mailboxes.some((mailbox) => mailbox.scanStatus === "scanning");
  const page = paginateInventory(inventory, filters);
  const inventoryHtml = !anyScanned
    ? `<p>Not scanned yet.</p>`
    : inventory.length === 0
      ? `<p>${scanningNow ? "Scanning…" : "None found."}</p>`
      : `<p>Opening a Leave page does not prove the Subscription was left.</p>
        <div class="stage-table"><table>
          <thead><tr><th>Actions</th><th>Subscription</th><th>Mailbox</th><th>Last subject</th><th>First seen</th><th>Last seen</th><th>Active</th><th>Leave signal</th><th>Leave URIs</th></tr></thead>
          <tbody>${page.rows
            .map((row) => {
              const hide = `<button type="button" data-hide="${hiddenView ? "unhide" : "hide"}" data-mailbox="${escapeHtml(row.mailboxAddress)}" data-identity="${escapeHtml(row.identity)}">${hiddenView ? "Unhide" : "Hide"}</button>`;
              const remove = `<button type="button" data-delete-sender data-mailbox="${escapeHtml(row.mailboxAddress)}" data-identity="${escapeHtml(row.identity)}" data-sender="${escapeHtml(senderAddress(row) || row.label)}">Delete emails</button>`;
              return `<tr><td class="actions">${leaveOpenButton(row.listUnsubscribe)}${hide}${remove}</td><td class="subscription">${escapeHtml(row.label)}</td><td class="mailbox-address">${escapeHtml(row.mailboxAddress)}</td><td class="subject">${escapeHtml(row.lastSubject)}</td><td class="seen">${escapeHtml(row.firstSeen)}</td><td class="seen">${escapeHtml(row.lastSeen)}</td><td class="flag">${row.active ? "Active" : "Inactive"}</td><td class="flag">${row.leaveSignalFound ? "Found" : "None"}</td><td class="leave-uris">${leaveUriPicker(row.listUnsubscribe)}</td></tr>`;
            })
            .join("")}</tbody>
        </table></div>
        ${inventoryPager(page, filters)}`;
  const mailboxRail = mailboxes
    .map((mailbox) => {
      const progress = scanProgress.get(mailbox.id);
      const status =
        mailbox.scanStatus === "idle"
          ? ""
          : mailbox.scanStatus === "scanning" && progress && progress.total > 0
            ? ` (scanning ${progress.scanned}/${progress.total})`
            : ` (${escapeHtml(mailbox.scanStatus)})`;
      const reconnect = mailbox.reconnectNeeded
        ? ` reconnect needed <button type="button" data-reconnect="${escapeHtml(mailbox.id)}">Reconnect</button>`
        : "";
      return `<div class="mailbox">
        <p>${escapeHtml(mailbox.address)}${mailbox.disconnected ? " (disconnected)" : ""}</p>
        <p><button type="button" data-scan="${escapeHtml(mailbox.id)}">Scan ${escapeHtml(mailbox.address)}</button>${status}${reconnect}</p>
        <p><button type="button" data-disconnect="${escapeHtml(mailbox.id)}">Disconnect</button> <button type="button" data-delete="${escapeHtml(mailbox.id)}">Delete</button></p>
      </div>`;
    })
    .join("");
  const connectRail = `<p><button type="button" id="add">Add Mailbox</button></p>
      <p><button type="button" id="google">Sign in with Google</button></p>`;
  const body =
    mailboxes.length === 0
      ? `<div class="hud">
      <aside class="rail">
        <h1>Mailboxes</h1>
        <p>No Mailboxes connected</p>
        <p>Connect a Gmail Mailbox to build your Subscription inventory.</p>
        ${connectRail}
      </aside>
      <section class="stage">
        <h2>Subscription inventory</h2>
        <p>Add a Mailbox to start the inventory.</p>
      </section>
    </div>`
      : `<div class="hud">
      <aside class="rail">
        <h1>Mailboxes</h1>
        ${mailboxRail}
        <p><button type="button" id="scan-all">Scan</button></p>
        ${connectRail}
      </aside>
      <section class="stage">
        <h2>Subscription inventory</h2>
        <form class="bar" method="get" action="/">
          <p>Filter</p>
          <input name="mailbox" placeholder="Mailbox" value="${escapeHtml(filters.get("mailbox") ?? "")}">
          <select name="active">
            <option value="">Active and inactive</option>
            <option value="true"${filters.get("active") === "true" ? " selected" : ""}>Active</option>
            <option value="false"${filters.get("active") === "false" ? " selected" : ""}>Inactive</option>
          </select>
          <label>Search <input name="q" value="${escapeHtml(filters.get("q") ?? "")}"></label>
          <label><input type="checkbox" name="hidden" value="true"${hiddenView ? " checked" : ""}> Hidden</label>
          <button type="submit">Apply</button>
        </form>
        ${inventoryHtml}
        <div id="confirm-delete" hidden>
          <p>Delete all emails from <span data-confirm-sender></span> in <span data-confirm-mailbox></span>? They will be moved to Trash.</p>
          <p><button type="button" data-confirm-delete>Delete emails</button> <button type="button" data-cancel-delete>Cancel</button></p>
        </div>
      </section>
    </div>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Mailbox subscriptions</title>
    <style>
      :root { color-scheme: dark; }
      * { box-sizing: border-box; }
      html, body { margin: 0; min-height: 100%; }
      body { background: #05070d; color: #d7fbff; font-family: "Avenir Next", "Segoe UI", sans-serif; }
      button, input, select { font: inherit; }
      .hud { display: grid; grid-template-columns: 18rem 1fr; min-height: 100vh; }
      .rail { border-right: 1px solid #1b4d5c; padding: 1.25rem; background: #071018; }
      .stage { padding: 1.25rem; overflow-x: auto; }
      .stage-table { overflow-x: auto; }
      td.actions, th:first-child { position: sticky; left: 0; background: #05070d; z-index: 1; }
      td.actions { white-space: nowrap; }
      td.actions button { margin: 0 0.35rem 0 0; }
      td.mailbox-address, td.seen, td.flag { white-space: nowrap; }
      td.subscription, td.subject { min-width: 8rem; }
      td.leave-uris { max-width: 16rem; }
      select[data-leave-uris] { max-width: 16rem; width: 16rem; }
      @media (max-width: 800px) { .hud { grid-template-columns: 1fr; } .rail { border-right: 0; border-bottom: 1px solid #1b4d5c; } }
      .rail h1, .stage h2 { margin: 0 0 1rem; font-size: 0.85rem; letter-spacing: 0.2em; color: #5cf2ff; text-transform: uppercase; }
      .rail p, .stage p { margin: 0 0 0.75rem; line-height: 1.45; }
      .rail button, .stage button { background: #08303a; color: #d7fbff; border: 1px solid #2ad4e6; padding: 0.45rem 0.7rem; cursor: pointer; }
      .rail a { color: #5cf2ff; }
      .rail ol { margin: 0 0 0.75rem; padding-left: 1.2rem; }
      .mailbox { border-bottom: 1px solid #12313a; padding-bottom: 0.75rem; margin-bottom: 0.75rem; }
      .bar { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; margin-bottom: 1rem; }
      .bar input, .bar select, .rail input, .stage select { background: #071018; color: #d7fbff; border: 1px solid #1b4d5c; padding: 0.45rem; }
      button:disabled { opacity: 0.45; cursor: not-allowed; }
      table { width: max-content; min-width: 100%; border-collapse: collapse; font-size: 0.9rem; }
      th, td { text-align: left; padding: 0.55rem 0.4rem; border-bottom: 1px solid #12313a; vertical-align: top; }
      th { color: #5cf2ff; font-size: 0.72rem; letter-spacing: 0.12em; text-transform: uppercase; }
      .pager { display: flex; gap: 0.75rem; align-items: center; margin-top: 1rem; }
      .pager a { color: #5cf2ff; }
      #confirm-delete { position: fixed; left: 50%; top: 20%; transform: translateX(-50%); z-index: 2; width: min(32rem, calc(100% - 2rem)); padding: 1rem; border: 1px solid #2ad4e6; background: #071018; }
      #confirm-delete[hidden] { display: none; }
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
      const confirmDelete = document.getElementById("confirm-delete");
      let pendingDelete = null;
      for (const button of document.querySelectorAll("[data-delete-sender]")) {
        button.addEventListener("click", () => {
          pendingDelete = {
            mailboxAddress: button.getAttribute("data-mailbox"),
            identity: button.getAttribute("data-identity"),
          };
          if (!confirmDelete) return;
          confirmDelete.querySelector("[data-confirm-sender]").textContent =
            button.getAttribute("data-sender") ?? "";
          confirmDelete.querySelector("[data-confirm-mailbox]").textContent =
            button.getAttribute("data-mailbox") ?? "";
          confirmDelete.hidden = false;
        });
      }
      confirmDelete?.querySelector("[data-cancel-delete]")?.addEventListener("click", () => {
        pendingDelete = null;
        confirmDelete.hidden = true;
      });
      confirmDelete?.querySelector("[data-confirm-delete]")?.addEventListener("click", async () => {
        if (!pendingDelete) return;
        const response = await fetch("/api/inventory/delete-sender", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(pendingDelete),
        });
        if (!response.ok) {
          const data = await response.json();
          window.alert(data.error ?? "Delete failed");
          return;
        }
        window.location.reload();
      });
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
      for (const button of document.querySelectorAll("[data-disconnect]")) {
        button.addEventListener("click", async () => {
          await fetch("/api/mailboxes/" + button.getAttribute("data-disconnect") + "/disconnect", { method: "POST" });
          window.location.reload();
        });
      }
      for (const button of document.querySelectorAll("[data-delete]")) {
        button.addEventListener("click", async () => {
          await fetch("/api/mailboxes/" + button.getAttribute("data-delete"), { method: "DELETE" });
          window.location.reload();
        });
      }
      for (const button of document.querySelectorAll("[data-reconnect]")) {
        button.addEventListener("click", async () => {
          const response = await fetch("/api/mailboxes/" + button.getAttribute("data-reconnect") + "/reconnect", { method: "POST" });
          const data = await response.json();
          if (data.authorizationUrl) {
            window.location.href = data.authorizationUrl;
            return;
          }
          window.location.reload();
        });
      }
      for (const button of document.querySelectorAll("[data-scan]")) {
        button.addEventListener("click", async () => {
          await fetch("/api/mailboxes/" + button.getAttribute("data-scan") + "/scan", { method: "POST" });
          window.location.reload();
        });
      }
      if ([...document.querySelectorAll("[data-scan]")].some((button) =>
        (button.nextSibling?.textContent ?? "").includes("scanning"),
      )) {
        const timer = setInterval(async () => {
          const status = await (await fetch("/api/scan")).json();
          if (status.mailboxes.every((mailbox) => mailbox.status !== "scanning")) {
            clearInterval(timer);
            window.location.reload();
            return;
          }
          window.location.reload();
        }, 1000);
      }
      for (const select of document.querySelectorAll("[data-leave-uris]")) {
        const sync = () => {
          const button = select.closest("tr")?.querySelector("[data-open-leave]");
          if (!button) return;
          const selected = select.value;
          button.disabled = !/^https?:/i.test(selected);
        };
        select.addEventListener("change", sync);
        sync();
      }
      for (const button of document.querySelectorAll("[data-open-leave]")) {
        button.addEventListener("click", () => {
          const selected = button.closest("tr")?.querySelector("[data-leave-uris]")?.value;
          if (!selected || !/^https?:/i.test(selected)) {
            return;
          }
          window.open(selected, "_blank");
        });
      }
    </script>
  </body>
</html>`;
}

const inventoryPageSize = 25;

function paginateInventory<T>(rows: T[], filters: URLSearchParams) {
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / inventoryPageSize) || 1);
  const requested = Number(filters.get("page") ?? "1");
  const page = Number.isFinite(requested)
    ? Math.min(pages, Math.max(1, Math.floor(requested)))
    : 1;
  const start = (page - 1) * inventoryPageSize;
  return {
    page,
    pages,
    total,
    start,
    rows: rows.slice(start, start + inventoryPageSize),
  };
}

function inventoryPageHref(filters: URLSearchParams, page: number): string {
  const params = new URLSearchParams(filters);
  if (page <= 1) {
    params.delete("page");
  } else {
    params.set("page", String(page));
  }
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

function inventoryPager(
  page: { page: number; pages: number; total: number; start: number; rows: unknown[] },
  filters: URLSearchParams,
): string {
  const from = page.total === 0 ? 0 : page.start + 1;
  const to = page.start + page.rows.length;
  const previous =
    page.page > 1
      ? `<a href="${escapeHtml(inventoryPageHref(filters, page.page - 1))}">Previous</a>`
      : `<span>Previous</span>`;
  const next =
    page.page < page.pages
      ? `<a href="${escapeHtml(inventoryPageHref(filters, page.page + 1))}">Next</a>`
      : `<span>Next</span>`;
  return `<nav class="pager">${previous}<span>${from}–${to} of ${page.total}</span>${next}</nav>`;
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

function leaveUris(header: string | null): string[] {
  if (!header) {
    return [];
  }
  return [...header.matchAll(/<([^>]+)>/g)].map((match) => match[1].trim());
}

function leaveOpenButton(header: string | null): string {
  const uris = leaveUris(header);
  if (uris.length === 0) {
    return "";
  }
  const defaultPage = uris.find((uri) => /^https?:/i.test(uri)) ?? "";
  return defaultPage
    ? `<button type="button" data-open-leave data-leave-default="${escapeHtml(defaultPage)}">Open leave page</button>`
    : `<button type="button" data-open-leave disabled>Open leave page</button>`;
}

function leaveUriPicker(header: string | null): string {
  const uris = leaveUris(header);
  if (uris.length === 0) {
    return "—";
  }
  const defaultPage = uris.find((uri) => /^https?:/i.test(uri)) ?? "";
  const options = uris
    .map(
      (uri) =>
        `<option value="${escapeHtml(uri)}"${uri === defaultPage ? " selected" : ""}>${escapeHtml(uri)}</option>`,
    )
    .join("");
  return `<select data-leave-uris>${options}</select>`;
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
