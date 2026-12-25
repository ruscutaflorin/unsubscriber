# Mailbox subscriptions

Status: ready-for-agent

## Problem Statement

The owner has several Gmail and Yahoo **Mailboxes** and cannot see, in one place, which mailing-list **Subscriptions** each one still receives. Checking each provider by hand is slow, **Active** lists mix with dead ones, and there is no durable record of what was found.

## Solution

A personal macOS app runs locally, connects the owner's Gmail and Yahoo **Mailboxes**, scans their mail, and keeps a **Subscription inventory** per **Mailbox**. The owner opens a localhost browser UI, sees a combined inventory, filters it, hides false positives, and can tell which **Subscriptions** are **Active**. v1 does not unsubscribe. It stores **Leave signals** so a later unsubscribe step can use them.

## User Stories

1. As the owner, I want to start the app from a terminal command, so that a local server comes up and my browser opens the UI.
2. As the owner, I want the UI served on localhost port 3847, so that I always know where to open it.
3. As the owner, I want the app to run only on my Mac, so that mail data and tokens stay on this machine.
4. As the owner, I want to add a Gmail **Mailbox** with Google sign-in, so that I do not paste a Gmail password into the app.
5. As the owner, I want to connect more than one Gmail **Mailbox**, so that personal and other Gmail addresses are inventoried separately.
6. As the owner, I want to add a Yahoo **Mailbox** with its email address and an app password, so that Yahoo can be scanned without Yahoo commercial OAuth approval.
7. As the owner, I want a clear error when a Yahoo account cannot use an app password, so that I know that **Mailbox** cannot be connected yet.
8. As the owner, I want Gmail and Yahoo to use different connect actions, so that I am not offered a Yahoo sign-in the app cannot complete.
9. As the owner, I want connected **Mailboxes** listed in the UI, so that I can see which addresses the app can scan.
10. As the owner, I want Google tokens and Yahoo app passwords stored in the macOS Keychain, so that secrets are not sitting in a plain file.
11. As the owner, I want the **Subscription inventory** stored in a local SQLite database under Application Support, so that the inventory survives restarts.
12. As the owner, I want opening the app to refresh every connected **Mailbox**, so that the inventory is current without an extra click.
13. As the owner, I want a Scan control that scans every connected **Mailbox**, so that I can refresh on demand.
14. As the owner, I want to scan one **Mailbox**, so that I can update a single address without waiting on the others.
15. As the owner, I want the first scan of a **Mailbox** to look back one year, so that quarterly **Subscriptions** can still be found.
16. As the owner, I want later scans to read mail since the last successful scan, so that refreshes stay fast.
17. As the owner, I want Gmail scans to include all mail except Spam and Trash, so that archived and Promotions **Subscriptions** are not missed.
18. As the owner, I want Yahoo scans to skip Bulk, Junk, and Trash, so that junk folders do not pollute the inventory.
19. As the owner, I want a message to count as a **Subscription** message only when it has `List-Unsubscribe` or `List-Id`, so that receipts and alerts stay out of the inventory.
20. As the owner, I want a body unsubscribe link alone not to create a **Subscription**, so that transactional mail with a footer link is ignored.
21. As the owner, I want **Subscriptions** identified by `List-Id` when present, otherwise by From address, so that the same list stays one row on that **Mailbox**.
22. As the owner, I want the same list on two **Mailboxes** to appear as two inventory rows, so that each address keeps its own first-seen, last-seen, and **Leave signals**.
23. As the owner, I want each inventory row to show the From display name when present, otherwise the From address, so that I recognise the sender.
24. As the owner, I want each inventory row to show its **Mailbox**, last subject, first seen, last seen, whether it is **Active**, and whether a **Leave signal** was found, so that I can judge the list without opening mail.
25. As the owner, I want **Active** to mean last seen within 90 days, so that stale lists drop out of the active set.
26. As the owner, I want the default list sorted by last seen, newest first, so that current **Subscriptions** are at the top.
27. As the owner, I want a combined inventory across **Mailboxes**, so that I can review everything in one table.
28. As the owner, I want to filter by **Mailbox**, so that I can inspect one address.
29. As the owner, I want to filter by **Active** versus not, so that I can focus on lists that still send.
30. As the owner, I want to search by list name or From, so that I can find a row in a long inventory.
31. As the owner, I want to hide a row, so that a false positive leaves the default list without deleting the **Mailbox**.
32. As the owner, I want **Hidden** rows to stay out of the default list, so that the table stays useful.
33. As the owner, I want a Hidden filter that shows **Hidden** rows, so that I can find them again.
34. As the owner, I want to unhide a row, so that a mistaken hide is reversible.
35. As the owner, I want scans to record **Leave signals** from `List-Unsubscribe`, `List-Unsubscribe-Post`, and whether a body unsubscribe link was present, so that a later unsubscribe step has the leave path.
36. As the owner, I want message bodies read only when needed to detect a body **Leave signal**, and never stored, so that the inventory stays small and private.
37. As the owner, I want per-**Mailbox** scan progress while a scan runs, so that a long first scan does not look stuck.
38. As the owner, I want the previous inventory to stay visible until a scan finishes, so that the table does not go blank mid-scan.
39. As the owner, I want a failed or interrupted scan to keep the previous inventory, so that a network drop does not wipe what I already had.
40. As the owner, I want a failed **Mailbox** scan marked as failed, so that I know that address is stale.
41. As the owner, I want a later successful scan to update first-seen and last-seen from mail seen since the last successful scan, so that the inventory catches up.
42. As the owner, I want a **Mailbox** whose Google token or Yahoo app password no longer works to be marked as needing reconnect, so that I know why scans skip it.
43. As the owner, I want a **Mailbox** that needs reconnect to keep its inventory, so that I do not lose history while I sign in again.
44. As the owner, I want to reconnect a Gmail **Mailbox** with Google sign-in, so that scans can resume.
45. As the owner, I want to reconnect a Yahoo **Mailbox** by pasting a new app password, so that scans can resume.
46. As the owner, I want to disconnect a **Mailbox**, so that tokens are removed and scans stop while the inventory remains.
47. As the owner, I want to delete a **Mailbox**, so that its tokens and inventory rows are wiped from the app.
48. As the owner, I want disconnect and delete to be separate actions, so that I do not wipe history by accident.
49. As the owner, I want an empty state when no **Mailbox** is connected, so that the first step is obvious.
50. As the owner, I want an empty inventory state after a successful scan that found no **Subscriptions**, so that I can tell "none found" from "not scanned yet".
51. As the owner, I want the app not to unsubscribe, send mail, or change mailbox contents, so that v1 stays read-only toward providers.
52. As the owner, I want Gmail access limited to read-only mail access, so that the app cannot send or delete Gmail messages.
53. As the owner, I want Yahoo access limited to reading mail over IMAP, so that the app cannot send from the Yahoo **Mailbox**.

