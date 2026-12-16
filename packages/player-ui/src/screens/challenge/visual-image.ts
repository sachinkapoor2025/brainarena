export function selectVisualUrl(input: {
  readonly phoneUrl: string;
  readonly desktopUrl: string;
  readonly viewportWidth: number;
}): string {
  return input.viewportWidth >= 960 ? input.desktopUrl : input.phoneUrl;
}
