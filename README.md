# unsubscriber

Local app for listing mailing-list Subscriptions across Gmail and Yahoo Mailboxes.

## Start

```bash
npm start
```

The UI opens at http://127.0.0.1:3847

## Gmail

Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for a Google Cloud desktop OAuth client. The redirect URI is `http://127.0.0.1:3847/oauth/google/callback`. Gmail access is read-only.

## Yahoo

Connect a Yahoo Mailbox with the address and a Yahoo app password. There is no Sign in with Yahoo in v1.
