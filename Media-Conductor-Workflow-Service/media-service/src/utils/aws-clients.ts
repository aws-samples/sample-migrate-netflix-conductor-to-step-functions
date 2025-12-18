/**
 * AWS Client Utilities
 * Centralized AWS client initialization
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { MediaConvertClient } from '@aws-sdk/client-mediaconvert';
import { EventBridgeClient } from '@aws-sdk/client-eventbridge';
import { SQSClient } from '@aws-sdk/client-sqs';
import { S3Client } from '@aws-sdk/client-s3';

const region = process.env.AWS_REGION || 'us-east-1';

if (!region) {
  throw new Error('Invalid AWS_REGION environment variable');
}

export const dynamoClient = DynamoDBDocumentClient.from(
  new DynamoDBClient({ region })
);

export const mediaConvertClient = new MediaConvertClient({ region });

export const eventBridgeClient = new EventBridgeClient({ region });

export const sqsClient = new SQSClient({ region });

export const s3Client = new S3Client({ region });
