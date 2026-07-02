import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import $RefParser from "@apidevtools/json-schema-ref-parser";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = resolve(__dirname, "..");
const repoRoot = resolve(projectRoot, "..");

const openapiPath = resolve(repoRoot, "openapi.json");
const overlayPath = resolve(projectRoot, "mcp-overlay.json");
const outputPath = resolve(projectRoot, "src/generated/mcp-registry.gen.ts");

const SUPPORTED_METHODS = ["get", "post", "put", "patch", "delete"];

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function upperMethod(method) {
  return method.toUpperCase();
}

function camelToSnake(value) {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function deriveRouteKind(pathname) {
  if (pathname.startsWith("/portal/api/v1/desktop/")) {
    return "desktop";
  }

  if (pathname.startsWith("/touring/v1/")) {
    return "touring";
  }

  throw new Error(`Unsupported route family for path ${pathname}`);
}

function normalizeSchema(schema) {
  if (Array.isArray(schema)) {
    return schema.map((item) => normalizeSchema(item));
  }

  if (!schema || typeof schema !== "object") {
    return schema;
  }

  const normalized = { ...schema };

  if (Array.isArray(normalized.allOf)) {
    const merged = mergeAllOf(normalized.allOf.map((item) => normalizeSchema(item)));
    const rest = { ...normalized };
    delete rest.allOf;
    return normalizeSchema(mergeObjectSchemas([merged, rest]));
  }

  if (normalized.properties && typeof normalized.properties === "object") {
    normalized.properties = Object.fromEntries(
      Object.entries(normalized.properties).map(([key, value]) => [key, normalizeSchema(value)]),
    );
  }

  if (normalized.items !== undefined) {
    normalized.items = normalizeSchema(normalized.items);
  }

  if (normalized.oneOf !== undefined) {
    normalized.oneOf = normalized.oneOf.map((item) => normalizeSchema(item));
  }

  if (normalized.anyOf !== undefined) {
    normalized.anyOf = normalized.anyOf.map((item) => normalizeSchema(item));
  }

  if (normalized.additionalProperties && typeof normalized.additionalProperties === "object") {
    normalized.additionalProperties = normalizeSchema(normalized.additionalProperties);
  }

  if (normalized.prefixItems !== undefined) {
    normalized.prefixItems = normalized.prefixItems.map((item) => normalizeSchema(item));
  }

  return normalized;
}

function mergeAllOf(schemas) {
  return schemas.reduce((accumulator, schema) => mergeObjectSchemas([accumulator, schema]), {
    type: "object",
    properties: {},
    required: [],
  });
}

function mergeObjectSchemas(schemas) {
  const merged = {
    type: "object",
    properties: {},
    required: [],
  };

  for (const schema of schemas) {
    if (!schema || typeof schema !== "object") {
      continue;
    }

    const properties = schema.properties ?? {};
    if (properties && typeof properties === "object") {
      Object.assign(merged.properties, properties);
    }

    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!merged.required.includes(key)) {
          merged.required.push(key);
        }
      }
    }

    for (const key of [
      "description",
      "title",
      "additionalProperties",
      "examples",
      "example",
      "nullable",
    ]) {
      if (schema[key] !== undefined) {
        merged[key] = schema[key];
      }
    }
  }

  return merged;
}

function buildParameterGroupSchema(parameters, location) {
  const relevant = parameters.filter((parameter) => parameter.in === location);
  if (relevant.length === 0) {
    return undefined;
  }

  return {
    type: "object",
    additionalProperties: false,
    properties: Object.fromEntries(
      relevant.map((parameter) => [parameter.name, normalizeSchema(parameter.schema ?? {})]),
    ),
    required: relevant.filter((parameter) => parameter.required).map((parameter) => parameter.name),
  };
}

function stripTopLevelProperties(schema, names) {
  if (!schema || typeof schema !== "object") {
    return schema;
  }

  const stripped = cloneJson(schema);
  stripped.properties ??= {};

  for (const name of names) {
    delete stripped.properties[name];
  }

  if (Array.isArray(stripped.required)) {
    stripped.required = stripped.required.filter((name) => !names.includes(name));
  }

  return stripped;
}

