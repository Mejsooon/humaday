// Spike: a local MCP server for the AI programs. It holds no tools of its own: it checks a one-time token and passes the
// message on to Humaday, on the connection that our program keeps. The AI program never sees the token of Humaday.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const MAX_BODY = 1_000_000;
const PASSED_ON = ["content-type", "accept", "mcp-protocol-version"];

export async function startBridge({ target, accessToken, onCall = () => {} }) {
  const expected = Buffer.from(`Bearer ${randomBytes(32).toString("base64url")}`);
  let host;
  const allowed = ({ headers }) => {
    const given = Buffer.from(headers.authorization ?? "");
    // A web page always sends its origin, and a foreign name that leads to this computer comes with another host
    return headers.host === host && !headers.origin && given.length === expected.length && timingSafeEqual(given, expected);
  };
  const server = createServer(async (request, response) => {
    try {
      if (!allowed(request)) return response.writeHead(401).end();
      if (request.url !== "/mcp") return response.writeHead(404).end();
      if (request.method !== "POST") return response.writeHead(405, { Allow: "POST" }).end();
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_BODY) return response.writeHead(413).end();
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      const { method, params } = JSON.parse(body);
      onCall(method, params?.name);
      const answer = await fetch(target, { method: "POST", body, redirect: "error", signal: AbortSignal.timeout(180_000),
        headers: { ...Object.fromEntries(PASSED_ON.filter((name) => request.headers[name]).map((name) => [name, request.headers[name]])), Authorization: `Bearer ${await accessToken()}` } });
      // Not 401: the AI program would then try to sign in to Humaday by itself
      const status = answer.status === 401 ? 502 : answer.status;
      response.writeHead(status, { "Content-Type": answer.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await answer.arrayBuffer()));
    } catch (error) {
      console.error("Bridge:", error.message);
      if (!response.headersSent) response.writeHead(502);
      response.end();
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  host = `127.0.0.1:${server.address().port}`;
  return { url: `http://${host}/mcp`, authorization: expected.toString(), stop: () => { server.close(); server.closeAllConnections(); } };
}
