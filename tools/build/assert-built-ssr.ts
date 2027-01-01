// Spec: knowledge/operations/build-and-test.md
// Boots one app's standalone server and checks that its home page renders on the server: status
// 200, a <main>, the TEST marker and the app's title; and that the image optimizer is off. Docker
// images run it right after the build.
import { pageFailures, startStandalone } from "./standalone.ts";

const [appDirectory, expectedText, portArgument] = process.argv.slice(2);
if (!appDirectory || !expectedText) {
  throw new Error(
    "Usage: bun tools/build/assert-built-ssr.ts <app-directory> <expected-text> [port]",
  );
}

// Build-time checks never touch persistent application storage.
const server = await startStandalone(appDirectory, Number(portArgument || 8199), {
  DATABASE_PATH: ":memory:",
});
try {
  const failures = await pageFailures(`${server.origin}/`, expectedText);
  // Without a url parameter the optimizer answers 400, so a 404 means it is not served at all.
  const image = await fetch(`${server.origin}/_next/image`);
  if (image.status !== 404) {
    failures.push(
      `/_next/image: expected status 404, got ${image.status} (images.unoptimized in next.config.ts)`,
    );
  }
  if (failures.length > 0) {
    throw new Error(`Invalid build output for ${appDirectory}:\n  - ${failures.join("\n  - ")}`);
  }
  console.log(`SSR assertion passed for ${appDirectory}.`);
} finally {
  await server.stop();
}
