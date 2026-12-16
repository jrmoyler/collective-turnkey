import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import handler from "./api/turnkey.js";
createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  if (path === "/api/turnkey") return handler(req, res);
  const name = path === "/" ? "index.html" : path.slice(1);
  if (!/^[a-z]+\.(html|css|js)$/.test(name)) return res.writeHead(404).end();
  try {
    const file = await readFile("public/" + name);
    res
      .writeHead(200, {
        "Content-Type":
          { js: "text/javascript", html: "text/html", css: "text/css" }[
            name.split(".")[1]
          ] + "; charset=utf-8",
        "Referrer-Policy": "no-referrer",
      })
      .end(file);
  } catch {
    res.writeHead(404).end();
  }
}).listen(Number(process.env.PORT || 3000), "127.0.0.1");
