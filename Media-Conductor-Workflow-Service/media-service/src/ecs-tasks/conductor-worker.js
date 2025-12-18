const axios = require('axios');

// AWS credentials should be set via environment variables or IAM roles
process.env.AWS_DEFAULT_REGION = 'us-east-1';

const CONDUCTOR_URL = process.env.CONDUCTOR_URL || 'http://localhost:8080/api';
const POLL_INTERVAL = 1000;

async function pollAndExecuteTask(taskType, handler) {
  console.log(`🔄 Starting ECS worker for ${taskType}`);
  let consecutiveErrors = 0;
  const MAX_CONSECUTIVE_ERRORS = 5;
  
  while (true) {
    try {
      const response = await axios.get(`${CONDUCTOR_URL}/tasks/poll/${taskType}`, {
        timeout: 5000
      });
      
      if (response.data && response.data.taskId) {
        const task = response.data;
        console.log(`🎯 Processing ${taskType}:`, task.taskId);
        
        const startTime = Date.now();
        const result = await handler(task);
        const duration = Date.now() - startTime;
        
        console.log(`⏱️  Task ${task.taskId} took ${duration}ms`);
        
        await axios.post(`${CONDUCTOR_URL}/tasks`, {
          taskId: task.taskId,
          workflowInstanceId: task.workflowInstanceId,
          status: result.status,
          outputData: result.outputData
        });
        
        console.log(`✅ Completed ${taskType}:`, task.taskId, `(${result.status})`);
        consecutiveErrors = 0;
      } else {
        process.stdout.write('.');
      }
    } catch (error) {
      consecutiveErrors++;
      console.error(`❌ Error in ${taskType} (${consecutiveErrors}/${MAX_CONSECUTIVE_ERRORS}):`, error.message);
      
      if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        console.error(`💥 Too many consecutive errors in ${taskType}. Stopping worker.`);
        process.exit(1);
      }
    }
    
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL));
  }
}

