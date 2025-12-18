/**
 * Error Scenarios Integration Tests
 * Tests error handling and recovery mechanisms
 */

// Set environment variables before importing modules
process.env.WORKFLOW_TABLE = 'workflows';
process.env.MEDIACONVERT_ROLE = 'arn:aws:iam::123456789012:role/MediaConvertRole';
process.env.AWS_REGION = 'us-east-1';

import { handler as mediaConvertHandler } from '../../src/lambdas/mediaconvert-task';
import { handler as completionHandler } from '../../src/lambdas/workflow-completion';

// Mock AWS clients with error scenarios
jest.mock('../../src/utils/aws-clients', () => ({
  mediaConvertClient: { send: jest.fn() },
  dynamoClient: { send: jest.fn() },
  eventBridgeClient: { send: jest.fn() }
}));

import { mediaConvertClient, dynamoClient, eventBridgeClient } from '../../src/utils/aws-clients';
const mockMediaConvertSend = mediaConvertClient.send as jest.Mock;
const mockDynamoSend = dynamoClient.send as jest.Mock;
const mockEventBridgeSend = eventBridgeClient.send as jest.Mock;

describe('Error Scenarios Integration', () => {
  const mockContext = { getRemainingTimeInMillis: () => 30000 } as any;

  beforeEach(() => {
    process.env.WORKFLOW_TABLE = 'workflows';
    process.env.MEDIACONVERT_ROLE = 'arn:aws:iam::123456789012:role/MediaConvertRole';
    process.env.AWS_REGION = 'us-east-1';
    
    jest.clearAllMocks();
  });

  describe('MediaConvert Service Errors', () => {
    it('should handle MediaConvert service unavailable', async () => {
      mockMediaConvertSend.mockRejectedValueOnce(
        new Error('ServiceUnavailableException: MediaConvert service is temporarily unavailable')
      );

      const event = {
        body: JSON.stringify({
          workflowId: 'error-test-1',
          mediaFile: { 
            bucket: 'input', 
            key: 'video.mp4',
            size: 1024000,
            contentType: 'video/mp4',
            etag: 'error-etag-1',
            lastModified: new Date()
          },
          mediaInfo: { type: 'video' },
          outputBucket: 'output'
        })
      } as any;

      const result = await mediaConvertHandler(event, mockContext, () => {}) as any;
      
      expect(result.statusCode).toBe(500);
      const response = JSON.parse(result.body);
      expect(response.status).toBe('FAILED');
      expect(response.reasonForIncompletion).toContain('MediaConvert job creation failed');
    });

    it('should handle invalid MediaConvert job settings', async () => {
      mockMediaConvertSend.mockRejectedValueOnce(
        new Error('BadRequestException: Invalid job settings')
      );

      const event = {
        body: JSON.stringify({
          workflowId: 'error-test-2',
          mediaFile: { 
            bucket: 'input', 
            key: 'invalid.xyz',
            size: 1024000,
            contentType: 'application/octet-stream',
            etag: 'error-etag-2',
            lastModified: new Date()
          },
          mediaInfo: { type: 'video' },
          outputBucket: 'output'
        })
      } as any;

      const result = await mediaConvertHandler(event, mockContext, () => {}) as any;
      
      expect(result.statusCode).toBe(500);
      const response = JSON.parse(result.body);
      expect(response.status).toBe('FAILED');
    });

    it('should handle MediaConvert quota exceeded', async () => {
      mockMediaConvertSend.mockRejectedValueOnce(
        new Error('TooManyRequestsException: Request rate exceeded')
      );

      const event = {
        body: JSON.stringify({
          workflowId: 'error-test-3',
          mediaFile: { 
            bucket: 'input', 
            key: 'video.mp4',
            size: 1024000,
            contentType: 'video/mp4',
            etag: 'error-etag-3',
            lastModified: new Date()
          },
          mediaInfo: { type: 'video' },
          outputBucket: 'output'
        })
      } as any;

      const result = await mediaConvertHandler(event, mockContext, () => {}) as any;
      
      expect(result.statusCode).toBe(500);
      const response = JSON.parse(result.body);
      expect(response.status).toBe('FAILED');
      expect(response.reasonForIncompletion).toContain('Request rate exceeded');
    });
  });

  describe('DynamoDB Errors', () => {
    it('should handle DynamoDB write failures', async () => {
      mockMediaConvertSend.mockResolvedValueOnce({
        Job: { Id: 'job-123', Status: 'SUBMITTED' }
      });
      mockDynamoSend.mockRejectedValueOnce(
        new Error('ProvisionedThroughputExceededException: Write capacity exceeded')
      );

      const event = {
        body: JSON.stringify({
          workflowId: 'dynamo-error-test',
          mediaFile: { 
            bucket: 'input', 
            key: 'video.mp4',
            size: 1024000,
            contentType: 'video/mp4',
            etag: 'dynamo-error-etag',
            lastModified: new Date()
          },
          mediaInfo: { type: 'video' },
          outputBucket: 'output'
        })
      } as any;

      const result = await mediaConvertHandler(event, mockContext, () => {}) as any;
      
      expect(result.statusCode).toBe(500);
      const response = JSON.parse(result.body);
      expect(response.status).toBe('FAILED');
    });
  });

  describe('EventBridge Errors', () => {
    it('should handle EventBridge publish failures', async () => {
      mockDynamoSend.mockResolvedValueOnce({});
      mockEventBridgeSend.mockRejectedValueOnce(
        new Error('InternalFailure: EventBridge service error')
      );

      const event = {
        body: JSON.stringify({
          workflowId: 'eventbridge-error-test',
          status: 'COMPLETED',
          jobId: 'job-123'
        })
      } as any;

      const result = await completionHandler(event, mockContext, () => {}) as any;
      
      expect(result.statusCode).toBe(500);
      const response = JSON.parse(result.body);
      expect(response.status).toBe('FAILED');
    });
  });

  describe('Timeout Scenarios', () => {
    it('should handle Lambda timeout gracefully', async () => {
      const shortTimeoutContext = {
        getRemainingTimeInMillis: () => 100 // Very short timeout
      } as any;

      mockMediaConvertSend.mockImplementationOnce(() => 
        new Promise(resolve => setTimeout(resolve, 200)) // Longer than timeout
      );

      const event = {
        body: JSON.stringify({
          workflowId: 'timeout-test',
          mediaFile: { 
            bucket: 'input', 
            key: 'video.mp4',
            size: 1024000,
            contentType: 'video/mp4',
            etag: 'timeout-etag',
            lastModified: new Date()
          },
          mediaInfo: { type: 'video' },
          outputBucket: 'output'
        })
      } as any;

      // In real scenario, Lambda would timeout
      // Here we simulate the timeout behavior
      const result = await mediaConvertHandler(event, shortTimeoutContext, () => {}) as any;
      
      // The function should still return a response before timing out
      expect(result).toBeDefined();
    });
  });
});