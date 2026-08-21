import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { platform } from "node:os";
import { dirname } from "node:path";
import { DexError } from "./errors";
import { runCommand } from "./process";

export type CredentialStore = {
  get(service: string, account: string): Promise<string | undefined>;
  set(service: string, account: string, secret: string): Promise<void>;
  delete(service: string, account: string): Promise<void>;
};

export class FileCredentialStore implements CredentialStore {
  constructor(private readonly file: string) {}

  private async read(): Promise<Record<string, string>> {
    try {
      return JSON.parse(await readFile(this.file, "utf8")) as Record<string, string>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }

  private key(service: string, account: string) {
    return `${service}::${account}`;
  }

  async get(service: string, account: string) {
    const data = await this.read();
    return data[this.key(service, account)];
  }

  async set(service: string, account: string, secret: string) {
    await mkdir(dirname(this.file), { recursive: true });
    const data = await this.read();
    data[this.key(service, account)] = secret;
    await writeFile(this.file, JSON.stringify(data, null, 2), "utf8");
    await chmod(this.file, 0o600).catch(() => undefined);
  }

  async delete(service: string, account: string) {
    const data = await this.read();
    delete data[this.key(service, account)];
    await writeFile(this.file, JSON.stringify(data, null, 2), "utf8");
  }
}

export class MacosKeychainStore implements CredentialStore {
  async get(service: string, account: string) {
    const result = await runCommand(
      "security",
      ["find-generic-password", "-s", service, "-a", account, "-w"],
      { reject: false },
    );
    if (result.exitCode !== 0) return undefined;
    return result.stdout.trim() || undefined;
  }

  async set(service: string, account: string, secret: string) {
    const result = await runCommand(
      "security",
      ["add-generic-password", "-U", "-s", service, "-a", account, "-w", secret],
      { reject: false },
    );
    if (result.exitCode !== 0) {
      throw new DexError("Could not store the credential in the macOS Keychain.", {
        code: "KEYCHAIN_WRITE",
        hint: result.stderr || "Unlock Keychain Access and retry `dex auth jira`.",
      });
    }
  }

  async delete(service: string, account: string) {
    await runCommand("security", ["delete-generic-password", "-s", service, "-a", account], {
      reject: false,
    });
  }
}

export function createCredentialStore(secretsFile: string): CredentialStore {
  if (platform() === "darwin") return new MacosKeychainStore();
  return new FileCredentialStore(secretsFile);
}

export async function resolveJiraToken(store: CredentialStore, site: string, email: string) {
  const fromEnv = process.env.DEX_JIRA_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  return await store.get("dex.jira", `${site}::${email}`);
}
