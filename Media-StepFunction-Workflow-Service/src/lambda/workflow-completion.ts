import { Handler } from 'aws-lambda';
import { MediaConvertClient, GetJobCommand } from '@aws-sdk/client-mediaconvert';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';

const dynamoClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const eventBridgeClient = new EventBridgeClient({});

enum JobStatus {
  ERROR = 'ERROR',
  CANCELED = 'CANCELED',
  COMPLETE = 'COMPLETE'
}

enum WorkflowStatus {
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED'
}

interface WorkflowCompletionInput {
  workflowId: string;
  inputBucket: string;
  inputKey: string;
  mediaConvertJobId: string;
  mediaInfo: any;
}

export const handler: Handler<WorkflowCompletionInput> = async (event) => {
  console.log('Completing workflow:', { workflowId: event.workflowId, jobId: event.mediaConvertJobId });

  const { workflowId, mediaConvertJobId } = event;

  try {
    // Use regional MediaConvert endpoint
    const mediaConvertClient = new MediaConvertClient({ region: process.env.AWS_REGION });

    // Check job status
    const jobResponse = await mediaConvertClient.send(new GetJobCommand({
      Id: mediaConvertJobId,
    }));

    const jobStatus = jobResponse.Job?.Status;
    const outputDetails = jobResponse.Job?.OutputGroupDetails || null;

    let finalStatus = WorkflowStatus.COMPLETED;
    let errorMessage;

    if (jobStatus === JobStatus.ERROR || jobStatus === JobStatus.CANCELED) {
      finalStatus = WorkflowStatus.FAILED;
      errorMessage = jobResponse.Job?.ErrorMessage || 'MediaConvert job failed';
    }

    // Update workflow state
    const updateExpression = 'SET #status = :status, mediaConvertStatus = :jobStatus, completedAt = :completedAt' +
      (outputDetails ? ', outputDetails = :outputDetails' : '') +
      (errorMessage ? ', errorMessage = :errorMessage' : '');
    
    const expressionAttributeValues: any = {
      ':status': finalStatus,
      ':jobStatus': jobStatus,
      ':completedAt': new Date().toISOString(),
    };
    
    if (outputDetails) {
      expressionAttributeValues[':outputDetails'] = outputDetails;
    }
    
    if (errorMessage) {
      expressionAttributeValues[':errorMessage'] = errorMessage;
    }

    await dynamoClient.send(new UpdateCommand({
      TableName: process.env.WORKFLOW_TABLE ?? (() => { throw new Error('WORKFLOW_TABLE not set'); })(),
      Key: {
        workflowId,
        timestamp: Date.now(),
      },
      UpdateExpression: updateExpression,
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: expressionAttributeValues,
    }));

    // Publish completion event to EventBridge
    await eventBridgeClient.send(new PutEventsCommand({
      Entries: [{
        Source: 'media.processing',
        DetailType: finalStatus === WorkflowStatus.COMPLETED ? 'Workflow Completed' : 'Workflow Failed',
        Detail: JSON.stringify({
          workflowId,
          status: finalStatus,
          mediaConvertJobId,
          outputDetails,
          ...(errorMessage && { errorMessage }),
        }),
        EventBusName: process.env.EVENT_BUS_NAME,
      }],
    }));

    console.log(`Workflow ${workflowId} ${finalStatus.toLowerCase()}`);

    return {
      ...event,
      status: finalStatus,
      mediaConvertStatus: jobStatus,
      outputDetails,
      ...(errorMessage && { errorMessage }),
    };
  } catch (error) {
    console.error('Error completing workflow:', error);
    
    await dynamoClient.send(new UpdateCommand({
      TableName: process.env.WORKFLOW_TABLE ?? (() => { throw new Error('WORKFLOW_TABLE not set'); })(),
      Key: {
        workflowId,
        timestamp: Date.now(),
      },
      UpdateExpression: 'SET #status = :status, errorMessage = :error, updatedAt = :updatedAt',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': WorkflowStatus.FAILED,
        ':error': error instanceof Error ? error.message : 'Unknown error',
        ':updatedAt': new Date().toISOString(),
      },
    }));

    throw error;
  }
};
