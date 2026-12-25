import { connect, type TLSSocket } from "node:tls";
import type { Keychain } from "./keychain.ts";
import type { YahooMail, YahooMailMessage } from "./scan.ts";

const skippedFolders = new Set(["bulk", "junk", "trash"]);

export function yahooMailForMailbox(
  keychain: Keychain,
  mailbox: { id: string; address: string },
): YahooMail {
  return {
    async listMessages({ since }) {
      const appPassword = await keychain.get(mailbox.id);
      if (!appPassword) {
        throw new Error("Yahoo Mailbox needs reconnect");
      }
      return readYahooMessages(mailbox.address, appPassword, since);
    },
  };
}

async function readYahooMessages(
  address: string,
  appPassword: string,
  since: string,
): Promise<YahooMailMessage[]> {
  const session = await ImapSession.connect();
  try {
    await session.login(address, appPassword);
    const folders = await session.listFolders();
    const messages: YahooMailMessage[] = [];
    for (const folder of folders) {
      if (skipFolder(folder)) {
        continue;
      }
      await session.examine(folder.name);
      const ids = await session.searchSince(since);
      for (const id of ids) {
        messages.push(await session.fetchMessage(id, folder.name));
      }
    }
    return messages;
  } finally {
    await session.logout();
  }
}

function skipFolder(folder: { name: string; flags: string }): boolean {
  const leaf = folder.name.split(/[./]/).pop()?.toLowerCase() ?? "";
  return (
    skippedFolders.has(leaf) ||
    /\\junk/i.test(folder.flags) ||
    /\\trash/i.test(folder.flags)
  );
}

class ImapSession {
  private tag = 0;
  private buffer = Buffer.alloc(0);
  private readonly socket: TLSSocket;
  private readonly waiters: Array<() => void> = [];

  private constructor(socket: TLSSocket) {
    this.socket = socket;
    socket.on("data", (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      for (const waiter of this.waiters.splice(0)) {
        waiter();
      }
    });
  }

  static connect(): Promise<ImapSession> {
    return new Promise((resolve, reject) => {
      const socket = connect({
        host: "imap.mail.yahoo.com",
        port: 993,
        servername: "imap.mail.yahoo.com",
      });
      const session = new ImapSession(socket);
      socket.once("error", reject);
      socket.once("secureConnect", () => {
        session
          .readGreeting()
          .then(() => resolve(session))
          .catch(reject);
      });
    });
  }

  async login(address: string, appPassword: string) {
    const response = await this.command(
      `LOGIN ${quote(address)} ${quote(appPassword)}`,
    );
    if (!response.includes("OK")) {
      throw new Error("Yahoo app password could not be used");
    }
  }

  async listFolders(): Promise<{ name: string; flags: string }[]> {
    const response = await this.command('LIST "" "*"');
    return response
      .split("\n")
      .filter((line) => line.startsWith("* LIST "))
      .map((line) => {
        const flags = line.match(/\(([^)]*)\)/)?.[1] ?? "";
        const rest = line.replace(/^\* LIST \([^)]*\) (?:"(?:\\.|[^"\\])*"|NIL) /, "");
        const name = rest.startsWith('"')
          ? rest.slice(1, -1).replaceAll('\\"', '"').replaceAll("\\\\", "\\")
          : rest.trim();
        return { name, flags };
      })
      .filter((folder) => folder.name.length > 0);
  }

  async examine(folder: string) {
    const response = await this.command(`EXAMINE ${quote(folder)}`);
    if (!response.includes("OK")) {
      throw new Error("Yahoo scan failed");
    }
  }

  async searchSince(since: string): Promise<number[]> {
    const response = await this.command(`SEARCH SINCE ${imapDate(since)}`);
    const line = response
      .split("\n")
      .find((item) => item.startsWith("* SEARCH"));
    if (!line) {
      return [];
    }
    return line
      .slice("* SEARCH".length)
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((value) => Number(value));
  }

  async fetchMessage(id: number, folder: string): Promise<YahooMailMessage> {
    const response = await this.command(
      `FETCH ${id} (INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT LIST-ID LIST-UNSUBSCRIBE LIST-UNSUBSCRIBE-POST)] BODY.PEEK[TEXT])`,
    );
    const parts = literals(response);
    const headers = headerMap(parts[0] ?? "");
    const body = parts[1] ?? "";
    const internalDate =
      response.match(/INTERNALDATE "([^"]+)"/)?.[1] ?? new Date().toUTCString();
    return {
      receivedAt: new Date(internalDate).toISOString(),
      labels: [],
      folder,
      from: headers.get("from") ?? "",
      subject: headers.get("subject") ?? "",
      listId: headers.get("list-id"),
      listUnsubscribe: headers.get("list-unsubscribe"),
      listUnsubscribePost: headers.get("list-unsubscribe-post"),
      body,
    };
  }

  async logout() {
    try {
      await this.command("LOGOUT");
    } catch {
      this.socket.destroy();
    }
    this.socket.end();
  }

  private async readGreeting() {
    await this.readLine();
  }

  private async command(text: string): Promise<string> {
    this.tag += 1;
    const tag = `A${this.tag}`;
    this.socket.write(`${tag} ${text}\r\n`);
    let collected = "";
    while (true) {
      const line = await this.readLine();
      collected += `${line}\n`;
      if (line.startsWith(`${tag} `)) {
        if (!line.includes("OK")) {
          throw new Error("Yahoo scan failed");
        }
        return collected;
      }
    }
  }

  private async readLine(): Promise<string> {
    let line = "";
    while (true) {
      const newline = this.buffer.indexOf("\n");
      if (newline === -1) {
        await this.waitForData();
        continue;
      }
      const chunk = this.buffer.subarray(0, newline + 1).toString("utf8");
      this.buffer = this.buffer.subarray(newline + 1);
      line += chunk.replace(/\r?\n$/, "");
      const literal = line.match(/\{(\d+)\}$/);
      if (!literal) {
        return line;
      }
      const size = Number(literal[1]);
      while (this.buffer.length < size) {
        await this.waitForData();
      }
      line += `\n${this.buffer.subarray(0, size).toString("utf8")}`;
      this.buffer = this.buffer.subarray(size);
    }
  }

  private waitForData(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.waiters.push(resolve);
      this.socket.once("error", reject);
      this.socket.once("end", () => reject(new Error("Yahoo scan failed")));
    });
  }
}

function quote(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function imapDate(iso: string): string {
  const date = new Date(iso);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${date.getUTCDate()}-${months[date.getUTCMonth()]}-${date.getUTCFullYear()}`;
}

function literals(response: string): string[] {
  const parts: string[] = [];
  const pattern = /\{(\d+)\}\n/g;
  let match = pattern.exec(response);
  while (match) {
    const size = Number(match[1]);
    const start = match.index + match[0].length;
    parts.push(response.slice(start, start + size));
    pattern.lastIndex = start + size;
    match = pattern.exec(response);
  }
  return parts;
}

function headerMap(raw: string): Map<string, string> {
  const headers = new Map<string, string>();
  const unfolded = raw.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const split = line.indexOf(":");
    if (split === -1) {
      continue;
    }
    headers.set(line.slice(0, split).trim().toLowerCase(), line.slice(split + 1).trim());
  }
  return headers;
}
