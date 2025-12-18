#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { MediaProcessingStack } from './infrastructure/media-processing-stack';

const app = new cdk.App();

new MediaProcessingStack(app, 'MediaStepFunctionStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
