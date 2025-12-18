/**
 * Integration Tests for Media Conductor Workflow Service
 * Tests end-to-end workflow without requiring actual AWS resources
 */

import { handler as ingestHandler } from '../../src/lambdas/ingest-listener';
import { handler as mediaInfoHandler } from '../../src/lambdas/media-info-task';
import { handler as mediaConvertHandler } from '../../src/lambdas/mediaconvert-task';
import { SQSEvent, Context, APIGatewayProxyEvent } from 'aws-lambda';

// Mock AWS SDK
jest.mock('@aws-sdk/client-sqs', () => ({
  SQSClient: jest.fn(() => ({ send: jest.fn() }))
}));
jest.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: jest.fn(() => ({ send: jest.fn() }))
}));
jest.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: {
    from: jest.fn(() => ({ send: jest.fn() }))
  },
  PutCommand: jest.fn(),
  UpdateCommand: jest.fn()
}));
jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn(() => ({ send: jest.fn() }))
}));
jest.mock('@aws-sdk/client-mediaconvert', () => ({
  MediaConvertClient: jest.fn(() => ({ send: jest.fn().mockResolvedValue({ Job: { Id: 'test-job-id' } }) })),
  CreateJobCommand: jest.fn(),
  GetJobCommand: jest.fn()
}));
jest.mock('axios', () => ({
  post: jest.fn().mockResolvedValue({ data: 'workflow-id' })
}));

