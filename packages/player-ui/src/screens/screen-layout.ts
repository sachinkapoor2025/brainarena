import type { NavigationPattern } from "@brainarena/ui-tokens";

export function welcomeArrangement(pattern: NavigationPattern): "phone" | "wide" {
  return pattern === "bottom" ? "phone" : "wide";
}

export function loggedOutArrangement(pattern: NavigationPattern): "phone" | "wide" {
  return pattern === "bottom" ? "phone" : "wide";
}

export function entryArrangement(pattern: NavigationPattern): "tabs" | "stack" | "columns" {
  if (pattern === "bottom") {
    return "tabs";
  }
  if (pattern === "rail") {
    return "stack";
  }
  return "columns";
}

export function transferArrangement(pattern: NavigationPattern): "tabs" | "stack" {
  return pattern === "bottom" ? "tabs" : "stack";
}

export function homeArrangement(pattern: NavigationPattern): "phone" | "tablet" | "desktop" {
  if (pattern === "bottom") {
    return "phone";
  }
  if (pattern === "rail") {
    return "tablet";
  }
  return "desktop";
}

export function zoneArrangement(pattern: NavigationPattern): "phone" | "tablet" | "desktop" {
  return homeArrangement(pattern);
}

export function challengeArrangement(pattern: NavigationPattern): "phone" | "tablet" | "desktop" {
  return homeArrangement(pattern);
}
