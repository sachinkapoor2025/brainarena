import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const workspaceRoot = path.resolve(import.meta.dirname, "..");
const skipDirectories = new Set([
  "node_modules",
  "dist",
  ".next",
  ".expo",
  "web-build",
  "coverage",
  "design",
]);

const sourceExtensions = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs"]);

const rules = [
  {
    root: "packages/player-ui",
    deny: [
      { specifier: /^next(\/|$)/, reason: "player-ui cannot depend on Next.js" },
      { specifier: /^react-dom(\/|$)/, reason: "player-ui cannot depend on react-dom" },
      {
        specifier: /^react-native-web(\/|$)/,
        reason: "player-ui cannot depend on react-native-web",
      },
      { specifier: /^expo(\/|$)/, reason: "player-ui stays free of the Expo app runtime" },
    ],
    source: [
      { pattern: /\bdocument\./, reason: "player-ui cannot use browser document APIs" },
      { pattern: /\bwindow\./, reason: "player-ui cannot use browser window APIs" },
      { pattern: /\blocalStorage\b/, reason: "player-ui cannot use browser storage APIs" },
    ],
  },
  {
    root: "packages/ui-tokens",
    deny: [
      {
        specifier: /^(react|react-native|react-dom|next|nativewind|tailwindcss)(\/|$)/,
        reason: "ui-tokens must stay framework-free",
      },
      { specifier: /^@aws-sdk\//, reason: "ui-tokens cannot import AWS clients" },
    ],
  },
  {
    root: "packages/shared-types",
    deny: [
      {
        specifier: /^(react|react-native|react-dom|next|zod)(\/|$)/,
        reason: "shared-types cannot depend on UI or validation libraries",
      },
      { specifier: /^@aws-sdk\//, reason: "shared-types cannot import AWS clients" },
    ],
  },
  {
    root: "packages/shared-validation",
    deny: [
      {
        specifier: /^(react|react-native|react-dom|next)(\/|$)/,
        reason: "shared-validation cannot depend on UI frameworks",
      },
      { specifier: /^@aws-sdk\//, reason: "shared-validation cannot import AWS clients" },
    ],
  },
  {
    root: "packages/game-engine",
    deny: [
      {
        specifier: /^(react|react-native|react-dom|next|zod)(\/|$)/,
        reason: "game-engine must stay framework-free",
      },
      { specifier: /^@aws-sdk\//, reason: "game-engine cannot import AWS clients" },
      {
        specifier: /^(node:)?(fs|http|https|net|child_process)$/,
        reason: "game-engine cannot perform I/O",
      },
    ],
  },
  {
    root: "services/api",
    deny: [
      {
        specifier: /^(react|react-native|react-native-web|next)(\/|$)/,
        reason: "the API cannot import frontend UI",
      },
      { specifier: /^@brainarena\/player-ui(\/|$)/, reason: "the API cannot import player UI" },
      { specifier: /^(\.\.\/)+apps\//, reason: "the API cannot import application source" },
    ],
  },
  {
    root: "apps/admin-web",
    deny: [
      {
        specifier: /^(react-native|react-native-web|expo)(\/|$)/,
        reason: "admin web cannot import React Native or Expo UI",
      },
      { specifier: /^@brainarena\/player-ui(\/|$)/, reason: "admin web cannot import player UI" },
    ],
  },
  {
    root: "apps/player-mobile",
    deny: [
      { specifier: /^next(\/|$)/, reason: "player mobile cannot depend on Next.js" },
      { specifier: /^react-dom(\/|$)/, reason: "player mobile cannot depend on react-dom" },
      {
        specifier: /^@brainarena\/game-engine(\/|$)/,
        reason: "player apps do not score attempts locally",
      },
    ],
  },
  {
    root: "apps/player-web",
    deny: [
      { specifier: /^next(\/|$)/, reason: "player web cannot depend on Next.js" },
      {
        specifier: /^@brainarena\/game-engine(\/|$)/,
        reason: "player apps do not score attempts locally",
      },
    ],
  },
];

const importPatterns = [
  /\bfrom\s+["']([^"']+)["']/g,
  /\bimport\s+["']([^"']+)["']/g,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
];

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (skipDirectories.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath)));
      continue;
    }
    if (sourceExtensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

function specifiersIn(source) {
  const found = [];
  for (const pattern of importPatterns) {
    pattern.lastIndex = 0;
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (specifier !== undefined) {
        found.push(specifier);
      }
    }
  }
  return found;
}

const violations = [];

for (const rule of rules) {
  const root = path.join(workspaceRoot, rule.root);
  const files = await collectFiles(root);
  for (const file of files) {
    const source = await readFile(file, "utf8");
    const relativeFile = path.relative(workspaceRoot, file);
    for (const specifier of specifiersIn(source)) {
      for (const denied of rule.deny) {
        if (denied.specifier.test(specifier)) {
          violations.push(`${relativeFile}: ${denied.reason} (${specifier})`);
        }
      }
    }
    for (const sourceRule of rule.source ?? []) {
      if (sourceRule.pattern.test(source)) {
        violations.push(`${relativeFile}: ${sourceRule.reason}`);
      }
    }
  }
}

if (violations.length > 0) {
  process.stderr.write(`${violations.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write("Dependency boundaries hold.\n");
