import { mkdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";

export type AppHandle = {
  url: string;
  close: () => Promise<void>;
};

export async function startApp(options: {
  dataDir: string;
  port: number;
  openBrowser: boolean;
}): Promise<AppHandle> {
  await mkdir(options.dataDir, { recursive: true });

  const server = createServer((request, response) => {
    if (request.method === "GET" && request.url === "/api/mailboxes") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ mailboxes: [] }));
      return;
    }

    if (request.method === "GET" && (request.url === "/" || request.url === "/index.html")) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(emptyStatePage());
      return;
    }

    response.writeHead(404, { "content-type": "text/plain" });
    response.end("Not found");
  });

  await listen(server, options.port);
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Server did not bind to a TCP port");
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => close(server),
  };
}

function emptyStatePage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Mailbox subscriptions</title>
    <style>
      :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; }
      main { max-width: 32rem; padding: 2rem; text-align: center; }
      h1 { font-size: 1.5rem; margin: 0 0 0.75rem; }
      p { margin: 0 0 1.5rem; line-height: 1.5; }
      button { font: inherit; padding: 0.7rem 1.1rem; }
    </style>
  </head>
  <body>
    <main>
      <h1>No Mailboxes connected</h1>
      <p>Connect a Gmail or Yahoo Mailbox to build your Subscription inventory.</p>
      <button type="button">Add Mailbox</button>
    </main>
  </body>
</html>`;
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
