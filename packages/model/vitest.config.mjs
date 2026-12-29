import { defineConfig } from "vitest/config";

// у прогона своя временная папка, после него она удаляется (BUG-074)
export default defineConfig({ test: { globalSetup: ["../../scripts/test-temp.mjs"] } });
