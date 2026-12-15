import fs from "node:fs";
import path from "node:path";

const runtimePackages = ["next", "react", "react-dom"];

export function findWorkspaceRoot(start) {
  let dir = path.resolve(start);
  for (let hop = 0; hop < 6; hop += 1) {
    if (
      fs.existsSync(path.join(dir, "pnpm-workspace.yaml")) &&
      fs.existsSync(path.join(dir, "apps", "admin-web"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new Error(`Workspace root not found from ${start}`);
}

export function locateInstalledPackage(root, name) {
  const hoisted = path.join(root, "node_modules", name);
  if (fs.existsSync(path.join(hoisted, "package.json"))) {
    return hoisted;
  }
  const store = path.join(root, "node_modules", ".pnpm");
  if (!fs.existsSync(store)) {
    return null;
  }
  const entry = fs.readdirSync(store).find((item) => item.startsWith(`${name}@`));
  if (!entry) {
    return null;
  }
  const nested = path.join(store, entry, "node_modules", name);
  return fs.existsSync(path.join(nested, "package.json")) ? nested : null;
}

function linkPackage(destinationDirectory, name, source) {
  fs.mkdirSync(destinationDirectory, { recursive: true });
  const destination = path.join(destinationDirectory, name);
  fs.rmSync(destination, { recursive: true, force: true });
  const relative = path.relative(destinationDirectory, source);
  fs.symlinkSync(relative, destination, process.platform === "win32" ? "junction" : "dir");
  if (!fs.existsSync(path.join(destination, "package.json"))) {
    throw new Error(`Could not resolve ${name} through ${destination} -> ${relative}`);
  }
  console.log(`linked ${path.join(destination)} -> ${relative}`);
}

export function linkAdminRuntimePackages(root) {
  for (const name of runtimePackages) {
    const source = locateInstalledPackage(root, name);
    if (!source) {
      throw new Error(`Could not find ${name} under ${root}`);
    }
    const rootDestination = path.join(root, "node_modules", name, "package.json");
    if (!fs.existsSync(rootDestination)) {
      linkPackage(path.join(root, "node_modules"), name, source);
    }
    const appDestination = path.join(
      root,
      "apps",
      "admin-web",
      "node_modules",
      name,
      "package.json",
    );
    if (!fs.existsSync(appDestination)) {
      const linkedSource = fs.existsSync(rootDestination)
        ? path.join(root, "node_modules", name)
        : source;
      linkPackage(path.join(root, "apps", "admin-web", "node_modules"), name, linkedSource);
    }
    console.log(`${name} is visible to the admin app`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  linkAdminRuntimePackages(findWorkspaceRoot(process.cwd()));
}
