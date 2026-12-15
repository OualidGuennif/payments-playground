// Runs before every root `bun test` file: the playgrounds open their database when their context
// is first imported, so an in-memory one keeps test orders, webhooks and profiles out of the
// developer's data/*.sqlite whichever file loads a context first.
process.env.DATABASE_PATH = ":memory:";
