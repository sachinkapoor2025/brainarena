import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { compileCondition } from "./conditions.js";
import type {
  DynamoPort,
  DynamoPut,
  DynamoQuery,
  DynamoQueryPage,
  DynamoTransact,
} from "./port.js";
import { mapSdkError } from "./sdk-error.js";

/**
 * One document client for one composition. Callers inject the port.
 * This function does not read credentials from source and does not retry.
 */
export function createAwsDynamoPort(region: string): DynamoPort {
  const document = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  return {
    async get(input) {
      const result = await send(() =>
        document.send(
          new GetCommand({
            TableName: input.tableName,
            Key: { pk: input.key.pk, sk: input.key.sk },
            ConsistentRead: true,
          }),
        ),
      );
      const item = result.Item;
      return isItem(item) ? item : null;
    },
    async put(input) {
      await send(() => document.send(new PutCommand(putCommand(input))));
    },
    async query(input) {
      const result = await send(() => document.send(new QueryCommand(queryCommand(input))));
      const items = (result.Items ?? []).filter(isItem);
      const last = result.LastEvaluatedKey;
      return {
        items,
        nextCursor:
          isItem(last) && typeof last.pk === "string" && typeof last.sk === "string"
            ? { pk: last.pk, sk: last.sk }
            : null,
      } satisfies DynamoQueryPage;
    },
    async transactWrite(input) {
      await send(() => document.send(new TransactWriteCommand(transactCommand(input))));
    },
  };
}

function putCommand(input: DynamoPut): ConstructorParameters<typeof PutCommand>[0] {
  const compiled = compileCondition(input.condition);
  return {
    TableName: input.tableName,
    Item: input.item,
    ...(compiled.expression === undefined
      ? {}
      : {
          ConditionExpression: compiled.expression,
          ...(Object.keys(compiled.names).length > 0
            ? { ExpressionAttributeNames: { ...compiled.names } }
            : {}),
          ...(Object.keys(compiled.values).length > 0
            ? { ExpressionAttributeValues: { ...compiled.values } }
            : {}),
        }),
  };
}

function queryCommand(input: DynamoQuery): ConstructorParameters<typeof QueryCommand>[0] {
  const names: Record<string, string> = { "#pk": "pk", "#sk": "sk" };
  const values: Record<string, string> = { ":pk": input.pk };
  let expression = "#pk = :pk";
  if (input.skPrefix !== null) {
    values[":sk"] = input.skPrefix;
    expression = "#pk = :pk AND begins_with(#sk, :sk)";
  }
  return {
    TableName: input.tableName,
    KeyConditionExpression: expression,
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
    Limit: input.limit,
    ConsistentRead: true,
    ScanIndexForward: true,
    ...(input.cursor === null
      ? {}
      : { ExclusiveStartKey: { pk: input.cursor.pk, sk: input.cursor.sk } }),
  };
}

function transactCommand(
  input: DynamoTransact,
): ConstructorParameters<typeof TransactWriteCommand>[0] {
  return {
    TransactItems: input.puts.map((put) => ({
      Put: putCommand({ ...put, tableName: input.tableName }),
    })),
  };
}

async function send<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw mapSdkError(error);
  }
}

function isItem(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
