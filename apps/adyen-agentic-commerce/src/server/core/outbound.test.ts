// Spec: knowledge/components/adyen-agentic-commerce.md
// PAP 1.0 §3: no connection to a loopback, private or link-local address for a URL an agent gave.
import { describe, expect, spyOn, test } from "bun:test";
import dns from "node:dns/promises";
import {
  assertPublicHost,
  BodyRefused,
  fetchPublic,
  OutboundRefused,
  readBounded,
  refusedAddress,
} from "./outbound";

describe("outbound addresses", () => {
  test("private, link-local, shared, unspecified, multicast and unique-local addresses are refused", () => {
    for (const address of [
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
      "::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "::ffff:10.0.0.1",
      "::ffff:169.254.169.254",
      "64:ff9b::a00:1",
    ])
      expect([address, refusedAddress(address, true)]).toEqual([address, expect.any(String)]);
  });

  test("loopback is refused unless the store itself runs on loopback", () => {
    for (const address of ["127.0.0.1", "127.9.9.9", "::1", "::ffff:127.0.0.1"]) {
      expect(refusedAddress(address, false)).toBeString();
      expect(refusedAddress(address, true)).toBeUndefined();
    }
  });

  test("public addresses pass", () => {
    for (const address of ["93.184.216.34", "1.1.1.1", "172.32.0.1", "2606:4700::1111"])
      expect(refusedAddress(address, false)).toBeUndefined();
  });

  test("a host is checked by every address it resolves to", async () => {
    await expect(assertPublicHost(new URL("https://10.0.0.1/agent.json"))).rejects.toBeInstanceOf(
      OutboundRefused,
    );
    await expect(assertPublicHost(new URL("https://[fe80::1]/agent.json"))).rejects.toBeInstanceOf(
      OutboundRefused,
    );
    // The tests' store runs on 127.0.0.1, so loopback agents are allowed here.
    await expect(assertPublicHost(new URL("http://127.0.0.1:9/agent.json"))).resolves.toEqual([
      "127.0.0.1",
    ]);
    await expect(
      assertPublicHost(new URL("https://name.invalid/agent.json")),
    ).rejects.toBeInstanceOf(OutboundRefused);
  });
});

// F49: a second resolution at connect time could answer a private address the check never saw.
describe("a fetch to an agent's URL", () => {
  test("connects to the address that was checked, with the name in Host and in TLS", async () => {
    const lookup = spyOn(dns, "lookup").mockImplementation((async () => [
      { address: "203.0.113.7", family: 4 },
    ]) as never);
    const calls: { url: string; init: Record<string, unknown> }[] = [];
    const fetches = spyOn(globalThis, "fetch").mockImplementation((async (
      input: unknown,
      init: Record<string, unknown>,
    ) => {
      calls.push({ url: String(input), init });
      return new Response("{}");
    }) as never);
    try {
      await fetchPublic(new URL("https://agent.example:8443/client.json"), { accept: "x" }, 1000);
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(calls.map((c) => c.url)).toEqual(["https://203.0.113.7:8443/client.json"]);
      const init = calls[0]?.init ?? {};
      expect(init.headers).toEqual({
        accept: "x",
        host: "agent.example:8443",
        "accept-encoding": "identity",
      });
      expect(init.tls).toEqual({ serverName: "agent.example" });
      expect(init.redirect).toBe("manual");
      expect(init.decompress).toBe(false);
    } finally {
      lookup.mockRestore();
      fetches.mockRestore();
    }
  });

  test("a name with any private address is refused before a connection", async () => {
    const lookup = spyOn(dns, "lookup").mockImplementation((async () => [
      { address: "203.0.113.7", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ]) as never);
    const fetches = spyOn(globalThis, "fetch");
    try {
      await expect(
        fetchPublic(new URL("https://agent.example/client.json"), {}, 1000),
      ).rejects.toBeInstanceOf(OutboundRefused);
      expect(fetches).not.toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
      fetches.mockRestore();
    }
  });
});

// F2: the bound counts bytes as they arrive, never after the whole body is held.
describe("a bounded read", () => {
  const streamOf = (sizes: number[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const size of sizes) controller.enqueue(new Uint8Array(size).fill(32));
        controller.close();
      },
    });

  test("returns a body under the bound", async () => {
    expect(await readBounded(new Response('{"a":1}'), 100)).toBe('{"a":1}');
  });

  test("refuses a compressed body, a declared length and a stream over the bound", async () => {
    const refusal = async (response: Response) => {
      try {
        await readBounded(response, 100);
        return "read";
      } catch (error) {
        return error instanceof BodyRefused ? error.reason : "other";
      }
    };
    expect(await refusal(new Response("x", { headers: { "content-encoding": "gzip" } }))).toBe(
      "encoded",
    );
    expect(await refusal(new Response("x", { headers: { "content-length": "101" } }))).toBe(
      "too_large",
    );
    expect(await refusal(new Response(streamOf([60, 60])))).toBe("too_large");
    // An endless body: only a reader that stops at the bound returns, and it cancels the stream.
    const pulled = { chunks: 0, canceled: false };
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled.chunks += 1;
        controller.enqueue(new Uint8Array(30).fill(32));
      },
      cancel() {
        pulled.canceled = true;
      },
    });
    expect(await refusal(new Response(endless))).toBe("too_large");
    expect(pulled).toEqual({ chunks: expect.any(Number), canceled: true });
    expect(pulled.chunks).toBeLessThanOrEqual(5);
    expect(await refusal(new Response(streamOf([50, 50])))).toBe("read");
  });
});
