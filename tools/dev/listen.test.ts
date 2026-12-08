import { expect, test } from "bun:test";
import { hostArgs } from "./listen.ts";

test("a local dev or start run listens on loopback unless a host is asked for", () => {
  for (const script of ["dev", "start"]) {
    expect(hostArgs(script, ["--port", "8003"], {})).toEqual(["--hostname", "127.0.0.1"]);
    expect(hostArgs(script, [], { PLAYGROUND_DEV_HOST: "0.0.0.0" })).toEqual([
      "--hostname",
      "0.0.0.0",
    ]);
    expect(hostArgs(script, ["-H", "::1"], {})).toEqual([]);
    expect(hostArgs(script, ["--hostname=::1"], {})).toEqual([]);
  }
  // Other scripts take no host.
  expect(hostArgs("build", [], {})).toEqual([]);
  expect(hostArgs("test", [], {})).toEqual([]);
});
