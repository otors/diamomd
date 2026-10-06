import env from "./config/env.js";
import { buildApp } from "./app.js";

const app = await buildApp();

app.listen({ port: env.PORT, host: "0.0.0.0" }, (err: Error | null, addr: string) => {
  if (err) {
    app.log.error(err);
    process.exit(1);
  }
  app.log.info(`Docs available at ${addr}/docs`);
});
