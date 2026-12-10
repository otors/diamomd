import { API_PREFIX } from "@diamomd/shared";
import fastifySwagger from "@fastify/swagger";
import { createJsonSchemaTransform } from "@fastify/type-provider-zod";
import ScalarApiReference from "@scalar/fastify-api-reference";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { AUTH_BASE_PATH } from "../config/constants.js";
import { getAuthOpenApi } from "../util/auth/openapi.js";

async function openApiPlugin(fastify: FastifyInstance) {
  const { paths, components } = await getAuthOpenApi();

  await fastify.register(fastifySwagger, {
    openapi: {
      info: {
        title: "Diamo.md WebAPI",
        description: "RESTful API for managing Diamo.md notes",
        version: "1.0.0",
      },
      paths,
      components,
    },
    transform: createJsonSchemaTransform({ skipList: [`${AUTH_BASE_PATH}/*`] }),
  });

  await fastify.register(ScalarApiReference, {
    routePrefix: `${API_PREFIX}/docs`,
    configuration: {
      agent: { disabled: true, hideAddApi: true },
      sources: [
        { title: "REST API", slug: "rest", url: `${API_PREFIX}/docs/openapi.json`, default: true },
        { title: "Note sync (WebSocket)", slug: "sync", url: `${API_PREFIX}/docs/asyncapi.json` },
      ],
    },
  });
}

export default fp(openApiPlugin);
