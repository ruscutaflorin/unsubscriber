import { connect } from "node:tls";

export type YahooAuth = {
  verify: (address: string, appPassword: string) => Promise<void>;
};

export function yahooImapAuth(): YahooAuth {
  return {
    async verify(address, appPassword) {
      await imapLogin(address, appPassword);
    },
  };
}

function imapLogin(address: string, appPassword: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({
      host: "imap.mail.yahoo.com",
      port: 993,
      servername: "imap.mail.yahoo.com",
    });
    let buffer = "";
    let step: "greeting" | "login" = "greeting";

    const fail = (error: Error) => {
      socket.destroy();
      reject(error);
    };

    socket.setEncoding("utf8");
    socket.on("error", fail);
    socket.on("data", (chunk) => {
      buffer += chunk;
      if (step === "greeting" && buffer.includes("\n")) {
        step = "login";
        buffer = "";
        socket.write(
          `A1 LOGIN ${quote(address)} ${quote(appPassword)}\r\n`,
        );
        return;
      }
      if (step === "login" && /A1 (OK|NO|BAD)/.test(buffer)) {
        socket.write("A2 LOGOUT\r\n");
        socket.end();
        if (buffer.includes("A1 OK")) {
          resolve();
          return;
        }
        reject(new Error("Yahoo app password could not be used"));
      }
    });
  });
}

function quote(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}
