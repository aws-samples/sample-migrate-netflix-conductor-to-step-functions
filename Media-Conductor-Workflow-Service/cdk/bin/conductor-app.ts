#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { ConductorAwsStack } from '../lib/conductor-aws-stack';

const app = new cdk.App();

new ConductorAwsStack(app, 'ConductorAws-dev', {
  environment: 'dev',
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION || 'us-east-1'
  }
});