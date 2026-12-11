import { API_PREFIX } from "@diamomd/shared";
import env from "./config/env.js";
import { buildApp } from "./app.js";

const app = await buildApp();

app.listen({ port: env.PORT, host: "0.0.0.0" }, (err: Error | null, addr: string) => {
  if (err) {
    app.log.error(err);
    process.exit(1);
  }
  app.log.info(`Docs available at ${addr}${API_PREFIX}/docs`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.log.info(`${signal} received, shutting down`);
    app.close().then(
      () => process.exit(0),
      (err: unknown) => {
        app.log.error(err, "Shutdown failed");
        process.exit(1);
      },
    );
  });
}
