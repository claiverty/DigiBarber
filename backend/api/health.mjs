import { handleRequest } from "../server.mjs";

export default async function health(request, response) {
  request.url = "/health";
  return handleRequest(request, response);
}
