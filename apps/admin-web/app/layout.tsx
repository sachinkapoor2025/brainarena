import type { ReactNode } from "react";
import { Bricolage_Grotesque, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { adminRoles } from "@brainarena/shared-types";
import { adminRoleSchema } from "@brainarena/shared-validation";
import { uiTokensPackage, uiTokensStatus } from "@brainarena/ui-tokens";
import { themeStyle } from "../src/theme";
import "./globals.css";

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  weight: ["700", "800"],
  variable: "--font-display",
});

const body = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "700", "800"],
  variable: "--font-body",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500"],
  variable: "--font-mono",
});

export const metadata = {
  title: "BrainArena Admin",
  description: "Administrative shell. Authentication and operational modules are not connected.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const parsed = adminRoleSchema.safeParse(adminRoles[0]);
  if (
    uiTokensStatus !== "ready" ||
    uiTokensPackage !== "@brainarena/ui-tokens" ||
    !parsed.success
  ) {
    throw new Error("Admin workspace packages are not linked.");
  }

  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <body style={themeStyle}>{children}</body>
    </html>
  );
}
