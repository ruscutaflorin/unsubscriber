import type { Keychain } from "./keychain.ts";
import type { GmailMail, MailMessage, ScanProgress } from "./scan.ts";

const metadataHeaders = [
  "From",
  "Subject",
  "List-Id",
  "List-Unsubscribe",
  "List-Unsubscribe-Post",
];

export function gmailMailForMailbox(
  keychain: Keychain,
  mailboxId: string,
): GmailMail {
  return {
    async listMessages({ since, onProgress, onMessages }) {
      const secret = await keychain.get(mailboxId);
      if (!secret) {
        throw new Error("Gmail Mailbox needs reconnect");
      }
      const session = await openSession(keychain, mailboxId, secret);
      const after = since.slice(0, 10).replaceAll("-", "/");
      const ids = await listIds(session, `after:${after} -in:spam -in:trash`);
      const candidateIds = await listIds(
        session,
        `after:${after} -in:spam -in:trash (header:List-Unsubscribe:https OR header:List-Unsubscribe:http OR header:List-Unsubscribe:mailto)`,
      );
      const candidateSet = new Set(candidateIds);
      const orderedIds = [
        ...candidateIds,
        ...ids.filter((id) => !candidateSet.has(id)),
      ];
      onProgress?.({ scanned: 0, total: orderedIds.length });
      const metadata: GmailMessage[] = [];
      for (let index = 0; index < orderedIds.length; index += 10) {
        const batch = orderedIds.slice(index, index + 10);
        metadata.push(...(await getMessageBatch(session, batch, "metadata")));
        onProgress?.({ scanned: metadata.length, total: orderedIds.length });
        onMessages?.(
          metadata
            .filter((message) => {
              const headers = headerMap(message);
              return Boolean(
                headers.get("list-unsubscribe") || headers.get("list-id"),
              );
            })
            .map((message) => toMailMessage(message)),
        );
      }
      const qualifying = metadata.filter((message) => {
        const headers = headerMap(message);
        return Boolean(headers.get("list-unsubscribe") || headers.get("list-id"));
      });
      const needsBodyIds = qualifying
        .filter((message) => {
          const headers = headerMap(message);
          return !headers.get("list-unsubscribe") && !headers.get("list-unsubscribe-post");
        })
        .map((message) => message.id);
      const fullById = new Map(
        (await getMessages(session, needsBodyIds, "full")).map((message) => [
          message.id,
          message,
        ]),
      );
      onProgress?.({ scanned: orderedIds.length, total: orderedIds.length });
      return qualifying.map((message) => toMailMessage(message, fullById.get(message.id)));
    },
    async deleteFromSender(fromAddress) {
      const secret = await keychain.get(mailboxId);
      if (!secret) {
        throw new Error("Gmail Mailbox needs reconnect");
      }
      const session = await openSession(keychain, mailboxId, secret);
      const ids = await listIds(session, `from:${quoteQuery(fromAddress)} -in:trash`);
      for (let index = 0; index < ids.length; index += 1000) {
        const batch = ids.slice(index, index + 1000);
        await gmailFetch(
          session,
          new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages/batchModify"),
          "trash",
          50,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              ids: batch,
              addLabelIds: ["TRASH"],
              removeLabelIds: ["INBOX"],
            }),
          },
        );
      }
      return { deleted: ids.length };
    },
    async fromAddressForIdentity(identity) {
      const secret = await keychain.get(mailboxId);
      if (!secret) {
        throw new Error("Gmail Mailbox needs reconnect");
      }
      const session = await openSession(keychain, mailboxId, secret);
      const listId = identity.match(/<([^>]+)>/)?.[1] ?? identity;
      const query = /^[^\s@]+@[^\s@]+$/.test(identity)
        ? `from:${quoteQuery(identity)} -in:trash`
        : `list:${quoteQuery(listId)} -in:trash`;
      const ids = await listIds(session, query);
      if (ids.length === 0) {
        return "";
      }
      const [message] = await getMessages(session, [ids[0]], "metadata");
      const from = headerMap(message).get("from") ?? "";
      const match = from.match(/<([^>]+)>/);
      return match?.[1] ?? from.trim();
    },
  };
}

function quoteQuery(value: string): string {
  return `"${value.replaceAll('"', "")}"`;
}

type GmailSession = {
  accessToken: () => string;
  refresh: () => Promise<void>;
};

type GmailMessage = {
  id: string;
  internalDate: string;
  labelIds?: string[];
  payload?: {
    headers?: { name: string; value: string }[];
    body?: { data?: string };
    parts?: GmailPart[];
  };
};

type GmailPart = {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
};

