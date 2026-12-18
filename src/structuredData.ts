// SPDX-FileCopyrightText: 2026 DB Systel GmbH
//
// SPDX-License-Identifier: Apache-2.0

import * as fs from 'fs';
import * as YAML from 'yaml';

export interface JSONObject {
  [key: string]: unknown;
}

export type StructuredFileFormat = 'json' | 'yaml' | 'dotenv';

function flattenValue(
  value: unknown,
  key: string,
  result: JSONObject,
  keySeparator: string,
): void {
  if (Array.isArray(value)) {
    // Nested arrays are flattened element by element (`key[0][1]`), like the
    // sync lambda does at deploy time.
    value.forEach((item, index) => {
      flattenValue(item, `${key}[${index}]`, result, keySeparator);
    });
  } else if (value !== null && typeof value === 'object') {
    flattenJSON(value as JSONObject, key, result, keySeparator);
  } else {
    result[key] = value;
  }
}

function flattenJSON(
  data: JSONObject,
  parentKey: string = '',
  result: JSONObject = {},
  keySeparator = '',
): JSONObject {
  for (const key of Object.keys(data)) {
    const newKey = parentKey ? `${parentKey}${keySeparator}${key}` : key;
    flattenValue(data[key], newKey, result, keySeparator);
  }
  return result;
}

function ensureObject(data: unknown, filePath: string): JSONObject {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`Expected structured object content in ${filePath}`);
  }
  return data as JSONObject;
}

function parseDotenv(content: string): JSONObject {
  const result: JSONObject = {};

  for (const line of content.split('\n')) {
    if (line !== '' && !line.startsWith('#')) {
      const parts = line.split('=', 2);
      if (parts.length === 2) {
        const key = parts[0].trim();
        const value = parts[1].trim();
        result[key] = value;
      }
    }
  }

  return result;
}

export function inferStructuredFileFormat(
  sopsFilePath: string,
): StructuredFileFormat | undefined {
  const extension = sopsFilePath.split('.').pop();

  switch (extension) {
    case 'json':
      return 'json';
    case 'yaml':
    case 'yml':
      return 'yaml';
    case 'dotenv':
    case 'env':
      return 'dotenv';
    default:
      return undefined;
  }
}

export function parseStructuredFile(
  sopsFilePath: string,
  fileFormat?: StructuredFileFormat,
): JSONObject {
  const resolvedFormat = fileFormat ?? inferStructuredFileFormat(sopsFilePath);
  if (resolvedFormat === undefined) {
    throw new Error(
      `Unsupported structured file format for ${sopsFilePath}. Supported formats: json, yaml, dotenv`,
    );
  }

  const content = fs.readFileSync(sopsFilePath, 'utf-8');

  switch (resolvedFormat) {
    case 'json':
      return ensureObject(JSON.parse(content), sopsFilePath);
    case 'yaml':
      return ensureObject(YAML.parse(content), sopsFilePath);
    case 'dotenv':
      return parseDotenv(content);
  }
}

export function flattenStructuredFile(
  sopsFilePath: string,
  keySeparator: string,
  fileFormat?: StructuredFileFormat,
): JSONObject {
  return flattenJSON(
    parseStructuredFile(sopsFilePath, fileFormat),
    '',
    {},
    keySeparator,
  );
}

export function flattenStructuredFileToStringMap(
  sopsFilePath: string,
  keySeparator: string,
  fileFormat?: StructuredFileFormat,
): Record<string, string> {
  const flat = flattenStructuredFile(sopsFilePath, keySeparator, fileFormat);

  return Object.fromEntries(
    Object.entries(flat).map(([key, value]) => [
      key,
      value === null || value === undefined ? '' : String(value),
    ]),
  );
}
