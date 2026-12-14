export interface CognitoAuthConfig {
  readonly region: string;
  readonly userPoolId: string;
  readonly appClientId: string;
}

const regionPattern = /^[a-z]{2}-[a-z]+-\d+$/;
const clientPattern = /^[A-Za-z0-9]{1,128}$/;

export function readCognitoConfig(
  env: Readonly<Record<string, string | undefined>>,
): CognitoAuthConfig | null {
  const region = env["BRAINARENA_COGNITO_REGION"];
  const userPoolId = env["BRAINARENA_COGNITO_USER_POOL_ID"];
  const appClientId = env["BRAINARENA_COGNITO_APP_CLIENT_ID"];
  if (region === undefined || userPoolId === undefined || appClientId === undefined) {
    return null;
  }
  if (!regionPattern.test(region) || !clientPattern.test(appClientId)) {
    return null;
  }
  if (!userPoolId.startsWith(`${region}_`) || userPoolId.length > 128) {
    return null;
  }
  const poolSuffix = userPoolId.slice(region.length + 1);
  if (!/^[A-Za-z0-9]+$/.test(poolSuffix)) {
    return null;
  }
  return { region, userPoolId, appClientId };
}

export function cognitoIssuer(config: CognitoAuthConfig): string {
  return `https://cognito-idp.${config.region}.amazonaws.com/${config.userPoolId}`;
}

export function cognitoJwksUrl(config: CognitoAuthConfig): string {
  return `${cognitoIssuer(config)}/.well-known/jwks.json`;
}
