/**
 * ECS Task: MediaConvert Job Execution
 * Creates proxy files based on media asset type
 */

const { MediaConvertClient, CreateJobCommand, DescribeEndpointsCommand } = require('@aws-sdk/client-mediaconvert');
const { DynamoDBClient, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');

const dynamodb = new DynamoDBClient();

// Get MediaConvert endpoint
async function getMediaConvertEndpoint() {
  const client = new MediaConvertClient({ region: process.env.AWS_REGION || 'us-east-1' });
  const response = await client.send(new DescribeEndpointsCommand({}));
  return response.Endpoints[0].Url;
}

// Generate MediaConvert job settings based on media type
function generateJobSettings(bucket, key, outputBucket, mediaType, preset, outputExtension) {
  const outputKey = `proxies/${key.replace(/\.[^/.]+$/, '')}_proxy.${outputExtension}`;
  
  const baseSettings = {
    Role: process.env.MEDIACONVERT_ROLE,
    Settings: {
      Inputs: [{
        FileInput: `s3://${bucket}/${key}`,
        AudioSelectors: {
          'Audio Selector 1': {
            DefaultSelection: 'DEFAULT'
          }
        }
      }],
      OutputGroups: [{
        Name: 'File Group',
        OutputGroupSettings: {
          Type: 'FILE_GROUP_SETTINGS',
          FileGroupSettings: {
            Destination: `s3://${outputBucket}/`
          }
        },
        Outputs: [{
          NameModifier: '_proxy',
          Extension: outputExtension
        }]
      }]
    }
  };

  // Configure output based on media type
  if (mediaType === 'video') {
    baseSettings.Settings.OutputGroups[0].Outputs[0].VideoDescription = {
      CodecSettings: {
        Codec: 'H_264',
        H264Settings: {
          MaxBitrate: 6000000,
          RateControlMode: 'QVBR',
          QvbrSettings: { QvbrQualityLevel: 7 }
        }
      },
      Width: 1920,
      Height: 1080
    };
    
    baseSettings.Settings.OutputGroups[0].Outputs[0].AudioDescriptions = [{
      CodecSettings: {
        Codec: 'AAC',
        AacSettings: {
          Bitrate: 128000,
          CodingMode: 'CODING_MODE_2_0',
          SampleRate: 44100
        }
      }
    }];
  } else if (mediaType === 'audio') {
    baseSettings.Settings.OutputGroups[0].Outputs[0].AudioDescriptions = [{
      CodecSettings: {
        Codec: 'AAC',
        AacSettings: {
          Bitrate: 128000,
          CodingMode: 'CODING_MODE_2_0',
          SampleRate: 44100
        }
      }
    }];
  }

  return baseSettings;
}

async function main() {
  try {
    const workflowId = process.env.WORKFLOW_ID;
    const bucket = process.env.S3_BUCKET;
    const key = process.env.S3_KEY;
    const mediaType = process.env.MEDIA_TYPE;
    const outputBucket = process.env.OUTPUT_BUCKET;
    
    console.log(`Starting MediaConvert job for ${mediaType} file: ${bucket}/${key}`);
    
    // Get MediaConvert endpoint
    const endpoint = await getMediaConvertEndpoint();
    const mediaConvert = new MediaConvertClient({ 
      region: process.env.AWS_REGION || 'us-east-1',
      endpoint 
    });
    
    // Generate job settings
    const preset = mediaType === 'video' ? 
      'System-Generic_Hd_Mp4_Av1_Aac_16x9_1920x1080p_24Hz_6Mbps' :
      'System-Generic_Audio_AAC_128kbps_44100Hz_Stereo';
    const outputExtension = mediaType === 'video' ? 'mp4' : 'mp3';
    
    const jobSettings = generateJobSettings(bucket, key, outputBucket, mediaType, preset, outputExtension);
    
    // Create MediaConvert job
    const jobResponse = await mediaConvert.send(new CreateJobCommand(jobSettings));
    const jobId = jobResponse.Job.Id;
    
    console.log(`MediaConvert job created: ${jobId}`);
    
    // Update workflow in DynamoDB
    await dynamodb.send(new UpdateItemCommand({
      TableName: process.env.WORKFLOW_TABLE,
      Key: { workflowId: { S: workflowId } },
      UpdateExpression: 'SET #status = :status, mediaConvertJobId = :jobId, updatedAt = :updatedAt',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':status': { S: 'MEDIACONVERT_STARTED' },
        ':jobId': { S: jobId },
        ':updatedAt': { S: new Date().toISOString() }
      }
    }));
    
    console.log('MediaConvert task completed successfully');
    
    // Note: In a real implementation, you'd set up CloudWatch Events 
    // to monitor job completion and update the workflow status
    
  } catch (error) {
    console.error('MediaConvert task failed:', error);
    
    // Update workflow status to failed
    if (process.env.WORKFLOW_ID) {
      await dynamodb.send(new UpdateItemCommand({
        TableName: process.env.WORKFLOW_TABLE,
        Key: { workflowId: { S: process.env.WORKFLOW_ID } },
        UpdateExpression: 'SET #status = :status, errorMessage = :error',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':status': { S: 'FAILED' },
          ':error': { S: error.message }
        }
      }));
    }
    
    process.exit(1);
  }
}

// Run if this is the main module
if (require.main === module) {
  main();
}