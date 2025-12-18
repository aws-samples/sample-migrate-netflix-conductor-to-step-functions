/**
 * Media Info Task Lambda
 * Extracts media information for Conductor workflow
 */

import { APIGatewayProxyEvent, APIGatewayProxyHandler, Context } from 'aws-lambda';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { MediaInfoExtractor } from '../utils/media-info';
import { MediaFile, MediaInfo } from '../types/workflow';
import { dynamoClient } from '../utils/aws-clients';
import { createSuccessResponse, createErrorResponse } from '../utils/response-helper';
import { sanitizeForLogging, safeJsonParse, validateMediaFile } from '../utils/security';
const WORKFLOW_TABLE = process.env.WORKFLOW_TABLE!;

export const handler: APIGatewayProxyHandler = async (event: APIGatewayProxyEvent, context: Context) => {
  console.log('Media Info Task triggered for path:', sanitizeForLogging(event.path));

  try {
    // Parse input from Conductor
    const input = safeJsonParse(event.body || '{}');
    if (!input) {
      return createErrorResponse(400, 'Invalid JSON in request body');
    }
    
    const { workflowId, mediaFile } = input as any;

    if (!workflowId || !mediaFile) {
      console.error('Missing parameters:', sanitizeForLogging({ workflowId: !!workflowId, mediaFile: !!mediaFile }));
      return createErrorResponse(400, 'Missing required parameters: workflowId or mediaFile');
    }
    
    // Parse S3 URI if string
    let parsedMediaFile: MediaFile;
    if (typeof mediaFile === 'string') {
      const match = mediaFile.match(/^s3:\/\/([^\/]+)\/(.+)$/);
      if (!match) {
        return createErrorResponse(400, 'Invalid S3 URI format');
      }
      parsedMediaFile = { bucket: match[1], key: match[2], size: 0, contentType: 'application/octet-stream', etag: '', lastModified: new Date().toISOString() };
    } else {
      parsedMediaFile = mediaFile;
    }
    
    const validatedMediaFile = validateMediaFile(parsedMediaFile);
    if (!validatedMediaFile) {
      return createErrorResponse(400, 'Invalid mediaFile structure');
    }

    // Extract media information
    const mediaInfo: MediaInfo = await MediaInfoExtractor.extractMediaInfo(validatedMediaFile);

    // Update DynamoDB record with media info
    await updateWorkflowRecord(workflowId, mediaInfo);

    // Determine asset type for Conductor workflow
    const assetType = determineAssetType(mediaInfo);
    
    return createSuccessResponse({
      mediaInfo,
      assetType,
      mediaType: mediaInfo.type,
      isSupported: MediaInfoExtractor.isSupportedMediaFile(validatedMediaFile),
      recommendedPreset: mediaInfo.type !== 'unknown' 
        ? MediaInfoExtractor.getRecommendedPreset(mediaInfo)
        : null,
      status: 'COMPLETED'
    });

  } catch (error) {
    console.error('Media info extraction failed:', sanitizeForLogging(error));

    return createErrorResponse(500, `Media info extraction failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
};

function determineAssetType(mediaInfo: MediaInfo): string {
  // Stage 1: Determine media asset type for Conductor workflow
  const type = mediaInfo.type;
  if (type === 'video') return 'video';
  if (type === 'audio') return 'audio';
  return 'unknown';
}

async function updateWorkflowRecord(workflowId: string, mediaInfo: MediaInfo): Promise<void> {
  try {
    await dynamoClient.send(new UpdateCommand({
      TableName: WORKFLOW_TABLE,
      Key: { workflowId },
      UpdateExpression: 'SET mediaInfo = :mediaInfo, updatedAt = :updatedAt',
      ExpressionAttributeValues: {
        ':mediaInfo': mediaInfo,
        ':updatedAt': new Date().toISOString()
      }
    }));
  } catch (error) {
    console.error('Failed to update workflow record:', sanitizeForLogging(error));
    throw error;
  }
}