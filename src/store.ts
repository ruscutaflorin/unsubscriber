import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type MailboxRecord = {
  id: string;
  provider: "gmail" | "yahoo";
  address: string;
};

export function openStore(dataDir: string) {
  const db = new DatabaseSync(join(dataDir, "unsubscriber.sqlite"));
  db.exec(`
    CREATE TABLE IF NOT EXISTS mailboxes (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      address TEXT NOT NULL UNIQUE
    )
  `);

  return {
    listMailboxes(): MailboxRecord[] {
      return db
        .prepare(
          "SELECT id, provider, address FROM mailboxes ORDER BY address",
        )
        .all() as MailboxRecord[];
    },
    saveMailbox(mailbox: MailboxRecord) {
      db.prepare(
        `INSERT INTO mailboxes (id, provider, address)
         VALUES (?, ?, ?)
         ON CONFLICT(address) DO UPDATE SET id = excluded.id, provider = excluded.provider`,
      ).run(mailbox.id, mailbox.provider, mailbox.address);
    },
    close() {
      db.close();
    },
  };
}
