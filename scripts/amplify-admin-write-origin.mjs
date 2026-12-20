import fs from "node:fs";
import path from "node:path";
import { findWorkspaceRoot } from "./amplify-admin-link-next.mjs";

export const adminPublicOriginEnv = "BRAINARENA_ADMIN_PUBLIC_ORIGIN";
export const adminEnvProductionRelativePath = path.join("apps", "admin-web", ".env.production");

export function readRequiredHttpsOrigin(configured) {
  if (configured === undefined || configured === null) {
    return { ok: false, reason: "missing" };
  }
  if (typeof configured !== "string") {
    return { ok: false, reason: "invalid" };
  }
  const trimmed = configured.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: "missing" };
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:") {
      return { ok: false, reason: "invalid" };
    }
    if (url.username.length > 0 || url.password.length > 0) {
      return { ok: false, reason: "invalid" };
    }
    if (url.search.length > 0 || url.hash.length > 0) {
      return { ok: false, reason: "invalid" };
    }
    if (trimmed.replace(/\/$/, "") !== url.origin) {
      return { ok: false, reason: "invalid" };
    }
    return { ok: true, origin: url.origin };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

export function adminOriginBuildError(reason) {
  if (reason === "missing") {
    return `${adminPublicOriginEnv} is missing or empty.`;
  }
  return `${adminPublicOriginEnv} is not a valid HTTPS origin.`;
}

export function writeAdminPublicOriginEnvFile(
  root,
  configured = process.env[adminPublicOriginEnv],
) {
  const parsed = readRequiredHttpsOrigin(configured);
  if (!parsed.ok) {
    throw new Error(adminOriginBuildError(parsed.reason));
  }
  const destination = path.join(root, adminEnvProductionRelativePath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, `${adminPublicOriginEnv}=${parsed.origin}\n`, {
    encoding: "utf8",
  });
  return destination;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    writeAdminPublicOriginEnvFile(findWorkspaceRoot(process.cwd()));
    process.stdout.write(`Wrote ${adminPublicOriginEnv} to ${adminEnvProductionRelativePath}.\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to write the admin origin.";
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
}
