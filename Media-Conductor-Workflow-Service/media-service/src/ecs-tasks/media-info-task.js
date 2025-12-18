/**
 * ECS Task: Media Info Extraction
 * Determines media asset type and metadata
 */

const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { DynamoDBClient, UpdateItemCommand } = require('@aws-sdk/client-dynamodb');
const { ECSClient, RunTaskCommand } = require('@aws-sdk/client-ecs');

const s3 = new S3Client();
const dynamodb = new DynamoDBClient();
const ecs = new ECSClient();

// Simple media type detection
function detectMediaType(key, contentType = '') {
  const ext = key.toLowerCase().split('.').pop();
  
  const videoExts = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'flv', 'm4v', 'wmv'];
  const audioExts = ['mp3', 'wav', 'aac', 'flac', 'm4a', 'ogg', 'wma'];
  
  if (videoExts.includes(ext) || contentType.startsWith('video/')) {
    return {
      type: 'video',
      preset: 'System-Generic_Hd_Mp4_Av1_Aac_16x9_1920x1080p_24Hz_6Mbps',
      outputExtension: 'mp4'
    };
  }
  
  if (audioExts.includes(ext) || contentType.startsWith('audio/')) {
    return {
      type: 'audio', 
      preset: 'System-Generic_Audio_AAC_128kbps_44100Hz_Stereo',
      outputExtension: 'mp3'
    };
  }
  
  return { type: 'unknown', preset: null, outputExtension: null };
}

async function main() {
  try {
    const workflowId = process.env.WORKFLOW_ID;
    const bucket = process.env.S3_BUCKET;
    const key = process.env.S3_KEY;
    
    console.log(`Processing media info for ${bucket}/${key}`);
    
    // Get object metadata
    const headResponse = await s3.send(new GetObjectCommand({
      Bucket: bucket,
      Key: key
    }));
    
    const mediaInfo = detectMediaType(key, headResponse.ContentType);
    
    // Update workflow in DynamoDB
    await dynamodb.send(new UpdateItemCommand({
      TableName: process.env.WORKFLOW_TABLE,
      Key: { workflowId: { S: workflowId } },
      UpdateExpression: 'SET #status = :status, mediaInfo = :mediaInfo, updatedAt = :updatedAt',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':status': { S: 'MEDIA_INFO_COMPLETE' },
        ':mediaInfo': { 
          M: {
            type: { S: mediaInfo.type },
            preset: { S: mediaInfo.preset || '' },
            outputExtension: { S: mediaInfo.outputExtension || '' },
            size: { N: headResponse.ContentLength?.toString() || '0' },
            contentType: { S: headResponse.ContentType || '' }
          }
        },
        ':updatedAt': { S: new Date().toISOString() }
      }
    }));
    
    // If supported media type, trigger MediaConvert task
    if (mediaInfo.type !== 'unknown') {
      console.log(`Triggering MediaConvert for ${mediaInfo.type} file`);
      
      // Call API Gateway endpoint to trigger MediaConvert
      const response = await fetch(`${process.env.API_ENDPOINT}/mediaconvert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflowId,
          mediaFile: { bucket, key },
          mediaInfo
        })
      });
      
      if (!response.ok) {
        throw new Error(`MediaConvert trigger failed: ${response.statusText}`);
      }
      
      console.log('MediaConvert task triggered successfully');
    } else {
      console.log('Unsupported media type, workflow complete');
      
      await dynamodb.send(new UpdateItemCommand({
        TableName: process.env.WORKFLOW_TABLE,
        Key: { workflowId: { S: workflowId } },
        UpdateExpression: 'SET #status = :status',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':status': { S: 'COMPLETED_UNSUPPORTED' }
        }
      }));
    }
    
    console.log('Media info task completed successfully');
    
  } catch (error) {
    console.error('Media info task failed:', error);
    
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