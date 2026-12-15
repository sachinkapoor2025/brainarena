import { equal } from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { linkAdminRuntimePackages, locateInstalledPackage } from "./amplify-admin-link-next.mjs";

test("the admin runtime packages are linked from the pnpm store", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ba-amplify-"));
  fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n");
  fs.mkdirSync(path.join(root, "apps", "admin-web"), { recursive: true });
  for (const name of ["next", "react", "react-dom"]) {
    const installed = path.join(
      root,
      "node_modules",
      ".pnpm",
      `${name}@1.0.0`,
      "node_modules",
      name,
    );
    fs.mkdirSync(installed, { recursive: true });
    fs.writeFileSync(path.join(installed, "package.json"), `{"name":"${name}"}\n`);
  }

  linkAdminRuntimePackages(root);

  for (const name of ["next", "react", "react-dom"]) {
    const rootPackage = path.join(root, "node_modules", name, "package.json");
    const appPackage = path.join(root, "apps", "admin-web", "node_modules", name, "package.json");
    equal(fs.existsSync(rootPackage), true);
    equal(fs.existsSync(appPackage), true);
    equal(locateInstalledPackage(root, name), path.join(root, "node_modules", name));
  }
});
