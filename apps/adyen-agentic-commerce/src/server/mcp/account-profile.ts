// Spec: knowledge/components/chatgpt-app.md
// get_profile: the account a connection acts for, so a host that links several tells them apart.
import { customerById } from "../accounts/customers";
import { sha256 } from "../core/util";
import { type Auth, allows } from "../oauth/oauth";
import { IdentityRequired, type OpResult, ScopeError } from "../ucp/ucp";
import { PROFILE_SCOPE } from "./mcp-tools";

export function readProfile(auth: Auth | undefined): OpResult {
  const customer = customerById(auth?.grant.customerId);
  if (!auth || !customer)
    throw new IdentityRequired(PROFILE_SCOPE, "Sign in to see which account this is");
  if (!allows(auth.token.scopes, PROFILE_SCOPE)) throw new ScopeError(PROFILE_SCOPE);
  return {
    status: 200,
    body: {
      // One id per client and account: stable for the host, useless to join shoppers across two
      // clients, and the store's own customer id never leaves.
      id: `acct_${sha256(`profile:${auth.token.clientId}:${customer.id}`).slice(0, 32)}`,
      name: customer.name,
      email: customer.email,
    },
  };
}
