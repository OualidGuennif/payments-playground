/**
 * A recorded Checkout API call as a cURL command to replay it. The API key is
 * left to the shell's environment: it is never stored with the call, and a
 * copied command must not carry one.
 */
export function asCurl(method: string, endpoint: string, request: unknown): string {
  // The command is made to be pasted into a shell, and a recorded endpoint can carry a value a
  // visitor chose (a PSP reference from a webhook): nothing reaches it unquoted.
  const verb = /^[A-Z]{3,7}$/.test(method) ? method : "POST";
  const lines = [
    `curl -X ${verb} ${quoted(endpoint)}`,
    `  -H 'Content-Type: application/json'`,
    `  -H "X-API-Key: $ADYEN_API_KEY"`,
  ];
  if (verb !== "GET") lines.push(`  -d ${quoted(JSON.stringify(request, null, 2) ?? "null")}`);
  return lines.join(" \\\n");
}

// Inside single quotes a shell expands nothing; a quote is closed, escaped and reopened.
function quoted(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}
