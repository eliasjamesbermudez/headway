// Start the server against the real NJ Transit API.
// Run: node --env-file=.env scripts/serve.mjs
// Then open: http://localhost:3000/api/my-trains?from=HD&to=HB

import { call } from "../src/njt.mjs";
import { createApp, listen } from "../src/server.mjs";

const port = Number(process.env.PORT) || 3000;
const app = createApp({
  fetchBoard: (station) => call("getTrainSchedule", { station }), // board with stop lists
});
await listen(app, port);
console.log(`Pascack server on http://localhost:${port}`);
