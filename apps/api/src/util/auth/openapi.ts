import type { OpenAPIV3_1 } from "openapi-types";
import { auth } from "../../config/auth.js";
import { AUTH_BASE_PATH } from "../../config/constants.js";

const AUTH_TAG = "Better Auth";

const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as const;

type AuthOpenApi = {
  paths: OpenAPIV3_1.PathsObject;
  components: OpenAPIV3_1.ComponentsObject;
};

export async function getAuthOpenApi(prefix = AUTH_BASE_PATH): Promise<AuthOpenApi> {
  const schema = (await auth.api.generateOpenAPISchema()) as unknown as Pick<
    OpenAPIV3_1.Document,
    "paths" | "components"
  >;

  const paths: OpenAPIV3_1.PathsObject = {};

  for (const [path, item] of Object.entries(schema.paths ?? {})) {
    if (!item) continue;

    const tagged: OpenAPIV3_1.PathItemObject = { ...item };
    for (const method of HTTP_METHODS) {
      const operation = item[method];
      if (operation) tagged[method] = { ...operation, tags: [AUTH_TAG] };
    }

    paths[prefix + path] = tagged;
  }

  return { paths, components: schema.components ?? {} };
}