function buildToolInputSchema(operation, overlayEntry) {
  const schema = {
    type: "object",
    additionalProperties: false,
    properties: {},
    required: [],
  };

  const parameters = operation.parameters ?? [];
  const pathSchema = buildParameterGroupSchema(parameters, "path");
  const querySchema = buildParameterGroupSchema(parameters, "query");

  if (pathSchema) {
    schema.properties.path = pathSchema;
    schema.required.push("path");
  }

  if (querySchema) {
    schema.properties.query = querySchema;
    schema.required.push("query");
  }

  const jsonBodySchema =
    operation.requestBody?.content?.["application/json"]?.schema === undefined
      ? undefined
      : normalizeSchema(operation.requestBody.content["application/json"].schema);

  if (jsonBodySchema) {
    const bodySchema = stripTopLevelProperties(
      jsonBodySchema,
      [
        ...(overlayEntry.injectBodyFromAuth ?? []),
        ...Object.keys(overlayEntry.injectBodyConstants ?? {}),
      ],
    );
    schema.properties.body = bodySchema;
    if (operation.requestBody.required !== false) {
      schema.required.push("body");
    }
  }

  return schema;
}

function buildUsageHint(schema) {
  const hints = [];

  if (schema.properties.body) {
    hints.push("Put the JSON request payload inside `body`.");
  }

  if (schema.properties.path) {
    hints.push("Put URL path parameters inside `path`.");
  }

  if (schema.properties.query) {
    hints.push("Put query string values inside `query`.");
  }

  return hints.join(" ");
}

function literal(value) {
  return JSON.stringify(value, null, 2);
}

function applyDescription(code, schema) {
  if (typeof schema?.description === "string" && schema.description.trim()) {
    return `${code}.describe(${literal(schema.description)})`;
  }

  return code;
}

function renderUnion(schemas) {
  const rendered = schemas.map((schema) => renderZodSchema(schema));
  if (rendered.length === 1) {
    return rendered[0];
  }

  return `z.union([${rendered.join(", ")}])`;
}

function renderObjectSchema(schema) {
  const properties = schema.properties ?? {};
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const entries = Object.entries(properties).map(([key, value]) => {
    const rendered = renderZodSchema(value);
    const withOptional = required.has(key) ? rendered : `${rendered}.optional()`;
    return `${literal(key)}: ${withOptional}`;
  });

  const hasProperties = entries.length > 0;
  const additionalProperties = schema.additionalProperties;
  let code = `z.object({ ${entries.join(", ")} })`;

  if (!hasProperties && additionalProperties && additionalProperties !== false) {
    const valueSchema =
      additionalProperties === true ? "z.unknown()" : renderZodSchema(additionalProperties);
    code = `z.record(z.string(), ${valueSchema})`;
  } else if (additionalProperties && additionalProperties !== false) {
    const catchallSchema =
      additionalProperties === true ? "z.unknown()" : renderZodSchema(additionalProperties);
    code = `${code}.catchall(${catchallSchema})`;
  } else if (additionalProperties === false) {
    code = `${code}.strict()`;
  } else if (!hasProperties) {
    code = `${code}.catchall(z.unknown())`;
  }

  return applyDescription(code, schema);
}

function renderArraySchema(schema) {
  const itemSchema = renderZodSchema(schema.items ?? {});
  let code = `z.array(${itemSchema})`;

  if (typeof schema.minItems === "number") {
    code = `${code}.min(${schema.minItems})`;
  }

  if (typeof schema.maxItems === "number") {
    code = `${code}.max(${schema.maxItems})`;
  }

  return applyDescription(code, schema);
}

function renderZodSchema(schema) {
  const normalized = normalizeSchema(schema);
  if (!normalized || typeof normalized !== "object") {
    return "z.unknown()";
  }

  if (normalized.const !== undefined) {
    return applyDescription(`z.literal(${literal(normalized.const)})`, normalized);
  }

  if (Array.isArray(normalized.enum) && normalized.enum.length > 0) {
    if (normalized.enum.every((value) => typeof value === "string")) {
      return applyDescription(
        `z.enum([${normalized.enum.map((value) => literal(value)).join(", ")}])`,
        normalized,
      );
    }

    return applyDescription(
      renderUnion(normalized.enum.map((value) => ({ const: value }))),
      normalized,
    );
  }

  if (Array.isArray(normalized.oneOf) && normalized.oneOf.length > 0) {
    const nullable = normalized.oneOf.some((option) => option?.type === "null");
    const nonNull = normalized.oneOf.filter((option) => option?.type !== "null");
    let code = renderUnion(nonNull.length === 0 ? [{ type: "null" }] : nonNull);
    if (nullable && nonNull.length > 0) {
      code = `${code}.nullable()`;
    }
    return applyDescription(code, normalized);
  }

  if (Array.isArray(normalized.anyOf) && normalized.anyOf.length > 0) {
    return applyDescription(renderUnion(normalized.anyOf), normalized);
  }

  if (normalized.type === "object" || normalized.properties || normalized.additionalProperties) {
    return renderObjectSchema(normalized);
  }

  if (normalized.type === "array") {
    return renderArraySchema(normalized);
  }

  if (normalized.type === "string") {
    return applyDescription("z.string()", normalized);
  }

  if (normalized.type === "integer" || normalized.type === "number") {
    return applyDescription("z.number()", normalized);
  }

  if (normalized.type === "boolean") {
    return applyDescription("z.boolean()", normalized);
  }

  if (normalized.type === "null") {
    return "z.null()";
  }

  return "z.unknown()";
}

