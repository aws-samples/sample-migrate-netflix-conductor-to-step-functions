/**
 * Unit Tests for Ingest Listener Lambda
 */

import { SQSEvent, Context } from 'aws-lambda';
import { handler } from '../../src/lambdas/ingest-listener';

// Mock AWS SDK
jest.fn();
jest.mock('@aws-sdk/client-sqs', () => ({
  SQSClient: jest.fn(() => ({ send: jest.fn() })),
  DeleteMessageCommand: jest.fn()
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
jest.mock('axios', () => ({
  post: jest.fn().mockResolvedValue({ data: 'workflow-id' })
}));

describe('Ingest Listener Lambda', () => {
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

  const mockSQSEvent: SQSEvent = {
    Records: [
      {
        messageId: 'test-message-id',
        receiptHandle: 'test-receipt-handle',
        body: JSON.stringify({
          eventVersion: '2.1',
          eventSource: 'aws:s3',
          awsRegion: 'us-east-1',
          eventTime: '2023-01-01T00:00:00.000Z',
          eventName: 'ObjectCreated:Put',
          s3: {
            bucket: {
              name: 'test-media-bucket'
            },
            object: {
              key: 'input/test-video.mp4',
              size: 1024000,
              eTag: 'abc123'
            }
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
      }
    ]
  };

  beforeEach(() => {
    // Set environment variables
    process.env.CONDUCTOR_BASE_URL = 'http://localhost:8080';
    process.env.WORKFLOW_TABLE = 'test-workflow-table';
    process.env.OUTPUT_BUCKET = 'test-output-bucket';
    process.env.AWS_REGION = 'us-east-1';
  });

  beforeEach(() => {
    // Mock implementations are handled in the jest.mock calls
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should process SQS messages successfully', async () => {
    const result = await handler(mockSQSEvent, mockContext, () => {});
    
    expect(result).toBeUndefined();
  });

  it('should handle invalid S3 events', async () => {
    const invalidEvent: SQSEvent = {
      Records: [
        {
          ...mockSQSEvent.Records[0],
          body: JSON.stringify({
            eventSource: 'aws:s3',
            s3: {
              bucket: {},
              object: {}
            }
          })
        }
      ]
    };

    const result = await handler(invalidEvent, mockContext, () => {});
    
    expect(result).toBeUndefined();
  });

  it('should handle multiple messages', async () => {
    const multiMessageEvent: SQSEvent = {
      Records: [
        mockSQSEvent.Records[0],
        {
          ...mockSQSEvent.Records[0],
          messageId: 'test-message-id-2',
          body: JSON.stringify({
            eventVersion: '2.1',
            eventSource: 'aws:s3',
            awsRegion: 'us-east-1',
            eventTime: '2023-01-01T00:00:00.000Z',
            eventName: 'ObjectCreated:Put',
            s3: {
              bucket: {
                name: 'test-media-bucket'
              },
              object: {
                key: 'input/test-audio.mp3',
                size: 512000,
                eTag: 'def456'
              }
            }
          })
        }
      ]
    };

    const result = await handler(multiMessageEvent, mockContext, () => {});
    
    expect(result).toBeUndefined();
  });
});