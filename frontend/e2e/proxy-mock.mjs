// Reverse proxy stand-in for the end-to-end tests: the same rules as deploy/proxy-mock.conf (nginx)
// without Docker. /visualgrounding/* -> app with the prefix removed and X-Forwarded-Prefix set;
// /visualgrounding -> 301 /visualgrounding/; anything else -> 404.
//   node e2e/proxy-mock.mjs <listen port> <app port>
import http from "node:http"

const [listen, target] = process.argv.slice(2).map(Number)
const PREFIX = "/visualgrounding"

http
  .createServer((req, res) => {
    if (req.url === PREFIX) {
      res.writeHead(301, { location: PREFIX + "/" }).end()
      return
    }
    if (!req.url.startsWith(PREFIX + "/")) {
      res.writeHead(404, { "content-type": "text/plain" }).end("proxy-mock: use /visualgrounding/\n")
      return
    }
    const upstream = http.request(
      {
        host: "127.0.0.1",
        port: target,
        method: req.method,
        path: req.url.slice(PREFIX.length),
        headers: { ...req.headers, "x-forwarded-prefix": PREFIX },
      },
      (up) => {
        res.writeHead(up.statusCode, up.headers)
        up.pipe(res)
      },
    )
    upstream.on("error", () => res.writeHead(502).end())
    req.pipe(upstream)
  })
  .listen(listen, "127.0.0.1")