function getOperations(openapi) {
  const operations = [];

  for (const [pathname, pathItem] of Object.entries(openapi.paths ?? {})) {
    for (const method of SUPPORTED_METHODS) {
      const operation = pathItem[method];
      if (!operation) {
        continue;
      }

      operations.push({
        method,
        operation,
        pathname,
      });
    }
  }

  return operations;
}

const openapi = readJson(openapiPath);
const overlay = readJson(overlayPath);
const dereferenced = await $RefParser.dereference(cloneJson(openapi));
const operations = getOperations(dereferenced);
const operationIds = new Set(operations.map(({ operation }) => operation.operationId).filter(Boolean));

for (const [operationId] of Object.entries(overlay)) {
  if (!operationIds.has(operationId)) {
    throw new Error(`Overlay references unknown operationId ${operationId}`);
  }
}

const generatedEntries = [];
const schemaDeclarations = [];

for (const { pathname, method, operation } of operations) {
  if (!operation.operationId) {
    throw new Error(`Missing operationId for ${method.toUpperCase()} ${pathname}`);
  }

  const overlayEntry = overlay[operation.operationId];
  if (!overlayEntry?.enabled) {
    continue;
  }

  const toolName = overlayEntry.toolName ?? camelToSnake(operation.operationId);
  const route = deriveRouteKind(pathname);
  const inputSchema = buildToolInputSchema(operation, overlayEntry);
  const usageHint = buildUsageHint(inputSchema);
  const schemaName = `${operation.operationId}InputSchema`;
  const schemaCode = renderZodSchema(inputSchema);

  schemaDeclarations.push(`export const ${schemaName} = ${schemaCode};`);

  const descriptionParts = [operation.summary, operation.description, usageHint].filter(Boolean);

  generatedEntries.push({
    description: descriptionParts.join("\n\n"),
    injectBodyConstants: overlayEntry.injectBodyConstants ?? {},
    injectBodyFromAuth: overlayEntry.injectBodyFromAuth ?? [],
    method: upperMethod(method),
    operationId: operation.operationId,
    pathTemplate: pathname,
    readOnly: overlayEntry.readOnly ?? false,
    route,
    schemaName,
    toolName,
  });
}

const output = `// This file is auto-generated by scripts/generate-mcp-registry.mjs
import { z } from "zod";

export type RouteKind = "desktop" | "touring";

export interface GeneratedMcpOperation {
  operationId: string;
  toolName: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  pathTemplate: string;
  route: RouteKind;
  description: string;
  readOnly: boolean;
  injectBodyFromAuth: string[];
  injectBodyConstants: Record<string, string | number | boolean | null>;
  inputSchema: z.ZodTypeAny;
}

${schemaDeclarations.join("\n\n")}

export const generatedOperations: GeneratedMcpOperation[] = [
${generatedEntries
  .map(
    (entry) => `  {
    operationId: ${literal(entry.operationId)},
    toolName: ${literal(entry.toolName)},
    method: ${literal(entry.method)},
    pathTemplate: ${literal(entry.pathTemplate)},
    route: ${literal(entry.route)},
    description: ${literal(entry.description)},
    readOnly: ${literal(entry.readOnly)},
    injectBodyFromAuth: ${literal(entry.injectBodyFromAuth)},
    injectBodyConstants: ${literal(entry.injectBodyConstants)},
    inputSchema: ${entry.schemaName},
  }`,
  )
  .join(",\n")}
];
`;

writeFileSync(outputPath, output);
console.log(`Wrote ${outputPath}`);
