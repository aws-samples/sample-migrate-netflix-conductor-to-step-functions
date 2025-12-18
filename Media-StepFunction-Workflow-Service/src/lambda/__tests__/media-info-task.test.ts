import { handler } from '../media-info-task';

// Mock AWS SDK clients
jest.mock('@aws-sdk/client-s3', () => ({
  S3Client: jest.fn(() => ({
    send: jest.fn().mockResolvedValue({
      ContentLength: 1024000,
      ContentType: 'video/mp4',
    }),
  })),
  GetObjectCommand: jest.fn(),
  HeadObjectCommand: jest.fn(),
}));

jest.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: {
    from: jest.fn(() => ({
      send: jest.fn().mockResolvedValue({}),
    })),
  },
  UpdateCommand: jest.fn(),
}));

describe('media-info-task', () => {
  beforeEach(() => {
    process.env.WORKFLOW_TABLE = 'test-table';
  });

  it('should extract media info for video file', async () => {
    const input = {
      workflowId: 'test-workflow-123',
      inputBucket: 'test-bucket',
      inputKey: 'test-video.mp4',
    };

    const result = await handler(input, {} as any, {} as any);

    expect(result).toEqual({
      ...input,
      mediaInfo: {
        format: 'mp4',
        size: 1024000,
        width: 1920,
        height: 1080,
        duration: 120,
        bitrate: 5000000,
      },
      status: 'MEDIA_INFO_EXTRACTED',
    });
  });

  it('should extract media info for audio file', async () => {
    const input = {
      workflowId: 'test-workflow-456',
      inputBucket: 'test-bucket',
      inputKey: 'test-audio.mp3',
    };

    const result = await handler(input, {} as any, {} as any);

    expect(result).toEqual({
      ...input,
      mediaInfo: {
        format: 'mp3',
        size: 1024000,
        duration: 180,
        bitrate: 320000,
      },
      status: 'MEDIA_INFO_EXTRACTED',
    });
  });

  it('should handle unknown file types', async () => {
    const input = {
      workflowId: 'test-workflow-789',
      inputBucket: 'test-bucket',
      inputKey: 'test-document.pdf',
    };

    const result = await handler(input, {} as any, {} as any);

    expect(result).toEqual({
      ...input,
      mediaInfo: {
        format: 'pdf',
        size: 1024000,
      },
      status: 'MEDIA_INFO_EXTRACTED',
    });
  });
});
