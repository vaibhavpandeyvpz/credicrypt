import { providerValidator } from "./names.js";
import {
  DescribeParametersCommand,
  DeleteParameterCommand,
  GetParameterCommand,
  PutParameterCommand,
  type SSMClient,
} from "@aws-sdk/client-ssm";
import type { CredentialBackend } from "./index.js";

export function awsSsm(client: SSMClient, keyId?: string): CredentialBackend {
  return {
    separator: "/",
    root: "/",
    validate: providerValidator(
      "SSM",
      /^(?!\/(?:aws|ssm))[a-zA-Z0-9_./-]+$/i,
      1011,
    ),
    async *list(prefix) {
      let NextToken: string | undefined;
      do {
        const page = await client.send(
          new DescribeParametersCommand({
            ParameterFilters: [
              { Key: "Name", Option: "BeginsWith", Values: [prefix] },
            ],
            NextToken,
          }),
        );
        for (const param of page.Parameters ?? [])
          if (param.Name && param.Type === "SecureString") yield param.Name;
        NextToken = page.NextToken;
      } while (NextToken);
    },

    async get(Name) {
      try {
        const { Parameter } = await client.send(
          new GetParameterCommand({ Name, WithDecryption: true }),
        );
        if (Parameter?.Type !== "SecureString" || Parameter.Value === undefined)
          throw new Error("Expected a SecureString parameter with a value");
        return Parameter.Value;
      } catch (error) {
        if (error instanceof Error && error.name === "ParameterNotFound")
          return null;
        throw error;
      }
    },
    async set(Name, Value) {
      await client.send(
        new PutParameterCommand({
          Name,
          Value,
          Type: "SecureString",
          Overwrite: true,
          KeyId: keyId,
        }),
      );
    },
    async remove(Name) {
      try {
        await client.send(new DeleteParameterCommand({ Name }));
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === "ParameterNotFound")
          return false;
        throw error;
      }
    },
  };
}
