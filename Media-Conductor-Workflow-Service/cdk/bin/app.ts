#!/usr/bin/env node
/**
 * CDK App Entry Point
 * Media Conductor Workflow Service Infrastructure
 */

import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { MediaConductorWorkflowStack } from '../lib/media-conductor-workflow-stack';

const app = new cdk.App();

// Get environment configuration
const account = app.node.tryGetContext('account') || process.env.CDK_DEFAULT_ACCOUNT || process.env.AWS_ACCOUNT_ID;
const region = app.node.tryGetContext('region') || process.env.CDK_DEFAULT_REGION || process.env.AWS_REGION || 'us-east-1';

if (!account) {
  throw new Error('AWS account must be specified via context, CDK_DEFAULT_ACCOUNT, or AWS_ACCOUNT_ID environment variable');
}

// Environment-specific configuration
const environment = app.node.tryGetContext('environment') || 'dev';
const stackName = `MediaConductorWorkflow-${environment}`;

new MediaConductorWorkflowStack(app, stackName, {
  env: {
    account,
    region
  },
  environment,
  description: 'Enterprise media processing orchestration system using Netflix Conductor and AWS services',
  tags: {
    Project: 'Media-Conductor-Workflow-Service',
    Environment: environment,
    CostCenter: 'Media-Processing',
    Compliance: 'SOC2-Type2'
  }
});