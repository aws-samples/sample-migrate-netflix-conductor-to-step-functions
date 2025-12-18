/**
 * Workflow Completion Lambda
 * Handles workflow completion and cleanup tasks
 */

import { APIGatewayProxyEvent, APIGatewayProxyHandler, Context } from 'aws-lambda';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { dynamoClient, eventBridgeClient } from '../utils/aws-clients';
import { createSuccessResponse, createErrorResponse } from '../utils/response-helper';
import { WorkflowUpdates, EventData } from '../types/workflow';
import { sanitizeForLogging, safeJsonParse } from '../utils/security';

const WORKFLOW_TABLE = process.env.WORKFLOW_TABLE!;
const EVENT_BUS_NAME = process.env.EVENT_BUS_NAME || 'default';

export const handler: APIGatewayProxyHandler = async (event: APIGatewayProxyEvent, context: Context) => {
  console.log('Workflow Completion Task triggered for path:', sanitizeForLogging(event.path));

  try {
    // Parse input from Conductor
    const input = safeJsonParse(event.body || '{}');
    if (!input) {
      return createErrorResponse(400, 'Invalid JSON in request body');
    }
    
    const { workflowId, status, mediaInfo, jobId, outputLocation, processingTime } = input as any;

    if (!workflowId) {
      console.error('Missing workflowId parameter');
      return createErrorResponse(400, 'Missing required parameter: workflowId');
    }

    // Update workflow record with completion status
    await updateWorkflowRecord(workflowId, {
      status: status || 'COMPLETED',
      mediaInfo,
      jobId,
      outputLocation,
      processingTime,
      completedAt: new Date().toISOString()
    });

    // Publish completion event
    await publishCompletionEvent({
      workflowId,
      status: status || 'COMPLETED',
      mediaInfo,
      jobId,
      outputLocation,
      processingTime
    });

    return createSuccessResponse({
      workflowId,
      completionStatus: status || 'COMPLETED',
      completedAt: new Date().toISOString(),
      outputLocation,
      processingTime
    });

  } catch (error) {
    console.error('Workflow completion failed:', sanitizeForLogging(error));

    return createErrorResponse(500, `Workflow completion failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
};

async function updateWorkflowRecord(workflowId: string, updates: WorkflowUpdates): Promise<void> {
  try {
    const updateExpression = [];
    const expressionAttributeValues: Record<string, any> = {};
    const expressionAttributeNames: Record<string, string> = {};

    // Build dynamic update expression
    Object.keys(updates).forEach(key => {
      if (updates[key as keyof WorkflowUpdates] !== undefined) {
        updateExpression.push(`#${key} = :${key}`);
        expressionAttributeNames[`#${key}`] = key;
        expressionAttributeValues[`:${key}`] = updates[key as keyof WorkflowUpdates];
      }
    });

    // Always update the updatedAt timestamp
    updateExpression.push('#updatedAt = :updatedAt');
    expressionAttributeNames['#updatedAt'] = 'updatedAt';
    expressionAttributeValues[':updatedAt'] = new Date().toISOString();

    await dynamoClient.send(new UpdateCommand({
      TableName: WORKFLOW_TABLE,
      Key: { workflowId },
      UpdateExpression: `SET ${updateExpression.join(', ')}`,
      ExpressionAttributeNames: expressionAttributeNames,
      ExpressionAttributeValues: expressionAttributeValues
    }));
  } catch (error) {
    console.error('Failed to update workflow record:', sanitizeForLogging(error));
    throw error;
  }
}

async function publishCompletionEvent(eventData: EventData): Promise<void> {
  try {
    const event = {
      Source: 'media-conductor-workflow',
      DetailType: 'Workflow Completed',
      Detail: JSON.stringify({
        workflowId: eventData.workflowId,
        status: eventData.status,
        mediaInfo: eventData.mediaInfo,
        jobId: eventData.jobId,
        outputLocation: eventData.outputLocation,
        processingTime: eventData.processingTime,
        timestamp: new Date().toISOString()
      }),
      EventBusName: EVENT_BUS_NAME
    };

    await eventBridgeClient.send(new PutEventsCommand({
      Entries: [event]
    }));

    console.log('Published workflow completion event for:', sanitizeForLogging(eventData.workflowId));
  } catch (error) {
    console.error('Failed to publish completion event:', sanitizeForLogging(error));
    throw error;
  }
}