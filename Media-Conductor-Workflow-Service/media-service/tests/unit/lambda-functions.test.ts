/**
 * Unit Tests for Lambda Functions
 */

import { APIGatewayProxyEvent, Context } from 'aws-lambda';

// Mock AWS SDK
const mockMediaConvertSend = jest.fn();
const mockDynamoSend = jest.fn();
const mockEventBridgeSend = jest.fn();

jest.mock('@aws-sdk/client-mediaconvert', () => ({
  MediaConvertClient: jest.fn(() => ({ send: mockMediaConvertSend })),
  CreateJobCommand: jest.fn((params) => ({ input: params }))
}));

jest.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: jest.fn(() => ({ send: jest.fn() }))
}));

jest.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: {
    from: jest.fn(() => ({ send: mockDynamoSend }))
  },
  UpdateCommand: jest.fn(),
  PutCommand: jest.fn()
}));

jest.mock('@aws-sdk/client-eventbridge', () => ({
  EventBridgeClient: jest.fn(() => ({ send: mockEventBridgeSend })),
  PutEventsCommand: jest.fn()
}));

jest.mock('../../src/utils/media-info', () => ({
  MediaInfoExtractor: {
    extractMediaInfo: jest.fn(),
    isSupportedMediaFile: jest.fn(),
    getRecommendedPreset: jest.fn()
  }
}));

describe('Lambda Functions', () => {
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
    process.env.WORKFLOW_TABLE = 'test-workflow-table';
    process.env.MEDIACONVERT_ROLE = 'arn:aws:iam::123456789012:role/MediaConvertRole';
    process.env.MEDIACONVERT_QUEUE = 'test-queue';
    process.env.EVENT_BUS_NAME = 'test-event-bus';
    process.env.AWS_REGION = 'us-east-1';
    
    jest.clearAllMocks();
  });

  describe('MediaConvert Task', () => {
    let handler: any;

    beforeAll(async () => {
      const module = await import('../../src/lambdas/mediaconvert-task');
      handler = module.handler;
    });

    it('should process video file successfully', async () => {
      const event: APIGatewayProxyEvent = {
        body: JSON.stringify({
          workflowId: 'test-workflow-123',
          mediaFile: {
            bucket: 'test-input-bucket',
            key: 'input/test-video.mp4',
            size: 1024000,
            contentType: 'video/mp4',
            etag: 'test-etag',
            lastModified: new Date()
          },
          mediaInfo: {
            type: 'video',
            duration: 120,
            width: 1920,
            height: 1080
          },
          outputBucket: 'test-output-bucket',
          outputPrefix: 'processed/'
        })
      } as APIGatewayProxyEvent;

      mockMediaConvertSend.mockResolvedValueOnce({
        Job: {
          Id: 'test-job-12345',
          Arn: 'arn:aws:mediaconvert:us-east-1:123456789012:jobs/test-job-12345',
          Status: 'SUBMITTED'
        }
      });
      mockDynamoSend.mockResolvedValueOnce({});

      const result = await handler(event, mockContext, () => {}) as any;

      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body).status).toBe('COMPLETED');
      expect(mockMediaConvertSend).toHaveBeenCalledTimes(1);
      expect(mockDynamoSend).toHaveBeenCalledTimes(1);
    });

    it('should handle missing parameters', async () => {
      const event: APIGatewayProxyEvent = {
        body: JSON.stringify({
          workflowId: 'test-workflow-invalid'
        })
      } as APIGatewayProxyEvent;

      const result = await handler(event, mockContext, () => {}) as any;

      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).status).toBe('FAILED');
    });
  });

  describe('Media Info Task', () => {
    let handler: any;
    const { MediaInfoExtractor } = require('../../src/utils/media-info');

    beforeAll(async () => {
      const module = await import('../../src/lambdas/media-info-task');
      handler = module.handler;
    });

    it('should extract media info successfully', async () => {
      const event: APIGatewayProxyEvent = {
        body: JSON.stringify({
          workflowId: 'test-workflow-123',
          mediaFile: {
            bucket: 'test-bucket',
            key: 'input/test-video.mp4',
            size: 1024000,
            contentType: 'video/mp4',
            etag: 'test-etag',
            lastModified: new Date()
          }
        })
      } as APIGatewayProxyEvent;

      const mockMediaInfo = {
        type: 'video',
        duration: 120,
        width: 1920,
        height: 1080
      };

      MediaInfoExtractor.extractMediaInfo.mockResolvedValueOnce(mockMediaInfo);
      MediaInfoExtractor.isSupportedMediaFile.mockReturnValueOnce(true);
      MediaInfoExtractor.getRecommendedPreset.mockReturnValueOnce('preset');
      mockDynamoSend.mockResolvedValueOnce({});

      const result = await handler(event, mockContext, () => {}) as any;

      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body).status).toBe('COMPLETED');
    });

    it('should handle missing parameters', async () => {
      const event: APIGatewayProxyEvent = {
        body: JSON.stringify({})
      } as APIGatewayProxyEvent;

      const result = await handler(event, mockContext, () => {}) as any;

      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).status).toBe('FAILED');
    });
  });

  describe('Workflow Completion', () => {
    let handler: any;

    beforeAll(async () => {
      const module = await import('../../src/lambdas/workflow-completion');
      handler = module.handler;
    });

    it('should complete workflow successfully', async () => {
      const event: APIGatewayProxyEvent = {
        body: JSON.stringify({
          workflowId: 'test-workflow-123',
          status: 'COMPLETED',
          mediaInfo: { type: 'video' },
          jobId: 'job-123',
          outputLocation: 's3://bucket/output.mp4'
        })
      } as APIGatewayProxyEvent;

      mockDynamoSend.mockResolvedValueOnce({});
      mockEventBridgeSend.mockResolvedValueOnce({});

      const result = await handler(event, mockContext, () => {}) as any;

      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body).status).toBe('COMPLETED');
      expect(mockDynamoSend).toHaveBeenCalledTimes(1);
      expect(mockEventBridgeSend).toHaveBeenCalledTimes(1);
    });

    it('should handle missing workflowId', async () => {
      const event: APIGatewayProxyEvent = {
        body: JSON.stringify({
          status: 'COMPLETED'
        })
      } as APIGatewayProxyEvent;

      const result = await handler(event, mockContext, () => {}) as any;

      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).status).toBe('FAILED');
    });
  });
});