import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { InventoryRow } from "./scan.ts";

export type MailboxRecord = {
  id: string;
  provider: "gmail";
  address: string;
  lastSuccessfulScan: string | null;
  scanned: boolean;
  scanStatus: "idle" | "scanning" | "failed" | "ok";
  reconnectNeeded: boolean;
  disconnected: boolean;
};

export function openStore(dataDir: string) {
  const db = new DatabaseSync(join(dataDir, "unsubscriber.sqlite"));
  db.exec(`
    CREATE TABLE IF NOT EXISTS mailboxes (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      address TEXT NOT NULL UNIQUE,
      last_successful_scan TEXT,
      scanned INTEGER NOT NULL DEFAULT 0,
      scan_status TEXT NOT NULL DEFAULT 'idle',
      reconnect_needed INTEGER NOT NULL DEFAULT 0,
      disconnected INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS subscriptions (
      mailbox_id TEXT NOT NULL,
      identity TEXT NOT NULL,
      from_address TEXT,
      label TEXT NOT NULL,
      last_subject TEXT NOT NULL,
      first_seen TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      list_unsubscribe TEXT,
      list_unsubscribe_post TEXT,
      body_leave_link INTEGER NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (mailbox_id, identity)
    );
  `);
  try {
    db.exec("ALTER TABLE mailboxes ADD COLUMN last_successful_scan TEXT");
  } catch {
    // Existing databases already have the column.
  }
  try {
    db.exec("ALTER TABLE mailboxes ADD COLUMN scanned INTEGER NOT NULL DEFAULT 0");
  } catch {
    // Existing databases already have the column.
  }
  try {
    db.exec("ALTER TABLE mailboxes ADD COLUMN scan_status TEXT NOT NULL DEFAULT 'idle'");
  } catch {
    // Existing databases already have the column.
  }
  try {
    db.exec("ALTER TABLE subscriptions ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0");
  } catch {
    // Existing databases already have the column.
  }
  try {
    db.exec("ALTER TABLE subscriptions ADD COLUMN from_address TEXT");
  } catch {
    // Existing databases already have the column.
  }
  try {
    db.exec(
      "ALTER TABLE mailboxes ADD COLUMN reconnect_needed INTEGER NOT NULL DEFAULT 0",
    );
  } catch {
    // Existing databases already have the column.
  }
  try {
    db.exec(
      "ALTER TABLE mailboxes ADD COLUMN disconnected INTEGER NOT NULL DEFAULT 0",
    );
  } catch {
    // Existing databases already have the column.
  }
  return {
    listMailboxes(): MailboxRecord[] {
      return db
        .prepare(
          `SELECT id, provider, address,
                  last_successful_scan AS lastSuccessfulScan,
                  scanned,
                  scan_status AS scanStatus,
                  reconnect_needed AS reconnectNeeded,
                  disconnected
           FROM mailboxes WHERE provider = 'gmail' ORDER BY address`,
        )
        .all()
        .map((row) => ({
          id: String(row.id),
          provider: row.provider as MailboxRecord["provider"],
          address: String(row.address),
          lastSuccessfulScan: row.lastSuccessfulScan
            ? String(row.lastSuccessfulScan)
            : null,
          scanned: Boolean(row.scanned),
          scanStatus: (row.scanStatus as MailboxRecord["scanStatus"]) ?? "idle",
          reconnectNeeded: Boolean(row.reconnectNeeded),
          disconnected: Boolean(row.disconnected),
        }));
    },
    saveMailbox(mailbox: Pick<MailboxRecord, "id" | "provider" | "address">) {
      db.prepare(
        `INSERT INTO mailboxes (id, provider, address)
         VALUES (?, ?, ?)
         ON CONFLICT(address) DO UPDATE SET id = excluded.id, provider = excluded.provider`,
      ).run(mailbox.id, mailbox.provider, mailbox.address);
    },
    saveInventory(mailboxId: string, rows: InventoryRow[], scannedAt: string) {
      const insert = db.prepare(
        `INSERT INTO subscriptions (
           mailbox_id, identity, from_address, label, last_subject, first_seen, last_seen,
           list_unsubscribe, list_unsubscribe_post, body_leave_link
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(mailbox_id, identity) DO UPDATE SET
           from_address = excluded.from_address,
           label = excluded.label,
           last_subject = excluded.last_subject,
           first_seen = min(subscriptions.first_seen, excluded.first_seen),
           last_seen = excluded.last_seen,
           list_unsubscribe = excluded.list_unsubscribe,
           list_unsubscribe_post = excluded.list_unsubscribe_post,
           body_leave_link = excluded.body_leave_link`,
      );
      for (const row of rows) {
        insert.run(
          mailboxId,
          row.identity,
          row.fromAddress,
          row.label,
          row.lastSubject,
          row.firstSeen,
          row.lastSeen,
          row.listUnsubscribe,
          row.listUnsubscribePost,
          row.bodyLeaveLink ? 1 : 0,
        );
      }
      db.prepare(
        "UPDATE mailboxes SET last_successful_scan = ?, scanned = 1, scan_status = 'ok' WHERE id = ?",
      ).run(scannedAt, mailboxId);
    },
    setReconnectNeeded(mailboxId: string, reconnectNeeded: boolean) {
      db.prepare("UPDATE mailboxes SET reconnect_needed = ? WHERE id = ?").run(
        reconnectNeeded ? 1 : 0,
        mailboxId,
      );
    },
    setDisconnected(mailboxId: string, disconnected: boolean) {
      db.prepare("UPDATE mailboxes SET disconnected = ? WHERE id = ?").run(
        disconnected ? 1 : 0,
        mailboxId,
      );
    },
    deleteMailbox(mailboxId: string) {
      db.prepare("DELETE FROM subscriptions WHERE mailbox_id = ?").run(mailboxId);
      db.prepare("DELETE FROM mailboxes WHERE id = ?").run(mailboxId);
    },
    setScanStatus(mailboxId: string, scanStatus: MailboxRecord["scanStatus"]) {
      db.prepare("UPDATE mailboxes SET scan_status = ? WHERE id = ?").run(
        scanStatus,
        mailboxId,
      );
    },
    listInventory(now: Date): InventoryRow[] {
      const day = 24 * 60 * 60 * 1000;
      const rows = db
        .prepare(
          `SELECT mailboxes.address AS mailboxAddress, identity,
                  from_address AS fromAddress, label,
                  last_subject AS lastSubject, first_seen AS firstSeen,
                  last_seen AS lastSeen, list_unsubscribe AS listUnsubscribe,
                  list_unsubscribe_post AS listUnsubscribePost,
                  body_leave_link AS bodyLeaveLink, hidden
           FROM subscriptions
           JOIN mailboxes ON mailboxes.id = subscriptions.mailbox_id
           WHERE mailboxes.provider = 'gmail'
           ORDER BY last_seen DESC`,
        )
        .all() as Array<Record<string, unknown>>;
      return rows.map((row) => {
        const lastSeen = String(row.lastSeen);
        const bodyLeaveLink = Boolean(row.bodyLeaveLink);
        const listUnsubscribe = row.listUnsubscribe
          ? String(row.listUnsubscribe)
          : null;
        const listUnsubscribePost = row.listUnsubscribePost
          ? String(row.listUnsubscribePost)
          : null;
        return {
          mailboxAddress: String(row.mailboxAddress),
          identity: String(row.identity),
          fromAddress: row.fromAddress ? String(row.fromAddress) : "",
          label: String(row.label),
          lastSubject: String(row.lastSubject),
          firstSeen: String(row.firstSeen),
          lastSeen,
          active: now.getTime() - Date.parse(lastSeen) <= 90 * day,
          leaveSignalFound: Boolean(
            listUnsubscribe || listUnsubscribePost || bodyLeaveLink,
          ),
          listUnsubscribe,
          listUnsubscribePost,
          bodyLeaveLink,
          hidden: Boolean(row.hidden),
        };
      });
    },
    deleteSubscription(mailboxAddress: string, identity: string) {
      db.prepare(
        `DELETE FROM subscriptions
         WHERE identity = ?
           AND mailbox_id = (SELECT id FROM mailboxes WHERE address = ?)`,
      ).run(identity, mailboxAddress);
    },
    setHidden(mailboxAddress: string, identity: string, hidden: boolean) {
      db.prepare(
        `UPDATE subscriptions
         SET hidden = ?
         WHERE identity = ?
           AND mailbox_id = (SELECT id FROM mailboxes WHERE address = ?)`,
      ).run(hidden ? 1 : 0, identity, mailboxAddress);
    },
    anyMailboxScanned(): boolean {
      const row = db
        .prepare(
          "SELECT COUNT(*) AS count FROM mailboxes WHERE scanned = 1 AND provider = 'gmail'",
        )
        .get() as { count: number };
      return row.count > 0;
    },
    close() {
      db.close();
    },
  };
}