describe('Media Conductor Workflow Integration', () => {
  const mockContext: Context = {
    callbackWaitsForEmptyEventLoop: false,
    functionName: 'test-function',
    functionVersion: '1',
    invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:test',
    memoryLimitInMB: '512',
    awsRequestId: 'test-request-id',
    logGroupName: 'test-log-group',
    logStreamName: 'test-log-stream',
    getRemainingTimeInMillis: () => 30000,
    done: jest.fn(),
    fail: jest.fn(),
    succeed: jest.fn()
  };

  beforeEach(() => {
    // Set environment variables
    process.env.CONDUCTOR_BASE_URL = 'http://localhost:8080';
    process.env.WORKFLOW_TABLE = 'test-workflow-table';
    process.env.OUTPUT_BUCKET = 'test-output-bucket';
    process.env.MEDIACONVERT_ROLE = 'arn:aws:iam::123456789012:role/MediaConvertRole';
    process.env.AWS_REGION = 'us-east-1';
  });

  beforeEach(() => {
    // Mock implementations are handled in the jest.mock calls
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should process complete workflow from S3 event to MediaConvert job', async () => {
    // Step 1: S3 event triggers ingest listener
    const s3Event: SQSEvent = {
      Records: [{
        messageId: 'test-message-id',
        receiptHandle: 'test-receipt-handle',
        body: JSON.stringify({
          eventVersion: '2.1',
          eventSource: 'aws:s3',
          awsRegion: 'us-east-1',
          eventTime: '2023-01-01T00:00:00.000Z',
          eventName: 'ObjectCreated:Put',
          s3: {
            bucket: { name: 'test-media-bucket' },
            object: { key: 'input/test-video.mp4', size: 1024000, eTag: 'abc123' }
          }
        }),
        attributes: {
          ApproximateReceiveCount: '1',
          SentTimestamp: '1640995200000',
          SenderId: 'test-sender',
          ApproximateFirstReceiveTimestamp: '1640995200000'
        },
        messageAttributes: {},
        md5OfBody: 'test-md5',
        eventSource: 'aws:sqs',
        eventSourceARN: 'arn:aws:sqs:us-east-1:123456789012:test-queue',
        awsRegion: 'us-east-1'
      }]
    };

    // Test ingest listener
    const ingestResult = await ingestHandler(s3Event, mockContext, () => {});
    expect(ingestResult).toBeUndefined(); // SQS handler returns void

    // Step 2: Media info extraction
    const mediaInfoEvent: APIGatewayProxyEvent = {
      httpMethod: 'POST',
      path: '/media-info',
      headers: {},
      multiValueHeaders: {},
      queryStringParameters: null,
      multiValueQueryStringParameters: null,
      pathParameters: null,
      stageVariables: null,
      requestContext: {} as any,
      resource: '',
      isBase64Encoded: false,
      body: JSON.stringify({
        workflowId: 'test-workflow-id',
        mediaFile: {
          bucket: 'test-media-bucket',
          key: 'input/test-video.mp4',
          size: 1024000,
          contentType: 'video/mp4',
          etag: 'abc123',
          lastModified: new Date('2023-01-01T00:00:00.000Z')
        }
      })
    };

    const mediaInfoResult = await mediaInfoHandler(mediaInfoEvent, mockContext, () => {}) as any;
    expect(mediaInfoResult.statusCode).toBe(200);
    
    const mediaInfoResponse = JSON.parse(mediaInfoResult.body);
    expect(mediaInfoResponse.status).toBe('COMPLETED');
    expect(mediaInfoResponse.outputData).toHaveProperty('mediaInfo');

    // Step 3: MediaConvert job creation
    const mediaConvertEvent: APIGatewayProxyEvent = {
      ...mediaInfoEvent,
      body: JSON.stringify({
        workflowId: 'test-workflow-id',
        mediaFile: {
          bucket: 'test-media-bucket',
          key: 'input/test-video.mp4',
          size: 1024000,
          contentType: 'video/mp4',
          etag: 'abc123',
          lastModified: new Date('2023-01-01T00:00:00.000Z')
        },
        mediaInfo: {
          type: 'video',
          duration: 120,
          width: 1920,
          height: 1080,
          bitrate: 5000000,
          codec: 'h264'
        },
        outputBucket: 'test-output-bucket',
        outputPrefix: 'processed/'
      })
    };

    const mediaConvertResult = await mediaConvertHandler(mediaConvertEvent, mockContext, () => {}) as any;
    expect(mediaConvertResult.statusCode).toBe(200);
    
    const mediaConvertResponse = JSON.parse(mediaConvertResult.body);
    expect(mediaConvertResponse.status).toBe('COMPLETED');
    expect(mediaConvertResponse.outputData).toHaveProperty('jobId');
  });

  it('should handle workflow errors gracefully', async () => {
    // Test with invalid S3 event
    const invalidEvent: SQSEvent = {
      Records: [{
        messageId: 'test-message-id',
        receiptHandle: 'test-receipt-handle',
        body: JSON.stringify({
          eventSource: 'aws:s3',
          s3: { bucket: {}, object: {} } // Missing required fields
        }),
        attributes: {
          ApproximateReceiveCount: '1',
          SentTimestamp: '1640995200000',
          SenderId: 'test-sender',
          ApproximateFirstReceiveTimestamp: '1640995200000'
        },
        messageAttributes: {},
        md5OfBody: 'test-md5',
        eventSource: 'aws:sqs',
        eventSourceARN: 'arn:aws:sqs:us-east-1:123456789012:test-queue',
        awsRegion: 'us-east-1'
      }]
    };

    // Should handle error gracefully
    const result = await ingestHandler(invalidEvent, mockContext, () => {});
    expect(result).toBeUndefined();
  });

  it('should validate MediaConvert job parameters', async () => {
    const invalidMediaConvertEvent: APIGatewayProxyEvent = {
      httpMethod: 'POST',
      path: '/mediaconvert',
      headers: {},
      multiValueHeaders: {},
      queryStringParameters: null,
      multiValueQueryStringParameters: null,
      pathParameters: null,
      stageVariables: null,
      requestContext: {} as any,
      resource: '',
      isBase64Encoded: false,
      body: JSON.stringify({
        // Missing required parameters
        workflowId: 'test-workflow-id'
      })
    };

    const result = await mediaConvertHandler(invalidMediaConvertEvent, mockContext, () => {}) as any;
    expect(result.statusCode).toBe(400);
    
    const response = JSON.parse(result.body);
    expect(response.status).toBe('FAILED');
    expect(response.reasonForIncompletion).toContain('Missing required parameters');
  });
});