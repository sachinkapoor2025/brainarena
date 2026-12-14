import { fontFamily } from "@brainarena/ui-tokens";
import bricolage700 from "../assets/fonts/BricolageGrotesque-700.ttf";
import bricolage800 from "../assets/fonts/BricolageGrotesque-800.ttf";
import jetbrains500 from "../assets/fonts/JetBrainsMono-500.ttf";
import jakarta500 from "../assets/fonts/PlusJakartaSans-500.ttf";
import jakarta700 from "../assets/fonts/PlusJakartaSans-700.ttf";
import jakarta800 from "../assets/fonts/PlusJakartaSans-800.ttf";

export const playerFontSources = {
  [fontFamily.display]: bricolage800,
  [fontFamily.displayBold]: bricolage700,
  [fontFamily.body]: jakarta500,
  [fontFamily.bodyBold]: jakarta700,
  [fontFamily.bodyExtraBold]: jakarta800,
  [fontFamily.mono]: jetbrains500,
} as const;
