# The inventory can move a sender's mail to Trash

The owner can **Delete emails** for a **Subscription** row. After confirmation, the app moves every message from that sender in the connected **Mailbox** to Trash and removes the inventory row. This is a mailbox change, so Gmail access is now `gmail.modify` rather than read-only. Existing connected **Mailboxes** need reconnect before delete works.

This contradicts ADR-0004's "Gmail stays read-only" consequence. Opening a **Leave page** still does not unsubscribe. Delete is a separate, confirmed action.

## Considered Options

- Keep Gmail read-only and never delete mail
- Move a sender's messages to Trash after confirmation
- Permanently delete a sender's messages

## Consequences

Delete is recoverable from Trash. The connected Gmail **Mailbox** must grant modify access. Yahoo delete is not on this branch because the current app connects Gmail **Mailboxes** only.
