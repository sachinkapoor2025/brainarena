export function passwordFieldType(visible: boolean): "password" | "text" {
  return visible ? "text" : "password";
}

export function nextPasswordVisibility(visible: boolean): boolean {
  return !visible;
}

export function passwordToggleAriaLabel(visible: boolean, fieldLabel: string): string {
  const action = visible ? "Hide" : "Show";
  return `${action} ${fieldLabel.toLowerCase()}`;
}
