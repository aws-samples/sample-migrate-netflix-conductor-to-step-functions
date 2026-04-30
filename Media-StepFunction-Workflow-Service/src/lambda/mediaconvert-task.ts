import { Handler } from 'aws-lambda';
import { MediaConvertClient, CreateJobCommand, DescribeEndpointsCommand } from '@aws-sdk/client-mediaconvert';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const dynamoClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

interface MediaConvertInput {
  workflowId: string;
  inputBucket: string;
  inputKey: string;
  mediaInfo: {
    format: string;
    size: number;
    width?: number;
    height?: number;
    duration?: number;
    bitrate?: number;
  };
}

export const handler: Handler<MediaConvertInput> = async (event) => {
  console.log('Creating MediaConvert job:', { workflowId: event.workflowId, format: event.mediaInfo?.format });

  const { workflowId, inputBucket, inputKey, mediaInfo } = event;

  try {
    // Get MediaConvert endpoint
    const endpointsResponse = await new MediaConvertClient({}).send(
      new DescribeEndpointsCommand({})
    );
    
    const endpoint = endpointsResponse.Endpoints?.[0]?.Url;
    if (!endpoint) {
      throw new Error('No MediaConvert endpoint available');
    }

    const mediaConvertClient = new MediaConvertClient({ endpoint });

    // Create job settings based on media type
    const jobSettings = createJobSettings(inputBucket, inputKey, mediaInfo);
    
    const createJobResponse = await mediaConvertClient.send(new CreateJobCommand({
      Role: process.env.MEDIACONVERT_ROLE_ARN ?? (() => { throw new Error('MEDIACONVERT_ROLE_ARN not set'); })(),
      Settings: jobSettings,
      Queue: 'Default',
      UserMetadata: {
        workflowId,
      },
    }));

    const jobId = createJobResponse.Job?.Id;
    if (!jobId) {
      throw new Error('Failed to create MediaConvert job');
    }

    // Update workflow state
    await dynamoClient.send(new UpdateCommand({
      TableName: process.env.WORKFLOW_TABLE!,
      Key: {
        workflowId,
        timestamp: Date.now(),
      },
      UpdateExpression: 'SET #status = :status, mediaConvertJobId = :jobId, updatedAt = :updatedAt',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': 'TRANSCODING_STARTED',
        ':jobId': jobId,
        ':updatedAt': new Date().toISOString(),
      },
    }));

    return {
      ...event,
      mediaConvertJobId: jobId,
      status: 'TRANSCODING_STARTED',
    };
  } catch (error) {
    console.error('Error creating MediaConvert job:', error);
    
    await dynamoClient.send(new UpdateCommand({
      TableName: process.env.WORKFLOW_TABLE!,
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

function createJobSettings(inputBucket: string, inputKey: string, mediaInfo: any) {
  // Sanitize input to prevent XSS
  const sanitizedInputKey = inputKey.replace(/[<>"'&]/g, '');
  const sanitizedInputBucket = inputBucket.replace(/[<>"'&]/g, '');
  
  const inputUri = `s3://${sanitizedInputBucket}/${sanitizedInputKey}`;
  const outputBucket = process.env.OUTPUT_BUCKET ?? (() => { throw new Error('OUTPUT_BUCKET not set'); })();
  const outputKeyPrefix = sanitizedInputKey.split('.')[0];

  const settings: any = {
    Inputs: [{
      FileInput: inputUri,
      AudioSelectors: {
        'Audio Selector 1': {
          DefaultSelection: 'DEFAULT',
        },
      },
      VideoSelector: {},
    }],
    OutputGroups: [],
  };

  // Add video output group if it's a video file
  if (mediaInfo.width && mediaInfo.height) {
    settings.OutputGroups.push({
      Name: 'File Group',
      OutputGroupSettings: {
        Type: 'FILE_GROUP_SETTINGS',
        FileGroupSettings: {
          Destination: `s3://${outputBucket}/${outputKeyPrefix}/`,
        },
      },
      Outputs: [{
        NameModifier: '_720p',
        VideoDescription: {
          Width: 1280,
          Height: 720,
          CodecSettings: {
            Codec: 'H_264',
            H264Settings: {
              MaxBitrate: 3000000,
              RateControlMode: 'QVBR',
              QvbrSettings: {
                QvbrQualityLevel: 7,
              },
            },
          },
        },
        AudioDescriptions: [{
          CodecSettings: {
            Codec: 'AAC',
            AacSettings: {
              Bitrate: 128000,
              CodingMode: 'CODING_MODE_2_0',
              SampleRate: 48000,
            },
          },
        }],
        ContainerSettings: {
          Container: 'MP4',
          Mp4Settings: {},
        },
      }],
    });
  }

  // Add audio-only output group if it's an audio file
  if (!mediaInfo.width && mediaInfo.duration) {
    settings.OutputGroups.push({
      Name: 'Audio File Group',
      OutputGroupSettings: {
        Type: 'FILE_GROUP_SETTINGS',
        FileGroupSettings: {
          Destination: `s3://${outputBucket}/${outputKeyPrefix}/`,
        },
      },
      Outputs: [{
        NameModifier: '_audio',
        AudioDescriptions: [{
          CodecSettings: {
            Codec: 'AAC',
            AacSettings: {
              Bitrate: 128000,
              CodingMode: 'CODING_MODE_2_0',
              SampleRate: 48000,
            },
          },
        }],
        ContainerSettings: {
          Container: 'MP4',
          Mp4Settings: {},
        },
      }],
    });
  }

  return settings;
}
