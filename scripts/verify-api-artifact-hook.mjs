let artifactUrl = "";

export function initialize(data) {
  artifactUrl = data.artifactUrl;
}

export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier, context);
  const url = result.url ?? "";
  if (url.startsWith("node:") || url.startsWith(artifactUrl)) {
    return result;
  }
  throw new Error(`Resolved outside the Lambda artifact: ${specifier}`);
}
