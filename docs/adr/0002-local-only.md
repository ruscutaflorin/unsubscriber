# The app stays local-only

This is a personal tool for the owner's Gmail and Yahoo **Mailboxes**. The app runs on the owner's Mac, serves a localhost UI, and keeps tokens and the **Subscription inventory** on that machine. A hosted app would need Google restricted-scope verification and Yahoo commercial IMAP approval before it could read the same mail.

## Considered Options

- Local-only app on the owner's machine
- Hosted multi-user service

## Consequences

v1 is macOS-only. Secrets go in the macOS Keychain. There is no user account system beyond connecting **Mailboxes**.
