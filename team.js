import { runOneShotFromArgv } from "./src/cli.js";

runOneShotFromArgv(process.argv).catch((err) => {
  console.error("Run failed:", err.message);
  process.exit(1);
});