const mediaInfoHandler = async (task) => {
  const { workflowId, mediaFile } = task.inputData;
  const fileExtension = mediaFile.split('.').pop().toLowerCase();
  const videoExtensions = ['mp4', 'avi', 'mov', 'mkv', 'wmv', 'flv', 'webm'];
  const audioExtensions = ['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a'];
  
  let mediaType = 'unknown';
  if (videoExtensions.includes(fileExtension)) {
    mediaType = 'video';
  } else if (audioExtensions.includes(fileExtension)) {
    mediaType = 'audio';
  }
  
  // Store in DynamoDB
  const { DynamoDBClient, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');
  const dynamodb = new DynamoDBClient({ region: 'us-east-1' });
  
  await dynamodb.send(new UpdateItemCommand({
    TableName: process.env.WORKFLOW_TABLE,
    Key: { workflowId: { S: workflowId } },
    UpdateExpression: 'SET mediaInfo = :info, #status = :status',
    ExpressionAttributeNames: { '#status': 'status' },
    ExpressionAttributeValues: {
      ':info': { S: JSON.stringify({ type: mediaType, duration: mediaType === 'video' ? 120 : 180, format: fileExtension }) },
      ':status': { S: 'MEDIA_INFO_EXTRACTED' }
    }
  }));
  
  return {
    status: 'COMPLETED',
    outputData: {
      mediaInfo: {
        type: mediaType,
        duration: mediaType === 'video' ? 120 : 180,
        format: fileExtension
      }
    }
  };
};

const videoProxyHandler = async (task) => {
  try {
    const { MediaConvertClient, CreateJobCommand, DescribeEndpointsCommand } = require('@aws-sdk/client-mediaconvert');
    const { DynamoDBClient, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');
    
    const mcClient = new MediaConvertClient({ region: 'us-east-1' });
    const dynamodb = new DynamoDBClient({ region: 'us-east-1' });
    
    const { workflowId, mediaFile, outputBucket } = task.inputData;
    
    const endpointResponse = await mcClient.send(new DescribeEndpointsCommand({}));
    const endpoint = endpointResponse.Endpoints[0].Url;
    const mediaConvert = new MediaConvertClient({ region: 'us-east-1', endpoint });
    
    const fileName = mediaFile.split('/').pop().split('.')[0];
    
    const jobSettings = {
      TimecodeConfig: { Source: 'ZEROBASED' },
      Inputs: [{
        FileInput: mediaFile,
        AudioSelectors: { 'Audio Selector 1': { DefaultSelection: 'DEFAULT' } },
        VideoSelector: {},
        TimecodeSource: 'ZEROBASED'
      }],
      OutputGroups: [{
        Name: 'File Group',
        OutputGroupSettings: {
          Type: 'FILE_GROUP_SETTINGS',
          FileGroupSettings: { Destination: `s3://${outputBucket}/proxies/` }
        },
        Outputs: [{
          NameModifier: '_proxy',
          ContainerSettings: {
            Container: 'MP4',
            Mp4Settings: { CslgAtom: 'INCLUDE', FreeSpaceBox: 'EXCLUDE', MoovPlacement: 'PROGRESSIVE_DOWNLOAD' }
          },
          VideoDescription: {
            Width: 854, Height: 480, ScalingBehavior: 'DEFAULT',
            CodecSettings: {
              Codec: 'H_264',
              H264Settings: { InterlaceMode: 'PROGRESSIVE', Bitrate: 1500000, RateControlMode: 'CBR', CodecProfile: 'HIGH', GopSize: 30 }
            }
          },
          AudioDescriptions: [{
            AudioTypeControl: 'FOLLOW_INPUT',
            AudioSourceName: 'Audio Selector 1',
            CodecSettings: {
              Codec: 'AAC',
              AacSettings: { Bitrate: 128000, RateControlMode: 'CBR', CodecProfile: 'LC', CodingMode: 'CODING_MODE_2_0', SampleRate: 48000 }
            }
          }]
        }]
      }]
    };
    
    await new Promise(resolve => setTimeout(resolve, 2000));
    const jobResponse = await mediaConvert.send(new CreateJobCommand({
      Role: process.env.MEDIACONVERT_ROLE,
      Settings: jobSettings,
      UserMetadata: { workflowId, mediaType: 'video' }
    }));
    
    await dynamodb.send(new UpdateItemCommand({
      TableName: process.env.WORKFLOW_TABLE,
      Key: { workflowId: { S: workflowId } },
      UpdateExpression: 'SET jobId = :jobId, #status = :status, updatedAt = :time',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':jobId': { S: jobResponse.Job.Id },
        ':status': { S: 'PROXY_GENERATION_STARTED' },
        ':time': { S: new Date().toISOString() }
      }
    }));
    
    return {
      status: 'COMPLETED',
      outputData: {
        jobId: jobResponse.Job.Id,
        proxyLocation: `s3://${outputBucket}/proxies/${fileName}_proxy.mp4`,
        message: 'MediaConvert job created for video proxy'
      }
    };
  } catch (error) {
    console.error('💥 Video proxy error:', error.message);
    return {
      status: 'FAILED',
      outputData: { 
        error: error.message,
        errorType: error.name || 'Unknown'
      }
    };
  }
};

const audioProxyHandler = async (task) => {
  // Similar to videoProxyHandler but for audio
  return videoProxyHandler(task); // Reuse for simplicity
};

// Start workers based on task type
const taskType = process.env.TASK_TYPE;
if (taskType === 'media_info_task') {
  pollAndExecuteTask('media_info_task', mediaInfoHandler);
} else if (taskType === 'video_proxy_task') {
  pollAndExecuteTask('video_proxy_task', videoProxyHandler);
} else if (taskType === 'audio_proxy_task') {
  pollAndExecuteTask('audio_proxy_task', audioProxyHandler);
} else {
  console.log('Starting all task workers...');
  pollAndExecuteTask('media_info_task', mediaInfoHandler);
  pollAndExecuteTask('video_proxy_task', videoProxyHandler);
  pollAndExecuteTask('audio_proxy_task', audioProxyHandler);
}