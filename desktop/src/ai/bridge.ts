// The only MCP server that the AI program gets. It has no tools of its own: it checks the token of one question and passes
// the message on to the server of the app, with the sign-in of the window. The AI program never sees that sign-in.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";

const MAX_BODY = 1_000_000;
// A little longer than the server gives itself (maxDuration of the route)
const FORWARD_LIMIT_MS = 180_000;
// The protocol keeps adding headers (mcp-method, mcp-name, mcp-param-…), and the server checks them
const passedOn = (name: string) => name === "accept" || name.startsWith("mcp-");

export type Forward = (body: string, headers: Record<string, string>, signal: AbortSignal) => Promise<Response>;
export type Bridge = { url: string; authorization: string; stop(): void };

// null: too long. It is still read to the end, because hanging up would hide the answer
async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  return size > MAX_BODY ? null : Buffer.concat(chunks).toString();
}

// The answer to pass on, or null. A page instead of it comes from something between us and the server. An error of the
// protocol has to come through too: with it the AI program and the server agree on the version
async function readAnswer(answer: Response): Promise<string | null> {
  if (answer.status === 202) return "";
  const type = answer.headers.get("content-type") ?? "";
  if (answer.ok) return /^(application\/json|text\/event-stream)\b/.test(type) ? answer.text() : null;
  if (answer.status !== 400 && answer.status !== 404) return null;
  const text = await answer.text();
  try {
    return JSON.parse(text).jsonrpc === "2.0" ? text : null;
  } catch {
    return null;
  }
}

// What the AI says to the person. status: null = no answer at all
function explain(status: number | null): string {
  if (status === 401) return "Ta osoba nie jest zalogowana w Humaday. Powiedz jej, żeby zalogowała się ponownie w programie.";
  if (status === 403) return "Humaday nie pozwala teraz na dostęp do danych. Powiedz tej osobie, żeby sprawdziła połączenie z AI w Ustawieniach.";
  return "Humaday teraz nie odpowiada. Jeśli to była zmiana, nie wiadomo, czy się zapisała: powiedz o tym tej osobie i nie ponawiaj jej bez sprawdzenia.";
}

export async function startBridge(forward: Forward): Promise<Bridge> {
  const expected = Buffer.from(`Bearer ${randomBytes(32).toString("base64url")}`);
  const stopped = new AbortController();
  let host = "";
  const allowed = ({ headers }: IncomingMessage) => {
    const given = Buffer.from(headers.authorization ?? "");
    // A web page always sends its origin, and a foreign name that leads to this computer comes with another host
    return headers.host === host && headers.origin === undefined && given.length === expected.length && timingSafeEqual(given, expected);
  };
  const server = createServer(async (request, response) => {
    try {
      if (!allowed(request)) return response.writeHead(401).end();
      if (request.url !== "/mcp") return response.writeHead(404).end();
      if (request.method !== "POST") return response.writeHead(405, { allow: "POST" }).end();
      const body = await readBody(request);
      if (body === null) return response.writeHead(413).end();
      let message: { id?: unknown; method?: unknown } | null;
      try {
        message = JSON.parse(body);
      } catch {
        return response.writeHead(400).end();
      }
      const headers = Object.fromEntries(Object.entries(request.headers).filter((header): header is [string, string] => passedOn(header[0]) && typeof header[1] === "string"));
      let status: number | null = null;
      try {
        const answer = await forward(body, headers, AbortSignal.any([stopped.signal, AbortSignal.timeout(FORWARD_LIMIT_MS)]));
        const content = await readAnswer(answer);
        if (content !== null) {
          for (const name of ["content-type", "mcp-session-id"]) if (answer.headers.has(name)) response.setHeader(name, answer.headers.get(name)!);
          return response.writeHead(answer.status).end(content);
        }
        status = answer.status;
      } catch {}
      // A notification waits for no answer. Never 401: the AI program would try to sign in to Humaday by itself
      if (message?.id === undefined) return response.writeHead(502).end();
      const text = explain(status);
      const outcome = message.method === "tools/call" ? { result: { isError: true, content: [{ type: "text", text }] } } : { error: { code: -32000, message: text } };
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: message.id, ...outcome }));
    } catch {
      // The AI program hung up in the middle
      response.destroy();
    }
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  host = `127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    url: `http://${host}/mcp`,
    authorization: expected.toString(),
    stop() {
      stopped.abort();
      server.close();
      server.closeAllConnections();
    },
  };
}
