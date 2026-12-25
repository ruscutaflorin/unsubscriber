import type { Keychain } from "./keychain.ts";
import type { GmailMail, MailMessage } from "./scan.ts";

export function gmailMailForMailbox(
  keychain: Keychain,
  mailboxId: string,
): GmailMail {
  return {
    async listMessages({ since }) {
      const secret = await keychain.get(mailboxId);
      if (!secret) {
        throw new Error("Gmail Mailbox needs reconnect");
      }
      const tokens = JSON.parse(secret) as { accessToken: string };
      const after = since.slice(0, 10).replaceAll("-", "/");
      const query = `after:${after} -in:spam -in:trash`;
      const ids = await listIds(tokens.accessToken, query);
      const messages: MailMessage[] = [];
      for (const id of ids) {
        messages.push(await getMessage(tokens.accessToken, id));
      }
      return messages;
    },
  };
}

async function listIds(accessToken: string, query: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken = "";
  do {
    const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    url.searchParams.set("q", query);
    url.searchParams.set("maxResults", "100");
    if (pageToken) {
      url.searchParams.set("pageToken", pageToken);
    }
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      throw new Error("Gmail scan failed");
    }
    const body = (await response.json()) as {
      messages?: { id: string }[];
      nextPageToken?: string;
    };
    ids.push(...(body.messages ?? []).map((message) => message.id));
    pageToken = body.nextPageToken ?? "";
  } while (pageToken);
  return ids;
}

async function getMessage(accessToken: string, id: string): Promise<MailMessage> {
  const url = new URL(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}`,
  );
  url.searchParams.set("format", "full");
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error("Gmail scan failed");
  }
  const body = (await response.json()) as {
    internalDate: string;
    labelIds?: string[];
    payload?: {
      headers?: { name: string; value: string }[];
      body?: { data?: string };
      parts?: { mimeType?: string; body?: { data?: string } }[];
    };
  };
  const headers = new Map(
    (body.payload?.headers ?? []).map((header) => [
      header.name.toLowerCase(),
      header.value,
    ]),
  );
  return {
    receivedAt: new Date(Number(body.internalDate)).toISOString(),
    labels: body.labelIds ?? [],
    from: headers.get("from") ?? "",
    subject: headers.get("subject") ?? "",
    listId: headers.get("list-id"),
    listUnsubscribe: headers.get("list-unsubscribe"),
    listUnsubscribePost: headers.get("list-unsubscribe-post"),
    body: decodeBody(body.payload),
  };
}

function decodeBody(payload: {
  body?: { data?: string };
  parts?: { mimeType?: string; body?: { data?: string } }[];
} | undefined): string {
  const part =
    payload?.parts?.find((item) => item.mimeType === "text/plain") ??
    payload?.parts?.find((item) => item.body?.data) ??
    payload;
  const data = part?.body?.data;
  if (!data) {
    return "";
  }
  return Buffer.from(data, "base64url").toString("utf8");
}
