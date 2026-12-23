// A small stand-in for the S3 API of one bucket, for tests of the private file store. It keeps objects in
// memory, remembers what it was asked and can be told to fail. It listens on this machine only.
import http from "node:http";
import { pathToFileURL } from "node:url";

export async function startS3Double() {
  const objects = new Map();
  const seen = [];
  const state = { failWith: 0 };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, authorization: req.headers.authorization ?? "", contentType: req.headers["content-type"] ?? "" });
      // Not part of S3: how many objects are kept, for a test run that spans several processes.
      if (req.method === "GET" && req.url === "/__count") { res.writeHead(200).end(String(objects.size)); return; }
      if (state.failWith) { res.writeHead(state.failWith, { "Content-Type": "application/xml" }).end("<Error><Code>InternalError</Code></Error>"); return; }
      if (req.method === "PUT") { objects.set(req.url, Buffer.concat(chunks)); res.writeHead(200).end(); return; }
      if (req.method === "GET") { const o = objects.get(req.url); if (!o) { res.writeHead(404, { "Content-Type": "application/xml" }).end("<Error><Code>NoSuchKey</Code></Error>"); return; } res.writeHead(200).end(o); return; }
      if (req.method === "DELETE") { objects.delete(req.url); res.writeHead(204).end(); return; }
      res.writeHead(405).end();
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { endpoint: `http://127.0.0.1:${server.address().port}`, objects, seen, state, close: () => new Promise((r) => server.close(r)) };
}

// Run as a program it serves one stand-in bucket until stopped, and prints its address on the first line.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s3 = await startS3Double();
  console.log(s3.endpoint);
}
