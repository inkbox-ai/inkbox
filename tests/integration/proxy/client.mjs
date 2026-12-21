import { Inkbox } from "./dist/inkbox.js";
import { connect } from "./dist/tunnels/client/index.js";

const inkbox = new Inkbox({ apiKey: "test-key", baseUrl: "https://edge.invalid" });
const listener = await connect(inkbox, {
  name: "agent",
  forwardTo: "http://127.0.0.1:8080",
  poolSize: 1,
});
await listener.serveForever();
