// @ts-types="@types/swagger-jsdoc"
import { join } from "node:path";
import swaggerJSDoc from "swagger-jsdoc";

const currentDir = import.meta.dirname ?? Deno.cwd();
const apiPath = join(currentDir, "index.ts").replaceAll("\\", "/");

console.log("Swagger sta cercando:", apiPath);

const options: swaggerJSDoc.Options = {
  failOnErrors: true, // forza l'errore in console se lo YAML o il parsing fallisce
  definition: {
    openapi: "3.0.0",
    info: {
      title: "Prometheus target manager",
      version: "0.0.0",
      description: "Descrizione dell'API",
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer"
        }
      },
      responses: {
        UnauthorizedError: {
          description: "Bearer richiesto, autenticazione fallita",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  message: { type: "string", example: "Unauthorized" },
                },
              },
            },
          },
        },
      },
    },
    security: [
      {
        bearerAuth: [],
      },
    ],
  },
  apis: [apiPath],
};

export const swaggerSpec = swaggerJSDoc(options);