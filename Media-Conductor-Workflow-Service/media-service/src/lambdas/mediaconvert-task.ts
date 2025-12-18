/**
 * MediaConvert Task Lambda
 * Creates and submits MediaConvert jobs for transcoding
 */

import { APIGatewayProxyEvent, APIGatewayProxyHandler, Context } from 'aws-lambda';
import { CreateJobCommand } from '@aws-sdk/client-mediaconvert';
import { CopyObjectCommand } from '@aws-sdk/client-s3';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { MediaInfo, MediaFile } from '../types/workflow';
import { mediaConvertClient, dynamoClient, s3Client } from '../utils/aws-clients';
import { createSuccessResponse, createErrorResponse } from '../utils/response-helper';
import { createJobSettings } from '../utils/mediaconvert-settings';
import { sanitizeForLogging, safeJsonParse, validateMediaFile } from '../utils/security';

const WORKFLOW_TABLE = process.env.WORKFLOW_TABLE!;
const MEDIACONVERT_ROLE = process.env.MEDIACONVERT_ROLE!;
const MEDIACONVERT_QUEUE = process.env.MEDIACONVERT_QUEUE;

export const handler: APIGatewayProxyHandler = async (event: APIGatewayProxyEvent, context: Context) => {
  console.log('MediaConvert Task triggered for path:', sanitizeForLogging(event.path));

  try {
    // Parse input from Conductor
    const input = safeJsonParse(event.body || '{}');
    if (!input) {
      return createErrorResponse(400, 'Invalid JSON in request body');
    }
    
    const { workflowId, mediaFile, mediaInfo, outputBucket, outputPrefix } = input as any;

    if (!workflowId || !mediaFile || !outputBucket) {
      console.error('Missing parameters:', sanitizeForLogging({ 
        workflowId: !!workflowId, 
        mediaFile: !!mediaFile, 
        outputBucket: !!outputBucket 
      }));
      return createErrorResponse(400, 'Missing required parameters');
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
      console.error('MediaFile validation failed:', sanitizeForLogging(mediaFile));
      return createErrorResponse(400, 'Invalid mediaFile structure');
    }

    // Create MediaConvert job settings with proxies prefix
    const proxiesPrefix = outputPrefix ? `${outputPrefix}proxies/` : 'proxies/';
    const defaultMediaInfo: MediaInfo = mediaInfo || { type: 'video', duration: 0, codec: 'unknown', bitrate: 0 };
    const jobSettings = createJobSettings(
      validatedMediaFile,
      defaultMediaInfo,
      outputBucket,
      proxiesPrefix
    );

    // Submit MediaConvert job
    console.log('Submitting MediaConvert job with settings:', JSON.stringify(jobSettings, null, 2));
    
    const jobResponse = await mediaConvertClient.send(new CreateJobCommand({
      Role: MEDIACONVERT_ROLE,
      Settings: jobSettings,
      Queue: MEDIACONVERT_QUEUE,
      UserMetadata: {
        workflowId,
        originalFile: `${validatedMediaFile.bucket}/${validatedMediaFile.key}`,
        mediaType: defaultMediaInfo.type
      }
    }));

    const jobId = jobResponse.Job?.Id;
    if (!jobId) {
      throw new Error('MediaConvert job creation failed - no job ID returned');
    }

    console.log('MediaConvert job created:', sanitizeForLogging(jobId));

    // Copy original file to output bucket with originals prefix
    const originalsPrefix = outputPrefix ? `${outputPrefix}originals/` : 'originals/';
    const originalFileName = validatedMediaFile.key.split('/').pop();
    const outputKey = `${originalsPrefix}${originalFileName}`;
    
    console.log(`Copying original file from s3://${validatedMediaFile.bucket}/${validatedMediaFile.key} to s3://${outputBucket}/${outputKey}`);
    
    await s3Client.send(new CopyObjectCommand({
      CopySource: `${validatedMediaFile.bucket}/${validatedMediaFile.key}`,
      Bucket: outputBucket,
      Key: outputKey
    }));

    // Update DynamoDB record with job ID and file locations
    await updateWorkflowRecord(workflowId, jobId, `s3://${outputBucket}/${outputKey}`);

    return createSuccessResponse({
      outputData: {
        jobId,
        jobArn: jobResponse.Job?.Arn,
        status: jobResponse.Job?.Status,
        proxiesLocation: `s3://${outputBucket}/${proxiesPrefix}`,
        originalLocation: `s3://${outputBucket}/${outputKey}`,
        proxyGenerated: true,
        assetType: defaultMediaInfo.type || 'unknown'
      },
      status: 'COMPLETED'
    });

  } catch (error) {
    console.error('MediaConvert job creation failed:', sanitizeForLogging(error));

    return createErrorResponse(500, `MediaConvert job creation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
};



async function updateWorkflowRecord(workflowId: string, jobId: string, originalLocation?: string): Promise<void> {
  try {
    const updateExpression = originalLocation 
      ? 'SET jobId = :jobId, originalLocation = :originalLocation, updatedAt = :updatedAt'
      : 'SET jobId = :jobId, updatedAt = :updatedAt';
    
    const expressionAttributeValues: any = {
      ':jobId': jobId,
      ':updatedAt': new Date().toISOString()
    };
    
    if (originalLocation) {
      expressionAttributeValues[':originalLocation'] = originalLocation;
    }
    
    await dynamoClient.send(new UpdateCommand({
      TableName: WORKFLOW_TABLE,
      Key: { workflowId },
      UpdateExpression: updateExpression,
      ExpressionAttributeValues: expressionAttributeValues
    }));
  } catch (error) {
    console.error('Failed to update workflow record:', sanitizeForLogging(error));
    throw error;
  }
}