## Implementation Decisions

- Build a local TypeScript/Node app: a local HTTP server plus a browser UI. A terminal command starts the server and opens the browser at localhost port 3847.
- Honour ADR 0002: local-only, macOS-only for v1, no hosted service, no app user accounts beyond connecting **Mailboxes**.
- Honour ADR 0001: v1 does not unsubscribe. Persist **Leave signals** for a later step described in the unsubscribe next-step note.
- Honour ADR 0003: Gmail connects with Google OAuth using read-only mail access. Yahoo connects with email plus app password over IMAP. No Yahoo OAuth in v1.
- The product seam is the local HTTP API. The UI and tests both use that API. Provider access, clock, Keychain, and storage sit behind it.
- Modules: mailbox connection, secret storage, Gmail mail source, Yahoo mail source, scan orchestration, subscription classification, inventory store, and the HTTP API plus UI.
- Gmail mail source uses the Gmail API with `gmail.readonly`. Yahoo mail source uses IMAP. Both yield message headers and, for qualifying messages, body content needed to detect a body unsubscribe link.
- Classification: a message is a **Subscription** message only if it has `List-Unsubscribe` or `List-Id`. Identity is `List-Id` when present, otherwise From address. Display label is From display name when present, otherwise From address.
- **Leave signals** stored per inventory row: latest `List-Unsubscribe`, latest `List-Unsubscribe-Post`, and whether a body unsubscribe link was seen. Bodies are discarded after classification.
- **Active** is computed from last seen versus the clock: last seen within 90 days.
- First successful scan of a **Mailbox** looks back one year. Later successful scans read mail since the last successful scan. Gmail skips Spam and Trash. Yahoo skips Bulk, Junk, and Trash.
- Scan of all **Mailboxes** runs on app open and from the Scan-all control. A single **Mailbox** can also be scanned. **Mailboxes** that need reconnect are skipped.
- A failed or interrupted scan leaves the previous inventory unchanged and marks that **Mailbox** scan as failed. The last inventory stays visible during a scan. Progress is reported per **Mailbox**.
- Inventory rows belong to one **Mailbox**. The same identity on two **Mailboxes** is two rows. **Hidden** is a per-row flag.
- Disconnect removes secrets and stops scans for that **Mailbox** and keeps inventory. Delete removes the **Mailbox**, its secrets, and its inventory rows.
- SQLite holds **Mailboxes**, scan state, and the **Subscription inventory**. The database file lives in the user's Application Support directory for this app. Secrets live only in the macOS Keychain.
- HTTP API covers: list **Mailboxes**; start Gmail connect and finish the OAuth callback; connect Yahoo; reconnect; disconnect; delete; start scan all or one; scan progress/status; list inventory with filters for **Mailbox**, **Active**, **Hidden**, and text search; hide; unhide.
- Google OAuth for a personal local app uses a desktop/local redirect. The owner will need a Google Cloud OAuth client; that setup is a human step, not part of the scan logic.

