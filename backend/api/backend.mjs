import { handleRequest } from "../server.mjs";

export default async function backend(request, response) {
  const requestUrl = new URL(request.url ?? "/", "https://backend.invalid");
  const forwardedPath = requestUrl.searchParams.get("__route");

  if (forwardedPath?.startsWith("/") && !forwardedPath.startsWith("//")) {
    requestUrl.searchParams.delete("__route");
    request.url = `${forwardedPath}${requestUrl.search}`;
  }

  return handleRequest(request, response);
}
