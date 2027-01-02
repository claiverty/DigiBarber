import { handleRequest } from "../server.mjs";

export default async function backend(request, response) {
  const requestUrl = new URL(request.url ?? "/", "https://backend.invalid");
  const forwardedPath = requestUrl.searchParams.get("__route");
  const routePath = forwardedPath === "/api/health" ? "/health" : forwardedPath;

  if (routePath?.startsWith("/") && !routePath.startsWith("//")) {
    requestUrl.searchParams.delete("__route");
    request.url = `${routePath}${requestUrl.search}`;
  }

  return handleRequest(request, response);
}