## Testing Decisions

- A good test asserts external behaviour at the local HTTP API: status codes, response bodies, inventory contents, **Mailbox** state, and that secrets are not returned to the client. Tests do not assert internal module structure, SQL, or provider SDK calls.
- There is one seam: the local HTTP API of the running app. Tests replace Gmail, Yahoo, the clock, the Keychain, and the data directory with fakes or temporary storage behind that API.
- Cover connect Gmail and Yahoo, multi-**Mailbox** inventory, first-scan lookback, incremental scan, classification by `List-Unsubscribe` or `List-Id`, identity and display label, **Active** at the 90-day boundary, filters, search, hide and unhide, **Leave signal** persistence, bodies not stored, scan progress, failed scan preserving inventory, reconnect-needed skip, disconnect keeping inventory, and delete wiping inventory.
- Use a controllable clock for **Active** and lookback. Use fake mail sources that emit fixture messages, including Spam/Trash/Bulk skips, missing headers, `List-Id` versus From identity, and body-only unsubscribe links.
- The repo has no product tests yet. These HTTP-level tests are the prior art this feature creates.
- Do not require live Gmail or Yahoo in the automated suite. Live provider checks, if any, stay manual.

## Out of Scope

- Unsubscribing, including one-click POST, `mailto:` send, opening leave pages, or Gmail Manage subscriptions.
- Sending, deleting, labelling, or otherwise modifying mail.
- Outlook, iCloud, custom IMAP, AOL, or Yahoo OAuth.
- Hosted or multi-user deployment, Windows, or Linux.
- Native Mac app packaging or a double-click installer.
- Storing message bodies.
- Merging the same **Subscription** across **Mailboxes**.
- Full event history beyond first seen and last seen.
- Using Gmail's Manage subscriptions screen as a data source.
- Google OAuth app verification for public distribution.

## Further Notes

- Glossary terms: **Mailbox**, **Subscription**, **Subscription inventory**, **Active**, **Leave signal**, **Hidden**.
- ADRs: v1 does not unsubscribe; local-only; Yahoo app password over IMAP.
- Yahoo may not offer an app password on every account. That **Mailbox** stays unconnectable until Yahoo OAuth is approved.
- `gmail.readonly` is a Google restricted scope. Personal use can proceed with the owner as a test user on the OAuth client.
- After this spec, split implementation into tracer-bullet tickets. Human setup of the Google OAuth client and Yahoo app passwords will be needed before a live scan.
