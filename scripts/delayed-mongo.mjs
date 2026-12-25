import { once } from "node:events";
import { connect, createServer } from "node:net";

export async function delayMongo(url, delayMs) {
  // Delay real replica replies. Force the driver to stay on the loopback proxy
  // even when the replica advertises its own address during discovery.
  const delayed = new URL(url);
  const port = Number(delayed.port);
  const proxy = createServer((client) => {
    const mongo = connect(port, "127.0.0.1");
    client.on("error", () => mongo.destroy()).on("close", () => mongo.destroy());
    mongo.on("error", () => client.destroy()).on("close", () => client.destroy());
    client.pipe(mongo);
    mongo.on("data", (data) => setTimeout(() => client.write(data), delayMs));
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  delayed.port = proxy.address().port;
  delayed.searchParams.set("directConnection", "true");
  return { url: delayed.href, close: () => proxy.close() };
}
