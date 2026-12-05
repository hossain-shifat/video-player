import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "prisma/config";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// No DATABASE_URL? Use the default FLUX database inside server/data (created automatically on first start).
const defaultUrl = "file:" + path.join(__dirname, "data", "flux-auth.db").replace(/\\/g, "/");

export default defineConfig({
    schema: path.join(__dirname, "prisma", "schema.prisma"),
    datasource: {
        url: process.env.DATABASE_URL || defaultUrl,
    },
    migrations: {
        path: path.join(__dirname, "prisma", "migrations"),
    },
});
