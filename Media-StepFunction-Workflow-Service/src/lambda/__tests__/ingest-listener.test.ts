import { handler } from '../ingest-listener';
import { S3Event } from 'aws-lambda';

// Mock AWS SDK clients
jest.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: {
    from: jest.fn(() => ({
      send: jest.fn().mockResolvedValue({}),
    })),
  },
  PutCommand: jest.fn(),
}));

jest.mock('@aws-sdk/client-eventbridge', () => ({
  EventBridgeClient: jest.fn(() => ({
    send: jest.fn().mockResolvedValue({}),
  })),
  PutEventsCommand: jest.fn(),
}));

jest.mock('@aws-sdk/client-sfn', () => ({
  SFNClient: jest.fn(() => ({
    send: jest.fn().mockResolvedValue({}),
  })),
  StartExecutionCommand: jest.fn(),
}));

describe('ingest-listener', () => {
  const mockS3Event: S3Event = {
    Records: [{
      eventVersion: '2.1',
      eventSource: 'aws:s3',
      awsRegion: 'us-east-1',
      eventTime: '2023-01-01T00:00:00.000Z',
      eventName: 'ObjectCreated:Put',
      userIdentity: { principalId: 'test' },
      requestParameters: { sourceIPAddress: '127.0.0.1' },
      responseElements: {
        'x-amz-request-id': 'test-request-id',
        'x-amz-id-2': 'test-id-2',
      },
      s3: {
        s3SchemaVersion: '1.0',
        configurationId: 'test-config',
        bucket: {
          name: 'test-bucket',
          ownerIdentity: { principalId: 'test-owner' },
          arn: 'arn:aws:s3:::test-bucket',
        },
        object: {
          key: 'test-video.mp4',
          size: 1024,
          eTag: 'test-etag',
          sequencer: 'test-sequencer',
        },
      },
    }],
  };

  beforeEach(() => {
    process.env.WORKFLOW_TABLE = 'test-table';
    process.env.EVENT_BUS_NAME = 'test-bus';
    process.env.STATE_MACHINE_ARN = 'arn:aws:states:us-east-1:123456789012:stateMachine:test';
  });

  it('should process S3 event successfully', async () => {
    await expect(handler(mockS3Event, {} as any, {} as any)).resolves.not.toThrow();
  });

  it('should handle multiple records', async () => {
    const multiRecordEvent = {
      ...mockS3Event,
      Records: [
        ...mockS3Event.Records,
        {
          ...mockS3Event.Records[0],
          s3: {
            ...mockS3Event.Records[0].s3,
            object: {
              ...mockS3Event.Records[0].s3.object,
              key: 'test-audio.mp3',
            },
          },
        },
      ],
    };

    await expect(handler(multiRecordEvent, {} as any, {} as any)).resolves.not.toThrow();
  });
});
