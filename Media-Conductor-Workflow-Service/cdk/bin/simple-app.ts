#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { SimpleMediaConductorStack } from '../lib/simple-media-conductor-stack';

const app = new cdk.App();

new SimpleMediaConductorStack(app, 'SimpleMediaConductor-dev', {
  environment: 'dev',
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION || 'us-east-1'
  }
});