import fastifySwagger from "@fastify/swagger";
import { jsonSchemaTransform } from "@fastify/type-provider-zod";
import ScalarApiReference from "@scalar/fastify-api-reference";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

async function openApiPlugin(fastify: FastifyInstance) {
  await fastify.register(fastifySwagger, {
    openapi: {
      info: {
        title: "Diamo.md WebAPI",
        description: "RESTful API for managing Diamo.md notes",
        version: "1.0.0",
      },
    },
    transform: jsonSchemaTransform,
  });

  await fastify.register(ScalarApiReference, {
    routePrefix: "/docs",
    configuration: { agent: { disabled: true, hideAddApi: true } },
  });
}

export default fp(openApiPlugin);
