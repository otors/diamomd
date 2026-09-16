import fastifySwagger from "@fastify/swagger";
import { jsonSchemaTransform } from "@fastify/type-provider-zod";
import ScalarApiReference from "@scalar/fastify-api-reference";
import fp from "fastify-plugin";

export default fp(async (app) => {
  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: "Diamo.md WebAPI",
        description: "RESTful API for managing Diamo.md notes",
        version: "1.0.0",
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(ScalarApiReference, {
    routePrefix: "/docs",
  });
});
