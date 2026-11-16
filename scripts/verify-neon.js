import "../env.js";
import { query, closeDatabase } from "../db.js";
import { testObjectStorage } from "../object-storage.js";

const suffix = process.env.NEON_FUNCTION_HOST_SUFFIX
  ?.replace(/^\.+/, "")
  .replace(/\/+$/, "");

const functionUrl =
  process.env.NEON_FUNCTION_URL ||
  (process.env.NEON_BRANCH_ID && suffix
    ? `https://${process.env.NEON_BRANCH_ID}-hello.${suffix}/`
    : null);

try {
  const db = await query(
    "SELECT 1 AS ok, current_database() AS database"
  );

  console.log("PostgreSQL:", JSON.stringify({
    ok: db.rows[0].ok === 1,
    database: db.rows[0].database
  }));

  console.log(
    "Object Storage:",
    JSON.stringify(await testObjectStorage())
  );

  if (!functionUrl) {
    throw new Error("Neon Function URL is not configured.");
  }

  const response = await fetch(functionUrl, {
    signal: AbortSignal.timeout(20000)
  });

  const body = await response.text();

  if (!response.ok || !body.includes("Hello from Neon Functions")) {
    throw new Error(
      `Function check failed: HTTP ${response.status} ${body.slice(0, 120)}`
    );
  }

  console.log("Neon Function:", JSON.stringify({
    ok: true,
    status: response.status,
    response: body
  }));

  console.log("All Neon service checks passed.");
} finally {
  await closeDatabase();
}
