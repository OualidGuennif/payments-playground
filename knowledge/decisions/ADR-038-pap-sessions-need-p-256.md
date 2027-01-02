---
type: Decision
title: "ADR-038: PAP Sessions need P-256, a curve that ends in 2027"
description: "The agentic store accepts a Poppy-Session signed with ES256 only. NIST disallows P-256 after 2027-12-31: what the store does until then, the way out, and the question left to the owner."
tags: [decision, agentic, pap, security, crypto]
status: stable
review_after: 2027-09-30
generated:
  by: claude-code/opus-5.6
  at: 2027-01-02T10:47:00Z
sources:
  - id: policy
    resource: ../policies/crypto.md
    title: "Cryptography: small curves end in 2027, and a party that accepts nothing else is recorded in an ADR"
  - id: spec
    resource: ../components/adyen-agentic-commerce.md
    title: "The store's spec (Inputs, Poppy-Session)"
  - id: verifier
    resource: ../../apps/adyen-agentic-commerce/src/server/pap/pap.ts
    title: "The Poppy-Session check: ES256 for the Session, ES256 or PS384 for its delegation"
  - id: demo-agent
    resource: ../../apps/adyen-agentic-commerce/scripts/pap-agent.ts
    title: "The demo agent, which signs with ES256"
  - id: test-agent
    resource: ../../apps/adyen-agentic-commerce/src/server/testing/agent.ts
    title: "The agent of the tests, which signs with ES256"
---

# ADR-038: PAP Sessions need P-256, a curve that ends in 2027

**Status.** Records a gap that the [crypto policy](../policies/crypto.md#small-curves-end-in-2027) asks to record.
The owner accepts it by merging the pull request that brings it.

## Context

NIST disallows the curves under 384 bits after 2027-12-31, P-256 (ES256) included, except to verify what is already
signed. A Poppy-Session is signed again for each request, so that exception does not cover it.

**Who needs the old algorithm, and where.** Every agent that sends the store a Poppy-Session, the optional signed header
of PAP 1.0:

- The Session itself is accepted only when signed with ES256, by the key its delegation names.
- The delegation, signed by the client's own key, may use ES256 or PS384. PS384 there does not take P-256 out of a
  Session: the Session's own signature stays ES256.

The store verifies these signatures and makes none. Only the demo agent (`scripts/pap-agent.ts`) and the agent of the
tests (`src/server/testing/agent.ts`) sign, with ES256 by default.

A client assertion, the signature a client signs in with, is not part of this gap: it may already use ES384, PS256 or
PS384.

**PAP's own calendar: unknown.** A web search on 2027-01-02 found no published plan for a larger curve or for ML-DSA. The
text of the specification itself (`personalagentprotocol.org/docs/1.0/spec`) could not be read.

## Decision

- **Until 2027-12-31, nothing changes in the code.** The store follows PAP 1.0: ES256 for the Session, ES256 or PS384 for
  its delegation.
- **The way out** is to accept what a later version of PAP allows, ES384 or ML-DSA, beside ES256, then to remove ES256,
  as the policy's migration says. The store does not choose an algorithm that PAP does not name.
- **Look again by 2027-09-30**: read PAP's current version and its plan, then update this record.

## Open question for the owner

If PAP has published nothing by 2027-12-31, does the store stop accepting Poppy-Sessions, or keep ES256 past the date as
a recorded exception on a TEST demo? Nothing is decided here.

## Consequences

- An agent that can sign only with a larger curve cannot send a Session today. It can still call `/mcp` with its bearer
  token alone.
- A change to the files above asks whether this record still holds.
