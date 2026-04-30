/**
 * Ingest Listener Lambda
 * Processes S3 events from SQS and triggers Conductor workflows
 */

import { SQSEvent, SQSHandler, Context } from 'aws-lambda';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';

import { WorkflowInput, DynamoDBWorkflowRecord, TTL_SECONDS } from '../types/workflow';
import { dynamoClient } from '../utils/aws-clients';
import { sanitizeForLogging, safeJsonParse } from '../utils/security';

// Validate and sanitize environment variables
if (!process.env.CONDUCTOR_BASE_URL) {
  throw new Error('CONDUCTOR_BASE_URL environment variable is required');
}
if (!process.env.WORKFLOW_TABLE) {
  throw new Error('WORKFLOW_TABLE environment variable is required');
}
if (!process.env.OUTPUT_BUCKET) {
  throw new Error('OUTPUT_BUCKET environment variable is required');
}

// Validate Conductor URL format
const validateUrl = (url: string): string => {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Invalid protocol');
    }
    return url;
  } catch (error) {
    throw new Error(`Invalid CONDUCTOR_BASE_URL: ${url}`);
  }
};

if (!process.env.API_ENDPOINT) {
  throw new Error('API_ENDPOINT environment variable is required');
}

const CONDUCTOR_BASE_URL = validateUrl(process.env.CONDUCTOR_BASE_URL);
const WORKFLOW_TABLE = process.env.WORKFLOW_TABLE;
const OUTPUT_BUCKET = process.env.OUTPUT_BUCKET;
const API_ENDPOINT = process.env.API_ENDPOINT;

export const handler: SQSHandler = async (event: SQSEvent, context: Context) => {
  console.log(JSON.stringify({ message: 'Processing SQS messages', count: event.Records.length }));

  const results = await Promise.allSettled(
    event.Records.map(record => processMessage(record))
  );

  // Log any failures
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(JSON.stringify({ message: 'Failed to process message', index, error: sanitizeForLogging(result.reason) }));
    }
  });

  const fulfilled = results.filter(r => r.status === 'fulfilled').length;
  const failed = results.filter(r => r.status === 'rejected').length;
  console.log(JSON.stringify({ message: 'Processing complete', fulfilled, failed }));
};

async function processMessage(record: { messageId: string; body: string }): Promise<void> {
  try {
    console.log(JSON.stringify({ message: 'Processing SQS record', messageId: sanitizeForLogging(record.messageId) }));
    
    // Parse S3 event from SQS message
    const s3Event: any = safeJsonParse(record.body);
    if (!s3Event) {
      throw new Error('Invalid JSON in SQS message body');
    }
    
    // Extract S3 details from S3 notification
    const s3Record = s3Event.Records?.[0]?.s3;
    const bucketName = s3Record?.bucket?.name;
    const objectKey = s3Record?.object?.key;
    const objectSize = s3Record?.object?.size || 0;
    const objectEtag = s3Record?.object?.eTag;
    
    // Validate event
    if (!bucketName || !objectKey) {
      console.error(JSON.stringify({ message: 'Missing bucket or key in event', bucketName, objectKey }));
      throw new Error(`Invalid EventBridge S3 event structure: bucket=${bucketName}, key=${objectKey}`);
    }
    
    console.log(JSON.stringify({ message: 'Processing S3 object', s3Uri: sanitizeForLogging(`s3://${bucketName}/${objectKey}`) }));

    // Create workflow input
    const workflowId = uuidv4();
    const correlationId = `${bucketName}-${objectKey}-${Date.now()}`;

    const workflowInput: WorkflowInput = {
      workflowId,
      correlationId,
      mediaFile: {
        bucket: bucketName,
        key: decodeURIComponent(objectKey.replace(/\+/g, ' ')),
        size: objectSize,
        contentType: 'application/octet-stream',
        etag: objectEtag || 'unknown',
        lastModified: s3Event.Records?.[0]?.eventTime || new Date().toISOString()
      },
      requestedBy: 'system',
      priority: 'normal',
      outputBucket: OUTPUT_BUCKET,
      outputPrefix: `processed/${new Date().toISOString().split('T')[0]}/`
    };
    
    console.log(JSON.stringify({ message: 'Created workflow', workflowId: sanitizeForLogging(workflowInput.workflowId) }));

    // Store workflow record in DynamoDB
    await storeWorkflowRecord(workflowInput);
    
    // Trigger Conductor workflow
    await triggerConductorWorkflow(workflowInput);

    console.log(JSON.stringify({ message: 'Successfully triggered workflow', workflowId: sanitizeForLogging(workflowId) }));

  } catch (error) {
    console.error(JSON.stringify({ message: 'Error processing message', error: sanitizeForLogging(error) }));
    // Let Promise.allSettled handle the rejection
  }
}

async function storeWorkflowRecord(workflowInput: WorkflowInput): Promise<void> {
  try {
    const now = new Date().toISOString();
    const record: DynamoDBWorkflowRecord = {
      workflowId: workflowInput.workflowId,
      status: 'RUNNING',
      createdAt: now,
      updatedAt: now,
      mediaFile: workflowInput.mediaFile,
      ttl: Math.floor(Date.now() / 1000) + TTL_SECONDS
    };

    await dynamoClient.send(new PutCommand({
      TableName: WORKFLOW_TABLE,
      Item: record
    }));
  } catch (error) {
    console.error(JSON.stringify({ message: 'Failed to store workflow record', error: String(error) }));
    throw error;
  }
}

async function triggerConductorWorkflow(workflowInput: WorkflowInput): Promise<void> {
  console.log(JSON.stringify({ message: 'Starting Conductor workflow', workflowId: sanitizeForLogging(workflowInput.workflowId) }));
  
  try {
    const response = await axios.post(`${CONDUCTOR_BASE_URL}/api/workflow/ecs_worker_workflow`, {
      workflowId: workflowInput.workflowId,
      apiEndpoint: API_ENDPOINT,
      mediaFile: `s3://${workflowInput.mediaFile.bucket}/${workflowInput.mediaFile.key}`,
      outputBucket: workflowInput.outputBucket
    });
    
    console.log(JSON.stringify({ message: 'Conductor workflow started', data: sanitizeForLogging(response.data) }));
    
  } catch (error: any) {
    if (error.response?.status === 404) {
      console.log(JSON.stringify({ message: 'Workflow not registered, registering now' }));
      await registerWorkflow();
      const response = await axios.post(`${CONDUCTOR_BASE_URL}/api/workflow/ecs_worker_workflow`, {
        workflowId: workflowInput.workflowId,
        apiEndpoint: API_ENDPOINT,
        mediaFile: `s3://${workflowInput.mediaFile.bucket}/${workflowInput.mediaFile.key}`,
        outputBucket: workflowInput.outputBucket
      });
      console.log(JSON.stringify({ message: 'Conductor workflow started after registration', data: sanitizeForLogging(response.data) }));
    } else {
      console.error(JSON.stringify({ message: 'Failed to start Conductor workflow', error: sanitizeForLogging(error) }));
      throw error;
    }
  }
}

async function registerWorkflow(): Promise<void> {
  const workflow = require('../../conductor-workflow.json');
  await axios.post(`${CONDUCTOR_BASE_URL}/api/metadata/workflow`, workflow);
  console.log(JSON.stringify({ message: 'Workflow registered successfully' }));
}