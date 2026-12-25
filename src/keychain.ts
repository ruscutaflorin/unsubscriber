import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const service = "unsubscriber";

export type Keychain = {
  set: (account: string, secret: string) => Promise<void>;
  get: (account: string) => Promise<string | null>;
};

export function macOsKeychain(): Keychain {
  return {
    async set(account, secret) {
      await execFileAsync("security", [
        "add-generic-password",
        "-U",
        "-s",
        service,
        "-a",
        account,
        "-w",
        secret,
      ]);
    },
    async get(account) {
      try {
        const { stdout } = await execFileAsync("security", [
          "find-generic-password",
          "-s",
          service,
          "-a",
          account,
          "-w",
        ]);
        return stdout.trim();
      } catch {
        return null;
      }
    },
  };
}