async function openSession(
  keychain: Keychain,
  mailboxId: string,
  secret: string,
): Promise<GmailSession> {
  const tokens = JSON.parse(secret) as {
    accessToken: string;
    refreshToken: string;
  };
  return {
    accessToken: () => tokens.accessToken,
    async refresh() {
      const clientId = process.env.GOOGLE_CLIENT_ID ?? "";
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
      const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: tokens.refreshToken,
          grant_type: "refresh_token",
        }),
      });
      if (!response.ok) {
        throw new Error("Gmail Mailbox needs reconnect");
      }
      const body = (await response.json()) as { access_token?: string };
      if (!body.access_token) {
        throw new Error("Gmail Mailbox needs reconnect");
      }
      tokens.accessToken = body.access_token;
      await keychain.set(mailboxId, JSON.stringify(tokens));
    },
  };
}

async function listIds(session: GmailSession, query: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken = "";
  do {
    const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    url.searchParams.set("q", query);
    url.searchParams.set("maxResults", "500");
    if (pageToken) {
      url.searchParams.set("pageToken", pageToken);
    }
    const response = await gmailFetch(session, url, "list", 5);
    const body = (await response.json()) as {
      messages?: { id: string }[];
      nextPageToken?: string;
    };
    ids.push(...(body.messages ?? []).map((message) => message.id));
    pageToken = body.nextPageToken ?? "";
  } while (pageToken);
  return ids;
}

async function getMessages(
  session: GmailSession,
  ids: string[],
  format: "metadata" | "full",
  onProgress?: (progress: ScanProgress) => void,
): Promise<GmailMessage[]> {
  const messages: GmailMessage[] = [];
  for (let index = 0; index < ids.length; index += 10) {
    const batch = ids.slice(index, index + 10);
    messages.push(...(await getMessageBatch(session, batch, format)));
    onProgress?.({ scanned: messages.length, total: ids.length });
  }
  return messages;
}

async function getMessageBatch(
  session: GmailSession,
  ids: string[],
  format: "metadata" | "full",
): Promise<GmailMessage[]> {
  if (ids.length === 0) {
    return [];
  }
  const found = new Map<string, GmailMessage>();
  let pending = [...ids];
  for (let attempt = 0; attempt < 10 && pending.length > 0; attempt += 1) {
    const parts = await fetchMessageBatch(session, pending, format);
    const retry: string[] = [];
    let concurrent = false;
    let minuteQuota = false;
    for (const [index, id] of pending.entries()) {
      const part = parts[index];
      if (part?.message) {
        found.set(id, part.message);
        continue;
      }
      if (part && isQuotaError(part.status, part.error) && attempt < 9) {
        retry.push(id);
        if (isConcurrentLimit(part.error)) {
          concurrent = true;
        } else {
          minuteQuota = true;
        }
        continue;
      }
      throw new Error(
        part
          ? `Gmail scan failed (batch ${part.status}${part.error ? `: ${part.error}` : ""})`
          : "Gmail scan failed",
      );
    }
    pending = retry;
    if (pending.length > 0) {
      if (minuteQuota) {
        quotaUsed = quotaBudget;
        await sleep(quotaWindowMs);
      } else if (concurrent) {
        await sleep(Math.min(8_000, 500 * 2 ** attempt));
      }
    }
  }
  if (pending.length > 0) {
    throw new Error("Gmail scan failed (batch 429)");
  }
  return ids.map((id) => {
    const message = found.get(id);
    if (!message) {
      throw new Error("Gmail scan failed");
    }
    return message;
  });
}

