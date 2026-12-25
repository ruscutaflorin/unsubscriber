# Yahoo connects with an app password over IMAP

Yahoo has no self-serve Mail API for third-party apps. Commercial OAuth IMAP scopes need Yahoo approval. For this personal local app, a Yahoo **Mailbox** connects with an app password over IMAP. If that Yahoo account cannot create an app password, it cannot be connected until OAuth is approved.

## Considered Options

- Yahoo app password + IMAP
- Sign in with Yahoo OAuth
- Skip Yahoo until OAuth is approved

## Consequences

Gmail and Yahoo do not share one sign-in button. Yahoo setup is a paste-the-app-password flow. Scan code talks IMAP for Yahoo and the Gmail API for Gmail.
