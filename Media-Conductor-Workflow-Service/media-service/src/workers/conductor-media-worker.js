const axios = require('axios');

// AWS credentials should be set via environment variables or IAM roles
// For production, use IAM roles or environment variables:
// export AWS_ACCESS_KEY_ID=your-access-key
// export AWS_SECRET_ACCESS_KEY=your-secret-key
// export AWS_SESSION_TOKEN=your-session-token
process.env.AWS_DEFAULT_REGION = 'us-east-1';

const CONDUCTOR_URL = 'http://localhost:8080/api';
const POLL_INTERVAL = 1000;

async function pollAndExecuteTask(taskType, handler) {
  console.log(`🔄 Starting worker for ${taskType}`);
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
        console.log(`📋 Task input:`, JSON.stringify(task.inputData, null, 2));
        
        const startTime = Date.now();
        const result = await handler(task);
        const duration = Date.now() - startTime;
        
        console.log(`⏱️  Task ${task.taskId} took ${duration}ms`);
        console.log(`📤 Task result:`, JSON.stringify(result, null, 2));
        
        await axios.post(`${CONDUCTOR_URL}/tasks`, {
          taskId: task.taskId,
          workflowInstanceId: task.workflowInstanceId,
          status: result.status,
          outputData: result.outputData
        });
        
        console.log(`✅ Completed ${taskType}:`, task.taskId, `(${result.status})`);
        consecutiveErrors = 0; // Reset error counter on success
      } else {
        // No task available, this is normal
        process.stdout.write('.');
      }
    } catch (error) {
      consecutiveErrors++;
      console.error(`❌ Error in ${taskType} (${consecutiveErrors}/${MAX_CONSECUTIVE_ERRORS}):`, error.message);
      
      if (error.response) {
        console.error(`📡 HTTP Status:`, error.response.status);
        console.error(`📡 Response:`, error.response.data);
      }
      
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
    console.log('🎬 Starting video proxy handler');
    const { MediaConvertClient, CreateJobCommand, DescribeEndpointsCommand } = require('@aws-sdk/client-mediaconvert');
    const { DynamoDBClient, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');
    const { S3Client, HeadObjectCommand } = require('@aws-sdk/client-s3');
    
    console.log('🔧 Initializing AWS clients...');
    const mcClient = new MediaConvertClient({ region: 'us-east-1' });
    const s3 = new S3Client({ region: 'us-east-1' });
    
    console.log('🔍 Getting MediaConvert endpoint...');
    const endpointResponse = await mcClient.send(new DescribeEndpointsCommand({}));
    const endpoint = endpointResponse.Endpoints[0].Url;
    console.log('📡 MediaConvert endpoint:', endpoint);
    
    const mediaConvert = new MediaConvertClient({ region: 'us-east-1', endpoint });
    const dynamodb = new DynamoDBClient({ region: 'us-east-1' });
    
    const { workflowId, mediaFile, outputBucket } = task.inputData;
    console.log('📁 Original mediaFile:', mediaFile);
    
    const correctedMediaFile = mediaFile; // Use mediaFile as-is or apply any bucket name corrections
    const fileName = correctedMediaFile.split('/').pop().split('.')[0];
    const correctOutputBucket = outputBucket; // Use the outputBucket parameter
    
    console.log('📁 Corrected mediaFile:', correctedMediaFile);
    console.log('📁 Output bucket:', correctOutputBucket);
    
    // Check if input file exists
    try {
      const inputBucket = correctedMediaFile.split('/')[2];
      const inputKey = correctedMediaFile.split('/').slice(3).join('/');
      console.log('🔍 Checking if file exists:', `${inputBucket}/${inputKey}`);
      
      await s3.send(new HeadObjectCommand({
        Bucket: inputBucket,
        Key: inputKey
      }));
      console.log('✅ Input file exists');
    } catch (error) {
      console.error('❌ Input file does not exist:', error.message);
      throw new Error(`Input file not found: ${correctedMediaFile}`);
    }

    const jobSettings = {
      TimecodeConfig: { Source: 'ZEROBASED' },
      Inputs: [{
        FileInput: correctedMediaFile,
        AudioSelectors: { 'Audio Selector 1': { DefaultSelection: 'DEFAULT' } },
        VideoSelector: {},
        TimecodeSource: 'ZEROBASED'
      }],
      OutputGroups: [{
        Name: 'File Group',
        OutputGroupSettings: {
          Type: 'FILE_GROUP_SETTINGS',
          FileGroupSettings: { Destination: `s3://${correctOutputBucket}/proxies/` }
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
    
    console.log('🚀 Creating MediaConvert job...');
    // Add delay to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 2000));
    const jobResponse = await mediaConvert.send(new CreateJobCommand({
      Role: 'arn:aws:iam::175602434813:role/MediaConvertServiceRole', // Replace with your MediaConvert service role ARN
      Settings: jobSettings,
      UserMetadata: { workflowId, mediaType: 'video' }
    }));
    
    console.log('✅ MediaConvert job created:', jobResponse.Job.Id);
    console.log('💾 Updating DynamoDB...');
    
    await dynamodb.send(new UpdateItemCommand({
      TableName: 'simple-media-workflows-dev', // Replace with your DynamoDB table name
      Key: { workflowId: { S: workflowId } },
      UpdateExpression: 'SET jobId = :jobId, updatedAt = :time',
      ExpressionAttributeValues: {
        ':jobId': { S: jobResponse.Job.Id },
        ':time': { S: new Date().toISOString() }
      }
    }));
    
    console.log('✅ DynamoDB updated successfully');
    
    return {
      status: 'COMPLETED',
      outputData: {
        jobId: jobResponse.Job.Id,
        proxyLocation: `s3://${correctOutputBucket}/proxies/${fileName}_proxy.mp4`,
        message: 'MediaConvert job created for video proxy'
      }
    };
  } catch (error) {
    console.error('💥 Video proxy error:', error.message);
    console.error('📊 Error stack:', error.stack);
    
    if (error.name === 'TooManyRequestsException') {
      console.error('⚠️  Rate limited - retrying after delay');
      await new Promise(resolve => setTimeout(resolve, 5000));
      throw error; // Let Conductor retry
    }
    if (error.name === 'ValidationException') {
      console.error('⚠️  MediaConvert validation error - check job settings');
    }
    if (error.name === 'AccessDeniedException') {
      console.error('🚫 Access denied - check IAM permissions');
    }
    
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
  try {
    console.log('🎵 Starting audio proxy handler');
    const { MediaConvertClient, CreateJobCommand, DescribeEndpointsCommand } = require('@aws-sdk/client-mediaconvert');
    const { DynamoDBClient, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');
    const { S3Client, HeadObjectCommand } = require('@aws-sdk/client-s3');
    
    console.log('🔧 Initializing AWS clients...');
    const mcClient = new MediaConvertClient({ region: 'us-east-1' });
    const s3 = new S3Client({ region: 'us-east-1' });
    const endpointResponse = await mcClient.send(new DescribeEndpointsCommand({}));
    const endpoint = endpointResponse.Endpoints[0].Url;
    
    const mediaConvert = new MediaConvertClient({ region: 'us-east-1', endpoint });
    const dynamodb = new DynamoDBClient({ region: 'us-east-1' });
    
    const { workflowId, mediaFile, outputBucket } = task.inputData;
    console.log('📁 Audio MediaFile input:', mediaFile);
    
    const correctedMediaFile = mediaFile; // Use mediaFile as-is or apply any bucket name corrections
    const fileName = correctedMediaFile.split('/').pop().split('.')[0];
    const correctOutputBucket = outputBucket; // Use the outputBucket parameter
    
    // Check if input file exists
    try {
      const inputBucket = correctedMediaFile.split('/')[2];
      const inputKey = correctedMediaFile.split('/').slice(3).join('/');
      await s3.send(new HeadObjectCommand({ Bucket: inputBucket, Key: inputKey }));
      console.log('✅ Audio input file exists');
    } catch (error) {
      throw new Error(`Audio input file not found: ${correctedMediaFile}`);
    }

    const jobSettings = {
      TimecodeConfig: { Source: 'ZEROBASED' },
      Inputs: [{
        FileInput: correctedMediaFile,
        AudioSelectors: { 'Audio Selector 1': { DefaultSelection: 'DEFAULT' } },
        TimecodeSource: 'ZEROBASED'
      }],
      OutputGroups: [{
        Name: 'File Group',
        OutputGroupSettings: {
          Type: 'FILE_GROUP_SETTINGS',
          FileGroupSettings: { Destination: `s3://${correctOutputBucket}/proxies/` }
        },
        Outputs: [{
          NameModifier: '_proxy',
          ContainerSettings: {
            Container: 'MP4',
            Mp4Settings: { CslgAtom: 'INCLUDE', FreeSpaceBox: 'EXCLUDE', MoovPlacement: 'PROGRESSIVE_DOWNLOAD' }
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
    
    console.log('🚀 Creating audio MediaConvert job...');
    // Add delay to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 3000));
    const jobResponse = await mediaConvert.send(new CreateJobCommand({
      Role: 'arn:aws:iam::175602434813:role/MediaConvertServiceRole', // Replace with your MediaConvert service role ARN
      Settings: jobSettings,
      UserMetadata: { workflowId, mediaType: 'audio' }
    }));
    
    console.log('✅ Audio MediaConvert job created:', jobResponse.Job.Id);
    
    await dynamodb.send(new UpdateItemCommand({
      TableName: 'simple-media-workflows-dev', // Replace with your DynamoDB table name
      Key: { workflowId: { S: workflowId } },
      UpdateExpression: 'SET jobId = :jobId, updatedAt = :time',
      ExpressionAttributeValues: {
        ':jobId': { S: jobResponse.Job.Id },
        ':time': { S: new Date().toISOString() }
      }
    }));
    
    return {
      status: 'COMPLETED',
      outputData: {
        jobId: jobResponse.Job.Id,
        proxyLocation: `s3://${correctOutputBucket}/proxies/${fileName}_proxy.mp4`,
        message: 'MediaConvert job created for audio proxy'
      }
    };
  } catch (error) {
    console.error('💥 Audio proxy error:', error.message);
    console.error('📊 Error stack:', error.stack);
    
    if (error.name === 'TooManyRequestsException') {
      console.error('⚠️  Rate limited - retrying after delay');
      await new Promise(resolve => setTimeout(resolve, 5000));
      throw error; // Let Conductor retry
    }
    
    return {
      status: 'FAILED',
      outputData: { 
        error: error.message,
        errorType: error.name || 'Unknown'
      }
    };
  }
};

console.log('Starting simple task workers...');
pollAndExecuteTask('media_info_task', mediaInfoHandler);
pollAndExecuteTask('video_proxy_task', videoProxyHandler);
pollAndExecuteTask('audio_proxy_task', audioProxyHandler);