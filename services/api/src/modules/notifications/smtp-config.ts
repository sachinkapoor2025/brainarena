export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly secure: boolean;
  readonly username: string;
  readonly password: string;
  readonly from: string;
}

const hostPattern = /^[A-Za-z0-9.-]{1,253}$/;
const fromPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function readSmtpConfig(
  env: NodeJS.ProcessEnv,
):
  | { readonly ok: true; readonly config: SmtpConfig }
  | { readonly ok: false; readonly message: string } {
  const host = env.BRAINARENA_SMTP_HOST ?? "";
  const portText = env.BRAINARENA_SMTP_PORT ?? "";
  const secureText = env.BRAINARENA_SMTP_SECURE ?? "";
  const username = env.BRAINARENA_SMTP_USERNAME ?? "";
  const password = env.BRAINARENA_SMTP_PASSWORD ?? "";
  const from = env.BRAINARENA_SMTP_FROM ?? "";
  const port = Number(portText);
  if (
    !hostPattern.test(host) ||
    host.includes("..") ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (secureText !== "true" && secureText !== "false") ||
    username.length === 0 ||
    username.length > 320 ||
    password.length === 0 ||
    password.length > 512 ||
    !fromPattern.test(from)
  ) {
    return { ok: false, message: "Email delivery is not configured." };
  }
  return {
    ok: true,
    config: {
      host,
      port,
      secure: secureText === "true",
      username,
      password,
      from,
    },
  };
}
