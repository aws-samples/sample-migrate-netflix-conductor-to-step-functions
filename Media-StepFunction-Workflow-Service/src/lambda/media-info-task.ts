import { Handler } from 'aws-lambda';
import { S3Client, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const s3Client = new S3Client({});
const dynamoClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

interface MediaInfoInput {
  workflowId: string;
  inputBucket: string;
  inputKey: string;
}

interface MediaInfo {
  duration?: number;
  format: string;
  size: number;
  width?: number;
  height?: number;
  bitrate?: number;
}

export const handler: Handler<MediaInfoInput> = async (event) => {
  console.log('Extracting media info:', { workflowId: event.workflowId, format: event.inputKey?.split('.').pop() });

  const { workflowId, inputBucket, inputKey } = event;

  try {
    // Get object metadata
    const headResponse = await s3Client.send(new HeadObjectCommand({
      Bucket: inputBucket,
      Key: inputKey,
    }));

    // Extract basic media information
    const mediaInfo: MediaInfo = {
      format: getFileExtension(inputKey),
      size: headResponse.ContentLength || 0,
    };

    // For video files, we would typically use ffprobe or similar
    // For this example, we'll simulate mediainfo extraction
    if (isVideoFile(inputKey)) {
      mediaInfo.width = 1920;
      mediaInfo.height = 1080;
      mediaInfo.duration = 120; // 2 minutes
      mediaInfo.bitrate = 5000000; // 5 Mbps
    } else if (isAudioFile(inputKey)) {
      mediaInfo.duration = 180; // 3 minutes
      mediaInfo.bitrate = 320000; // 320 kbps
    }

    // Update workflow state
    await dynamoClient.send(new UpdateCommand({
      TableName: process.env.WORKFLOW_TABLE ?? (() => { throw new Error('WORKFLOW_TABLE not set'); })(),
      Key: {
        workflowId,
        timestamp: Date.now(),
      },
      UpdateExpression: 'SET #status = :status, mediaInfo = :mediaInfo, updatedAt = :updatedAt',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': 'MEDIA_INFO_EXTRACTED',
        ':mediaInfo': mediaInfo,
        ':updatedAt': new Date().toISOString(),
      },
    }));

    return {
      ...event,
      mediaInfo,
      status: 'MEDIA_INFO_EXTRACTED',
    };
  } catch (error) {
    console.error('Error extracting media info:', error);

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
        ':status': 'FAILED',
        ':error': error instanceof Error ? error.message : 'Unknown error',
        ':updatedAt': new Date().toISOString(),
      },
    }));

    throw error;
  }
};

function getFileExtension(filename: string): string {
  return filename.split('.').pop()?.toLowerCase() || '';
}

function isVideoFile(filename: string): boolean {
  const videoExtensions = ['mp4', 'avi', 'mov', 'mkv', 'wmv', 'flv', 'webm'];
  return videoExtensions.includes(getFileExtension(filename));
}

function isAudioFile(filename: string): boolean {
  const audioExtensions = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg'];
  return audioExtensions.includes(getFileExtension(filename));
}
