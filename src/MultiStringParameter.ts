// SPDX-FileCopyrightText: 2026 DB Systel GmbH
//
// SPDX-License-Identifier: Apache-2.0

import { IKey } from 'aws-cdk-lib/aws-kms';
import { ParameterTier, StringParameter } from 'aws-cdk-lib/aws-ssm';
import { ResourceEnvironment, Stack } from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { SopsCommonParameterProps } from './SopsStringParameter';
import { ResourceType, SopsSync, SopsSyncOptions } from './SopsSync';
import {
  flattenStructuredFile,
  inferStructuredFileFormat,
} from './structuredData';

export interface MultiStringParameterProps extends SopsCommonParameterProps {
  /**
   * The separator used to separate keys
   *
   * @default - '/'
   */
  readonly keySeparator?: string;
  /**
   * The prefix used for all parameters
   *
   * @default - '/'
   */
  readonly keyPrefix?: string;
}

export class MultiStringParameter extends Construct {
  readonly sync: SopsSync;
  readonly encryptionKey: IKey;
  readonly stack: Stack;
  readonly env: ResourceEnvironment;
  readonly keyPrefix: string;
  readonly keySeparator: string;

  constructor(scope: Construct, id: string, props: MultiStringParameterProps) {
    super(scope, id);

    this.encryptionKey = props.encryptionKey;
    this.stack = Stack.of(scope);
    this.env = {
      account: this.stack.account,
      region: this.stack.region,
    };
    this.keyPrefix = props.keyPrefix ?? '/';
    this.keySeparator = props.keySeparator ?? '/';

    const parameters: StringParameter[] = [];
    const keys = this.parseFile(props.sopsFilePath!, this.keySeparator)
      .filter((key) => !key.startsWith('sops'))
      .map((value) => {
        // As we flatten array to [number] path notations, we have to fix this for parameter store
        let fixedKey = value.replace(/\[/g, this.keySeparator);
        fixedKey = fixedKey.replace(/\]/g, this.keySeparator);
        if (fixedKey.endsWith(this.keySeparator)) {
          fixedKey = fixedKey.slice(0, -1);
        }
        // Collapse every doubled separator, like strings.ReplaceAll in the
        // sync lambda; otherwise the generated IAM policy names a different
        // parameter than the one the lambda writes.
        fixedKey = fixedKey
          .split(this.keySeparator + this.keySeparator)
          .join(this.keySeparator);

        // The secret name can contain ASCII letters, numbers, and the following characters: /_+=.@-
        const allowedChars = '/_+=.@-';
        for (let i = 0; i < fixedKey.length; i++) {
          const char = fixedKey[i];
          if (!(
            (char >= 'a' && char <= 'z') ||
            (char >= 'A' && char <= 'Z') ||
            (char >= '0' && char <= '9') ||
            allowedChars.includes(char)
          )) {
            fixedKey = fixedKey.slice(0, i) + '_' + fixedKey.slice(i + 1);
          }
        }
        return `${this.keyPrefix}${fixedKey}`;
      });

    keys.forEach((key) => {
      parameters.push(
        new StringParameter(this, 'Resource' + key, {
          parameterName: key,
          description: props.description,
          tier: ParameterTier.STANDARD,
          stringValue: ' ',
        }),
      );
    });

    this.sync = new SopsSync(this, 'SopsSync', {
      encryptionKey: this.encryptionKey,
      resourceType: ResourceType.PARAMETER_MULTI,
      flattenSeparator: this.keySeparator,
      parameterNames: keys,
      target: this.keyPrefix,
      syncTrigger: this.stack.toJsonString({
        description: props.description,
        tier: ParameterTier.STANDARD,
      }),
      ...(props as SopsSyncOptions),
    });

    parameters.forEach((parameter) => this.sync.node.addDependency(parameter));
  }

  private parseFile(sopsFilePath: string, keySeparator: string): string[] {
    const fileFormat = inferStructuredFileFormat(sopsFilePath);
    if (fileFormat === undefined) {
      throw new Error(
        `Unsupported sopsFileFormat for multiple parameters: ${sopsFilePath.split('.').pop()}`,
      );
    }

    return Object.keys(
      flattenStructuredFile(sopsFilePath, keySeparator, fileFormat),
    );
  }
}
