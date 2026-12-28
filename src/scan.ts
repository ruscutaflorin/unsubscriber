export type MailMessage = {
  receivedAt: string;
  labels: string[];
  from: string;
  subject: string;
  listId?: string;
  listUnsubscribe?: string;
  listUnsubscribePost?: string;
  body?: string;
};

export type ScanProgress = {
  scanned: number;
  total: number;
};

export type GmailMail = {
  listMessages: (input: {
    since: string;
    onProgress?: (progress: ScanProgress) => void;
    onMessages?: (messages: MailMessage[]) => void;
  }) => Promise<MailMessage[]>;
  deleteFromSender: (fromAddress: string) => Promise<{ deleted: number }>;
  fromAddressForIdentity: (identity: string) => Promise<string>;
};

export function senderAddress(row: {
  fromAddress?: string;
  identity: string;
}): string {
  if (row.fromAddress) {
    return row.fromAddress;
  }
  if (/^[^\s@]+@[^\s@]+$/.test(row.identity)) {
    return row.identity;
  }
  return "";
}

export type InventoryRow = {
  mailboxAddress: string;
  identity: string;
  fromAddress: string;
  label: string;
  lastSubject: string;
  firstSeen: string;
  lastSeen: string;
  active: boolean;
  leaveSignalFound: boolean;
  listUnsubscribe: string | null;
  listUnsubscribePost: string | null;
  bodyLeaveLink: boolean;
  hidden?: boolean;
};

const day = 24 * 60 * 60 * 1000;

export function classifyMessages(
  mailboxAddress: string,
  messages: MailMessage[],
  now: Date,
): InventoryRow[] {
  const rows = new Map<string, InventoryRow>();

  for (const message of messages) {
    if (message.labels.includes("SPAM") || message.labels.includes("TRASH")) {
      continue;
    }
    if (!message.listUnsubscribe && !message.listId) {
      continue;
    }

    const identity = message.listId ?? fromAddress(message.from);
    const existing = rows.get(identity);
    const bodyLeaveLink = /unsubscribe/i.test(message.body ?? "");
    const leaveSignalFound = Boolean(
      message.listUnsubscribe || message.listUnsubscribePost || bodyLeaveLink,
    );
    const row: InventoryRow = {
      mailboxAddress,
      identity,
      fromAddress: fromAddress(message.from),
      label: fromName(message.from) || fromAddress(message.from),
      lastSubject: message.subject,
      firstSeen: message.receivedAt,
      lastSeen: message.receivedAt,
      active: false,
      leaveSignalFound,
      listUnsubscribe: message.listUnsubscribe ?? null,
      listUnsubscribePost: message.listUnsubscribePost ?? null,
      bodyLeaveLink,
    };

    if (!existing) {
      rows.set(identity, row);
      continue;
    }

    if (message.receivedAt < existing.firstSeen) {
      existing.firstSeen = message.receivedAt;
    }
    if (message.receivedAt >= existing.lastSeen) {
      existing.lastSeen = message.receivedAt;
      existing.lastSubject = message.subject;
      existing.label = row.label;
      existing.fromAddress = row.fromAddress;
      existing.listUnsubscribe = row.listUnsubscribe;
      existing.listUnsubscribePost = row.listUnsubscribePost;
      existing.bodyLeaveLink = row.bodyLeaveLink;
      existing.leaveSignalFound = row.leaveSignalFound;
    }
  }

  return [...rows.values()]
    .map((row) => ({
      ...row,
      active: now.getTime() - Date.parse(row.lastSeen) <= 90 * day,
    }))
    .sort((left, right) => right.lastSeen.localeCompare(left.lastSeen));
}

export function firstScanSince(now: Date): string {
  const since = new Date(now);
  since.setUTCFullYear(since.getUTCFullYear() - 1);
  return since.toISOString();
}

function fromName(from: string): string {
  const match = from.match(/^(.*?)\s*<[^>]+>$/);
  return match?.[1]?.replaceAll('"', "").trim() ?? "";
}

export function fromAddress(from: string): string {
  const match = from.match(/<([^>]+)>/);
  return match?.[1] ?? from.trim();
}
