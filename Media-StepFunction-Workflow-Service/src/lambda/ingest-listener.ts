import { SQSEvent, SQSHandler } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { randomUUID } from 'crypto';

const dynamoClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const eventBridgeClient = new EventBridgeClient({});
const sfnClient = new SFNClient({});

export const handler: SQSHandler = async (event: SQSEvent) => {
  // Validate environment variables
  if (!process.env.WORKFLOW_TABLE || !process.env.EVENT_BUS_NAME || !process.env.STATE_MACHINE_ARN) {
    throw new Error('Missing required environment variables');
  }

  for (const record of event.Records) {
    try {
      // Parse EventBridge event from SQS message
      const eventBridgeEvent = JSON.parse(record.body);
      const s3Event = eventBridgeEvent.detail;
      
      // Validate required fields
      if (!s3Event?.bucket?.name || !s3Event?.object?.key) {
        console.error('Invalid S3 event structure:', s3Event);
        continue;
      }

      // Sanitize inputs to prevent XSS
      const bucket = s3Event.bucket.name.replace(/[<>"'&]/g, '');
      const key = s3Event.object.key.replace(/[<>"'&]/g, '');
      const workflowId = `workflow-${randomUUID()}`;

      // Store initial workflow state
      await dynamoClient.send(new PutCommand({
        TableName: process.env.WORKFLOW_TABLE,
        Item: {
          workflowId,
          timestamp: Date.now(),
          status: 'STARTED',
          inputBucket: bucket,
          inputKey: key,
          createdAt: new Date().toISOString(),
        },
      }));

      // Publish event to EventBridge
      await eventBridgeClient.send(new PutEventsCommand({
        Entries: [{
          Source: 'media.processing',
          DetailType: 'Workflow Started',
          Detail: JSON.stringify({
            workflowId,
            bucket,
            key,
          }),
          EventBusName: process.env.EVENT_BUS_NAME,
        }],
      }));

      // Start Step Function execution
      await sfnClient.send(new StartExecutionCommand({
        stateMachineArn: process.env.STATE_MACHINE_ARN,
        name: workflowId,
        input: JSON.stringify({
          workflowId,
          inputBucket: bucket,
          inputKey: key,
        }),
      }));

      console.log(`Started workflow ${workflowId} for ${bucket}/${key}`);
    } catch (error) {
      console.error('Error processing SQS message:', error);
      throw error;
    }
  }
};