async function fetchMessageBatch(
  session: GmailSession,
  ids: string[],
  format: "metadata" | "full",
): Promise<BatchPart[]> {
  const boundary = `batch_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const parts = ids.map((id, index) => {
    const params = new URLSearchParams({ format });
    if (format === "metadata") {
      for (const header of metadataHeaders) {
        params.append("metadataHeaders", header);
      }
    }
    return [
      `--${boundary}`,
      "Content-Type: application/http",
      `Content-ID: <item${index}>`,
      "",
      `GET /gmail/v1/users/me/messages/${id}?${params.toString()}`,
      "",
    ].join("\r\n");
  });
  const body = `${parts.join("\r\n")}\r\n--${boundary}--\r\n`;
  const units = ids.length * (format === "full" ? 60 : 20);
  const response = await gmailFetch(
    session,
    new URL("https://gmail.googleapis.com/batch/gmail/v1"),
    "batch",
    units,
    {
      method: "POST",
      headers: {
        "content-type": `multipart/mixed; boundary=${boundary}`,
      },
      body,
    },
  );
  return parseBatch(await response.text(), ids.length);
}

type BatchPart = {
  status: number;
  error: string;
  message?: GmailMessage;
};

function parseBatch(payload: string, expected: number): BatchPart[] {
  const text = payload.trimStart();
  const boundary = text.match(/^--([^\r\n]+)/)?.[1];
  if (!boundary) {
    throw new Error("Gmail scan failed");
  }
  const unordered: BatchPart[] = [];
  const byIndex = new Map<number, BatchPart>();
  for (const chunk of text.split(`--${boundary}`)) {
    const statusText = chunk.match(/HTTP\/1\.\d\s+(\d+)/)?.[1];
    if (!statusText) {
      continue;
    }
    const status = Number(statusText);
    const jsonStart = chunk.indexOf("{");
    const jsonEnd = chunk.lastIndexOf("}");
    const parsed =
      jsonStart !== -1 && jsonEnd > jsonStart
        ? (JSON.parse(chunk.slice(jsonStart, jsonEnd + 1)) as
            | GmailMessage
            | { error?: { message?: string } })
        : undefined;
    const part: BatchPart =
      status === 200 && parsed && "id" in parsed
        ? { status, error: "", message: parsed }
        : {
            status,
            error:
              parsed && "error" in parsed ? (parsed.error?.message ?? "") : "",
          };
    const contentIndex = chunk.match(
      /Content-ID:\s*<?(?:response-)?item(\d+)>?/i,
    )?.[1];
    if (contentIndex !== undefined) {
      byIndex.set(Number(contentIndex), part);
    } else {
      unordered.push(part);
    }
  }
  const parts =
    byIndex.size === expected
      ? Array.from({ length: expected }, (_, index) => {
          const part = byIndex.get(index);
          if (!part) {
            throw new Error("Gmail scan failed");
          }
          return part;
        })
      : unordered;
  if (parts.length !== expected) {
    throw new Error("Gmail scan failed");
  }
  return parts;
}

function toMailMessage(metadata: GmailMessage, full?: GmailMessage): MailMessage {
  const headers = headerMap(metadata);
  return {
    receivedAt: new Date(Number(metadata.internalDate)).toISOString(),
    labels: metadata.labelIds ?? [],
    from: headers.get("from") ?? "",
    subject: headers.get("subject") ?? "",
    listId: headers.get("list-id"),
    listUnsubscribe: headers.get("list-unsubscribe"),
    listUnsubscribePost: headers.get("list-unsubscribe-post"),
    body: full ? decodeBody(full.payload) : "",
  };
}

function headerMap(message: GmailMessage): Map<string, string> {
  return new Map(
    (message.payload?.headers ?? []).map((header) => [
      header.name.toLowerCase(),
      header.value,
    ]),
  );
}

const quotaWindowMs = 60_000;
const quotaBudget = 5_500;
let quotaWindowStart = Date.now();
let quotaUsed = 0;

async function reserveQuota(units: number) {
  while (true) {
    const now = Date.now();
    if (now - quotaWindowStart >= quotaWindowMs) {
      quotaWindowStart = now;
      quotaUsed = 0;
    }
    if (quotaUsed + units <= quotaBudget) {
      quotaUsed += units;
      return;
    }
    await sleep(Math.max(50, quotaWindowMs - (now - quotaWindowStart)));
  }
}

async function gmailFetch(
  session: GmailSession,
  url: URL,
  step: string,
  units: number,
  init: RequestInit = {},
): Promise<Response> {
  let lastError = "Gmail scan failed";
  let refreshed = false;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await reserveQuota(units);
    const response = await fetch(url, {
      ...init,
      headers: {
        ...(init.headers ?? {}),
        authorization: `Bearer ${session.accessToken()}`,
      },
    });
    if (response.ok) {
      return response;
    }
    lastError = await gmailFailure(step, response);
    if (response.status === 401 && !refreshed) {
      refreshed = true;
      await session.refresh();
      continue;
    }
    if (!isQuotaError(response.status, lastError) || attempt === 7) {
      throw new Error(lastError);
    }
    quotaUsed = quotaBudget;
    await sleep(quotaWindowMs);
  }
  throw new Error(lastError);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isQuotaError(status: number, message: string): boolean {
  return (
    status === 429 ||
    (status === 403 && /quota|rate limit|user rate/i.test(message))
  );
}

function isConcurrentLimit(message: string): boolean {
  return message === "" || /concurrent/i.test(message);
}

async function gmailFailure(step: string, response: Response): Promise<string> {
  const body = await response.text();
  let detail = body;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    detail = parsed.error?.message ?? body;
  } catch {
    // Keep the raw body when Google does not return JSON.
  }
  const message = `Gmail scan failed (${step} ${response.status}: ${detail})`;
  console.error(message);
  return message;
}

function decodeBody(payload: GmailPart | undefined): string {
  const text = findText(payload);
  if (!text) {
    return "";
  }
  return Buffer.from(text, "base64url").toString("utf8");
}

function findText(part: GmailPart | undefined): string | undefined {
  if (!part) {
    return undefined;
  }
  if (part.mimeType === "text/plain" && part.body?.data) {
    return part.body.data;
  }
  for (const child of part.parts ?? []) {
    const nested = findText(child);
    if (nested) {
      return nested;
    }
  }
  return part.body?.data;
}
