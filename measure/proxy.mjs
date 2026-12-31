// Counts requests to Supabase and adds a round trip of 10 ms, like a server and a database in two EU cities
import http from "node:http";
const agent = new http.Agent({ keepAlive: true });
let log = [];
http.createServer((req, res) => {
  if (req.url === "/__log") { res.end(JSON.stringify(log)); log = []; return; }
  const at = Date.now();
  const entry = { at, end: 0, method: req.method, path: req.url.split("?")[0] };
  log.push(entry);
  setTimeout(() => {
    const up = http.request({ host: "127.0.0.1", port: 54321, method: req.method, path: req.url, headers: req.headers, agent }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
      r.on("end", () => { entry.end = Date.now(); });
    });
    up.on("error", (e) => { res.statusCode = 502; res.end(String(e)); });
    req.pipe(up);
  }, 10);
}).listen(54399);
