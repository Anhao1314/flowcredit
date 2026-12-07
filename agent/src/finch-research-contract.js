/** Finch research schemas describe the existing public research endpoint. */
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const inputSchema = JSON.parse(readFileSync(new URL("../contracts/finch-research-input.schema.json", import.meta.url), "utf8"));
const outputSchema = JSON.parse(readFileSync(new URL("../contracts/finch-research-output.schema.json", import.meta.url), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const input = ajv.compile(inputSchema);
const output = ajv.compile(outputSchema);

export function researchSchemas() { return { inputSchema, outputSchema }; }

export function validateFinchResearchInput(value) {
  const valid = input(value);
  return { valid, errors: structuredClone(input.errors ?? []) };
}

export function validateFinchResearchOutput(value) {
  const valid = output(value);
  return { valid, errors: structuredClone(output.errors ?? []) };
}
