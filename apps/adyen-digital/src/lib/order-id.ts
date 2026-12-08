/**
 * An order id read from a URL. The store's ids are random UUIDs (`createOrder` in
 * `packages/platform/storage.ts`), and the page puts the value in an API path that the client
 * does not encode, so a `/`, `..` or `?` would pick another route: anything else is no order.
 */
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function orderIdFrom(value: string | null): string | null {
  return value && ORDER_ID.test(value) ? value : null;
}
