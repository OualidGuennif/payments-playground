import { test } from "bun:test";
import { assertEquals } from "../../../../tools/testing/assert.ts";
import { orderIdFrom } from "./order-id.ts";

test("an order id is the store's UUID, nothing else", () => {
  const id = crypto.randomUUID();
  assertEquals(orderIdFrom(id), id);
  for (const forged of [
    `${id}/sessions?`,
    `${id}/actions/refund?`,
    `../${id}`,
    `${id}%2Fsessions`,
    `${id} `,
    "",
    null,
  ])
    assertEquals(orderIdFrom(forged), null);
});
