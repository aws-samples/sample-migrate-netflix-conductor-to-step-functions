/**
 * End-to-End Workflow Integration Tests
 * Tests complete workflow scenarios with realistic data flows
 */

// Set environment variables before importing modules
process.env.CONDUCTOR_BASE_URL = 'http://localhost:8080';
process.env.WORKFLOW_TABLE = 'workflows';
process.env.OUTPUT_BUCKET = 'output-bucket';
process.env.MEDIACONVERT_ROLE = 'arn:aws:iam::123456789012:role/MediaConvertRole';
process.env.AWS_REGION = 'us-east-1';

import { handler as ingestHandler } from '../../src/lambdas/ingest-listener';
import { handler as mediaInfoHandler } from '../../src/lambdas/media-info-task';
import { handler as mediaConvertHandler } from '../../src/lambdas/mediaconvert-task';
import { handler as completionHandler } from '../../src/lambdas/workflow-completion';

// Mock AWS clients
jest.mock('../../src/utils/aws-clients', () => ({
  dynamoClient: { send: jest.fn() },
  mediaConvertClient: { send: jest.fn() },
  eventBridgeClient: { send: jest.fn() }
}));

import { dynamoClient, mediaConvertClient, eventBridgeClient } from '../../src/utils/aws-clients';
const mockDynamoSend = dynamoClient.send as jest.Mock;
const mockMediaConvertSend = mediaConvertClient.send as jest.Mock;
const mockEventBridgeSend = eventBridgeClient.send as jest.Mock;

jest.mock('axios', () => ({
  post: jest.fn().mockResolvedValue({ data: { workflowId: 'conductor-workflow-123' } })
}));

describe('End-to-End Workflow Integration', () => {
  const mockContext = {
    getRemainingTimeInMillis: () => 30000,
    awsRequestId: 'test-request'
  } as any;

  beforeEach(() => {
    process.env.CONDUCTOR_BASE_URL = 'http://localhost:8080';
    process.env.WORKFLOW_TABLE = 'workflows';
    process.env.OUTPUT_BUCKET = 'output-bucket';
    process.env.MEDIACONVERT_ROLE = 'arn:aws:iam::123456789012:role/MediaConvertRole';
    process.env.AWS_REGION = 'us-east-1';
    
    jest.clearAllMocks();
    mockDynamoSend.mockResolvedValue({});
    mockMediaConvertSend.mockResolvedValue({
      Job: { Id: 'mc-job-123', Arn: 'arn:aws:mediaconvert:us-east-1:123456789012:jobs/mc-job-123', Status: 'SUBMITTED' }
    });
    mockEventBridgeSend.mockResolvedValue({});
  });

  it('should process complete video workflow', async () => {
    // 1. S3 Upload triggers ingest
    const s3Event = {
      Records: [{
        messageId: 'msg-1',
        receiptHandle: 'handle-1',
        body: JSON.stringify({
          detail: {
            bucket: { name: 'input-bucket' },
            object: { key: 'videos/sample.mp4', size: 10485760, etag: 'abc123' }
          },
          time: '2023-01-01T12:00:00Z'
        }),
        attributes: {} as any,
        messageAttributes: {},
        md5OfBody: 'md5',
        eventSource: 'aws:sqs',
        eventSourceARN: 'arn:aws:sqs:us-east-1:123456789012:queue',
        awsRegion: 'us-east-1'
      }]
    };

    await ingestHandler(s3Event, mockContext, () => {});
    expect(mockDynamoSend).toHaveBeenCalledWith(expect.objectContaining({
      input: expect.objectContaining({
        TableName: 'workflows',
        Item: expect.objectContaining({
          status: 'RUNNING',
          mediaFile: expect.objectContaining({
            bucket: 'input-bucket',
            key: 'videos/sample.mp4'
          })
        })
      })
    }));

    // 2. Media info extraction
    const mediaInfoEvent = {
      body: JSON.stringify({
        workflowId: 'workflow-123',
        mediaFile: {
          bucket: 'input-bucket',
          key: 'videos/sample.mp4',
          size: 10485760,
          contentType: 'video/mp4',
          etag: 'sample-etag',
          lastModified: new Date()
        }
      })
    } as any;

    const mediaInfoResult = await mediaInfoHandler(mediaInfoEvent, mockContext, () => {}) as any;
    expect(mediaInfoResult.statusCode).toBe(200);
    
    const mediaInfo = JSON.parse(mediaInfoResult.body);
    expect(mediaInfo.outputData.mediaInfo.type).toBe('video');

    // 3. MediaConvert job creation
    const mediaConvertEvent = {
      body: JSON.stringify({
        workflowId: 'workflow-123',
        mediaFile: { 
          bucket: 'input-bucket', 
          key: 'videos/sample.mp4',
          size: 10485760,
          contentType: 'video/mp4',
          etag: 'sample-etag',
          lastModified: new Date()
        },
        mediaInfo: { type: 'video', width: 1920, height: 1080 },
        outputBucket: 'output-bucket',
        outputPrefix: 'processed/'
      })
    } as any;

    const mediaConvertResult = await mediaConvertHandler(mediaConvertEvent, mockContext, () => {}) as any;
    expect(mediaConvertResult.statusCode).toBe(200);
    expect(mockMediaConvertSend).toHaveBeenCalled();

    // 4. Workflow completion
    const completionEvent = {
      body: JSON.stringify({
        workflowId: 'workflow-123',
        status: 'COMPLETED',
        jobId: 'mc-job-123',
        outputLocation: 's3://output-bucket/processed/sample_proxy.mp4'
      })
    } as any;

    const completionResult = await completionHandler(completionEvent, mockContext, () => {}) as any;
    expect(completionResult.statusCode).toBe(200);
    expect(mockEventBridgeSend).toHaveBeenCalled();
  });

  it('should handle audio workflow', async () => {
    const audioEvent = {
      body: JSON.stringify({
        workflowId: 'audio-workflow-123',
        mediaFile: {
          bucket: 'input-bucket',
          key: 'audio/song.mp3',
          size: 5242880,
          contentType: 'audio/mpeg',
          etag: 'audio-etag',
          lastModified: new Date()
        }
      })
    } as any;

    const result = await mediaInfoHandler(audioEvent, mockContext, () => {}) as any;
    const response = JSON.parse(result.body);
    
    expect(response.outputData.mediaInfo.type).toBe('audio');
    expect(response.outputData.recommendedPreset).toContain('Audio');
  });

  it('should handle workflow failures', async () => {
    mockMediaConvertSend.mockRejectedValueOnce(new Error('MediaConvert service unavailable'));

    const failureEvent = {
      body: JSON.stringify({
        workflowId: 'failure-workflow-123',
        mediaFile: { 
          bucket: 'input-bucket', 
          key: 'video.mp4',
          size: 1024000,
          contentType: 'video/mp4',
          etag: 'failure-etag',
          lastModified: new Date()
        },
        mediaInfo: { type: 'video' },
        outputBucket: 'output-bucket'
      })
    } as any;

    const result = await mediaConvertHandler(failureEvent, mockContext, () => {}) as any;
    expect(result.statusCode).toBe(500);
    
    const response = JSON.parse(result.body);
    expect(response.status).toBe('FAILED');
  });
});